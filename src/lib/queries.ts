import { withUsSelling } from "./scoring";
import { one, query, SCOPED, wsParam } from "./db";
import type { Workspace } from "./permissions";
export const PAGE = 25;
export type Params = Record<string, string | undefined>;
/** Builds a parameterised WHERE clause. Values never reach the SQL text. */
class Where {
  parts: string[]; args: unknown[];
  /** Every list belongs to one workspace, always as $1. */
  constructor(alias: string, ws: Workspace) { this.args = [wsParam(ws)]; this.parts = [`${alias}.workspace is not distinct from $1::uuid`]; }
  add(sql: string, v: unknown) { if (v === undefined || v === "" || v === null) return this; this.args.push(v); this.parts.push(sql.replaceAll("?", `$${this.args.length}`)); return this; }
  raw(sql: string, on: unknown = true) { if (on) this.parts.push(sql); return this; }
  get sql() { return "where " + this.parts.join(" and "); }
}
const like = (s?: string) => (s ? `%${s.replace(/[\\%_]/g, "\\$&")}%` : undefined);
const uuid = (s?: string) => (s && /^[0-9a-f-]{36}$/i.test(s) ? s : undefined);
async function paged(sql: string, count: string, order: string, w: Where, page: string | undefined, limit = PAGE) {
  const p = Math.min(100000, Math.max(1, Math.floor(Number(page)) || 1));
  const [rows, c] = await Promise.all([query(`${sql} ${w.sql} ${order} limit ${limit} offset ${(p - 1) * limit}`, w.args), one<{ n: number }>(`${count} ${w.sql}`, w.args)]);
  return { rows, total: c!.n, page: p, pages: Math.max(1, Math.ceil(c!.n / limit)) };
}
const SUP = `from suppliers s left join supplier_screenings sc on sc.supplier_id=s.id and sc.is_current left join supplier_validations v on v.supplier_id=s.id and v.is_current left join users a on a.id=s.assigned_to left join users cb on cb.id=s.created_by`;
export function listSuppliers(ws: Workspace, f: Params, limit = PAGE) {
  const w = new Where("s", ws).add("(s.name ilike ? or s.domain ilike ?)", like(f.q)).add("s.country=?", f.country).add("sc.verdict=?", f.verdict).add("s.decision=?", f.decision).add("v.verdict=?", f.validation === "none" ? "" : f.validation)
    .raw("v.id is null", f.validation === "none").add("s.assigned_to=?::uuid", uuid(f.assigned)).add("s.created_by=?::uuid", uuid(f.added)).raw("s.needs_review", f.review === "1").raw("coalesce(jsonb_array_length(sc.report->'buyable'),0)>0", f.buy === "1")
    .add("exists(select 1 from supplier_brands b where b.supplier_id=s.id and (b.category ilike ? or b.name ilike ?))", like(f.brand))
    .raw("exists(select 1 from validation_checks c where c.validation_id=v.id and c.number between 11 and 14 and c.status in ('WARNING','FAILED','UNVERIFIED'))", f.concern === "authorization");
  const sort = { credibility: "sc.credibility_score desc nulls last", score: "sc.overall_score desc nulls last", name: "lower(s.name)", matches: "match_count desc", brands: "brand_count desc", priority: "high_matches desc" }[f.sort ?? ""] ?? "s.created_at desc";
  return paged(`select s.id,s.name,s.website,s.country,s.supplier_type,s.decision,s.needs_review,s.created_at,s.assigned_to,a.name assigned_name,cb.name added_name,sc.overall_score,sc.credibility_score,sc.verdict,coalesce(jsonb_array_length(sc.report->'buyable'),0) buy_count,sc.created_at screened_at,v.verdict validation_verdict,
    (select count(*)::int from supplier_brands b where b.supplier_id=s.id) brand_count,
    (select count(*)::int from brand_matches m join supplier_brands b on b.id=m.supplier_brand_id where b.supplier_id=s.id and m.status='CONFIRMED') match_count,
    (select count(*)::int from brand_matches m join supplier_brands b on b.id=m.supplier_brand_id join wanted_brands wb on wb.id=m.wanted_brand_id where b.supplier_id=s.id and m.status='CONFIRMED' and wb.priority='High') high_matches,
    (select status from research_jobs j where j.supplier_id=s.id order by created_at desc limit 1) job_status ${SUP}`, `select count(*)::int n ${SUP}`, `order by ${sort},s.id`, w, f.page, limit);
}
export function listWanted(ws: Workspace, f: Params, limit = PAGE) {
  const w = new Where("w", ws).add("(w.name ilike ? or array_to_string(w.aliases,' ') ilike ?)", like(f.q)).add("w.category=?", f.category).add("w.priority=?", f.priority).add("w.status=?", f.status)
    .raw("not exists(select 1 from brand_matches m where m.wanted_brand_id=w.id and m.status='CONFIRMED')", f.matched === "no").raw("exists(select 1 from brand_matches m where m.wanted_brand_id=w.id and m.status='CONFIRMED')", f.matched === "yes");
  return paged(`select w.*,(select count(*)::int from brand_matches m where m.wanted_brand_id=w.id and m.status='CONFIRMED') confirmed,(select count(*)::int from brand_matches m where m.wanted_brand_id=w.id and m.status='NEEDS_REVIEW') uncertain from wanted_brands w`,
    "select count(*)::int n from wanted_brands w", f.sort === "name" ? "order by lower(w.name)" : "order by w.created_at desc,lower(w.name)", w, f.page, limit);
}
const MATCH = `from brand_matches m join wanted_brands w on w.id=m.wanted_brand_id join supplier_brands b on b.id=m.supplier_brand_id join suppliers s on s.id=b.supplier_id
  left join supplier_screenings sc on sc.supplier_id=s.id and sc.is_current
  left join lateral (select e.score,e.verdict,x.created_at from brand_evaluations e join supplier_screenings x on x.id=e.screening_id where e.supplier_brand_id=b.id order by x.created_at desc limit 1) ev on true`;
