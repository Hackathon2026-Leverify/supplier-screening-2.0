import Link from "next/link";
import { FilterForm } from "./filter-form";
import { AlertTriangle, Ban, CheckCircle2, CircleDashed, CircleHelp, Clock, MinusCircle, ShieldCheck, XCircle } from "lucide-react";
import { cn, safeHref } from "@/lib/cn";

const TONE = { good: "bg-good/12 text-good", info: "bg-accent/15 text-accent-soft", warn: "bg-warn/12 text-warn", bad: "bg-bad/12 text-bad", mute: "bg-white/6 text-muted" };
const STATUS: Record<string, [keyof typeof TONE, any, string?]> = {
  GO: ["good", CheckCircle2], VERIFIED: ["good", ShieldCheck, "Verified"], APPROVED: ["good", CheckCircle2, "Approved"], COMPLETED: ["good", CheckCircle2, "Completed"], CONFIRMED: ["good", CheckCircle2, "Confirmed"],
  LIKELY: ["info", CheckCircle2, "Likely"], RUNNING: ["info", CircleDashed, "Running"], QUEUED: ["mute", Clock, "Queued"],
  CONDITIONAL: ["warn", AlertTriangle, "Conditional"], "PROCEED WITH CAUTION": ["warn", AlertTriangle, "Proceed with caution"], WARNING: ["warn", AlertTriangle, "Warning"], NEEDS_REVIEW: ["warn", CircleHelp, "Needs review"],
  "NO-GO": ["bad", XCircle], FAILED: ["bad", XCircle, "Failed"], REJECTED: ["bad", Ban, "Rejected"],
  UNVERIFIED: ["mute", CircleHelp, "Unverified"], "NOT APPLICABLE": ["mute", MinusCircle, "Not applicable"], CANCELLED: ["mute", MinusCircle, "Cancelled"], PENDING: ["mute", Clock, "Not decided"],
  SELLABLE: ["good", CheckCircle2, "Can sell"], CHECK: ["warn", AlertTriangle, "Check first"], BLOCKED: ["bad", XCircle, "Not suitable"], PARTIAL: ["warn", AlertTriangle, "Partly suitable"], UNKNOWN: ["mute", CircleHelp, "Unknown"],
  High: ["info", null], Medium: ["mute", null], Low: ["mute", null], Active: ["info", null], Sourced: ["good", null], Paused: ["mute", null],
  EXACT: ["good", null, "Exact"], ALTERNATIVE_NAME: ["info", null, "Alternative name"], SPELLING_VARIATION: ["warn", null, "Spelling variation"], POSSIBLE_FALSE_MATCH: ["mute", null, "Possible false match"],
};
/** Shown beside a supplier verdict, so usable wishlist brands are not hidden behind a NO-GO. */
export const BuyNote = ({ n }: { n: number }) => (n > 0 ? <span className="mt-1 block whitespace-nowrap text-[13px] text-good">{n} wishlist {n === 1 ? "brand" : "brands"} possible</span> : null);
export function Status({ v, big }: { v: string | null | undefined; big?: boolean }) {
  if (!v) return <span className="text-sm text-muted">–</span>;
  const [tone, Icon, label] = STATUS[v] ?? ["mute", null];
  return <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[13px] font-medium", TONE[tone], big && "px-3 py-1.5 text-base font-semibold")}>{Icon && <Icon className={big ? "size-5" : "size-3.5"} aria-hidden />}{label ?? v}</span>;
}
export const btn = (kind: "primary" | "ghost" | "danger" | "plain" = "ghost", cls = "") => cn("inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
  { primary: "bg-[#1f6fcf] text-white hover:bg-[#2b7ddf]", ghost: "border border-line bg-surface hover:bg-raised", danger: "border border-bad/40 text-bad hover:bg-bad/10", plain: "text-muted hover:bg-raised hover:text-text" }[kind], cls);
