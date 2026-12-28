import Link from "next/link";
import { ValidateButton } from "@/components/supplier-actions";
import { btn, Card, Empty, Filters, Hero, Pager, Pick, Score, Search, Status } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { can, workspaceOf } from "@/lib/permissions";
import { listSuppliers } from "@/lib/queries";
export const metadata = { title: "Supplier Validation" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requirePage(), f = await searchParams, d = await listSuppliers(workspaceOf(u), f), filtered = Object.keys(f).some((k) => k !== "page" && f[k]);
  return <><Hero theme="mountain" title="Supplier Validation">17 checks on legitimacy, reputation, brand authorization and payment risk.</Hero>
    <Card pad={false} title="Suppliers"><Filters path="/validation"><Search value={f.q} label="Search name or domain" /><Pick name="validation" label="Any validation state" value={f.validation} options={[["none", "Not validated"], "GO", "PROCEED WITH CAUTION", "NO-GO"]} /><Pick name="concern" label="Any concern" value={f.concern} options={[["authorization", "Authorization open"]]} /></Filters>
      {d.rows.length ? <><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Supplier</th><th>Validation</th><th>Screening</th><th>Credibility</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{d.rows.map((s) => <tr key={s.id}><td><Link className="lnk font-medium" href={`/suppliers/${s.id}`}>{s.name}</Link><span className="block text-[13px] text-muted">{s.country ?? "Country unknown"}</span></td><td>{s.validation_verdict ? <Status v={s.validation_verdict} /> : <span className="text-muted">Not validated</span>}</td><td><Status v={s.verdict} /></td><td><Score v={s.credibility_score} max={10} /></td><td><div className="flex justify-end gap-2">{s.validation_verdict && <Link className={btn()} href={`/validation/${s.id}`}>Open report</Link>}{can(u.role, "research") && !["RUNNING", "QUEUED"].includes(s.job_status) && <ValidateButton id={s.id} again={!!s.validation_verdict} />}</div></td></tr>)}</tbody></table></div><Pager {...d} params={f} path="/validation" /></> : <Empty title={filtered ? "No suppliers match these filters" : "No suppliers to validate"} action={!filtered && can(u.role, "research") && <Link className={btn("primary")} href="/screen">Screen a supplier</Link>} />}</Card></>;
}
