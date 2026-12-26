"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, Circle, Loader2 } from "lucide-react";
import { cancelJob, resumeJob } from "@/app/actions";
import { cn } from "@/lib/cn";
import { Games } from "./games";
import { useRun } from "./client";
import { btn, Card, List, Status } from "./ui";
type J = { id: string; kind: string; status: string; supplier: { id: string; name: string }; error: string | null; limitations: string[]; waiting: number; done: number; total: number; stages: { name: string; status: string; tasks: { label: string; status: string; error?: string }[] }[] };
const Ic = ({ s }: { s: string }) => s === "done" ? <Check className="size-4 text-good" aria-label="Done" /> : s === "running" ? <Loader2 className="size-4 animate-spin text-accent-soft" aria-label="Running" /> : s === "pending" ? <Circle className="size-4 text-[#4d658a]" aria-label="Pending" /> : <AlertTriangle className="size-4 text-warn" aria-label="Incomplete" />;
export function JobView({ id, canRun }: { id: string; canRun: boolean }) {
  const [j, set] = useState<J | null>(null), [err, setErr] = useState(""), [n, again] = useState(0), { run, pending } = useRun();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>, on = true;
    const poll = async () => { try { const r = await fetch(`/api/jobs/${id}`, { cache: "no-store" }), b = await r.json(); if (!on) return; if (!r.ok) { setErr(b.error); return; } setErr(""); set(b); if (["QUEUED", "RUNNING"].includes(b.status)) t = setTimeout(poll, 1500); } catch { if (on) { setErr("Connection lost. The scan continues on the server."); t = setTimeout(poll, 5000); } } };
    poll(); return () => { on = false; clearTimeout(t); };
  }, [id, n]);
  if (!j) return <p className="py-16 text-center text-muted" role="status">{err || "Loading progress…"}</p>;
  const live = ["QUEUED", "RUNNING"].includes(j.status), report = j.kind === "screening" ? `/suppliers/${j.supplier.id}` : `/validation/${j.supplier.id}`, cur = j.stages.flatMap((s) => s.tasks).find((t) => t.status === "running")?.label;
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]"><div className="space-y-5"><Card>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-semibold">{j.supplier.name}</h1><p className="text-sm text-muted">{j.kind === "screening" ? "Supplier screening" : "Supplier validation"}</p></div><Status v={j.status} big /></div>
    <div className="mt-5" aria-live="polite"><div className="mb-2 flex justify-between gap-4 text-sm"><span className="min-w-0">{j.waiting ? `Paused for ${j.waiting}s because of a rate limit or retry` : live ? cur ?? "Waiting for the next step" : j.status === "COMPLETED" ? "All steps finished" : j.error ?? "Stopped. Completed steps are saved."}</span><span className="num shrink-0 text-muted">{j.done} of {j.total} steps</span></div><div className="h-2 overflow-hidden rounded-full bg-accent/20"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(j.done / j.total) * 100}%` }} /></div>{live && <p className="mt-2 text-[13px] text-muted">You can leave this page. New steps are added as pages and brands are found.</p>}</div>
    <div className="mt-5 flex flex-wrap gap-2">{j.status === "COMPLETED" && <Link className={btn("primary")} href={report}>Open the report</Link>}{!live && j.status !== "COMPLETED" && canRun && <button className={btn("primary")} disabled={pending} onClick={() => run(() => resumeJob(id), { done: () => again(n + 1) })}>Continue from here</button>}{live && canRun && <button className={btn("danger")} disabled={pending} onClick={() => run(() => cancelJob(id), { success: "Scan cancelled. Completed steps are saved.", done: () => again(n + 1) })}>Cancel scan</button>}{j.status !== "COMPLETED" && <Link className={btn()} href={`/suppliers/${j.supplier.id}`}>Supplier record</Link>}</div>{err && <p role="alert" className="mt-3 text-sm text-warn">{err}</p>}
  </Card>
    <Card title="Research steps"><ol className="space-y-5">{j.stages.map((s) => <li key={s.name}><p className={cn("flex items-center gap-2.5 font-medium", s.status === "pending" && "text-muted")}><Ic s={s.status} />{s.name}</p><ul className="ml-2 mt-2 space-y-1.5 border-l border-line pl-5 text-sm">{s.tasks.map((t, i) => <li key={i} className="flex items-start gap-2"><span className="mt-0.5 shrink-0"><Ic s={t.status} /></span><span className={cn("min-w-0 break-words", t.status === "pending" && "text-muted")}>{t.label}{t.error && <span className="block text-[13px] text-muted">{t.error}</span>}</span></li>)}</ul></li>)}</ol></Card></div>
    <div className="space-y-5">{!!j.limitations.length && <Card title="Limits of this research"><List items={j.limitations} none="" icon="bad" /></Card>}<Games /></div></div>;
}
