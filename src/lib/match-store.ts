import { J, query } from "./db";
import { BrandIndex, initialStatus, type Match } from "./matching";
type W = { id: string; name: string; aliases: string[] };
async function store(rows: { w: string; b: string; m: Match }[]) {
  if (!rows.length) return;
  // Decisions made by a person are kept.
  await query(`insert into brand_matches(wanted_brand_id,supplier_brand_id,match_type,confidence,status)
    select x.w,x.b,x.type,x.confidence,x.status from jsonb_to_recordset($1::jsonb) as x(w uuid,b uuid,type text,confidence int,status text)
    on conflict(wanted_brand_id,supplier_brand_id) do update set match_type=excluded.match_type,confidence=excluded.confidence,status=excluded.status where brand_matches.reviewed_by is null`,
    [J(rows.map((r) => ({ w: r.w, b: r.b, type: r.m.type, confidence: r.m.confidence, status: initialStatus(r.m) })))]);
}
export async function matchSupplier(supplierId: string) {
  const ix = new BrandIndex(await query<{ id: string; name: string }>("select id,name from supplier_brands where supplier_id=$1", [supplierId]));
  const wanted = await query<W>("select w.id,w.name,w.aliases from wanted_brands w join suppliers s on s.id=$1 where w.workspace is not distinct from s.workspace", [supplierId]);
  await store(wanted.flatMap((w) => ix.find(w).map((h) => ({ w: w.id, b: h.item.id, m: h.match }))));
}
/** Compares wishlist brands with stored research only. It never starts a website scan. */
export async function matchWanted(ids: string[]) {
  if (!ids.length) return 0;
  const all = await query<W & { workspace: string | null }>("select id,name,aliases,workspace from wanted_brands where id=any($1::uuid[])", [ids]);
  if (!all.length) return 0;
  const ws = all[0].workspace, wanted = all.filter((w) => w.workspace === ws);
  await query("delete from brand_matches where wanted_brand_id=any($1::uuid[]) and reviewed_by is null", [ids]);
  const ix = new BrandIndex(await query<{ id: string; name: string }>("select b.id,b.name from supplier_brands b join suppliers s on s.id=b.supplier_id where s.workspace is not distinct from $1::uuid", [ws]));
  const rows = wanted.flatMap((w) => ix.find(w).map((h) => ({ w: w.id, b: h.item.id, m: h.match })));
  for (let i = 0; i < rows.length; i += 2000) await store(rows.slice(i, i + 2000));
  return rows.length;
}
