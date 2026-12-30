import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("react", async (o) => ({ ...(await o<any>()), cache: (f: any) => f }));
import * as A from "@/app/actions";
import { getDb, J, one, query } from "@/lib/db";
import { createBackup, parseBackup, restoreBackup } from "@/lib/backup";
import { CHECKS } from "@/lib/checks";
import { tables, toCsv, toPdf, toXlsx } from "@/lib/export";
import { answer, plan, route, TOOLS } from "@/lib/assistant";
import { readCatalogue, readTable, wantedRows, zipSize } from "@/lib/files";
import { dashboard, listMatches, listSuppliers, listWanted, supplierDetail } from "@/lib/queries";
import { GET as cron } from "@/app/api/cron/worker/route";
import { GET as exportGet } from "@/app/api/export/[type]/route";
import { POST as backupPost, GET as backupGet } from "@/app/api/backup/route";

const PW = "a-long-password-1", users: Record<string, { email: string; pw: string }> = {};
const as = async (role: string) => { jar.clear(); const r = await A.login({ email: users[role].email, password: users[role].pw }); if (!r.ok) throw new Error(r.error); };
const good = (r: A.Result<any>) => { if (!r.ok) throw new Error(r.error); return r.data; };
let sid: string;
beforeAll(async () => {
  await getDb(); delete process.env.AI_API_KEY; delete process.env.GROQ_API_KEY;
  good(await A.setupAdmin({ name: "Ada", email: "ada@x.com", password: PW })); users.admin = { email: "ada@x.com", pw: PW };
  expect((await A.setupAdmin({ name: "Eve", email: "eve@x.com", password: PW })).ok).toBe(false);
  for (const role of ["manager", "researcher", "viewer"] as const) {
    await as("admin"); const { password } = good(await A.createUser({ name: role, email: `${role}@x.com`, role }));
    jar.clear(); good(await A.login({ email: `${role}@x.com`, password }));
    expect(await A.addNote(crypto.randomUUID(), "comment", "x", [])).toMatchObject({ ok: false, error: expect.stringContaining("temporary password") });
    good(await A.changePassword({ current: password, next: PW })); users[role] = { email: `${role}@x.com`, pw: PW };
  }
});
beforeEach(async () => {
  await query("truncate suppliers,wanted_brands,rate_limits,audit_logs cascade");
  const u = (await one("select id from users where role='admin'"))!.id;
  sid = (await one("insert into suppliers(name,website,domain,country,created_by) values('Harbor – 海 Trade','https://harbor.com','harbor.com','United States',$1) returning id", [u]))!.id;
  const b = (await one("insert into supplier_brands(supplier_id,name,normalized,category,origin) values($1,'Bosch','bosch','Tools','website') returning id", [sid]))!.id;
  const sc = (await one("insert into supplier_screenings(supplier_id,overall_score,credibility_score,verdict,original_verdict,credibility,report,limitations) values($1,61.5,6.2,'CONDITIONAL','CONDITIONAL','[]',$2::jsonb,'[\"No search\"]') returning id", [sid, J({ explanation: "ok", positives: ["a"], negatives: ["Contact: only a free email"], unverified: ["c"], nextSteps: ["d"] })]))!.id;
  const parts = (n: string) => ({ score: 1, max: 10, parts: [{ label: n, points: 1, max: 10, status: "unverified", reason: "why" }] });
  await query("insert into brand_evaluations(screening_id,supplier_brand_id,score,portfolio,geographic,technical,amazon,risk,verdict,details) values($1,$2,55,20,10,10,10,5,'CONDITIONAL',$3::jsonb)", [sc, b, J({ explanation: "x", unverified: ["u"], negatives: [], nextSteps: [], dimensions: { portfolio: parts("Wishlist match"), geographic: parts("g"), technical: parts("t"), amazon: parts("a"), risk: parts("r") } })]);
  const v = (await one("insert into supplier_validations(supplier_id,verdict,summary) values($1,'PROCEED WITH CAUTION','{\"reason\":\"r\",\"counts\":{}}') returning id", [sid]))!.id;
  for (const c of CHECKS) await query("insert into validation_checks(validation_id,number,status,original_status,evidence,explanation,confidence,recommended_action) values($1,$2,'VERIFIED','VERIFIED',$3::jsonb,'e','High','a')", [v, c.n, J([{ quote: "q", url: "https://a.com/x?y=1&z=%20", independent: true }])]);
  await query("insert into research_sources(supplier_id,url,title,source_type,content) values($1,'https://harbor.com','=HYPERLINK(1)','supplier_site','text')", [sid]);
});
describe("accounts and roles", () => {
  it("blocks each role from what it may not do", async () => {
    const denied = async (p: Promise<A.Result<any>>) => expect(await p).toMatchObject({ ok: false, error: expect.stringMatching(/role does not allow|session has ended/) });
    const form = () => { const f = new FormData(); f.set("name", "N"); f.set("brands", "Bosch"); f.set("supplier_type", "Other"); return f; };
    const mgr = () => [A.decideSupplier(sid, "APPROVED", "fine"), A.overrideCheck(sid, "FAILED", "why", ""), A.overrideScreening(sid, "GO", "why"), A.overrideBrand(sid, {}, "GO", "why"), A.assignSupplier(sid, ""), A.updateSupplier(sid, {})];
    const adm = () => [A.deleteSupplier(sid), A.createUser({ name: "x", email: "q@x.com", role: "admin" }), A.saveSecret("AI_API_KEY", "x"), A.updateSettings({}), A.resetPassword(sid), A.updateUser(sid, "admin", true), A.testIntegration("ai")];
    jar.clear(); for (const p of [...mgr(), ...adm(), A.startScreening(form()), A.pasteWanted("a", "", "")]) await denied(p);
    await as("viewer"); for (const p of [...mgr(), ...adm(), A.startScreening(form()), A.startValidation(sid, ""), A.addWanted({ name: "a" }), A.addNote(sid, "comment", "x", [])]) await denied(p);
    await as("researcher"); for (const p of [...mgr(), ...adm()]) await denied(p);
    await as("manager"); for (const p of adm()) await denied(p);
    expect((await backupGet()).status).toBe(403); jar.clear(); expect((await exportGet(new Request("http://x/api?format=csv"), { params: Promise.resolve({ type: "suppliers" }) })).status).toBe(401);
    expect((await cron(new Request("http://x"))).status).toBe(401);
  });
  it("limits password guessing and protects the last admin", async () => {
    for (let i = 0; i < 10; i++) expect((await A.login({ email: "viewer@x.com", password: "no" })).ok).toBe(false);
    expect(await A.login({ email: "viewer@x.com", password: PW })).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
    await query("truncate rate_limits"); await as("admin");
    const me = (await one("select id from users where role='admin'"))!.id; expect(await A.updateUser(me, "viewer", true)).toMatchObject({ ok: false, error: expect.stringContaining("at least one") });
    const v = (await one("select id from users where role='viewer'"))!.id; good(await A.updateUser(v, "viewer", false)); expect((await A.login({ email: "viewer@x.com", password: PW })).ok).toBe(false); good(await A.updateUser(v, "viewer", true));
  });
});
describe("research records", () => {
  it("detects duplicates and joins a running scan", async () => {
    await as("researcher"); const f = new FormData(); f.set("name", "Harbor"); f.set("website", "www.harbor.com/"); f.set("supplier_type", "Distributor");
    expect(await A.startScreening(f)).toMatchObject({ ok: false, duplicate: { id: sid } });
    f.set("force", sid); const a = good(await A.startScreening(f)), b = good(await A.startScreening(f)); expect(a.job).toBe(b.job);
    expect(await A.startValidation(sid, "")).toMatchObject({ ok: false }); good(await A.cancelJob(a.job)); good(await A.resumeJob(a.job)); good(await A.cancelJob(a.job));
    f.set("website", "http://169.254.169.254"); f.delete("force"); expect(await A.startScreening(f)).toMatchObject({ ok: false, error: expect.stringContaining("not valid") });
  });
  it("recalculates the verdict after every manual change and logs it", async () => {
    await as("manager"); const c = async (n: number) => (await one("select id from validation_checks where number=$1", [n]))!.id;
    expect(good(await A.overrideCheck(await c(7), "FAILED", "Court record", "https://court.gov/x")).verdict).toBe("NO-GO");
    expect(good(await A.overrideCheck(await c(7), "WARNING", "Unclear", "")).verdict).toBe("PROCEED WITH CAUTION"); expect(good(await A.overrideCheck(await c(7), "VERIFIED", "Resolved", "")).verdict).toBe("GO");
    const l = (await query("select * from audit_logs where action='validation.check_overridden' order by created_at"))[0]; expect(l).toMatchObject({ user_name: "manager", previous_value: { status: "VERIFIED" }, new_value: { status: "FAILED", verdict: "NO-GO" } }); expect(l.created_at).toBeTruthy();
    expect(await A.overrideCheck(await c(7), "FAILED", "why", "javascript:alert(1)")).toMatchObject({ ok: false });
    good(await A.overrideBrand((await one("select id from brand_evaluations"))!.id, { portfolio: 30, geographic: 20, technical: 20, amazon: 10, risk: 5 }, "GO", "Letter seen")); expect((await one("select score,verdict from brand_evaluations"))).toEqual({ score: 85, verdict: "GO" });
    good(await A.decideSupplier(sid, "APPROVED", "Checked")); expect((await dashboard(null)).k).toMatchObject({ approved: 1, review: 0, screened: 1, validations: 1, discovered: 1 });
  });
  it("imports a wishlist, matches it to stored research and reviews matches", async () => {
    await as("researcher"); const f = new FormData(); f.set("file", new File(["\uFEFFBrand,Category,Priority,Aliases\nBOSCH,Tools,high,\nBosh,Tools,low,\nMakita,Tools,,\nMakita,Tools,,\n"], "w.csv"));
    expect(good(await A.importWanted(f))).toMatchObject({ added: 3, matches: 2 }); expect((await one("select count(*)::int n from research_jobs"))!.n).toBe(0);
    expect(good(await A.pasteWanted("Bosch\nDewalt, Stanley", "Tools", "High"))).toMatchObject({ added: 2, skipped: 1 });
    const m = await listMatches(null, {}); expect(m.rows[0]).toMatchObject({ brand: "BOSCH", supplier: "Harbor – 海 Trade", brand_score: 55, credibility_score: 6.2, status: "CONFIRMED" });
    const weak = m.rows.find((x) => x.brand === "Bosh")!; expect(weak.status).toBe("NEEDS_REVIEW"); good(await A.reviewMatch(weak.id, "REJECTED"));
    const { matchSupplier } = await import("@/lib/match-store"); await matchSupplier(sid); expect((await one("select status from brand_matches where id=$1", [weak.id]))!.status).toBe("REJECTED");
    expect((await listWanted(null, { matched: "no" })).total).toBe(4); expect((await listSuppliers(null, { q: "100%_' or 1=1--" })).total).toBe(0); expect((await listSuppliers(null, { sort: "x; drop table users", page: "-4" })).total).toBe(1); expect(await supplierDetail(null, "nope")).toBeNull();
  });
  it("records notes and mentions", async () => { await as("researcher"); const m = (await one("select id from users where role='manager'"))!.id; good(await A.addNote(sid, "review", "Look", [m])); expect((await one("select mentions from supplier_notes"))!.mentions).toEqual([m]); });
});
describe("files", () => {
  it("reads catalogues", async () => {
    expect((await readCatalogue(new File(["Price list 2026,,\nSKU,Brand,Cost\n1,Bosch,2\n2,Bosch,3\n3,Makita,4"], "c.csv"))).brands).toEqual([{ name: "Bosch", count: 2 }, { name: "Makita", count: 1 }]);
    expect((await readCatalogue(new File(["Bosch\nMakita"], "c.txt"))).brands.length).toBe(2); await expect(readTable(new File(["x"], "a.xls"))).rejects.toThrow(/xlsx/); await expect(readTable(new File(["x"], "a.xlsx"))).rejects.toThrow(/valid/);
  });
  it("lists the matched brand names for each supplier, high priority first", async () => {
    const s = (await one("insert into suppliers(name) values('Match Export Ltd') returning id"))!.id; await query("insert into suppliers(name) values('No Match Ltd')");
    const add = async (name: string, priority: string, status: string, found = name) => { const w = (await one("insert into wanted_brands(name,normalized,priority) values($1,$2,$3) on conflict do nothing returning id", [name, name.toLowerCase(), priority])) ?? (await one("select id from wanted_brands where name=$1", [name])), b = await one("insert into supplier_brands(supplier_id,name,normalized,origin) values($1,$2,$3,'manual') returning id", [s, found, found.toLowerCase()]); await query("insert into brand_matches(wanted_brand_id,supplier_brand_id,match_type,confidence,status) values($1,$2,'EXACT',100,$3)", [w!.id, b!.id, status]); };
    await add("Zexport Low", "Low", "CONFIRMED"); await add("Zexport High", "High", "CONFIRMED"); await add("Zexport High", "High", "CONFIRMED", "Zexport High Inc"); await add("Zexport Unsure", "High", "NEEDS_REVIEW"); await add("Zexport No", "High", "REJECTED");
    const t = (await tables(null, "suppliers", {}))![0], at = (n: string) => t.rows.find((r) => r[0] === n)![t.columns.indexOf("Matched brands")]; expect(at("Match Export Ltd")).toBe("Zexport High, Zexport Low"); expect(at("No Match Ltd")).toBe(""); for (const r of t.rows) expect(r.length).toBe(t.columns.length);
    await query("delete from suppliers where name in ('Match Export Ltd','No Match Ltd')"); await query("delete from wanted_brands where name like 'Zexport%'");
  });
  it("exports CSV, Excel and PDF that open again", async () => {
    await as("viewer"); await query("insert into wanted_brands(name,normalized,priority) values('=1+1','x','High')");
    const csv = toCsv((await tables(null, "wishlist", {}))!); expect(csv).toContain("'=1+1");
    const x = await toXlsx((await tables(null, "supplier", { id: sid }))!); expect(zipSize(x)).toBeGreaterThan(100); const back = await readTable(new File([new Uint8Array(x)], "r.xlsx")); expect(back.flat()).toContain("Bosch"); expect(back.flat()).toContain("https://harbor.com");
    expect(wantedRows(await readTable(new File([csv], "w.csv")))[0].priority).toBe("High");
    for (const t of ["supplier", "validation"]) { const p = (await toPdf(null, t, { id: sid }))!.body; expect(p.subarray(0, 5).toString()).toBe("%PDF-"); const { extractText } = await import("unpdf"); const { text } = await extractText(new Uint8Array(p), { mergePages: true }); expect(text).toContain("Harbor"); expect(text).toContain("Sources"); expect(text).toContain("Limitations"); }
    const { supplierFit } = await import("@/lib/usfit"), fit = supplierFit([{ name: "Hager", facts: { category: "Circuit Breakers" } }], null, "Cyprus");
    await query("update supplier_screenings set report=report||$2::jsonb where supplier_id=$1", [sid, JSON.stringify({ usFit: fit })]);
    const fitPdf = await (await import("unpdf")).extractText(new Uint8Array((await toPdf(null, "supplier", { id: sid }))!.body), { mergePages: true }); expect(fitPdf.text).toContain("Circuit Breakers: Not suitable"); expect(toCsv((await tables(null, "supplier", { id: sid }))!)).toContain("Not suitable");
    const r = await exportGet(new Request("http://x/a?format=pdf&id=" + sid), { params: Promise.resolve({ type: "supplier" }) }); expect(r.status).toBe(200); expect(r.headers.get("content-disposition")).toMatch(/\.pdf"$/);
  });
});
describe("backup", () => {
  it("restores exactly, without secrets, and refuses damaged files", async () => {
    await as("admin"); good(await A.saveSecret("TAVILY_API_KEY", "tvly-secret")); const text = JSON.stringify(await createBackup()); expect(text).not.toContain("scrypt$"); expect(text).not.toContain("tvly"); expect(text).not.toContain("TAVILY");
    const user = { id: (await one("select id from users where role='admin'"))!.id, name: "Ada" };
    await query("delete from suppliers"); await restoreBackup(parseBackup(text), user);
    expect((await one("select count(*)::int n from validation_checks"))!.n).toBe(17); expect((await one("select created_by from suppliers"))!.created_by).toBe(user.id); expect((await one("select count(*)::int n from users where password_hash like 'scrypt%'"))!.n).toBe(4);
    expect(() => parseBackup(text.slice(0, -20))).toThrow(/incomplete/); expect(() => parseBackup(text.replace("Harbor", "Harbox"))).toThrow(/checksum/); expect(() => parseBackup("{}")).toThrow();
    const bad = parseBackup(text) as any; bad.data.tables.brand_evaluations[0].score = 999; await expect(restoreBackup(bad, user)).rejects.toThrow(); expect((await one("select count(*)::int n from suppliers"))!.n).toBe(1);
    const send = (h: any, q = "") => backupPost(new Request("http://x/api/backup" + q, { method: "POST", headers: { host: "x", ...h }, body: text }));
    expect((await send({ origin: "http://evil.com" })).status).toBe(403); expect((await send({ origin: "http://x" })).status).toBe(400); expect((await send({ origin: "http://x" }, "?check=1")).status).toBe(200); expect((await send({ origin: "http://x", "x-confirm": "RESTORE" })).status).toBe(200);
  });
});
describe("assistant", () => {
  const Q: [string, string, any][] = [["Which suppliers carry the most brands from our wishlist?", "search_suppliers", { sort: "matches" }], ["Show me all suppliers in the United States.", "search_suppliers", { country: "United States" }], ["Which suppliers carry electronics brands?", "search_suppliers", { brand_or_category: "electronic" }], ["Which suppliers have the highest credibility scores?", "search_suppliers", { sort: "credibility" }], ["Which suppliers have not completed validation?", "search_suppliers", { validation: "none" }], ["Which brands do we want but have not found suppliers for?", "search_wishlist", { matched: "no" }], ["Which suppliers have multiple high-priority brand matches?", "search_suppliers", { sort: "priority" }], ["Why did Bosch receive a low score?", "explain_brand_score", { brand: "Bosch" }], ["Show all suppliers with authorization concerns.", "search_suppliers", { authorization_concerns: "yes" }], ["Which suppliers have the strongest brand portfolios?", "search_suppliers", { sort: "score" }], ["What are the biggest risks identified in our supplier database?", "risk_overview", {}]];
  it("routes every example question without AI, using real records", async () => {
    for (const [q, t, a] of Q) { expect(route(q), q).toEqual([t, a]); await TOOLS[t].run(a, null); }
    const u = (await one("select id,role from users where role='viewer'"))! as any, r = await answer(u, "Show me all suppliers in the United States."); expect(r.content).toContain("Harbor"); expect(r.records[0].href).toBe(`/suppliers/${sid}`);
    const name = (await one("select name from suppliers where id=$1", [sid]))!.name, v = await answer(u, `Summarise the validation result for ${name}.`); expect(v.content).toContain("**Validation:**"); expect(v.content).not.toContain("awaiting validation"); expect(v.content).not.toMatch(/No concern found[^\n]*fraud allegations/); expect(v.records[0].href).toBe(`/suppliers/${sid}`);
    for (const [q] of Q) expect((await plan(q, null))[0][0], q).not.toBe("supplier_report"); expect(await plan(`Why did Bosch score low at ${name}?`, null)).toEqual([["explain_brand_score", { brand: "Bosch", supplier: name }]]);
    expect((await TOOLS.supplier_report.run({ supplier: "Nonexistent" }, null)).data).toHaveProperty("error"); for (const t of Object.values(TOOLS)) await t.run({}, null);
  });
  it("does not accept an AI answer that skipped the database", async () => {
    process.env.AI_API_KEY = "k"; let n = 0; const u = (await one("select id,role from users where role='viewer'"))! as any;
    const reply = (m: any) => new Response(JSON.stringify({ choices: [{ message: m }], usage: {} }));
    vi.stubGlobal("fetch", async () => reply({ content: "Supplier Fakeco is best" })); expect((await answer(u, "best supplier?")).content).not.toContain("Fakeco");
    let sent: any; vi.stubGlobal("fetch", async (_: any, o: any) => { sent = JSON.parse(o.body); return reply({ content: "Harbor has the best score." }); }); expect((await answer(u, "best supplier?")).content).toBe("Harbor has the best score."); expect(sent.messages.at(-1).role).toBe("tool"); expect(sent.messages.at(-1).content).toContain("Harbor");
    vi.stubGlobal("fetch", async () => (n++ ? reply({ content: "Harbor has one brand." }) : reply({ content: null, tool_calls: [{ id: "1", type: "function", function: { name: "search_suppliers", arguments: '{"sort":"score","evil":"x"}' } }] }))); const ok = await answer(u, "best supplier?"); expect(ok.content).toBe("Harbor has one brand."); expect(ok.records.length).toBe(1);
    let tries = 0; vi.stubGlobal("fetch", async () => (++tries < 3 ? new Response("Parsing failed", { status: 400 }) : reply({ content: "Harbor has the best score." }))); expect((await answer(u, "best supplier?")).content).toBe("Harbor has the best score."); expect(tries).toBe(3);
    tries = 0; vi.stubGlobal("fetch", async () => { tries++; return new Response("Parsing failed {}", { status: 400 }); }); const bad = await answer(u, "best supplier?"); expect(tries).toBe(3); expect(bad.content).toContain("Harbor"); expect(bad.content).not.toContain("400");
    vi.stubGlobal("fetch", async () => new Response("no", { status: 401 })); expect((await answer(u, "best supplier?")).content).toMatch(/rejected the API key/); vi.unstubAllGlobals(); delete process.env.AI_API_KEY;
  });
});
describe("API keys", () => {
  it("tests each key by itself and refuses the same Groq key twice", async () => {
    await as("admin"); good(await A.saveSecret("AI_API_KEY", "good-1")); expect(await A.saveSecret("AI_API_KEY_2", "good-1")).toMatchObject({ ok: false, error: expect.stringContaining("same key") }); for (const k of ["AI_API_KEY_3", "AI_API_KEY_4"] as const) expect(await A.saveSecret(k, "good-1")).toMatchObject({ ok: false, error: expect.stringContaining("Groq key 1") }); good(await A.saveSecret("AI_API_KEY_2", "full-2")); good(await A.saveSecret("GEMINI_API_KEY", "good-3"));
    const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] })); let gemini = ok;
    vi.stubGlobal("fetch", async (u: string, o: any) => (u.includes("google") ? gemini() : o.headers.authorization.includes("full") ? new Response("try again in 3h0m1s", { status: 429 }) : ok()));
    expect(good(await A.testIntegration("ai"))).toBe("Groq key 1: working. Groq key 2: key accepted, but its limit is used up for now. Gemini: working");
    gemini = () => new Response('{"message":"Please pass a valid API key"}', { status: 400 }); expect(await A.testIntegration("ai")).toMatchObject({ ok: false, error: expect.stringMatching(/Groq key 1: working.*Gemini: The AI provider rejected the API key/) });
    vi.unstubAllGlobals(); for (const k of ["AI_API_KEY", "AI_API_KEY_2", "GEMINI_API_KEY"] as const) good(await A.saveSecret(k, "")); expect(await A.testIntegration("ai")).toMatchObject({ ok: false, error: "No AI key is saved." }); expect(await A.saveSecret("SERPER_API_KEY" as any, "x")).toMatchObject({ ok: false });
  });
});
