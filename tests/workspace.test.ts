import { beforeAll, describe, expect, it, vi } from "vitest";
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("react", async (o) => ({ ...(await o<any>()), cache: (f: any) => f }));
import * as A from "@/app/actions";
import { getDb, J, one, query } from "@/lib/db";
import { CHECKS } from "@/lib/checks";
import { answer, plan, TOOLS } from "@/lib/assistant";
import { createBackup, parseBackup, restoreBackup } from "@/lib/backup";
import { tables, toPdf } from "@/lib/export";
import { matchSupplier } from "@/lib/match-store";
import { adderList, dashboard, distinct, listMatches, listSuppliers, listWanted, supplierDetail, userList } from "@/lib/queries";
import { GET as exportGet } from "@/app/api/export/[type]/route";
import { GET as jobGet } from "@/app/api/jobs/[id]/route";
import { GET as backupGet } from "@/app/api/backup/route";

const PW = "a-long-password-1", good = (r: A.Result<any>) => { if (!r.ok) throw new Error(r.error); return r.data; };
const as = async (who: string) => { jar.clear(); await query("truncate rate_limits"); good(await A.login({ email: `${who}@x.com`, password: PW })); };
const uid = async (who: string) => (await one("select id from users where email=$1", [`${who}@x.com`]))!.id as string;
const signUp = (who: string) => A.signUp({ name: who, email: `${who}@x.com`, phone: "+1 201 555 0148", password: PW });
const id: Record<string, any> = {};
/** A complete set of records whose every text carries the owner's name, so any leak is visible. */
async function seed(who: string, ws: string | null) {
  const T = `SECRET-${who}`, r: any = {};
  r.supplier = (await one("insert into suppliers(name,domain,website,country,workspace) values($1,'same.com','https://same.com',$2,$3) returning id", [`${T} Trading`, `Land ${T}`, ws]))!.id;
  r.job = (await one("insert into research_jobs(kind,supplier_id,status) values('screening',$1,'FAILED') returning id", [r.supplier]))!.id;
  const b = (await one("insert into supplier_brands(supplier_id,name,normalized,category,origin) values($1,'Bosch','bosch',$2,'manual') returning id", [r.supplier, `Cat ${T}`]))!.id;
  r.screening = (await one("insert into supplier_screenings(supplier_id,overall_score,credibility_score,verdict,report) values($1,60,6,'CONDITIONAL',$2::jsonb) returning id", [r.supplier, J({ explanation: T, positives: [], negatives: [`bad ${T}`], unverified: [], nextSteps: [] })]))!.id;
  r.evaluation = (await one("insert into brand_evaluations(screening_id,supplier_brand_id,score,portfolio,geographic,technical,amazon,risk,verdict,details) values($1,$2,55,20,10,10,10,5,'CONDITIONAL',$3::jsonb) returning id", [r.screening, b, J({ explanation: T, unverified: [], negatives: [], nextSteps: [], dimensions: {} })]))!.id;
  const v = (await one("insert into supplier_validations(supplier_id,verdict,summary) values($1,'NO-GO','{\"reason\":\"r\",\"counts\":{}}') returning id", [r.supplier]))!.id;
  for (const c of CHECKS) r.check = (await one("insert into validation_checks(validation_id,number,status,original_status,explanation,confidence,recommended_action) values($1,$2,'WARNING','WARNING',$3,'High','a') returning id", [v, c.n, T]))!.id;
  await query("insert into research_sources(supplier_id,url,title,source_type,content) values($1,$2,$2,'supplier_site','x')", [r.supplier, `https://${T}.com`]);
  r.wanted = (await one("insert into wanted_brands(name,normalized,priority,category,workspace) values('Bosch','bosch','High',$1,$2) returning id", [`Cat ${T}`, ws]))!.id;
  await matchSupplier(r.supplier);
  r.match = (await one("select id from brand_matches where wanted_brand_id=$1", [r.wanted]))!.id;
  id[who] = r;
}
beforeAll(async () => {
  await getDb(); delete process.env.AI_API_KEY; delete process.env.GROQ_API_KEY;
  good(await A.setupAdmin({ name: "boss", email: "boss@x.com", password: PW }));
  for (const w of ["amir", "bella", "mona"]) good(await signUp(w));
});
describe("sign-up", () => {
  it("keeps people out until an admin approves them", async () => {
    jar.clear(); expect(await A.login({ email: "amir@x.com", password: PW })).toMatchObject({ ok: false, error: expect.stringContaining("waiting for an admin") });
    expect(await A.login({ email: "amir@x.com", password: "wrong-password" })).toMatchObject({ ok: false, error: "The email or password is wrong." }); expect(jar.size).toBe(0);
    expect(await A.reviewSignUp(await uid("amir"), "admin")).toMatchObject({ ok: false, error: expect.stringContaining("session has ended") });
    // Even a session that somehow exists opens nothing while the request is waiting.
    const { sha256 } = await import("@/lib/crypto"); await query("update users set active=true where email='amir@x.com'"); await query("insert into sessions(token_hash,user_id,expires_at) values($1,$2,now()+interval '1 day')", [sha256("t"), await uid("amir")]); jar.set("sih_session", "t");
    expect(await A.clearChat()).toMatchObject({ ok: false }); await query("update users set active=false where email='amir@x.com'");
    await as("boss"); expect((await A.updateUser(await uid("amir"), "admin", true)).ok).toBe(false); expect((await A.resetPassword(await uid("amir"))).ok).toBe(false); expect((await A.reviewSignUp(await uid("amir"), "admin")).ok).toBe(false);
    good(await A.reviewSignUp(await uid("amir"), "user")); good(await A.reviewSignUp(await uid("bella"), "user")); good(await A.reviewSignUp(await uid("mona"), "manager")); expect((await A.reviewSignUp(await uid("amir"), "manager")).ok).toBe(false);
    for (const w of ["amir", "mona"]) await as(w); expect(await A.reviewSignUp(await uid("amir"), "manager")).toMatchObject({ ok: false, error: expect.stringContaining("role does not allow") });
  });
  it("checks the form, hides known emails and lets a declined person ask again", async () => {
    await query("truncate rate_limits"); jar.clear(); const f = { name: "Z", email: "z@x.com", phone: "0300 1234567", password: PW };
    expect((await A.signUp({ ...f, phone: "call me" })).ok).toBe(false); expect((await A.signUp({ ...f, password: "short" })).ok).toBe(false); expect((await A.signUp({ ...f, email: "no" })).ok).toBe(false);
    await query("truncate rate_limits"); const before = await one("select password_hash,role from users where email='boss@x.com'"); expect(await A.signUp({ ...f, email: "BOSS@x.com" })).toEqual({ ok: true }); expect(await one("select password_hash,role from users where email='boss@x.com'")).toEqual(before);
    good(await A.signUp({ ...f, role: "admin", approval: "APPROVED", active: true } as any)); expect(await one("select role,active,approval,phone from users where email='z@x.com'")).toEqual({ role: "user", active: false, approval: "PENDING", phone: "0300 1234567" });
    await as("boss"); good(await A.reviewSignUp(await uid("z"), null)); expect(await one("select 1 from users where email='z@x.com'")).toBeUndefined(); good(await A.signUp(f)); good(await A.reviewSignUp(await uid("z"), null));
    await query("truncate rate_limits"); for (let i = 0; i < 5; i++) await A.signUp(f); expect(await A.signUp(f)).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
  });
});
describe("private workspaces", () => {
  beforeAll(async () => { await query("truncate suppliers,wanted_brands,audit_logs cascade"); await seed("team", null); await seed("amir", await uid("amir")); await seed("bella", await uid("bella")); });
  const everyone = ["team", "amir", "bella"], login = (w: string) => (w === "team" ? "mona" : w), space = async (w: string) => (w === "team" ? null : await uid(w));
  const only = (out: unknown, me: string, what: string) => { const s = typeof out === "string" ? out : JSON.stringify(out); expect(s, what).toContain(`SECRET-${me}`); for (const o of everyone) if (o !== me) expect(s, `${what} for ${me}`).not.toContain(`SECRET-${o}`); };
  it("shows each person only their own records everywhere", async () => {
    for (const me of everyone) {
      const ws = await space(me), user = { id: await uid(login(me)), role: me === "team" ? "manager" : "user" } as any;
      const s = await listSuppliers(ws, {}); only(s, me, "suppliers"); expect(s.total).toBe(1); const w = await listWanted(ws, {}); only(w, me, "wishlist"); expect(w.rows[0].confirmed).toBe(1);
      const m = await listMatches(ws, {}); only(m, me, "matches"); expect(m.total).toBe(1); const d = await dashboard(ws); only(d, me, "dashboard"); expect(d.k).toMatchObject({ screened: 1, wishlist: 1, matches: 1, high: 1, discovered: 1, validations: 1 }); expect(d.activity.at(-1)!.screenings).toBe(1); expect(d.trend.at(-1)!.value).toBe(1);
      only(await distinct(ws, "country"), me, "countries"); only(await distinct(ws, "category"), me, "categories");
      for (const o of everyone) { const x = await supplierDetail(ws, id[o].supplier); if (o === me) only(x, me, "record"); else expect(x).toBeNull(); }
      for (const [t, a] of [["search_suppliers", {}], ["search_wishlist", {}], ["brand_matches", {}], ["risk_overview", {}], ["database_summary", {}], ["explain_brand_score", { brand: "Bosch" }], ["supplier_report", { supplier: "SECRET" }]] as const) only(await TOOLS[t].run(a, ws), me, t);
      for (const o of everyone) if (o !== me) { expect(JSON.stringify(await plan(`Report on SECRET-${o} Trading`, ws)), "plan").not.toContain(`SECRET-${o}`); expect((await answer(user, `Report on SECRET-${o} Trading`)).content).not.toContain(`SECRET-${o}`); }
      await as(login(me)); const get = async (t: string, q: string) => exportGet(new Request(`http://x/a?${q}`), { params: Promise.resolve({ type: t }) });
      for (const t of ["suppliers", "wishlist", "matches", "research"]) only(await (await get(t, "format=csv")).text(), me, `export ${t}`);
      for (const o of everyone) { const mine = o === me; for (const t of ["supplier", "validation"]) for (const f of ["csv", "pdf"]) expect((await get(t, `format=${f}&id=${id[o].supplier}`)).status, `${me} ${t} ${f} of ${o}`).toBe(mine ? 200 : 404); expect((await (await get("research", `format=csv&id=${id[o].supplier}`)).text()).includes(`SECRET-${o}`)).toBe(mine); expect((await jobGet(new Request("http://x"), { params: Promise.resolve({ id: id[o].job }) })).status).toBe(mine ? 200 : 404); }
    }
  });
  it("refuses every change to someone else's records", async () => {
    const snapshot = async () => JSON.stringify(await Promise.all(["suppliers", "wanted_brands", "brand_matches", "supplier_brands", "supplier_screenings", "brand_evaluations", "validation_checks", "supplier_notes", "research_jobs"].map((t) => query(`select * from ${t} order by id`))));
    const before = await snapshot(), sc = { portfolio: 1, geographic: 1, technical: 1, amazon: 1, risk: 1 };
    for (const me of ["boss", "mona", "amir", "bella"]) for (const o of everyone) {
      if (o === me || (o === "team" && ["boss", "mona"].includes(me))) continue;
      await as(me); const x = id[o], again = new FormData(); again.set("supplier_id", x.supplier); again.set("brands", "Bosch");
      const tries: Record<string, () => Promise<A.Result<any>>> = { scan: () => A.startScreening(again), validate: () => A.startValidation(x.supplier, ""), cancel: () => A.cancelJob(x.job), resume: () => A.resumeJob(x.job), edit: () => A.updateSupplier(x.supplier, { name: "H", supplier_type: "Other" }), remove: () => A.deleteSupplier(x.supplier), decide: () => A.decideSupplier(x.supplier, "APPROVED", "why"), assign: () => A.assignSupplier(x.supplier, ""), note: () => A.addNote(x.supplier, "comment", "hi", []), verdict: () => A.overrideScreening(x.screening, "GO", "why"), brand: () => A.overrideBrand(x.evaluation, sc, "GO", "why"), check: () => A.overrideCheck(x.check, "VERIFIED", "why", ""), editBrand: () => A.updateWanted(x.wanted, { name: "H" }), match: () => A.reviewMatch(x.match, "REJECTED"), addBrands: () => A.addSupplierBrands(x.supplier, "Makita") };
      for (const [n, f] of Object.entries(tries)) expect(await f(), `${me} ${n} ${o}`).toMatchObject({ ok: false, error: expect.stringMatching(/not found|does not allow/) });
      good(await A.deleteWanted([x.wanted])); // reports success but removes nothing
    }
    expect(await snapshot()).toBe(before);
  });
  it("lets an outside user work fully in their own workspace", async () => {
    await as("amir"); const me = await uid("amir"), f = new FormData(); f.set("name", "Harbor"); f.set("website", "harbor.com"); f.set("supplier_type", "Other"); const { job } = good(await A.startScreening(f));
    const h = (await one("select s.id,s.workspace from suppliers s join research_jobs j on j.supplier_id=s.id where j.id=$1", [job]))!; expect(h.workspace).toBe(me); good(await A.cancelJob(job));
    // Another workspace may hold the same company, and is not told about this one.
    await as("mona"); const t = good(await A.startScreening(f)); expect((await one("select s.workspace from suppliers s join research_jobs j on j.supplier_id=s.id where j.id=$1", [t.job]))!.workspace).toBeNull(); good(await A.cancelJob(t.job));
    await as("amir"); expect(await A.startScreening(f)).toMatchObject({ ok: false, duplicate: { id: h.id } });
    expect(good(await A.pasteWanted("Bosch\nMakita", "", "High"))).toMatchObject({ added: 1, skipped: 1, matches: 0 }); expect((await listWanted(null, { q: "Makita" })).total).toBe(0);
    good(await A.addNote(h.id, "comment", "mine", [await uid("mona")])); expect((await one("select mentions from supplier_notes where supplier_id=$1", [h.id]))!.mentions).toEqual([]);
    good(await A.decideSupplier(h.id, "APPROVED", "fine")); good(await A.deleteSupplier(h.id));
    expect((await query("select 1 from audit_logs where user_name='amir' and workspace is distinct from $1::uuid", [me])).length).toBe(0); expect((await userList()).map((x) => x.name).sort()).toEqual(["boss", "mona"]);
    for (const p of [A.createUser({ name: "x", email: "q@x.com", role: "admin" }), A.updateSettings({}), A.saveSecret("AI_API_KEY", "x"), A.updateUser(me, "admin", true), A.assignSupplier(id.amir.supplier, "")]) expect(await p).toMatchObject({ ok: false, error: expect.stringContaining("does not allow") }); expect((await backupGet()).status).toBe(403);
  });
  it("limits an outside user's daily scans, but not the team's", async () => {
    for (const [who, blocked] of [["bella", true], ["mona", false]] as const) {
      await as(who); const results = []; for (let i = 0; i < 11; i++) { const f = new FormData(); f.set("name", `S${i}`); f.set("brands", "Bosch"); f.set("supplier_type", "Other"); results.push(await A.startScreening(f)); }
      expect(results.slice(0, 10).every((r) => r.ok)).toBe(true); expect(results[10].ok).toBe(!blocked); if (blocked) expect(results[10]).toMatchObject({ error: expect.stringContaining("10 scans a day") });
    }
    await query("delete from suppliers where name ~ '^S[0-9]+$' or name='Harbor'");
  });
  it("keeps workspaces apart through a backup and restore", async () => {
    const boss = { id: await uid("boss"), name: "boss", role: "admin" as const }, text = JSON.stringify(await createBackup()); await restoreBackup(parseBackup(text), boss);
    for (const me of everyone) only(await listSuppliers(await space(me), {}), me, "restored"); only(await listWanted(await uid("amir"), {}), "amir", "restored wishlist");
    const lost = parseBackup(text) as any; lost.data.users = lost.data.users.filter((u: any) => u.name !== "amir"); await expect(restoreBackup(lost, boss)).rejects.toThrow(/without an owner/); expect((await listSuppliers(null, {})).total).toBe(1);
  });
  it("fails instead of guessing when a query forgets the workspace", async () => {
    for (const f of [() => listSuppliers(undefined as any, {}), () => dashboard(undefined as any), () => supplierDetail(undefined as any, id.team.supplier), () => tables(undefined as any, "research", {}), () => toPdf(undefined as any, "supplier", { id: id.team.supplier }), () => TOOLS.risk_overview.run({}, undefined as any)]) await expect((async () => f())()).rejects.toThrow(/workspace is required/);
  });
});
describe("who added a supplier", () => {
  it("lists and downloads only that person's suppliers", async () => {
    await query("truncate suppliers cascade"); await query("delete from users where email in ('h@x.com','r@x.com','o@x.com')"); const who: Record<string, string> = {};
    for (const [n, e, r] of [["Hana", "h", "researcher"], ["Rafi", "r", "manager"], ["Omar", "o", "user"]]) who[n] = (await one("insert into users(name,email,password_hash,role) values($1,$2,'h',$3) returning id", [n, `${e}@x.com`, r]))!.id;
    const add = (name: string, by: string, ws: string | null = null) => query("insert into suppliers(name,created_by,workspace) values($1,$2,$3)", [name, who[by], ws]);
    for (let i = 0; i < 30; i++) await add(`Hana Supplier ${i}`, "Hana"); await add("Rafi Supplier", "Rafi"); await add("Omar Supplier", "Omar", who.Omar);
    expect((await listSuppliers(null, { added: who.Hana })).total).toBe(30); expect((await listSuppliers(null, { added: who.Omar })).total).toBe(0); expect((await listSuppliers(null, {})).total).toBe(31);
    await query("update users set active=false where id=$1", [who.Rafi]); expect((await adderList()).map((x) => [x.name, x.n])).toEqual([["Hana", 30], ["Rafi", 1]]);
    await as("boss"); const get = (q: string) => exportGet(new Request(`http://x/a?format=csv${q}`), { params: Promise.resolve({ type: "suppliers" }) });
    const r = await get(`&added=${who.Hana}`), rows = (await r.text()).trim().split("\r\n"); expect(rows.length).toBe(31); expect(rows[0]).toContain("Added by,Date added"); expect(rows.slice(1).every((x) => x.startsWith("Hana Supplier") && x.includes(",Hana,"))).toBe(true); expect(r.headers.get("content-disposition")).toContain("suppliers-Hana-");
    expect((await (await get("")).text()).trim().split("\r\n").length).toBe(32);
  });
});