export function listMatches(ws: Workspace, f: Params, limit = PAGE) {
  const w = new Where("s", ws).raw("w.workspace is not distinct from s.workspace").add("(w.name ilike ? or b.name ilike ? or s.name ilike ?)", like(f.q)).add("m.match_type=?", f.type).add("m.status=?", f.status).add("w.priority=?", f.priority).add("s.country=?", f.country).add("sc.verdict=?", f.verdict).add("s.id=?::uuid", uuid(f.supplier));
  return paged(`select m.id,m.match_type,m.confidence,m.status,m.created_at,w.id wanted_id,w.name brand,w.priority,w.category,b.name found_name,s.id supplier_id,s.name supplier,s.country,s.website,ev.score brand_score,ev.verdict brand_verdict,sc.verdict supplier_verdict,sc.credibility_score,coalesce(ev.created_at,sc.created_at) screened_at ${MATCH}`,
    `select count(*)::int n ${MATCH}`, "order by case w.priority when 'High' then 0 when 'Medium' then 1 else 2 end,m.confidence desc,lower(w.name),m.id", w, f.page, limit);
}
export async function supplierDetail(ws: Workspace, id: string) {
  if (!uuid(id)) return null;
  const s = await one(`select s.*,a.name assigned_name,d.name decided_name,c.name created_name from suppliers s left join users a on a.id=s.assigned_to left join users d on d.id=s.decided_by left join users c on c.id=s.created_by where s.id=$1 and s.workspace is not distinct from $2::uuid`, [id, wsParam(ws)]);
  if (!s) return null;
  const [screening, history, validation, notes, sources, jobs, log] = await Promise.all([
    one("select * from supplier_screenings where supplier_id=$1 and is_current", [id]),
    query("select id,overall_score,credibility_score,verdict,created_at,is_current from supplier_screenings where supplier_id=$1 order by created_at desc limit 20", [id]),
    validationDetail(id),
    query("select n.*,u.name author from supplier_notes n left join users u on u.id=n.user_id where n.supplier_id=$1 order by n.created_at desc limit 200", [id]),
    query("select id,url,title,source_type,query,retrieved_at from research_sources where supplier_id=$1 order by retrieved_at desc limit 200", [id]),
    query("select id,kind,status,created_at,error from research_jobs where supplier_id=$1 order by created_at desc limit 10", [id]),
    query("select * from audit_logs where entity_id=$1 order by created_at desc limit 50", [id]),
  ]);
  return { supplier: s, screening, history, validation, notes, sources, jobs, log };
}
/** Callers check first that the supplier is in the reader's workspace. */
export async function validationDetail(supplierId: string) {
  const v = await one("select * from supplier_validations where supplier_id=$1 and is_current", [supplierId]);
  if (!v) return null;
  return { ...v, checks: await query("select c.*,u.name overridden_name from validation_checks c left join users u on u.id=c.overridden_by where validation_id=$1 order by number", [v.id]) } as any;
}
export const evaluations = async (screeningId: string, limit = 1000) => (await query<any>(`select e.*,(select s.country from suppliers s where s.id=b.supplier_id) country,b.name,b.origin,b.source_url,(select w.priority from brand_matches m join wanted_brands w on w.id=m.wanted_brand_id where m.supplier_brand_id=b.id and m.status='CONFIRMED' limit 1) wanted_priority
  from brand_evaluations e join supplier_brands b on b.id=e.supplier_brand_id where e.screening_id=$1 order by e.score desc,b.name limit $2`, [screeningId, limit])).map(withUsSelling);
