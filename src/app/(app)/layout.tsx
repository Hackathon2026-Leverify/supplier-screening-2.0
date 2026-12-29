import { BulkNotice } from "@/components/bulk";
import { Shell } from "@/components/shell";
import { requirePage } from "@/lib/auth";
import { bulkNews } from "@/lib/bulk";
import { one, query } from "@/lib/db";
import { can, workspaceOf } from "@/lib/permissions";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await requirePage();
  const [m, waiting, bulk] = await Promise.all([query("select n.id,n.body,n.created_at,n.supplier_id,s.name supplier,a.name author from supplier_notes n join suppliers s on s.id=n.supplier_id left join users a on a.id=n.user_id where n.mentions @> array[$1]::uuid[] and s.workspace is not distinct from $2::uuid and n.created_at>(select mentions_seen_at from users where id=$1) order by n.created_at desc limit 20", [u.id, workspaceOf(u)]),
    can(u.role, "manageUsers") ? one<{ n: number }>("select count(*)::int n from users where approval='PENDING'") : null, can(u.role, "bulkScreen") ? bulkNews(u.id) : []]);
  return <Shell user={{ name: u.name, role: u.role }} mentions={m as any} waiting={waiting?.n ?? 0}>{bulk.length > 0 && <BulkNotice initial={bulk} />}{children}</Shell>;
}
