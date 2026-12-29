"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { cancelBulk, checkBulk, resumeBulk, seenBulk, startBulk } from "@/app/actions";
import type { BulkSummary } from "@/lib/bulk";
import { dateTime } from "@/lib/cn";
import { Confirm, Dialog, useRun } from "./client";
import { BuyNote, btn, Card, Empty, Field, Score, Status } from "./ui";
type Skip = { name: string; reason: string };
const many = (n: number) => `${n} supplier${n === 1 ? "" : "s"}`;
const result = (b: BulkSummary) => [`${b.completed} screened`, b.failed && `${b.failed} failed`, b.cancelled && `${b.cancelled} cancelled`].filter(Boolean).join(", ");
const Skipped = ({ rows }: { rows: Skip[] }) => <ul className="max-h-56 space-y-1.5 overflow-y-auto text-sm">{rows.map((s, i) => <li key={i} className="break-words"><span className="font-medium">{s.name}</span><span className="text-muted">: {s.reason}</span></li>)}</ul>;
export function BulkUpload({ recent }: { recent: BulkSummary[] }) {
  const { run, pending } = useRun(), r = useRouter(), file = useRef<File | null>(null), input = useRef<HTMLInputElement>(null), [err, setErr] = useState(""), [plan, setPlan] = useState<{ ready: string[]; skipped: Skip[] } | null>(null);
  const form = () => { const f = new FormData(); f.set("file", file.current!); return f; };
  const error = (x: any) => { setErr(x.error); setPlan(null); return true; };
  return <Card title="Bulk upload"><Field label="Supplier list" hint="Excel or CSV with a Supplier Name column and a Website column. Up to 300 suppliers."><input ref={input} type="file" accept=".csv,.tsv,.xlsx" disabled={pending} className="field text-sm file:mr-3 file:rounded-md file:border-0 file:bg-raised file:px-3 file:py-1 file:text-text" onChange={(e) => { const f = e.target.files?.[0]; setErr(""); if (!f) return; if (f.size > 3_500_000) { setErr("The file is larger than 3.5 MB."); return; } file.current = f; run(() => checkBulk(form()), { done: setPlan, error }); }} /></Field>
    {pending && !plan && <p role="status" className="mt-3 text-sm text-muted">Checking the file…</p>}{err && <p role="alert" className="mt-3 text-sm text-bad">{err}</p>}
    {!!recent.length && <ul className="mt-5 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2 xl:grid-cols-3">{recent.map((b) => <li key={b.id}><Link className="lnk block truncate font-medium" href={`/bulk/${b.id}`}>{b.file_name}</Link><span className="text-[13px] text-muted">{b.open ? `${b.total - b.open} of ${b.total} finished` : result(b)}, {dateTime(b.created_at)}</span></li>)}</ul>}
    <Dialog open={!!plan} onOpenChange={(o) => { if (!o) { setPlan(null); if (input.current) input.current.value = ""; } }} title={plan?.ready.length ? `Screen ${many(plan.ready.length)}?` : "Nothing to screen"} description={plan?.ready.length ? "They are screened one after another. You can close the app while it runs. If the AI allowance runs out, the list pauses and continues by itself." : "No row in this file can be screened."}>{plan && <div className="space-y-5">
      {!!plan.ready.length && <p className="break-words text-sm text-muted">{plan.ready.slice(0, 8).join(", ")}{plan.ready.length > 8 && ` and ${plan.ready.length - 8} more`}</p>}
      {!!plan.skipped.length && <div className="rounded-lg bg-warn/12 p-4"><p className="mb-2 text-sm font-medium text-warn">{plan.skipped.length} {plan.skipped.length === 1 ? "row" : "rows"} will be skipped</p><Skipped rows={plan.skipped} /></div>}
      <div className="flex justify-end gap-2"><button className={btn("plain")} onClick={() => { setPlan(null); if (input.current) input.current.value = ""; }}>{plan.ready.length ? "Cancel" : "Close"}</button>{!!plan.ready.length && <button className={btn("primary")} disabled={pending} onClick={() => run(() => startBulk(form()), { done: (d) => r.push(`/bulk/${d.id}`), error })}>{pending ? "Starting…" : "Start screening"}</button>}</div></div>}</Dialog></Card>;
}
type Detail = BulkSummary & { skipped: Skip[]; current: { name: string; step: string | null; wait: number } | null; rows: { job: string; status: string; error: string | null; supplier_id: string; name: string; domain: string; verdict: string | null; buy_count: number; score: number | null; started: boolean; wait: number }[] };
const pause = (s: number) => (s < 90 ? "about a minute" : s < 5400 ? `about ${Math.round(s / 60)} minutes` : `about ${Math.round(s / 3600)} hours`);
export function BulkView({ id }: { id: string }) {
  const [b, set] = useState<Detail | null>(null), [err, setErr] = useState(""), [n, again] = useState(0), { run, pending } = useRun();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, on = true;
    const poll = async () => { try { const r = await fetch(`/api/bulk/${id}`, { cache: "no-store" }), d = await r.json(); if (!on) return; if (!r.ok) { setErr(d.error); return; } setErr(""); set(d); if (d.open) t = setTimeout(poll, 4000); } catch { if (on) { setErr("Connection lost. Screening continues on the server."); t = setTimeout(poll, 8000); } } };
    poll(); return () => { on = false; clearTimeout(t); };
  }, [id, n]);
  if (!b) return <p className="py-16 text-center text-muted" role="status">{err || "Loading progress…"}</p>;
  const done = b.total - b.open, stopped = b.failed + b.cancelled, c = b.current;
  return <div className="space-y-5"><Card><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h1 className="text-xl font-semibold">{b.open ? "Bulk screening" : b.cancelled ? "Bulk screening stopped" : b.failed ? "Bulk screening finished" : "All suppliers are screened"}</h1><p className="break-words text-sm text-muted">{b.file_name}, {dateTime(b.created_at)}</p></div>{!b.open && !stopped && <CheckCircle2 className="size-8 text-good" aria-hidden />}</div>
    <div className="mt-5" aria-live="polite"><div className="mb-2 flex justify-between gap-4 text-sm"><span className="min-w-0 break-words">{!c ? result(b) : c.wait > 20 ? `Paused at ${c.name}. The AI or search limit is reached, so it continues by itself in ${pause(c.wait)}.` : `Now: ${c.name}${c.step ? `, ${c.step.toLowerCase()}` : ""}`}</span><span className="num shrink-0 text-muted">{done} of {b.total}</span></div><div className="h-2 overflow-hidden rounded-full bg-accent/20"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(done / b.total) * 100}%` }} /></div>{!!b.open && <p className="mt-2 text-[13px] text-muted">You can leave this page or close the app. A message appears in the app when the list is complete.</p>}</div>
    <div className="mt-5 flex flex-wrap gap-2">{!!b.open && <Confirm trigger={<button className={btn("danger")}>Stop the rest</button>} title="Stop the remaining scans?" description={`${many(b.open)} will not be screened. Finished reports stay, and you can continue later.`} label="Stop the rest" success="Stopped" action={() => cancelBulk(id)} done={() => again(n + 1)} />}{!b.open && stopped > 0 && <button className={btn("primary")} disabled={pending} onClick={() => run(() => resumeBulk(id), { done: () => again(n + 1) })}>Continue with the other {stopped}</button>}<Link className={btn()} href="/suppliers">Supplier Database</Link></div>{err && <p role="alert" className="mt-3 text-sm text-warn">{err}</p>}</Card>
    <Card title="Suppliers" pad={false}>{b.rows.length ? <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>No.</th><th className="min-w-52">Supplier</th><th>Progress</th><th>Verdict</th><th>Score</th></tr></thead><tbody>{b.rows.map((r, i) => <tr key={r.job}><td className="num text-muted">{i + 1}</td><td><Link className="lnk font-medium" href={r.status === "COMPLETED" ? `/suppliers/${r.supplier_id}` : `/jobs/${r.job}`}>{r.name}</Link><span className="block break-words text-[13px] text-muted">{r.domain}{r.error && `. ${r.error}`}</span></td><td><Status v={r.status === "QUEUED" && r.started ? "RUNNING" : r.status} /></td><td>{r.verdict ? <><Status v={r.verdict} /><BuyNote n={r.buy_count} /></> : <span className="text-muted">–</span>}</td><td><Score v={r.score} /></td></tr>)}</tbody></table></div> : <Empty title="No suppliers" />}</Card>
    {!!b.skipped.length && <Card title={`Skipped rows (${b.skipped.length})`}><Skipped rows={b.skipped} /></Card>}</div>;
}
/** Shown on every page while the person's list runs, and once more when it is complete. */
export function BulkNotice({ initial }: { initial: BulkSummary[] }) {
  const path = usePathname(), [list, set] = useState(initial), live = list.some((b) => b.open);
  useEffect(() => set(initial), [initial]);
  useEffect(() => { if (!live) return; const look = async () => { if (document.hidden) return; try { const r = await fetch("/api/bulk", { cache: "no-store" }); if (r.ok) set(await r.json()); } catch {} }, t = setInterval(look, 20000); document.addEventListener("visibilitychange", look); return () => { clearInterval(t); document.removeEventListener("visibilitychange", look); }; }, [live]);
  return <div aria-live="polite">{list.filter((b) => path !== `/bulk/${b.id}`).map((b) => <div key={b.id} className={`mb-4 flex items-center gap-3 rounded-lg px-4 py-3 text-sm ${b.open ? "bg-accent/15" : "bg-good/12"}`}>{b.open ? <Loader2 className="size-4 shrink-0 animate-spin text-accent-soft" aria-hidden /> : <CheckCircle2 className="size-4 shrink-0 text-good" aria-hidden />}<p className="min-w-0 flex-1 break-words">{b.open ? `Bulk screening: ${b.total - b.open} of ${b.total} finished.` : `Bulk screening of ${b.file_name} is complete: ${result(b)}.`} <Link className="lnk font-medium" href={`/bulk/${b.id}`}>{b.open ? "View progress" : "View results"}</Link></p>{!b.open && <button aria-label="Dismiss" className="p-1 text-muted hover:text-text" onClick={() => { set(list.filter((x) => x.id !== b.id)); seenBulk(b.id); }}><X className="size-4" /></button>}</div>)}</div>;
}
