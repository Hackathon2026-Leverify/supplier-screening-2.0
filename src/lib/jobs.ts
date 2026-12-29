import crypto from "node:crypto";
import { isServerless, J, one, query } from "./db";
import { QuotaUsed, RetryLater, Unavailable } from "./ai";

export type TaskStatus = "pending" | "running" | "done" | "failed" | "skipped";
export type Task = { id: string; type: string; stage: string; label: string; status: TaskStatus; input?: any; attempts: number; waits: number; crashes?: number; critical?: boolean; error?: string };
export type Job = { id: string; kind: "screening" | "validation"; supplier_id: string; status: string; tasks: Task[]; state: any; limitations: string[]; error: string | null; created_by: string | null; lease_token: string; bulk_id?: string | null };
export type Ctx = { job: Job; state: any; add: (...t: Task[]) => void; limit: (m: string) => void };
export type Handler = (ctx: Ctx, input: any) => Promise<void>;
export const task = (type: string, stage: string, label: string, input?: any, critical = false): Task => ({ id: crypto.randomUUID(), type, stage, label, status: "pending", input, attempts: 0, waits: 0, critical });

const LEASE = 120;
/** A scan from a bulk upload waits until every earlier scan of that upload has ended. */
const TURN = "(j.bulk_id is null or not exists(select 1 from research_jobs p where p.bulk_id=j.bulk_id and p.bulk_position<j.bulk_position and p.status in ('QUEUED','RUNNING')))";
/** A step that was cut off this many times is given up, so that it cannot block the queue forever. */
const MAX_CRASHES = 4;
export { isServerless };

async function save(job: Job, extra = "", params: unknown[] = []) {
  // The lease token stops a cancelled or reclaimed job from being overwritten.
  const r = await query(`update research_jobs set tasks=$1::jsonb,state=$2::jsonb,limitations=$3::jsonb,lease_until=${extra ? "null" : `now()+interval '${LEASE} seconds'`}${extra} where id=$4 and lease_token=$5 and status='RUNNING' returning id`,
    [J(job.tasks), J(job.state), J([...new Set(job.limitations)]), job.id, job.lease_token, ...params]);
  return r.length > 0;
}
export async function claim(jobId?: string): Promise<Job | null> {
  return (await one<Job>(`update research_jobs set status='RUNNING',started_at=coalesce(started_at,now()),lease_until=now()+interval '${LEASE} seconds',lease_token=gen_random_uuid()
    where id=(select j.id from research_jobs j where j.status in ('QUEUED','RUNNING') and j.run_after<=now() and (j.lease_until is null or j.lease_until<now()) and ${TURN} ${jobId ? "and j.id=$1" : ""} order by (j.bulk_id is not null),j.run_after,j.bulk_position limit 1 for update of j skip locked) returning *`, jobId ? [jobId] : [])) ?? null;
}
export async function runJob(job: Job, handlers: Record<string, Handler>, deadline: number) {
  for (;;) {
    // Tasks left "running" by a crashed worker are run again.
    const t = job.tasks.find((x) => x.status === "running") ?? job.tasks.find((x) => x.status === "pending");
    if (!t) { await save(job, ",status='COMPLETED',finished_at=now()"); return; }
    if (Date.now() > deadline) { await save(job, " "); return; }
    if (t.status === "running") t.crashes = (t.crashes ?? 0) + 1;
    if ((t.crashes ?? 0) >= MAX_CRASHES) {
      t.status = "failed"; t.error = "This step was cut off several times before it could finish.";
      if (t.critical) { await save(job, ",status='FAILED',error=$6,finished_at=now()", [`${t.label}: ${t.error}`]); return; }
      job.limitations.push(`${t.label} did not finish: ${t.error}`);
      if (!(await save(job))) return;
      continue;
    }
    t.status = "running";
    if (!(await save(job))) return;
    const add: Task[] = [];
    const beat = setInterval(() => { query(`update research_jobs set lease_until=now()+interval '${LEASE} seconds' where id=$1 and lease_token=$2 and status='RUNNING'`, [job.id, job.lease_token]).catch(() => {}); }, 40000);
    try {
      const h = handlers[t.type];
      if (!h) throw new Error(`Unknown task ${t.type}`);
      await h({ job, state: job.state, add: (...x) => add.push(...x), limit: (m) => job.limitations.push(m) }, t.input);
      t.status = "done"; delete t.error;
      job.tasks.splice(job.tasks.indexOf(t) + 1, 0, ...add);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      t.error = msg.slice(0, 400);
      // A long list would use up the AI allowance and leave the rest without analysis, so it waits for the allowance instead.
      if ((e instanceof RetryLater && t.waits < (job.bulk_id ? 200 : 30)) || (e instanceof QuotaUsed && job.bulk_id && t.waits < 200)) {
        t.waits++; t.status = "pending";
        await save(job, ",run_after=now()+make_interval(secs=>$6)", [Math.min(e.seconds, 3600)]); return;
      }
      if (e instanceof Unavailable) { t.status = "skipped"; job.limitations.push(msg); }
      else if (++t.attempts < 3) {
        t.status = "pending";
        await save(job, ",run_after=now()+make_interval(secs=>$6)", [2 ** t.attempts]); return;
      } else {
        t.status = "failed";
        if (t.critical) { await save(job, ",status='FAILED',error=$6,finished_at=now()", [`${t.label}: ${t.error}`]); return; }
        job.limitations.push(`${t.label} did not finish: ${t.error}`);
      }
    } finally { clearInterval(beat); }
    if (!(await save(job))) return;
  }
}
async function handlers() {
  const [{ screeningHandlers }, { validationHandlers }] = await Promise.all([import("./screening"), import("./validation")]);
  return { ...screeningHandlers, ...validationHandlers };
}
/** Pauses longer than this are left to the five-minute schedule. */
const MAX_WAIT = 300;
/** Works through queued jobs until the time budget runs out. Used by cron and after-response hooks. */
export async function tick(budgetMs = 30000, wait = false) {
  const end = Date.now() + budgetMs, h = await handlers();
  while (Date.now() < end) {
    const job = await claim();
    if (job) { await runJob(job, h, end); continue; }
    const s = wait ? await nextDue() : null;
    if (s === null || s > MAX_WAIT) break;
    // Sleep through a long pause as well. Leaving early would hand over at once, again and again.
    await new Promise((r) => setTimeout(r, Math.min(s * 1000 + 200, Math.max(0, end - Date.now()))));
  }
}
/** Seconds until the next unfinished job that no worker holds may run, or null. */
export async function nextDue() {
  const s = (await one<{ s: number | null }>(`select extract(epoch from min(run_after)-now())::float8 s from research_jobs j where status in ('QUEUED','RUNNING') and (lease_until is null or lease_until<now()) and ${TURN}`))?.s ?? null;
  return s === null ? null : Math.max(0, s);
}
/** Serverless hosts stop functions after a minute, so each run hands over to a fresh one until no work is due soon. */
export async function runAndHandOver(budgetMs = 30000) {
  const started = Date.now();
  await tick(budgetMs, true);
  // Never restart in quick succession, whatever the reason for finishing early.
  if (Date.now() - started < budgetMs / 2) return;
  const s = await nextDue(), host = process.env.URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (s === null || s > MAX_WAIT || !host || !process.env.CRON_SECRET) return;
  await fetch(`${host}/api/cron/worker`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(15000) });
}
/** Seconds until there may be work again. A job another worker holds counts as due soon, since that worker may stop part-way. */
async function nextWork() {
  const s = (await one<{ s: number | null }>(`select extract(epoch from min(case when lease_until>now() then now()+interval '10 seconds' else run_after end)-now())::float8 s from research_jobs j where status in ('QUEUED','RUNNING') and ${TURN}`))?.s ?? null;
  return s === null || s > MAX_WAIT ? null : Math.max(0, s);
}
/** One driver at a time: the lock is renewed by every step and lapses if a driver dies. */
const holdLock = async (id: string) => !!(await one(`insert into application_settings(key,value) values('worker_lock',$1::jsonb)
  on conflict(key) do update set value=excluded.value,updated_at=now() where application_settings.value=excluded.value or application_settings.updated_at<now()-interval '150 seconds' returning key`, [J(id)]));
