import { expect, it, vi } from "vitest";
import { getDb, J, one, query } from "@/lib/db"; import { step } from "@/lib/jobs"; import { GET } from "@/app/api/cron/worker/route";
// @ts-expect-error plain JavaScript function
import driver from "../netlify/functions/research-driver.mjs";
vi.mock("next/server", () => ({ after: () => {} }));
const start = (key = "s", ms = 20000) => driver(new Request("https://a.example/", { method: "POST", headers: { authorization: "Bearer " + key } }), {}, ms);
const status = async () => (await one<any>("select status from research_jobs order by created_at desc limit 1"))!.status;
it("drives a paused scan to the end with one driver at a time", async () => {
  await getDb(); process.env.URL = "https://a.example"; process.env.CRON_SECRET = "s"; let calls = 0;
  vi.stubGlobal("fetch", async (u: any, o: any) => { calls++; return GET(new Request(u, o)); });
  expect((await start("wrong")).status).toBe(401); expect(calls).toBe(0);
  await start(); expect(calls).toBe(1); expect(await one("select 1 from application_settings where key='worker_lock'")).toBeUndefined();
  const s = (await one<any>("insert into suppliers(name) values('A') returning id"))!.id;
  const add = (secs: number) => query("insert into research_jobs(kind,supplier_id,tasks,run_after) values('screening',$1,$2::jsonb,now()+make_interval(secs=>$3))", [s, J([]), secs]);
  await add(3); calls = 0; await start(); expect(await status()).toBe("COMPLETED"); expect(calls).toBeLessThanOrEqual(4);
  await add(60); expect(await step("driver-one")).toBe(20); expect(await step("driver-two")).toBeNull(); expect(await step("driver-one")).toBe(20);
  await query("update application_settings set updated_at=now()-interval '5 minutes' where key='worker_lock'"); expect(await step("driver-two")).toBe(20);
  await query("update research_jobs set lease_until=now()+interval '1 minute' where status='QUEUED'"); expect(await step("driver-two")).toBeGreaterThan(5);
  await query("update research_jobs set lease_until=null,run_after=now()+interval '1 hour' where status='QUEUED'"); expect(await step("driver-two")).toBeNull();
});
it("gives up after repeated failures instead of looping", async () => { let n = 0; vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => {}); vi.stubGlobal("fetch", async () => { n++; return new Response("", { status: 500 }); }); const p = start("s", 600000); await vi.runAllTimersAsync(); await p; expect(n).toBe(5); vi.useRealTimers(); });
