"use server";
import crypto from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { J, one, query, tx } from "@/lib/db";
import { AppError, createSession, currentUser, destroySession, rateLimit, requireUser, type User } from "@/lib/auth";
import { hashPassword, safeEqual, verifyPassword } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { ROLES, SIGNUP_ROLES, workspaceOf, type Permission, type Role } from "@/lib/permissions";
import { normalizeWebsite } from "@/lib/net";
import { COUNTRIES } from "@/lib/countries";
import { readCatalogue, readTable, supplierRows, wantedRows, type WantedRow } from "@/lib/files";
import { cleanBrand } from "@/lib/html";
import { normalizeBrand } from "@/lib/matching";
import { matchWanted } from "@/lib/match-store";
import { saveBrands, screeningTasks } from "@/lib/screening";
import { validationTasks } from "@/lib/validation";
import { kick, type Task } from "@/lib/jobs";
import { CHECKS, CHECK_STATUSES, validationVerdict } from "@/lib/checks";
import { getSecret, getSettings, GROQ_KEYS, saveSettings, SECRETS, setSecret, type SecretName } from "@/lib/settings";
import { getLinks, QuotaUsed, RetryLater } from "@/lib/ai";
import { webSearch } from "@/lib/search";

export type Result<T = unknown> = { ok: true; data?: T } | { ok: false; error: string; duplicate?: { id: string; date: string | null } };
const text = (max = 200) => z.string().trim().max(max);
const opt = (max = 200) => text(max).optional().transform((v) => v || null);
const id = z.uuid();
/** Outside users share the company's AI and search allowance, so their scans are limited per day. */
const USER_SCANS_PER_DAY = 10;
const dailyScans = async (u: User) => { if (u.role === "user") await rateLimit(`scans-day:${u.id}`, USER_SCANS_PER_DAY, 86400, `You can run ${USER_SCANS_PER_DAY} scans a day. Try again tomorrow.`); };
async function guard<T>(p: Permission, fn: (u: User) => Promise<T>): Promise<Result<T>> {
  try { const data = await fn(await requireUser(p)); revalidatePath("/", "layout"); return { ok: true, data }; } catch (e) { return fail(e); }
}
function fail(e: unknown): Result<never> {
  if (e instanceof Duplicate) return { ok: false, error: e.message, duplicate: e.info };
  if (e instanceof AppError) return { ok: false, error: e.message };
  if (e instanceof z.ZodError) return { ok: false, error: `${e.issues[0].path.join(" ") || "Input"}: ${e.issues[0].message}` };
  const m = e instanceof Error ? e.message : "";
  if (/unique|duplicate key/i.test(m)) return { ok: false, error: "That record already exists." };
  console.error(e);
  return { ok: false, error: "Something went wrong on the server. Try again." };
}
class Duplicate extends Error { constructor(m: string, public info: { id: string; date: string | null }) { super(m); } }
const must = <T,>(v: T, what: string): NonNullable<T> => { if (!v) throw new AppError(`${what} was not found. It may have been deleted.`, 404); return v as NonNullable<T>; };
const wrap = async <T,>(p: Promise<T>) => { try { return await p; } catch (e) { throw new AppError((e as Error).message); } };
const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";