export const Card = ({ title, action, children, className, pad = true }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; pad?: boolean }) => (
  <section className={cn("card min-w-0", className)}>{title && <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5"><h2 className="font-semibold">{title}</h2>{action}</header>}<div className={pad ? "p-5" : ""}>{children}</div></section>);
export const Empty = ({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) => (
  <div className="px-6 py-12 text-center"><p className="font-medium">{title}</p>{children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}{action && <div className="mt-4">{action}</div>}</div>);
export const Score = ({ v, max = 100 }: { v: number | null | undefined; max?: number }) => v == null ? <span className="text-muted">–</span> : <span className="num whitespace-nowrap font-semibold">{v}<span className="font-normal text-muted">/{max}</span></span>;
export const Meter = ({ v, max, label }: { v: number; max: number; label: string }) => <div role="meter" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={max} className="h-1.5 w-full overflow-hidden rounded-full bg-accent/20"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, (v / max) * 100))}%` }} /></div>;
export const Field = ({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) => <label className={cn("block", className)}><span className="mb-1.5 block text-sm font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-[13px] text-muted">{hint}</span>}</label>;
export const Ext = ({ href, children, className }: { href: string | null | undefined; children: React.ReactNode; className?: string }) => safeHref(href) ? <a className={cn("lnk break-words", className)} href={safeHref(href)} target="_blank" rel="noopener noreferrer nofollow">{children}</a> : <span className={cn("break-words text-muted", className)}>{children}</span>;
export const List = ({ items, none, icon }: { items: string[] | undefined; none: string; icon?: "good" | "bad" | "ask" | "next" }) => !items?.length ? <p className="text-sm text-muted">{none}</p> : (
  <ul className="space-y-2 text-sm">{items.map((x, i) => <li key={i} className="flex gap-2.5"><span className="mt-1 shrink-0" aria-hidden>{icon === "good" ? <CheckCircle2 className="size-3.5 text-good" /> : icon === "bad" ? <AlertTriangle className="size-3.5 text-warn" /> : icon === "ask" ? <CircleHelp className="size-3.5 text-muted" /> : <span className="mt-1.5 block size-1.5 rounded-full bg-accent-soft" />}</span><span className="min-w-0 break-words">{x}</span></li>)}</ul>);
export function Pager({ page, pages, total, params, path }: { page: number; pages: number; total: number; params: Record<string, string | undefined>; path: string }) {
  const to = (p: number) => `${path}?${new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter(([, v]) => v) as [string, string][])}`;
  return <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted"><span className="num">{total.toLocaleString("en-US")} result{total === 1 ? "" : "s"}</span>{pages > 1 && <span className="flex items-center gap-2">{page > 1 && <Link className={btn("ghost", "py-1")} href={to(page - 1)}>Previous</Link>}<span className="num">Page {page} of {pages}</span>{page < pages && <Link className={btn("ghost", "py-1")} href={to(page + 1)}>Next</Link>}</span>}</nav>;
}
/** Filters submit as a plain GET form, so every view can be shared as a link. */
export const Filters = ({ children, path, hidden }: { children: React.ReactNode; path: string; hidden?: Record<string, string> }) => <FilterForm path={path}>{hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}{children}<button className={btn("ghost")}>Apply</button><Link href={hidden ? `${path}?${new URLSearchParams(hidden)}` : path} className={btn("plain")}>Clear</Link></FilterForm>;
export const Pick = ({ name, label, value, options }: { name: string; label: string; value?: string; options: (string | [string, string])[] }) => <select name={name} aria-label={label} defaultValue={value ?? ""} key={value ?? ""} className="field w-auto max-w-52 py-1.5 text-sm"><option value="">{label}</option>{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select>;
export const Search = ({ value, label }: { value?: string; label: string }) => <input type="search" name="q" key={value ?? ""} defaultValue={value} placeholder={label} aria-label={label} className="field w-full py-1.5 text-sm sm:w-60" />;

export function Hero({ theme, title, children, action }: { theme?: "ocean" | "space" | "mountain"; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return <header className={cn("relative isolate mb-6 overflow-hidden", theme && "rounded-xl border border-line px-6 py-7")}>
    {theme && <Scene theme={theme} />}
    <div className="flex flex-wrap items-end justify-between gap-4"><div className="max-w-xl"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{children && <p className="mt-1 text-[#bccbe2]">{children}</p>}</div>{action && <div className="flex flex-wrap gap-2">{action}</div>}</div>
  </header>;
}
const STARS = [[560, 42], [612, 88], [668, 58], [720, 104], [785, 72], [842, 30], [880, 98], [930, 54]], DUST = Array.from({ length: 46 }, (_, i) => [(i * 197) % 1000, (i * 83) % 150, i % 5 ? 0.7 : 1.3]);
function Scene({ theme }: { theme: "ocean" | "space" | "mountain" }) {
  const bg = { ocean: "linear-gradient(100deg,#0c2342 30%,#0d4263)", space: "linear-gradient(100deg,#0d1b38 30%,#232a63)", mountain: "linear-gradient(100deg,#0f2038 30%,#274460)" }[theme];
  return <div aria-hidden className="absolute inset-0 -z-10" style={{ background: bg }}>
    <svg className="absolute inset-y-0 right-0 h-full w-1/2 max-w-[560px] max-sm:opacity-40" style={{ maskImage: "linear-gradient(to right, transparent, #000 45%)" }} viewBox="450 0 550 150" preserveAspectRatio="xMaxYMid slice" fill="none">
      {theme === "ocean" && <><g stroke="#6cc3dd" strokeOpacity=".28">{[22, 46, 70].map((r) => <circle key={r} cx="850" cy="66" r={r} />)}</g><g className="sweep" style={{ transformOrigin: "850px 66px" }}><path d="M850 66 L920 66 A70 70 0 0 0 899.5 16.5 Z" fill="#6cc3dd" fillOpacity=".2" /></g><circle cx="876" cy="46" r="2.5" fill="#b6ecf7" /><circle cx="826" cy="90" r="2" fill="#b6ecf7" /><path d="M0 126 q50 -14 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 V150 H0Z" fill="#071d36" fillOpacity=".55" /><path d="M-40 137 q50 -10 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 V150 H-40Z" fill="#061529" fillOpacity=".7" /></>}
      {theme === "space" && <><g fill="#dfe6ff">{DUST.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} opacity={x < 450 ? 0.25 : 0.55} />)}</g><polyline points={STARS.map((s) => s.join()).join(" ")} stroke="#aab8f5" strokeOpacity=".45" /><g fill="#fff">{STARS.map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.8" />)}</g></>}
      {theme === "mountain" && <><path d="M430 150 L590 62 L660 104 L770 28 L900 118 L960 84 L1000 110 V150Z" fill="#1b3551" /><path d="M770 28 L806 53 L784 58 L768 50 L748 60 L738 50Z" fill="#c9d9ea" fillOpacity=".6" /><path d="M520 150 L680 96 L760 128 L860 78 L1000 140 V150Z" fill="#0d2139" /></>}
    </svg></div>;
}
