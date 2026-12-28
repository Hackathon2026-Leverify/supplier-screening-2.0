import Link from "next/link";
import { Activity, Bars, Split, Trend } from "@/components/charts";
import { btn, Card, Empty, Hero, Status } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { dateTime } from "@/lib/cn";
import { can, workspaceOf } from "@/lib/permissions";
import { dashboard } from "@/lib/queries";
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requirePage(), d = await dashboard(workspaceOf(u)), k = d.k, sp = await searchParams;
  const main = [["Suppliers screened", k.screened, "/suppliers"], ["Need manual review", k.review, "/suppliers?review=1"], ["Awaiting validation", k.awaiting, "/validation?validation=none"], ["High-priority matches", k.high, "/brands?tab=matches&priority=High&status=CONFIRMED"]] as const;
  const more = [["Approved", k.approved, "/suppliers?decision=APPROVED"], ["Rejected", k.rejected, "/suppliers?decision=REJECTED"], ["Validation reports", k.validations, "/validation"], ["Wishlist brands", k.wishlist, "/brands"], ["Confirmed matches", k.matches, "/brands?tab=matches&status=CONFIRMED"], ["Uncertain matches", k.uncertain, "/brands?tab=matches&status=NEEDS_REVIEW"], ["Brands discovered", k.discovered, "/suppliers?sort=brands"]] as const;
  return <><Hero title="Dashboard" action={can(u.role, "research") && <><Link className={btn()} href="/brands">Add wishlist brands</Link><Link className={btn("primary")} href="/screen">Screen a supplier</Link></>} />
    {sp.denied && <p role="alert" className="mb-5 rounded-lg bg-warn/12 px-4 py-3 text-sm text-warn">Your role does not include that page. Ask an admin if you need it.</p>}
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">{main.map(([l, v, h]) => <Link key={l} href={h} className="bg-surface p-5 transition-colors hover:bg-raised"><p className="text-sm text-muted">{l}</p><p className="num mt-1 text-3xl font-semibold">{v.toLocaleString("en-US")}</p></Link>)}</div>
    <div className="mb-6 mt-3 flex flex-wrap gap-x-7 gap-y-2 px-1 text-sm">{more.map(([l, v, h]) => <Link key={l} href={h} className="text-muted hover:text-text">{l} <span className="num font-semibold text-text">{v.toLocaleString("en-US")}</span></Link>)}</div>
    <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
      <Split title="Screening verdicts" data={d.verdicts} order={["GO", "CONDITIONAL", "NO-GO"]} empty="No suppliers have been screened yet." />
      <Split title="Validation verdicts" data={d.validation} order={["GO", "PROCEED WITH CAUTION", "NO-GO"]} empty="No validations have been completed yet." />
      <Bars title="Suppliers by country" label="Country" data={d.countries} empty="No suppliers yet." />
      <Bars title="Discovered brands by category" label="Category" data={d.categories} empty="No brands discovered yet." />
      <div className="lg:col-span-2 xl:col-span-2"><Trend data={d.trend} /></div>
      <div className="lg:col-span-2 xl:col-span-2"><Activity data={d.activity} /></div>
      <Card title="Latest research" pad={false}>{d.recent.length ? <ul>{d.recent.map((j) => <li key={j.id} className="flex items-center justify-between gap-3 border-b border-line/60 px-5 py-3 text-sm last:border-0"><div className="min-w-0"><Link className="lnk block truncate font-medium" href={`/jobs/${j.id}`}>{j.name}</Link><span className="text-[13px] text-muted">{j.kind === "screening" ? "Screening" : "Validation"}, {dateTime(j.created_at)}</span></div><Status v={j.status} /></li>)}</ul> : <Empty title="No research yet">Screen a supplier to start.</Empty>}</Card>
    </div></>;
}
