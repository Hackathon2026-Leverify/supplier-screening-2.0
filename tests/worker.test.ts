import { expect, it, vi } from "vitest";
import { getDb, J, one, query } from "@/lib/db"; import { nextDue, runAndHandOver, task } from "@/lib/jobs";
it("worker waits for a short pause, finishes, and hands over only when work remains", async () => {
  await getDb(); const calls: string[] = []; vi.stubGlobal("fetch", async (u: any) => { calls.push(String(u)); return new Response("{}"); });
  process.env.URL = "https://app.example.com"; process.env.CRON_SECRET = "s";
  const s = (await one<any>("insert into suppliers(name) values('A') returning id"))!.id;
  const add = (secs: number) => query("insert into research_jobs(kind,supplier_id,tasks,run_after) values('screening',$1,$2::jsonb,now()+make_interval(secs=>$3))", [s, J([]), secs]);
  await add(1); await runAndHandOver(4000); expect((await one<any>("select status from research_jobs"))!.status).toBe("COMPLETED"); expect(calls).toEqual([]);
  // A pause longer than one run must be slept through, with exactly one hand-over at the end.
  await add(60); const t0 = Date.now(); await runAndHandOver(2500); expect(Date.now() - t0).toBeGreaterThanOrEqual(2400); expect(calls).toEqual(["https://app.example.com/api/cron/worker"]); expect(await nextDue()).toBeGreaterThan(50);
  await query("update research_jobs set lease_until=now()+interval '1 minute' where status='QUEUED'"); await runAndHandOver(2500); expect(calls.length).toBe(1);
  await query("update research_jobs set lease_until=null,run_after=now()+interval '20 minutes' where status='QUEUED'"); await runAndHandOver(2500); expect(calls.length).toBe(1);
});
