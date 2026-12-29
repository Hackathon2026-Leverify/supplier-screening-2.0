import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
import writeXlsx from "write-excel-file/node";
import * as A from "@/app/actions";
import { GET } from "@/app/api/bulk/[id]/route";
import { QuotaUsed, RetryLater } from "@/lib/ai";
import { bulkDetail, bulkNews } from "@/lib/bulk";
import { getDb, J, one, query } from "@/lib/db";
import { readTable, supplierRows } from "@/lib/files";
import { claim, nextDue, runJob, task, type Handler } from "@/lib/jobs";
const PW = "a-long-password-1", good = (r: A.Result<any>) => { if (!r.ok) throw new Error(r.error); return r.data; };
const as = async (e: string) => { jar.clear(); await query("truncate rate_limits"); good(await A.login({ email: `${e}@x.com`, password: PW })); };
const upload = (text: string, name = "list.csv") => { const f = new FormData(); f.set("file", new File([text], name)); return f; };
const LIST = "Supplier Name,Website\nAlpha,https://www.alpha.com/\nBeta,beta.com\nGamma,gamma.com";
beforeAll(async () => { await getDb(); good(await A.setupAdmin({ name: "boss", email: "boss@x.com", password: PW })); const h = (await one("select password_hash h from users"))!.h; for (const r of ["manager", "researcher", "viewer", "user"]) await query("insert into users(name,email,password_hash,role) values($1,$2,$3,$1)", [r, `${r}@x.com`, h]); });
beforeEach(async () => { await query("truncate suppliers,bulk_uploads,audit_logs cascade"); await as("boss"); });
describe("reading the list", () => {
  it("finds the name and website in different layouts", () => {
    const want = [{ name: "Alpha", website: "alpha.com" }];
    for (const h of [["Supplier Name", "Website"], ["Name", "Website Link"], ["Company", "URL"], ["supplier name", "Supplier Website"], ["Vendor", "web site"]]) expect(supplierRows([h, ["Alpha", "alpha.com"]]), h.join()).toEqual(want);
    expect(supplierRows([["No", "Website", "Phone", "Company Name"], ["1", "alpha.com", "55", "Alpha"]])).toEqual(want); expect(supplierRows([["Alpha", "alpha.com"]])).toEqual(want); expect(supplierRows([["1", "alpha.com", "Alpha"]])).toEqual(want);
    expect(supplierRows([["Supplier Name", "Website"], ["", ""], ["Alpha", ""]])).toEqual([{ name: "Alpha", website: "" }]); expect(() => supplierRows([["Alpha", "Newark"]])).toThrow(/website column/);
  });
  it("reads Excel files", async () => {
    const c = (value: string) => ({ value, type: String }), x = await (writeXlsx as any)([[c("Supplier Name"), c("Website")], [c("Alpha"), c("alpha.com")]]).toBuffer();
    expect(supplierRows(await readTable(new File([new Uint8Array(x)], "l.xlsx")))).toEqual([{ name: "Alpha", website: "alpha.com" }]);
  });
  it("says which rows are skipped and saves nothing before the start", async () => {
    await query("insert into suppliers(name,domain) values('Old Beta','beta.com')"); const f = `${LIST}\nAgain,http://alpha.com/x\nNoSite,\nBad,Click here\nLocal,http://127.0.0.1\n,delta.com`;
    const r = good(await A.checkBulk(upload(f))); expect(r.ready).toEqual(["Alpha", "Gamma", "delta.com"]); expect(r.skipped.map((s: any) => s.name)).toEqual(["Again", "NoSite", "Bad", "Local", "Beta"]); expect(r.skipped.at(-1).reason).toContain("Old Beta");
    expect((await one("select count(*)::int n from suppliers"))!.n).toBe(1); expect((await one("select count(*)::int n from research_jobs"))!.n).toBe(0);
    expect(await A.checkBulk(upload("Supplier Name,Website"))).toMatchObject({ ok: false }); expect(await A.checkBulk(upload("Website\n" + Array.from({ length: 301 }, (_, i) => `s${i}.com`).join("\n")))).toMatchObject({ ok: false, error: expect.stringContaining("at most 300") });
  });
});
it("is only for admins and managers", async () => {
  const b = good(await A.startBulk(upload(LIST))).id, get = () => GET(new Request("http://x"), { params: Promise.resolve({ id: b }) });
  for (const r of ["researcher", "viewer", "user"]) { await as(r); for (const p of [A.checkBulk(upload("Website\nz.com")), A.startBulk(upload("Website\nz.com")), A.cancelBulk(b), A.resumeBulk(b), A.seenBulk(b)]) expect(await p, r).toMatchObject({ ok: false }); expect((await get()).status).toBe(403); }
  jar.clear(); expect((await get()).status).toBe(401); expect((await one("select count(*)::int n from suppliers"))!.n).toBe(3);
  await as("manager"); expect((await get()).status).toBe(200); expect(good(await A.checkBulk(upload("Website\nz.com"))).ready).toEqual(["z.com"]); const m = good(await A.startBulk(upload("Website\nz.com"))).id, me = (await one("select id from users where role='manager'"))!.id;
  expect((await one("select created_by from suppliers where domain='z.com'"))!.created_by).toBe(me); expect((await bulkNews(me)).map((x) => x.id)).toEqual([m]); good(await A.cancelBulk(m)); good(await A.resumeBulk(m));
});
describe("one by one", () => {
  const simple = () => query("update research_jobs set tasks=$1::jsonb", [J([task("x", "S", "Step", undefined, true)])]), order: string[] = [];
  const name = async (j: any) => (await one("select name from suppliers where id=$1", [j.supplier_id]))!.name; const ok: Record<string, Handler> = { x: async (c) => { order.push(await name(c.job)); } };
  it("runs in file order, lets single scans go first, and reports the end once", async () => {
    const b = good(await A.startBulk(upload(LIST))).id; await simple(); order.length = 0; const boss = (await one("select id from users where role='admin'"))!.id;
    expect((await one("select website,domain,created_by from suppliers where name='Alpha'"))).toEqual({ website: "https://www.alpha.com", domain: "alpha.com", created_by: boss });
    const first = (await claim())!; expect(await name(first)).toBe("Alpha"); expect(await claim()).toBeNull(); expect(await nextDue()).toBeNull();
    const one1 = (await one("insert into suppliers(name) values('Single') returning id"))!.id; await query("insert into research_jobs(kind,supplier_id,tasks) values('screening',$1,$2::jsonb)", [one1, J([task("x", "S", "Step")])]);
    await runJob(first, ok, Infinity); for (let j; (j = await claim()); ) await runJob(j, ok, Infinity); expect(order).toEqual(["Alpha", "Single", "Beta", "Gamma"]);
    expect((await bulkNews(boss))[0]).toMatchObject({ total: 3, completed: 3, open: 0 }); const r = await (await GET(new Request("http://x"), { params: Promise.resolve({ id: b }) })).json(); expect(r).toMatchObject({ completed: 3, current: null }); expect(r.rows.map((x: any) => x.name)).toEqual(["Alpha", "Beta", "Gamma"]); expect(await bulkNews(boss)).toEqual([]);
  });
  it("waits for the AI allowance instead of going on without it", async () => {
    const b = good(await A.startBulk(upload(LIST))).id; await simple(); let left = 40; const h: Record<string, Handler> = { x: async () => { if (left-- > 0) throw left % 2 ? new QuotaUsed(9000) : new RetryLater(900, "w"); } };
    await runJob((await claim())!, h, Infinity); expect(await claim()).toBeNull(); const due = (await nextDue())!; expect(due).toBeGreaterThan(800); expect(due).toBeLessThanOrEqual(3600); expect((await bulkDetail(b))!.current).toMatchObject({ name: "Alpha", wait: expect.any(Number) });
    for (let i = 0; i < 60 && (await bulkDetail(b))!.open; i++) { await query("update research_jobs set run_after=now()"); await runJob((await claim())!, h, Infinity); } const d = (await bulkDetail(b))!; expect(d.completed).toBe(3); expect((await query("select 1 from research_jobs where limitations<>'[]'::jsonb")).length).toBe(0);
  });
  it("moves on after a failure, and can be stopped and continued", async () => {
    const b = good(await A.startBulk(upload(LIST))).id; await simple(); let broken = true; order.length = 0; const h: Record<string, Handler> = { x: async (c) => { const n = await name(c.job); if (broken && n === "Alpha") throw new Error("boom"); order.push(n); } };
    for (let i = 0; i < 3; i++) { await query("update research_jobs set run_after=now()"); await runJob((await claim())!, h, Infinity); } await runJob((await claim())!, h, Infinity); expect(order).toEqual(["Beta"]);
    good(await A.cancelBulk(b)); expect(await claim()).toBeNull(); expect(await bulkDetail(b)).toMatchObject({ completed: 1, failed: 1, cancelled: 1, open: 0 }); expect(await A.cancelBulk(b)).toMatchObject({ ok: false });
    broken = false; good(await A.resumeBulk(b)); for (let j; (j = await claim()); ) await runJob(j, h, Infinity); expect(order).toEqual(["Beta", "Alpha", "Gamma"]); expect(await bulkDetail(b)).toMatchObject({ completed: 3, open: 0 }); expect(await A.resumeBulk(b)).toMatchObject({ ok: false });
  });
});
it("gives up a step that is cut off again and again, so the list moves on", async () => {
  const b = good(await A.startBulk(upload(LIST))).id; await query("update research_jobs set tasks=$1::jsonb", [J([task("x", "S", "Heavy step", undefined, true)])]); const ran: string[] = [];
  const cut = () => query("update research_jobs set lease_until=now()-interval '1 second',tasks=jsonb_set(tasks,'{0,status}','\"running\"') where status='RUNNING'");
  for (let i = 0; i < 4; i++) { const j = (await claim())!; expect((await one("select name from suppliers where id=$1", [j.supplier_id]))!.name).toBe("Alpha"); let stop!: () => void; const started = new Promise<void>((r) => { stop = r; });
    // A handler that never returns stands for a server that is stopped in the middle of the step.
    void runJob(j, { x: () => { stop(); return new Promise(() => {}); } }, Infinity); await started; await cut(); }
  await runJob((await claim())!, { x: async () => { ran.push("Alpha"); } }, Infinity); expect(ran).toEqual([]); expect((await bulkDetail(b))!.rows[0]).toMatchObject({ status: "FAILED", error: expect.stringContaining("cut off") });
  for (let j; (j = await claim()); ) await runJob(j, { x: async () => { ran.push("ok"); } }, Infinity); expect(ran).toEqual(["ok", "ok"]);
  good(await A.resumeBulk(b)); await runJob((await claim())!, { x: async () => { ran.push("again"); } }, Infinity); expect(ran.at(-1)).toBe("again"); expect(await bulkDetail(b)).toMatchObject({ completed: 3, open: 0 });
});
