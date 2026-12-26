import { expect, it, vi } from "vitest";
import { getDb, J, one, query } from "@/lib/db"; import { nextDue, runAndHandOver, task } from "@/lib/jobs";
it("worker waits for a short pause, finishes, and hands over only when work remains", async () => {
  await getDb(); const calls: string[] = []; vi.stubGlobal("fetch", async (u: any) => { calls.push(String(u)); return new Response("{}"); });
  process.env.URL = "https://app.example.com"; process.env.CRON_SECRET = "s";
  const s = (await one<any>("insert into suppliers(name) values('A') returning id"))!.id;
  const add = (secs: number) => query("insert into research_jobs(kind,supplier_id,tasks,run_after) values('screening',$1,$2::jsonb,now()+make_interval(secs=>$3))", [s, J([]), secs]);
  await add(2); await runAndHandOver(); expect((await one<any>("select status from research_jobs"))!.status).toBe("COMPLETED"); expect(calls).toEqual([]);
  await add(60); await runAndHandOver(); expect(calls).toEqual(["https://app.example.com/api/cron/worker"]); expect(await nextDue()).toBeGreaterThan(50);
  await query("update research_jobs set lease_until=now()+interval '1 minute' where status='QUEUED'"); await runAndHandOver(); expect(calls.length).toBe(1);
});
