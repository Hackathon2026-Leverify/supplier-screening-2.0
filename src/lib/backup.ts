import { z } from "zod";
import { getDb, J, type Q } from "./db";
import { sha256 } from "./crypto";
import { audit } from "./audit";
import type { Role } from "./permissions";
const TABLES = ["suppliers", "wanted_brands", "supplier_brands", "supplier_screenings", "brand_evaluations", "brand_matches", "supplier_validations", "validation_checks", "research_sources", "supplier_notes", "audit_logs"] as const;
const file = z.object({ format: z.literal("supplier-intelligence-hub"), version: z.literal(1), created_at: z.string(), checksum: z.string(), data: z.object({ users: z.array(z.record(z.string(), z.unknown())), settings: z.unknown(), tables: z.object(Object.fromEntries(TABLES.map((t) => [t, z.array(z.record(z.string(), z.unknown()))])) as Record<(typeof TABLES)[number], z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>>) }) });
const readJson = async (q: Q, sql: string) => (await q.query<{ r: any }>(sql)).map((x) => x.r);
/** Business data only. Passwords, sessions and API keys are never exported. */
export async function createBackup() {
  const data = await (await getDb()).tx(async (q) => {
    await q.query("set transaction isolation level repeatable read");
    const tables: any = {};
    for (const t of TABLES) tables[t] = await readJson(q, `select to_jsonb(t)${t === "supplier_screenings" || t === "supplier_validations" || t === "research_sources" ? "-'job_id'" : ""} r from ${t} t`);
    return { users: await readJson(q, "select jsonb_build_object('id',id,'email',email,'name',name,'role',role) r from users where approval='APPROVED'"), settings: (await readJson(q, "select value r from application_settings where key='general'"))[0] ?? null, tables };
  });
  const body = JSON.stringify(data);
  return { format: "supplier-intelligence-hub", version: 1, created_at: new Date().toISOString(), checksum: sha256(body), data };
}
export function parseBackup(text: string) {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("The file is not valid JSON. It may be incomplete."); }
  const r = file.safeParse(raw);
  if (!r.success) throw new Error(`This is not a valid backup file (${r.error.issues[0].path.join(".") || "format"}).`);
  if (sha256(JSON.stringify((raw as any).data)) !== r.data.checksum) throw new Error("The backup checksum does not match. The file was changed or damaged.");
  return r.data;
}
export async function restoreBackup(b: ReturnType<typeof parseBackup>, user: { id: string; name: string; role?: Role }) {
  const counts: Record<string, number> = {};
  await (await getDb()).tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(727275)");
    if ((await q.query("select 1 from research_jobs where status in ('QUEUED','RUNNING')")).length) throw new Error("Wait for running research to finish, or cancel it, before restoring.");
    await q.query("truncate suppliers,wanted_brands,audit_logs cascade");
    // Unknown people are added as disabled accounts so that authorship is kept.
    const map: Record<string, string> = {};
    for (const u of b.data.users as any[]) {
      const [e] = await q.query("select id from users where id=$1 or lower(email)=lower($2) order by (id=$1) desc limit 1", [u.id, u.email]);
      map[u.id] = e?.id ?? (await q.query("insert into users(id,email,name,password_hash,role,active) values($1,$2,$3,'disabled',$4,false) returning id", [u.id, u.email, u.name, u.role]))[0].id;
    }
    const people = /^(created_by|updated_by|decided_by|assigned_to|user_id|overridden_by|reviewed_by)$/;
    // A private record whose owner is unknown must not end up with the team.
    const owner = (v: unknown) => { if (v == null) return null; if (!map[v as string]) throw new Error("The backup has private records without an owner. Nothing was changed."); return map[v as string]; };
    for (const t of TABLES) {
      const rows = b.data.tables[t].map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "workspace" ? owner(v) : people.test(k) ? map[v as string] ?? null : k === "mentions" ? (v as string[]).map((m) => map[m]).filter(Boolean) : v])));
      const cols = (await q.query<{ c: string }>("select column_name c from information_schema.columns where table_schema=current_schema() and table_name=$1", [t])).map((x) => x.c).filter((c) => rows.some((r) => c in r));
      for (let i = 0; i < rows.length; i += 500) await q.query(`insert into ${t}(${cols.join(",")}) select ${cols.join(",")} from jsonb_populate_recordset(null::${t},$1::jsonb)`, [J(rows.slice(i, i + 500))]);
      const [{ n }] = await q.query(`select count(*)::int n from ${t}`);
      if (n !== rows.length) throw new Error(`Restore stopped: ${t} has ${n} rows but ${rows.length} were expected. Nothing was changed.`);
      counts[t] = n;
    }
    if (b.data.settings) await q.query("insert into application_settings(key,value) values('general',$1::jsonb) on conflict(key) do update set value=excluded.value,updated_at=now()", [J(b.data.settings)]);
    await audit(q, user, "backup.restored", "system", null, `Backup from ${b.created_at.slice(0, 10)}`, null, counts);
  });
  return counts;
}
