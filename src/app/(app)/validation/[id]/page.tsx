import Link from "next/link";
import { notFound } from "next/navigation";
import { ExportMenu } from "@/components/export-menu";
import { CheckOverride, ValidateButton } from "@/components/supplier-actions";
import { btn, Card, Empty, Ext, Hero, List, Status } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { dateTime } from "@/lib/cn";
import { CHECK_STATUSES, CHECKS } from "@/lib/checks";
import { one } from "@/lib/db";
import { can, workspaceOf } from "@/lib/permissions";
import { validationDetail } from "@/lib/queries";
export const metadata = { title: "Validation report" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requirePage(), { id } = await params, s = /^[0-9a-f-]{36}$/i.test(id) ? await one("select id,name from suppliers where id=$1 and workspace is not distinct from $2::uuid", [id, workspaceOf(u)]) : null; if (!s) notFound();
  const v = await validationDetail(id), cats = [...new Set(CHECKS.map((c) => c.category))];
  return <><Hero theme="mountain" title={s.name} action={<><Link className={btn()} href={`/suppliers/${id}`}>Supplier record</Link>{can(u.role, "research") && <ValidateButton id={id} again={!!v} primary={!v} />}</>}>Validation report</Hero>
    {!v ? <Card><Empty title="Not validated yet">Run the 17 checks to get a verdict.</Empty></Card> : <div className="space-y-5"><Card title="Overall verdict" action={<ExportMenu type="validation" params={{ id }} pdf />}><Status v={v.verdict} big /><p className="mt-3 max-w-prose">{v.summary.reason}</p><p className="mt-1 text-[13px] text-muted">Checked {dateTime(v.created_at)}{v.requested_brands.length > 0 && `. Requested brands: ${v.requested_brands.join(", ")}`}</p><ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">{CHECK_STATUSES.map((x) => <li key={x} className="flex items-center gap-2"><Status v={x} /><span className="num">{v.summary.counts[x] ?? 0}</span></li>)}</ul></Card>
      {cats.map((c) => <Card key={c} title={c} pad={false}><ul>{v.checks.filter((k: any) => CHECKS[k.number - 1].category === c).map((k: any) => <li key={k.id} className="border-b border-line/60 px-5 py-4 last:border-0"><div className="flex flex-wrap items-start justify-between gap-3"><h3 className="font-medium"><span className="num mr-2 text-muted">{k.number}</span>{CHECKS[k.number - 1].name}</h3><Status v={k.status} /></div><p className="mt-1.5 max-w-prose text-sm">{k.explanation}</p>
        {k.evidence.length > 0 && <ul className="mt-3 space-y-2 text-sm">{k.evidence.map((e: any, i: number) => <li key={i} className="rounded-lg bg-raised/40 px-3 py-2"><q className="break-words">{e.quote}</q><span className="mt-0.5 block text-[13px]"><Ext href={e.url}>{e.title || e.url}</Ext><span className="text-muted">{e.manual ? ", added by hand" : e.independent ? ", independent source" : ", supplier's own claim"}</span></span></li>)}</ul>}
        {k.override_reason && <p className="mt-2 text-sm text-muted">Changed from {k.original_status} by {k.overridden_name ?? "a former user"}: {k.override_reason}</p>}<div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted"><span>{k.confidence} confidence. Next: {k.recommended_action}</span>{can(u.role, "override") && <CheckOverride c={{ id: k.id, status: k.status }} name={CHECKS[k.number - 1].name} />}</div></li>)}</ul></Card>)}
      {v.limitations.length > 0 && <Card title="Limits of this research"><List items={v.limitations} none="" icon="ask" /></Card>}</div>}</>;
}
