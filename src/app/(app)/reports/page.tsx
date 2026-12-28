import Link from "next/link";
import { ExportMenu } from "@/components/export-menu";
import { Card, Empty, Filters, Hero, Pager, Search, Status } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { date } from "@/lib/cn";
import { workspaceOf } from "@/lib/permissions";
import { listSuppliers } from "@/lib/queries";
export const metadata = { title: "Reports & Exports" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requirePage("export"), f = await searchParams, d = await listSuppliers(workspaceOf(u), f);
  return <><Hero title="Reports & Exports" /><Card title="All records" pad={false} className="mb-5"><ul>{[["suppliers", "Suppliers", "Scores, verdicts, decisions and match counts"], ["wishlist", "Wishlist", "All brand fields. The file can be imported again."], ["matches", "Brand matches", "Every match with confidence and supplier scores"], ["research", "Research sources", "All source URLs with retrieval times"]].map(([t, l, h]) => <li key={t} className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 px-5 py-3.5 last:border-0"><div><p className="font-medium">{l}</p><p className="text-sm text-muted">{h}</p></div><ExportMenu type={t} /></li>)}</ul></Card>
    <Card title="Supplier reports" pad={false}><Filters path="/reports"><Search value={f.q} label="Search suppliers" /></Filters>{d.rows.length ? <><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Supplier</th><th>Screening and brand portfolio</th><th>Validation</th></tr></thead><tbody>{d.rows.map((s) => <tr key={s.id}><td><Link className="lnk font-medium" href={`/suppliers/${s.id}`}>{s.name}</Link><span className="block text-[13px] text-muted">{s.screened_at ? `Screened ${date(s.screened_at)}` : "Not screened"}</span></td><td>{s.verdict ? <span className="flex flex-wrap items-center gap-3"><Status v={s.verdict} /><ExportMenu type="supplier" params={{ id: s.id }} pdf /></span> : <span className="text-muted">No report</span>}</td><td>{s.validation_verdict ? <span className="flex flex-wrap items-center gap-3"><Status v={s.validation_verdict} /><ExportMenu type="validation" params={{ id: s.id }} pdf /></span> : <span className="text-muted">No report</span>}</td></tr>)}</tbody></table></div><Pager {...d} params={f} path="/reports" /></> : <Empty title="No supplier reports" />}</Card></>;
}
