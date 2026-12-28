import Link from "next/link";
import { ScreenForm } from "@/components/screen-form";
import { Card, Empty, Hero, Status } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { dateTime } from "@/lib/cn";
import { COUNTRIES } from "@/lib/countries";
import { query } from "@/lib/db";
import { workspaceOf } from "@/lib/permissions";
import { hasSearch } from "@/lib/search";
import { getSecret } from "@/lib/settings";
export const metadata = { title: "Screen Supplier" };
export default async function Page() {
  const u = await requirePage("research");
  const [jobs, ai, search] = await Promise.all([query("select j.id,j.status,j.created_at,s.name from research_jobs j join suppliers s on s.id=j.supplier_id where j.kind='screening' and s.workspace is not distinct from $1::uuid order by j.created_at desc limit 8", [workspaceOf(u)]), getSecret("AI_API_KEY"), hasSearch()]);
  return <><Hero theme="ocean" title="Screen a supplier">Research the company and score every brand it carries for Amazon US.</Hero>
    {(!ai || !search) && <p className="mb-5 rounded-lg bg-warn/12 px-4 py-3 text-sm text-warn">{!ai && !search ? "No AI or web search key is saved" : !ai ? "No AI key is saved" : "No web search key is saved"}, so scans run with less evidence. An admin can add keys in Settings.</p>}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]"><Card title="Supplier details"><ScreenForm countries={COUNTRIES} /></Card>
      <Card title="Recent scans" pad={false}>{jobs.length ? <ul>{jobs.map((j) => <li key={j.id} className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-3 text-sm last:border-0"><div className="min-w-0"><Link href={`/jobs/${j.id}`} className="lnk block truncate font-medium">{j.name}</Link><span className="text-[13px] text-muted">{dateTime(j.created_at)}</span></div><Status v={j.status} /></li>)}</ul> : <Empty title="No scans yet" />}</Card></div></>;
}
