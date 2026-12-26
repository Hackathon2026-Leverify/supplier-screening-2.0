"use client";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { ExternalLink, Send } from "lucide-react";
import { clearChat } from "@/app/actions";
import { cn, safeHref } from "@/lib/cn";
import { btn } from "./ui";
type M = { id?: string; role: "user" | "assistant"; content: string; records?: { type: string; label: string; href: string }[] };
const ASK = ["Which suppliers carry the most brands from our wishlist?", "Which brands do we want but have not found suppliers for?", "Which suppliers have not completed validation?", "Show all suppliers with authorization concerns.", "What are the biggest risks in our supplier database?"];
/** Small Markdown subset. Only plain web links are allowed, and no HTML or images. */
function inline(t: string) {
  return t.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)|]+|(?<!\w)_[^_]+_(?!\w))/g).map((p, i) => {
    if (/^\*\*/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (/^`/.test(p)) return <code key={i}>{p.slice(1, -1)}</code>;
    if (/^_.*_$/.test(p)) return <span key={i} className="text-[13px] text-muted">{p.slice(1, -1)}</span>;
    const l = p.match(/^\[([^\]]+)\]\((.+)\)$/), u = l?.[2] ?? (/^https?:/.test(p) ? p : "");
    return safeHref(u) ? <a key={i} className="lnk break-all" href={u} target="_blank" rel="noopener noreferrer nofollow">{l?.[1] ?? u}</a> : <Fragment key={i}>{l?.[1] ?? p}</Fragment>;
  });
}
function Rich({ text }: { text: string }) {
  const out: React.ReactNode[] = [], lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    if (l.startsWith("|")) {
      const rows: string[][] = [];
      for (; i < lines.length && lines[i].trim().startsWith("|"); i++) if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      i--; out.push(<div key={i} className="overflow-x-auto rounded-lg border border-line"><table className="tbl text-[13px]"><thead><tr>{rows[0]?.map((c, k) => <th key={k} className="!px-3 !py-2">{inline(c)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="!px-3 !py-2">{inline(c)}</td>)}</tr>)}</tbody></table></div>);
    } else if (/^([-*]|\d+\.)\s/.test(l)) {
      const items: string[] = []; for (; i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i]); i++) items.push(lines[i].trim().replace(/^([-*]|\d+\.)\s+/, "")); i--;
      out.push(<ul key={i} className="list-disc space-y-1 pl-5">{items.map((x, k) => <li key={k}>{inline(x)}</li>)}</ul>);
    } else if (/^#+\s/.test(l)) out.push(<p key={i} className="font-semibold">{inline(l.replace(/^#+\s+/, ""))}</p>);
    else out.push(<p key={i}>{inline(l)}</p>);
  }
  return <div className="space-y-2.5 break-words">{out}</div>;
}
export function Chat({ compact }: { compact?: boolean }) {
  const [msgs, set] = useState<M[] | null>(null), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), end = useRef<HTMLDivElement>(null);
  useEffect(() => { fetch("/api/assistant").then((r) => r.json()).then((j) => set(j.messages ?? [])).catch(() => set([])); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs, busy]);
  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    setErr(""); setQ(""); setBusy(true); set((m) => [...(m ?? []), { role: "user", content: text }]);
    try {
      const r = await fetch("/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: text }) }), j = await r.json();
      if (!r.ok) throw new Error(j.error); set((m) => [...(m ?? []), { role: "assistant", ...j }]);
    } catch (e) { setErr((e as Error).message || "The assistant could not answer."); setQ(text); set((m) => m!.slice(0, -1)); } finally { setBusy(false); }
  };
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className={cn("min-h-0 flex-1 space-y-5 overflow-y-auto p-4", !compact && "sm:p-6")} aria-live="polite">
      {msgs?.length === 0 && <div><p className="mb-3 text-sm text-muted">Answers come from records in your database. Try one of these:</p><div className="flex flex-col items-start gap-2">{ASK.map((a) => <button key={a} onClick={() => send(a)} className="rounded-lg border border-line px-3 py-2 text-left text-sm transition-colors hover:bg-raised">{a}</button>)}</div></div>}
      {msgs?.map((m, i) => m.role === "user" ? <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-[#1d4f8f] px-4 py-2.5 text-sm">{m.content}</p> : <div key={i} className="text-sm"><Rich text={m.content} />{!!m.records?.length && <div className="mt-3 flex flex-wrap gap-1.5">{m.records.map((r) => r.type === "source" ? (safeHref(r.href) && <a key={r.href} href={safeHref(r.href)} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 rounded-md border border-line px-2 py-1 text-[13px] text-muted hover:text-text"><ExternalLink className="size-3 shrink-0" /><span className="truncate">{r.label}</span></a>) : <Link key={r.href} href={r.href} className="max-w-full truncate rounded-md bg-accent/15 px-2 py-1 text-[13px] text-accent-soft hover:bg-accent/25">{r.label}</Link>)}</div>}</div>)}
      {busy && <p className="text-sm text-muted">Looking through your records…</p>}{err && <p role="alert" className="text-sm text-bad">{err}</p>}<div ref={end} />
    </div>
    <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(q); }}><textarea aria-label="Your question" rows={compact ? 1 : 2} value={q} maxLength={2000} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(q); } }} placeholder="Ask about suppliers, brands or scores" className="field resize-none text-sm" /><button aria-label="Send" disabled={busy || !q.trim()} className={btn("primary", "px-3 py-2.5")}><Send className="size-4" /></button></form>
    {!compact && !!msgs?.length && <button className="self-start px-4 pb-3 text-[13px] text-muted hover:text-text" onClick={async () => { await clearChat(); set([]); }}>Clear conversation</button>}
  </div>;
}