/** One step for the Netlify background driver. Answers with the seconds to sleep before the next step, or null to stop. */
export async function step(id: string, budgetMs = 20000): Promise<number | null> {
  if (!(await holdLock(id))) return null;
  await tick(budgetMs);
  const s = await nextWork();
  if (s !== null) return Math.min(s, 20);
  await query("delete from application_settings where key='worker_lock' and value=$1::jsonb", [J(id)]);
  // A scan started just before the lock was released would have been turned away, so look once more.
  return (await nextWork()) === null ? null : 0;
}
/** Netlify stops short functions that keep calling themselves, so a background function drives the work there. */
async function follow() {
  if (process.env.VERCEL || !process.env.URL || !process.env.CRON_SECRET) return runAndHandOver();
  const r = await fetch(`${process.env.URL}/.netlify/functions/research-driver`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (r?.ok) return;
  console.error("Worker: the background driver did not start", r?.status ?? "");
  await tick();
}
/** `keepGoing` carries on with no page open. Status polling leaves it off so it cannot start many workers. */
export function kick(keepGoing = false) {
  if (!isServerless()) return;
  import("next/server").then(({ after }) => after(() => (keepGoing ? follow() : tick()).catch((e) => console.error("Worker:", e)))).catch(() => {});
}
const g = globalThis as unknown as { __sihWorker?: boolean };
export function startWorker() {
  if (g.__sihWorker) return;
  g.__sihWorker = true;
  let active = 0;
  const loop = async () => {
    try {
      const h = await handlers();
      while (active < 2) {
        const job = await claim();
        if (!job) break;
        active++;
        runJob(job, h, Infinity).catch((e) => console.error("Research job:", e)).finally(() => active--);
      }
    } catch (e) { console.error("Worker:", (e as Error).message); }
    setTimeout(loop, 1500);
  };
  loop();
}
export const progress = (tasks: Task[]) => {
  const stages: { name: string; status: "done" | "running" | "pending" | "issue"; tasks: { label: string; status: TaskStatus; error?: string }[] }[] = [];
  for (const t of tasks) {
    let s = stages.find((x) => x.name === t.stage);
    if (!s) stages.push((s = { name: t.stage, status: "pending", tasks: [] }));
    s.tasks.push({ label: t.label, status: t.status, error: t.error });
  }
  for (const s of stages) {
    const open = s.tasks.some((t) => t.status === "pending"), run = s.tasks.some((t) => t.status === "running"), fin = s.tasks.some((t) => !["pending", "running"].includes(t.status));
    s.status = run || (open && fin) ? "running" : open ? "pending" : s.tasks.some((t) => t.status === "failed" || t.status === "skipped") ? "issue" : "done";
  }
  return { stages, done: tasks.filter((t) => !["pending", "running"].includes(t.status)).length, total: tasks.length };
};