/* Accounts */
const password = z.string().min(10, "Use at least 10 characters").max(200);
export async function setupAdmin(form: { name: string; email: string; password: string; token?: string }): Promise<Result> {
  try {
    await rateLimit(`setup:${await ip()}`, 20, 900);
    if (process.env.DATABASE_URL && process.env.NODE_ENV === "production") {
      if (!process.env.SETUP_TOKEN) throw new AppError("Set SETUP_TOKEN in your hosting environment, then enter it here.");
      if (!safeEqual(form.token ?? "", process.env.SETUP_TOKEN)) throw new AppError("The setup token is wrong.");
    }
    const f = z.object({ name: text(120).min(1), email: z.email(), password }).parse(form), hash = await hashPassword(f.password);
    const uid = await tx(async (q) => {
      await q.query("select pg_advisory_xact_lock(727276)");
      if ((await q.query("select 1 from users limit 1")).length) throw new AppError("Setup is already complete. Sign in instead.");
      const [u] = await q.query("insert into users(name,email,password_hash,role) values($1,$2,$3,'admin') returning id", [f.name, f.email, hash]);
      await audit(q, { id: u.id, name: f.name }, "user.created", "user", u.id, f.name, null, { role: "admin" });
      return u.id;
    });
    await createSession(uid); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function login(form: { email: string; password: string }): Promise<Result> {
  try {
    const email = String(form.email).trim().toLowerCase().slice(0, 200);
    await rateLimit(`login:${await ip()}`, 30, 900); await rateLimit(`login:${email}`, 10, 900);
    const u = await one("select id,password_hash,active,approval from users where lower(email)=$1", [email]);
    const valid = await verifyPassword(String(form.password).slice(0, 200), u?.password_hash?.startsWith("scrypt") ? u.password_hash : `scrypt$32768$${"A".repeat(24)}$${"A".repeat(88)}`);
    if (u && valid && u.approval === "PENDING") throw new AppError("Your request is still waiting for an admin to approve it.");
    if (!u || !valid || !u.active) throw new AppError("The email or password is wrong.");
    await query("delete from rate_limits where key=$1", [`login:${email}`]);
    await query("update users set last_login_at=now() where id=$1", [u.id]);
    await createSession(u.id); return { ok: true };
  } catch (e) { return fail(e); }
}
/** Anyone can ask for an account. Nothing opens until an admin approves it and chooses the access level. */
export async function signUp(form: { name: string; email: string; phone: string; password: string }): Promise<Result> {
  try {
    await rateLimit(`signup:${await ip()}`, 5, 3600);
    const f = z.object({ name: text(120).min(1, "Enter your name"), email: z.email("Enter a valid email address").max(200), phone: text(30).regex(/^\+?[\d\s().-]+$/, "Enter a valid phone number").refine((v) => { const n = v.replace(/\D/g, "").length; return n >= 7 && n <= 15; }, "Enter a valid phone number"), password }).parse(form);
    if ((await one<{ n: number }>("select count(*)::int n from users where approval='PENDING'"))!.n >= 500) throw new AppError("Sign-ups are paused at the moment. Try again later.");
    // The answer is the same when the email is already known, so nobody can use this form to find out who has an account.
    const hash = await hashPassword(f.password);
    await query("insert into users(name,email,phone,password_hash,role,active,approval) values($1,$2,$3,$4,'user',false,'PENDING') on conflict do nothing", [f.name, f.email.toLowerCase(), f.phone, hash]);
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function logout() { await destroySession(); revalidatePath("/", "layout"); }
export async function changePassword(form: { current: string; next: string }): Promise<Result> {
  try {
    const u = await currentUser(); if (!u) throw new AppError("Sign in again.");
    await rateLimit(`pw:${u.id}`, 10, 900);
    const row = await one("select password_hash from users where id=$1", [u.id]);
    if (!(await verifyPassword(form.current, row!.password_hash))) throw new AppError("The current password is wrong.");
    if (form.current === form.next) throw new AppError("Choose a password different from the current one.");
    await query("update users set password_hash=$2,must_change_password=false,updated_at=now() where id=$1", [u.id, await hashPassword(password.parse(form.next))]);
    await query("delete from sessions where user_id=$1", [u.id]);
    await createSession(u.id); return { ok: true };
  } catch (e) { return fail(e); }
}

/* Research */
const supplierSchema = z.object({
  name: text().min(1, "Enter the supplier name"), website: opt(500), country: opt().refine((v) => !v || COUNTRIES.includes(v), "Choose a country from the list"),
  supplier_type: z.enum(["Distributor", "Wholesaler", "Manufacturer", "Importer", "Brand Owner", "Other"]), contact_email: z.union([z.literal(""), z.email()]).optional().transform((v) => v || null), contact_person: opt(), notes: opt(5000),
});
const splitBrands = (s: string) => [...new Set(s.split(/[\n,;\t]+/).map((x) => cleanBrand(x)).filter(Boolean) as string[])].slice(0, 1000);
async function enqueue(kind: "screening" | "validation", supplierId: string, tasks: Task[], state: object, userId: string, upload?: { name: string; text: string } | null) {
  const r = await tx(async (q) => {
    const [j] = await q.query<{ id: string }>("insert into research_jobs(kind,supplier_id,tasks,state,created_by) values($1,$2,$3::jsonb,$4::jsonb,$5) on conflict do nothing returning id", [kind, supplierId, J(tasks), J(state), userId]);
    if (j && upload) await q.query("insert into research_sources(supplier_id,job_id,url,title,source_type,content,meta) values($1,$2,$3,$4,'upload',$5,$6::jsonb)", [supplierId, j.id, "upload:" + upload.name.slice(0, 120), upload.name.slice(0, 200), upload.text.replace(/\0/g, ""), J({ freeText: true })]);
    return j;
  });
  if (r) { kick(true); return r.id; }
  // A scan is already active, so follow that one.
  return must(await one<{ id: string }>("select id from research_jobs where supplier_id=$1 and kind=$2 and status in ('QUEUED','RUNNING')", [supplierId, kind]), "The running scan").id;
}
export async function startScreening(form: FormData): Promise<Result<{ job: string }>> {
  return guard("research", async (u) => {
    await rateLimit(`scan:${u.id}`, 60, 3600);
    const g = (k: string) => String(form.get(k) ?? "");
    let sid = g("supplier_id"), label: string; const ws = workspaceOf(u);
    const manualBrands = splitBrands(g("brands").slice(0, 60000)), up = form.get("catalogue");
    const cat = up instanceof File && up.size ? await wrap(readCatalogue(up)) : null;
    if (sid) {
      label = must(await one("select name from suppliers where id=$1 and workspace is not distinct from $2::uuid", [id.parse(sid), ws]), "The supplier").name;
    } else {
      const f = supplierSchema.parse(Object.fromEntries(["name", "website", "country", "supplier_type", "contact_email", "contact_person", "notes"].map((k) => [k, g(k)])));
      let site: ReturnType<typeof normalizeWebsite> = null;
      try { site = normalizeWebsite(f.website); } catch { throw new AppError("The website address is not valid. Use a public address such as example.com."); }
      if (!site && !manualBrands.length && !cat) throw new AppError("Give a website, a brand list or a catalogue so there is something to research.");
      const old = site ? await one("select s.id,s.name,(select created_at from supplier_screenings where supplier_id=s.id and is_current) d from suppliers s where domain=$1 and workspace is not distinct from $2::uuid", [site.domain, ws]) : await one("select s.id,s.name,(select created_at from supplier_screenings where supplier_id=s.id and is_current) d from suppliers s where lower(name)=lower($1) and workspace is not distinct from $2::uuid", [f.name, ws]);
      if (old && g("force") !== old.id) throw new Duplicate(`${old.name} is already in the database${old.d ? ` and was screened on ${new Date(old.d).toLocaleDateString("en-US", { dateStyle: "medium" })}` : ""}.`, { id: old.id, date: old.d ? new Date(old.d).toISOString() : null });
      if (old) { sid = old.id; label = old.name; }
      else {
        sid = (await one<{ id: string }>("insert into suppliers(name,website,domain,country,supplier_type,contact_email,contact_person,notes,created_by,updated_by,workspace) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) returning id", [f.name, site?.url, site?.domain, f.country, f.supplier_type, f.contact_email, f.contact_person, f.notes, u.id, ws]))!.id;
        label = f.name; await audit({ query }, u, "supplier.created", "supplier", sid, f.name);
      }
    }
    await dailyScans(u);
    if (!manualBrands.length && !cat) {
      // Keep brands that people supplied for an earlier scan.
      const kept = await query<{ name: string }>("select name from supplier_brands where supplier_id=$1 and origin in ('manual','catalogue')", [sid]); manualBrands.push(...kept.map((k) => k.name));
    }
    const job = await enqueue("screening", sid, screeningTasks(), { manualBrands, catalogueBrands: cat?.brands ?? [] }, u.id, cat?.text ? { name: (up as File).name, text: cat.text } : null);
    await audit({ query }, u, "screening.started", "supplier", sid, label);
    return { job };
  });
}
export const startValidation = async (supplierId: string, brands: string) => guard("research", async (u) => {
  await rateLimit(`scan:${u.id}`, 60, 3600);
  const s = must(await one("select id,name from suppliers where id=$1 and workspace is not distinct from $2::uuid", [id.parse(supplierId), workspaceOf(u)]), "The supplier");
  if (await one("select 1 from research_jobs where supplier_id=$1 and kind='screening' and status in ('QUEUED','RUNNING')", [s.id])) throw new AppError("Wait for the current screening to finish. Validation reuses its evidence.");
  await dailyScans(u);
  const job = await enqueue("validation", s.id, validationTasks(), { requested: splitBrands(brands).slice(0, 20) }, u.id);
  await audit({ query }, u, "validation.started", "supplier", s.id, s.name);
  return { job };
});
export const cancelJob = async (jobId: string) => guard("research", async (u) => {
  const j = must(await one("update research_jobs set status='CANCELLED',finished_at=now(),lease_until=null where id=$1 and status in ('QUEUED','RUNNING') and supplier_id in (select id from suppliers where workspace is not distinct from $2::uuid) returning supplier_id,kind", [id.parse(jobId), workspaceOf(u)]), "A running job");
  await audit({ query }, u, `${j.kind}.cancelled`, "supplier", j.supplier_id, null);
});
export const resumeJob = async (jobId: string) => guard("research", async (u) => {
  const j = must(await one("select * from research_jobs where id=$1 and status in ('FAILED','CANCELLED') and supplier_id in (select id from suppliers where workspace is not distinct from $2::uuid)", [id.parse(jobId), workspaceOf(u)]), "A stopped job");
  await rateLimit(`scan:${u.id}`, 60, 3600); await dailyScans(u);
  const tasks = (j.tasks as Task[]).map((t) => (t.status === "failed" || t.status === "running" ? { ...t, status: "pending", attempts: 0, waits: 0, crashes: 0, error: undefined } : t));
  try { await query("update research_jobs set status='QUEUED',tasks=$2::jsonb,error=null,finished_at=null,run_after=now(),lease_until=null where id=$1", [j.id, J(tasks)]); } catch { throw new AppError("Another scan of this supplier is already running."); }
  await audit({ query }, u, `${j.kind}.resumed`, "supplier", j.supplier_id, null); kick(true);
});

/* Bulk screening */
const BULK_MAX = 300;
type BulkRow = { name: string; url: string; domain: string };
/** Splits a supplier list into rows that can be screened and rows that cannot, with the reason. */
async function readBulk(form: FormData): Promise<{ file: string; ready: BulkRow[]; skipped: { name: string; reason: string }[] }> {
  const f = form.get("file"); if (!(f instanceof File) || !f.size) throw new AppError("Choose a file.");
  const rows = await wrap(readTable(f).then(supplierRows));
  if (!rows.length) throw new AppError("The file has no suppliers in it.");
  const ready = new Map<string, BulkRow>(), skipped: { name: string; reason: string }[] = [];
  for (const r of rows) {
    const label = (r.name || r.website).slice(0, 200), skip = (reason: string) => skipped.push({ name: label, reason });
    let site: ReturnType<typeof normalizeWebsite> = null;
    if (!r.website) { skip("No website"); continue; }
    try { site = normalizeWebsite(r.website); } catch {}
    if (!site || !site.domain.includes(".") || r.website.length > 500) { skip(`"${r.website.slice(0, 80)}" is not a valid website`); continue; }
    if (ready.has(site.domain)) { skip(`${site.domain} is in the file more than once`); continue; }
    ready.set(site.domain, { name: r.name.slice(0, 200) || site.domain, ...site });
  }
  for (const o of await query<{ name: string; domain: string }>("select name,domain from suppliers where workspace is null and domain=any($1::text[])", [[...ready.keys()]])) { skipped.push({ name: ready.get(o.domain)!.name, reason: `Already in the database as ${o.name}` }); ready.delete(o.domain); }
  if (ready.size > BULK_MAX) throw new AppError(`This file has ${ready.size} new suppliers. Upload at most ${BULK_MAX} at a time.`);
  return { file: f.name.slice(0, 200), ready: [...ready.values()], skipped: skipped.slice(0, 1000) };
}
/** Reads the file and says what would happen. Nothing is saved. */
export const checkBulk = async (form: FormData) => guard("bulkScreen", async () => { const b = await readBulk(form); return { ready: b.ready.map((r) => r.name), skipped: b.skipped }; });
export const startBulk = async (form: FormData) => guard("bulkScreen", async (u) => {
  const b = await readBulk(form); if (!b.ready.length) throw new AppError("No row in this file can be screened.");
  const bulk = await tx(async (q) => {
    // Someone may have added one of them a moment ago. Those are left out.
    const added = await q.query<{ id: string; domain: string }>("insert into suppliers(name,website,domain,supplier_type,created_by,updated_by) select x.name,x.url,x.domain,'Distributor',$2,$2 from jsonb_to_recordset($1::jsonb) x(name text,url text,domain text) on conflict do nothing returning id,domain", [J(b.ready), u.id]);
    if (!added.length) throw new AppError("These suppliers were just added by someone else.");
    const ids = new Map(added.map((s) => [s.domain, s.id])), [row] = await q.query<{ id: string }>("insert into bulk_uploads(file_name,skipped,created_by) values($1,$2::jsonb,$3) returning id", [b.file, J(b.skipped), u.id]);
    const jobs = b.ready.filter((r) => ids.has(r.domain)).map((r, position) => ({ supplier: ids.get(r.domain), position, tasks: screeningTasks() }));
    await q.query("insert into research_jobs(kind,supplier_id,tasks,state,created_by,bulk_id,bulk_position) select 'screening',x.supplier,x.tasks,'{\"manualBrands\":[],\"catalogueBrands\":[]}',$2,$3,x.position from jsonb_to_recordset($1::jsonb) x(supplier uuid,position int,tasks jsonb)", [J(jobs), u.id, row.id]);
    await audit(q, u, "bulk_screening.started", "bulk_upload", row.id, b.file, null, { suppliers: jobs.length, skipped: b.skipped.length });
    return row.id;
  });
  kick(true); return { id: bulk };
});
export const cancelBulk = async (bulkId: string) => guard("bulkScreen", async (u) => {
  const r = await query("update research_jobs set status='CANCELLED',finished_at=now(),lease_until=null where bulk_id=$1 and status in ('QUEUED','RUNNING') returning id", [id.parse(bulkId)]);
  if (!r.length) throw new AppError("This list has already finished.");
  await audit({ query }, u, "bulk_screening.stopped", "bulk_upload", bulkId, null, null, { suppliers: r.length });
});
export const resumeBulk = async (bulkId: string) => guard("bulkScreen", async (u) => {
  const r = await query(`update research_jobs j set status='QUEUED',error=null,finished_at=null,run_after=now(),lease_until=null,
    tasks=(select jsonb_agg(case when t->>'status' in ('failed','running') then (t-'error')||'{"status":"pending","attempts":0,"waits":0,"crashes":0}'::jsonb else t end order by n) from jsonb_array_elements(j.tasks) with ordinality x(t,n))
    where j.bulk_id=$1 and j.status in ('FAILED','CANCELLED') and not exists(select 1 from research_jobs o where o.supplier_id=j.supplier_id and o.kind=j.kind and o.status in ('QUEUED','RUNNING')) returning id`, [id.parse(bulkId)]);
  if (!r.length) throw new AppError("There is nothing left to continue.");
  await query("update bulk_uploads set seen_at=null where id=$1", [bulkId]);
  await audit({ query }, u, "bulk_screening.continued", "bulk_upload", bulkId, null, null, { suppliers: r.length }); kick(true);
});
export const seenBulk = async (bulkId: string) => guard("bulkScreen", async (u) => { await query("update bulk_uploads set seen_at=now() where id=$1 and created_by=$2", [id.parse(bulkId), u.id]); });

/* Suppliers */
export const updateSupplier = async (sid: string, form: Record<string, string>) => guard("editSupplier", async (u) => {
  const f = supplierSchema.parse(form); let site: ReturnType<typeof normalizeWebsite>;
  try { site = normalizeWebsite(f.website); } catch { throw new AppError("The website address is not valid."); }
  await tx(async (q) => {
    const [old] = await q.query("select name,website,country,supplier_type,contact_email,contact_person,notes from suppliers where id=$1 and workspace is not distinct from $2::uuid for update", [id.parse(sid), workspaceOf(u)]); must(old, "The supplier");
    await q.query("update suppliers set name=$2,website=$3,domain=$4,country=$5,supplier_type=$6,contact_email=$7,contact_person=$8,notes=$9,updated_by=$10,updated_at=now() where id=$1", [sid, f.name, site?.url, site?.domain, f.country, f.supplier_type, f.contact_email, f.contact_person, f.notes, u.id]);
    await audit(q, u, "supplier.updated", "supplier", sid, f.name, old, { ...f, website: site?.url ?? null });
  });
});
export const deleteSupplier = async (sid: string) => guard("deleteRecords", async (u) => tx(async (q) => {
  const [s] = await q.query("delete from suppliers where id=$1 and workspace is not distinct from $2::uuid returning name,website,country", [id.parse(sid), workspaceOf(u)]); await audit(q, u, "supplier.deleted", "supplier", sid, must(s, "The supplier").name, s);
}));
export const decideSupplier = async (sid: string, decision: "APPROVED" | "REJECTED" | "PENDING", reason: string) => guard("decide", async (u) => {
  z.enum(["APPROVED", "REJECTED", "PENDING"]).parse(decision); const why = text(2000).min(3, "Give a short reason").parse(reason);
  await tx(async (q) => {
    const [old] = await q.query("select name,decision,decision_reason from suppliers where id=$1 and workspace is not distinct from $2::uuid for update", [id.parse(sid), workspaceOf(u)]); must(old, "The supplier");
    await q.query("update suppliers set decision=$2,decision_reason=$3,decided_by=$4,decided_at=now(),needs_review=$5,updated_by=$4,updated_at=now() where id=$1", [sid, decision, why, u.id, decision === "PENDING"]);
    await audit(q, u, "supplier.decision", "supplier", sid, old.name, { decision: old.decision, reason: old.decision_reason }, { decision, reason: why });
  });
});
export const assignSupplier = async (sid: string, userId: string) => guard("assign", async (u) => {
  const to = userId ? must(await one("select id,name from users where id=$1 and active and role not in ('viewer','user')", [id.parse(userId)]), "That colleague") : null;
  const s = must(await one("update suppliers set assigned_to=$2,updated_by=$3,updated_at=now() where id=$1 and workspace is not distinct from $4::uuid returning name", [id.parse(sid), to?.id, u.id, workspaceOf(u)]), "The supplier");
  await audit({ query }, u, "supplier.assigned", "supplier", sid, s.name, null, { assigned_to: to?.name ?? "Nobody" });
});
export const addNote = async (sid: string, kind: string, body: string, mentions: string[]) => guard("note", async (u) => {
  z.enum(["comment", "review", "research"]).parse(kind); const b = text(5000).min(1, "Write something first").parse(body);
  const ws = workspaceOf(u), m = mentions.length && !ws ? (await query("select id from users where active and role<>'user' and id=any($1::uuid[])", [z.array(id).max(30).parse(mentions)])).map((x) => x.id) : [];
  must(await one("insert into supplier_notes(supplier_id,user_id,kind,body,mentions) select id,$2,$3,$4,$5::uuid[] from suppliers where id=$1 and workspace is not distinct from $6::uuid returning id", [id.parse(sid), u.id, kind, b, m, ws]), "The supplier");
});
export const seenMentions = async () => guard("view", async (u) => { await query("update users set mentions_seen_at=now() where id=$1", [u.id]); });
export const overrideScreening = async (screeningId: string, verdict: string, reason: string) => guard("override", async (u) => {
  z.enum(["GO", "CONDITIONAL", "NO-GO"]).parse(verdict); const why = text(2000).min(3, "Give a short reason").parse(reason);
  await tx(async (q) => {
    const [o] = await q.query("select sc.verdict,sc.supplier_id,s.name from supplier_screenings sc join suppliers s on s.id=sc.supplier_id where sc.id=$1 and s.workspace is not distinct from $2::uuid for update of sc", [id.parse(screeningId), workspaceOf(u)]); must(o, "The report");
    await q.query("update supplier_screenings set verdict=$2,override_reason=$3 where id=$1", [screeningId, verdict, why]);
    await audit(q, u, "screening.verdict_overridden", "supplier", o.supplier_id, o.name, { verdict: o.verdict }, { verdict, reason: why });
  });
});
export const overrideBrand = async (evaluationId: string, scores: Record<string, number>, verdict: string, reason: string) => guard("override", async (u) => {
  const sc = z.object({ portfolio: z.number().min(0).max(30), geographic: z.number().min(0).max(20), technical: z.number().min(0).max(20), amazon: z.number().min(0).max(20), risk: z.number().min(0).max(10) }).parse(scores);
  z.enum(["GO", "CONDITIONAL", "NO-GO"]).parse(verdict); const why = text(2000).min(3, "Give a short reason").parse(reason), total = Math.round(Object.values(sc).reduce((a, b) => a + b, 0) * 10) / 10;
  await tx(async (q) => {
    const [o] = await q.query("select e.*,b.name,b.supplier_id from brand_evaluations e join supplier_brands b on b.id=e.supplier_brand_id join suppliers s on s.id=b.supplier_id where e.id=$1 and s.workspace is not distinct from $2::uuid for update of e", [id.parse(evaluationId), workspaceOf(u)]); must(o, "The evaluation");
    await q.query("update brand_evaluations set portfolio=$2,geographic=$3,technical=$4,amazon=$5,risk=$6,score=$7,verdict=$8,overridden=true,details=details||$9::jsonb,updated_at=now() where id=$1", [evaluationId, sc.portfolio, sc.geographic, sc.technical, sc.amazon, sc.risk, total, verdict, J({ override: { by: u.name, reason: why, at: new Date().toISOString() } })]);
    await audit(q, u, "brand.score_overridden", "supplier", o.supplier_id, o.name, { score: o.score, verdict: o.verdict, portfolio: o.portfolio, geographic: o.geographic, technical: o.technical, amazon: o.amazon, risk: o.risk }, { score: total, verdict, ...sc, reason: why });
  });
});
export const overrideCheck = async (checkId: string, status: string, reason: string, url: string) => guard("override", async (u) => {
  const st = z.enum(CHECK_STATUSES as [any, ...any[]]).parse(status), why = text(2000).min(3, "Give a short reason").parse(reason);
  const link = url.trim() ? z.url({ protocol: /^https?$/ }).max(1000).parse(url.trim()) : null;
  return tx(async (q) => {
    const [o] = await q.query("select c.*,v.supplier_id,s.name from validation_checks c join supplier_validations v on v.id=c.validation_id join suppliers s on s.id=v.supplier_id where c.id=$1 and s.workspace is not distinct from $2::uuid for update of v", [id.parse(checkId), workspaceOf(u)]); must(o, "The check");
    await q.query("update validation_checks set status=$2,override_reason=$3,overridden_by=$4,evidence=evidence||$5::jsonb,updated_at=now() where id=$1", [checkId, st, why, u.id, J(link ? [{ quote: `Added by ${u.name}: ${why}`, url: link, independent: true, manual: true }] : [])]);
    const v = validationVerdict(await q.query<any>("select number,status from validation_checks where validation_id=$1", [o.validation_id]));
    await q.query("update supplier_validations set verdict=$2,summary=$3::jsonb,updated_at=now() where id=$1", [o.validation_id, v.verdict, J({ reason: v.reason, counts: v.counts })]);
    await audit(q, u, "validation.check_overridden", "supplier", o.supplier_id, `${o.name}: ${CHECKS[o.number - 1].name}`, { status: o.status, reason: o.override_reason }, { status: st, reason: why, verdict: v.verdict });
    return { verdict: v.verdict };
  });
});

/* Wishlist */
const pick = <T extends string>(v: string | undefined, list: T[], d: T): T => list.find((x) => x.toLowerCase() === v?.trim().toLowerCase()) ?? d;
const wanted = (r: WantedRow) => ({ name: r.name.trim().slice(0, 160), k: normalizeBrand(r.name).slice(0, 160), aliases: (r.aliases ?? "").split(/[;,|]/).map((x) => x.trim()).filter(Boolean).slice(0, 20), category: r.category?.trim().slice(0, 120) || null, subcategory: r.subcategory?.trim().slice(0, 120) || null, website: r.website?.trim().slice(0, 300) || null, priority: pick(r.priority, ["High", "Medium", "Low"], "Medium"), marketplace: r.marketplace?.trim().slice(0, 80) || "Amazon US", notes: r.notes?.trim().slice(0, 3000) || null, status: pick(r.status, ["Active", "Sourced", "Paused"], "Active") });
async function insertWanted(rows: WantedRow[], u: User, label: string) {
  const list = [...new Map(rows.filter((r) => r.name?.trim()).slice(0, 20000).map(wanted).map((w) => [w.k, w])).values()];
  if (!list.length) throw new AppError("No brand names were found.");
  const added = await query<{ id: string }>(`insert into wanted_brands(name,normalized,aliases,category,subcategory,website,priority,marketplace,notes,status,created_by,updated_by,workspace)
    select name,k,array(select jsonb_array_elements_text(aliases)),category,subcategory,website,priority,marketplace,notes,status,$2,$2,$3::uuid from jsonb_to_recordset($1::jsonb) as x(name text,k text,aliases jsonb,category text,subcategory text,website text,priority text,marketplace text,notes text,status text) on conflict do nothing returning id`, [J(list), u.id, workspaceOf(u)]);
  const matches = await matchWanted(added.map((a) => a.id));
  await audit({ query }, u, "wishlist.added", "wishlist", null, label, null, { added: added.length, skipped: list.length - added.length, matches });
  return { added: added.length, skipped: list.length - added.length, matches };
}
export const addWanted = async (form: WantedRow) => guard("editBrands", async (u) => { const r = await insertWanted([form], u, form.name); if (!r.added) throw new AppError("That brand is already on the wishlist."); return r; });
export const pasteWanted = async (list: string, category: string, priority: string) => guard("editBrands", (u) => insertWanted(list.slice(0, 500000).split(/[\n;\t]+|,(?!\s*(?:inc|llc|ltd)\b)/i).map((name) => ({ name: name.trim(), category, priority })), u, "Pasted list"));
export const importWanted = async (form: FormData) => guard("editBrands", async (u) => { const f = form.get("file"); if (!(f instanceof File) || !f.size) throw new AppError("Choose a file."); return insertWanted(wantedRows(await wrap(readTable(f))), u, f.name.slice(0, 200)); });
export const updateWanted = async (wid: string, form: WantedRow) => guard("editBrands", async (u) => {
  const w = wanted(form); if (!w.name) throw new AppError("Enter a brand name.");
  const old = must(await one("select * from wanted_brands where id=$1 and workspace is not distinct from $2::uuid", [id.parse(wid), workspaceOf(u)]), "The brand");
  await query("update wanted_brands set name=$2,normalized=$3,aliases=$4::text[],category=$5,subcategory=$6,website=$7,priority=$8,marketplace=$9,notes=$10,status=$11,updated_by=$12,updated_at=now() where id=$1", [wid, w.name, w.k, w.aliases, w.category, w.subcategory, w.website, w.priority, w.marketplace, w.notes, w.status, u.id]);
  if (old.normalized !== w.k || old.aliases.join() !== w.aliases.join()) await matchWanted([wid]);
  await audit({ query }, u, "wishlist.updated", "wishlist", wid, w.name, { name: old.name, category: old.category, priority: old.priority, status: old.status }, { name: w.name, category: w.category, priority: w.priority, status: w.status });
});
export const deleteWanted = async (ids: string[]) => guard("editBrands", async (u) => { const d = await query("delete from wanted_brands where id=any($1::uuid[]) and workspace is not distinct from $2::uuid returning name", [z.array(id).max(5000).parse(ids), workspaceOf(u)]); await audit({ query }, u, "wishlist.deleted", "wishlist", null, d.length === 1 ? d[0].name : `${d.length} brands`, { names: d.map((x) => x.name).slice(0, 200) }); });
export const reviewMatch = async (mid: string, status: string) => guard("editBrands", async (u) => {
  z.enum(["CONFIRMED", "REJECTED", "NEEDS_REVIEW"]).parse(status);
  await tx(async (q) => {
    const [m] = await q.query("select m.status,w.name,b.name found,b.supplier_id from brand_matches m join wanted_brands w on w.id=m.wanted_brand_id join supplier_brands b on b.id=m.supplier_brand_id where m.id=$1 and w.workspace is not distinct from $2::uuid for update of m", [id.parse(mid), workspaceOf(u)]); must(m, "The match");
    await q.query("update brand_matches set status=$2,reviewed_by=$3 where id=$1", [mid, status, u.id]);
    await audit(q, u, "match.reviewed", "supplier", m.supplier_id, `${m.name} / ${m.found}`, { status: m.status }, { status });
  });
});
export const addSupplierBrands = async (sid: string, list: string) => guard("research", async (u) => {
  const b = splitBrands(list); if (!b.length) throw new AppError("No brand names were found.");
  const s = must(await one("select name from suppliers where id=$1 and workspace is not distinct from $2::uuid", [id.parse(sid), workspaceOf(u)]), "The supplier"); await saveBrands(sid, b.map((name) => ({ name, origin: "manual", url: null })));
  await audit({ query }, u, "supplier.brands_added", "supplier", sid, s.name, null, { brands: b.slice(0, 100) });
});

/* Team */
const temp = () => crypto.randomBytes(12).toString("base64url");
export const createUser = async (form: { name: string; email: string; role: Role }) => guard("manageUsers", async (u) => {
  const f = z.object({ name: text(120).min(1), email: z.email(), role: z.enum(ROLES as [Role, ...Role[]]) }).parse(form), pw = temp(), hash = await hashPassword(pw);
  await tx(async (q) => { const [n] = await q.query("insert into users(name,email,role,password_hash,must_change_password) values($1,$2,$3,$4,true) returning id", [f.name, f.email, f.role, hash]); await audit(q, u, "user.created", "user", n.id, f.name, null, { role: f.role }); });
  return { password: pw };
});
export const updateUser = async (uid: string, role: Role, active: boolean) => guard("manageUsers", async (u) => {
  z.enum(ROLES as [Role, ...Role[]]).parse(role); z.boolean().parse(active);
  await tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(727276)");
    const [o] = await q.query("select name,role,active,password_hash from users where id=$1 and approval='APPROVED'", [id.parse(uid)]); must(o, "The user");
    if (active && o.password_hash === "disabled") throw new AppError("This account came from a backup and has no password. Reset its password to activate it.");
    if (o.role === "admin" && o.active && (role !== "admin" || !active) && (await q.query("select 1 from users where role='admin' and active and id<>$1", [uid])).length === 0) throw new AppError("Keep at least one active admin.");
    await q.query("update users set role=$2,active=$3,updated_at=now() where id=$1", [uid, role, active]);
    if (!active) await q.query("delete from sessions where user_id=$1", [uid]);
    await audit(q, u, "user.updated", "user", uid, o.name, { role: o.role, active: o.active }, { role, active });
  });
});
export const resetPassword = async (uid: string) => guard("manageUsers", async (u) => {
  const pw = temp(), hash = await hashPassword(pw);
  await tx(async (q) => { const [o] = await q.query("update users set password_hash=$2,must_change_password=true,active=true,updated_at=now() where id=$1 and approval='APPROVED' returning name", [id.parse(uid), hash]); must(o, "The user"); await q.query("delete from sessions where user_id=$1", [uid]); await audit(q, u, "user.password_reset", "user", uid, o.name); });
  return { password: pw };
});

/** Approves a sign-up with an access level, or declines it when no level is given. Declining removes the request, so the person may ask again. */
export const reviewSignUp = async (uid: string, role: Role | null) => guard("manageUsers", async (u) => {
  const r = role === null ? null : z.enum(SIGNUP_ROLES as [Role, ...Role[]]).parse(role);
  await tx(async (q) => {
    const [o] = await q.query(r ? "update users set role=$2,active=true,approval='APPROVED',updated_at=now() where id=$1 and approval='PENDING' returning name,email" : "delete from users where id=$1 and approval='PENDING' returning name,email", r ? [id.parse(uid), r] : [id.parse(uid)]); must(o, "The request");
    await audit(q, u, r ? "user.signup_approved" : "user.signup_declined", "user", uid, o.name, null, r ? { role: r } : { email: o.email });
  });
});

/* Settings */
export const updateSettings = async (form: Record<string, unknown>) => guard("settings", async (u) => {
  const num = (min: number, max: number) => z.coerce.number().min(min).max(max);
  const s = z.object({ aiBaseUrl: z.url({ protocol: /^https$/ }), aiModel: text().min(1), aiBackupModel: text(), geminiModel: text().min(1), aiInputPrice: num(0, 1000), aiOutputPrice: num(0, 1000), goThreshold: num(1, 100), conditionalThreshold: num(0, 99), maxPages: num(1, 40), cacheDays: num(0, 90), strategy: text(2000) }).parse(form);
  if (s.conditionalThreshold >= s.goThreshold) throw new AppError("The CONDITIONAL minimum must be lower than the GO minimum.");
  const old = await getSettings(); await saveSettings(s, u.id); await audit({ query }, u, "settings.updated", "settings", null, "General settings", old, s);
});
export const saveSecret = async (name: SecretName, value: string) => guard("settings", async (u) => { if (!Object.hasOwn(SECRETS, name)) throw new AppError("Unknown setting."); const v = text(500).parse(value), others = (GROQ_KEYS as readonly string[]).includes(name) ? GROQ_KEYS.filter((k) => k !== name) : [];
  for (const o of others) if (v && v === (await getSecret(o))) throw new AppError(`This is the same key as ${SECRETS[o]}. Use a key from a different Groq organization.`); await setSecret(name, v || null, u.id); await audit({ query }, u, value.trim() ? "settings.key_saved" : "settings.key_removed", "settings", null, SECRETS[name]); });
export const testIntegration = async (what: "ai" | "search") => guard("settings", async () => {
  if (what === "search") { await wrap(webSearch(`connection test ${Date.now()}`)); return "Web search works"; }
  // Each key is tested by itself. Otherwise a working key would hide a broken one.
  const links = (await getLinks()).filter((l) => !l.fallback?.small); if (!links.length) throw new AppError("No AI key is saved.");
  const out = await Promise.all(links.map(async (l) => { try { await l.ai.complete({ messages: [{ role: "user", content: "Reply with OK" }], maxTokens: 200, operation: "connection test" }); return { ok: true, text: `${l.name}: working` }; } catch (e) { const limit = e instanceof RetryLater || e instanceof QuotaUsed; return { ok: limit, text: `${l.name}: ${limit ? "key accepted, but its limit is used up for now" : (e as Error).message.slice(0, 200)}` }; } }));
  const all = out.map((x) => x.text).join(". "); if (out.some((x) => !x.ok)) throw new AppError(all); return all;
});
export const clearChat = async () => guard("assistant", async (u) => { await query("delete from assistant_messages where user_id=$1", [u.id]); });