export async function dashboard(ws: Workspace) {
  const all = (sql: string) => query(SCOPED + sql, [wsParam(ws)]);
  const [k, verdicts, countries, categories, trend, validation, activity, recent] = await Promise.all([
    all(`select (select count(distinct supplier_id)::int from supplier_screenings) screened,(select count(*)::int from suppliers where decision='APPROVED') approved,(select count(*)::int from suppliers where decision='REJECTED') rejected,
      (select count(*)::int from suppliers s where decision<>'REJECTED' and exists(select 1 from supplier_screenings x where x.supplier_id=s.id) and not exists(select 1 from supplier_validations v where v.supplier_id=s.id)) awaiting,
      (select count(*)::int from wanted_brands) wishlist,(select count(*)::int from brand_matches where status='CONFIRMED') matches,(select count(*)::int from brand_matches where status='NEEDS_REVIEW') uncertain,
      (select count(*)::int from brand_matches m join wanted_brands w on w.id=m.wanted_brand_id where m.status='CONFIRMED' and w.priority='High') high,
      (select count(*)::int from suppliers where needs_review) review,(select count(distinct normalized)::int from supplier_brands) discovered,(select count(*)::int from supplier_validations) validations`),
    all("select verdict name,count(*)::int value from supplier_screenings where is_current group by 1"),
    all("select coalesce(country,'Unknown') name,count(*)::int value from suppliers group by 1 order by 2 desc,1"),
    all("select coalesce(category,'Unclassified') name,count(*)::int value from supplier_brands group by 1 order by 2 desc,1"),
    all("select to_char(d,'YYYY-MM-DD') as day,(select count(*)::int from brand_matches m where m.status<>'REJECTED' and date_trunc('week',m.created_at)=d) value from generate_series(date_trunc('week',now())-interval '11 weeks',date_trunc('week',now()),interval '1 week') d order by 1"),
    all("select verdict name,count(*)::int value from supplier_validations where is_current group by 1"),
    all("select to_char(d,'YYYY-MM-DD') as day,(select count(*)::int from research_jobs j where j.kind='screening' and j.created_at::date=d::date) screenings,(select count(*)::int from research_jobs j where j.kind='validation' and j.created_at::date=d::date) validations from generate_series(current_date-13,current_date,interval '1 day') d order by 1"),
    all("select j.id,j.kind,j.status,j.created_at,s.id supplier_id,s.name from research_jobs j join suppliers s on s.id=j.supplier_id order by j.created_at desc limit 6"),
  ]);
  return { k: k[0], verdicts, countries, categories, trend, validation, activity, recent };
}
/** Colleagues only. Outside users never see or appear in this list. */
/** Everyone who added a team supplier, including people who have since left. */
export const adderList = () => query<{ id: string; name: string; n: number }>("select u.id,u.name,count(*)::int n from suppliers s join users u on u.id=s.created_by where s.workspace is null group by u.id,u.name order by lower(u.name)");
export const userList = () => query<{ id: string; name: string }>("select id,name from users where active and role<>'user' order by name");
export const distinct = async (ws: Workspace, what: "country" | "category") => (await query<{ v: string }>(what === "country" ? "select distinct country v from suppliers where country is not null and workspace is not distinct from $1::uuid order by 1" : "select distinct category v from wanted_brands where category is not null and workspace is not distinct from $1::uuid order by 1", [wsParam(ws)])).map((r) => r.v);
