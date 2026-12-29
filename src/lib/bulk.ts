import { one, query } from "./db";
/** Counts for each bulk upload, newest first. Uploads whose suppliers were all deleted are left out. */
const SUMMARY = `select b.id,b.file_name,b.created_at,b.seen_at,count(*)::int total,count(*) filter (where j.status='COMPLETED')::int completed,count(*) filter (where j.status='FAILED')::int failed,
  count(*) filter (where j.status='CANCELLED')::int cancelled,count(*) filter (where j.status in ('QUEUED','RUNNING'))::int open from bulk_uploads b join research_jobs j on j.bulk_id=b.id`;
export type BulkSummary = { id: string; file_name: string; created_at: string; seen_at: string | null; total: number; completed: number; failed: number; cancelled: number; open: number };
export const listBulk = (limit = 5) => query<BulkSummary>(`${SUMMARY} group by b.id order by b.created_at desc limit ${limit}`);
/** The person's uploads that are still running, or that finished without them having seen the result. */
export const bulkNews = (userId: string) => query<BulkSummary>(`${SUMMARY} where b.created_by=$1 and b.seen_at is null group by b.id order by b.created_at desc limit 3`, [userId]);
export async function bulkDetail(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const b = await one<BulkSummary & { skipped: { name: string; reason: string }[] }>(`${SUMMARY} where b.id=$1 group by b.id`, [id]);
  if (!b) return null;
  const [rows, extra] = await Promise.all([
    query(`select j.id job,j.status,j.error,s.id supplier_id,s.name,s.domain,sc.verdict,sc.overall_score score,coalesce(jsonb_array_length(sc.report->'buyable'),0) buy_count,
      (select t->>'label' from jsonb_array_elements(j.tasks) t where t->>'status'='running' limit 1) step,(j.started_at is not null) started,greatest(0,extract(epoch from j.run_after-now()))::int wait
      from research_jobs j join suppliers s on s.id=j.supplier_id left join supplier_screenings sc on sc.supplier_id=s.id and sc.is_current where j.bulk_id=$1 order by j.bulk_position`, [id]),
    one<{ skipped: { name: string; reason: string }[] }>("select skipped from bulk_uploads where id=$1", [id])]);
  const now = rows.find((r) => r.status === "RUNNING" || r.status === "QUEUED");
  return { ...b, skipped: extra!.skipped, rows, current: now ? { name: now.name, step: now.step, wait: now.wait } : null };
}
