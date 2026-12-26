"use client";
import { createContext, useCallback, useContext, useState, useTransition } from "react";
import { Dialog as D } from "radix-ui";
import { X, CheckCircle2, AlertTriangle, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import { btn } from "./ui";
type T = { id: number; text: string; bad?: boolean };
const Ctx = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(Ctx);
let n = 0;
export function Toaster({ children }: { children: React.ReactNode }) {
  const [list, set] = useState<T[]>([]);
  const push = useCallback((text: string, bad?: boolean) => { const id = ++n; set((l) => [...l.slice(-2), { id, text, bad }]); setTimeout(() => set((l) => l.filter((x) => x.id !== id)), bad ? 9000 : 4500); }, []);
  return <Ctx.Provider value={push}>{children}<div aria-live="polite" className="fixed inset-x-4 bottom-4 z-[70] flex flex-col items-center gap-2 sm:left-auto sm:right-6 sm:items-end">{list.map((t) => <div key={t.id} role={t.bad ? "alert" : "status"} className="rise flex max-w-md items-start gap-2.5 rounded-lg border border-line bg-raised px-4 py-3 text-sm shadow-xl">{t.bad ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" />}<span>{t.text}</span><button aria-label="Dismiss" onClick={() => set((l) => l.filter((x) => x.id !== t.id))}><X className="mt-0.5 size-4 text-muted" /></button></div>)}</div></Ctx.Provider>;
}
type R = { ok: true; data?: any } | { ok: false; error: string; duplicate?: any };
export function useRun() {
  const [pending, start] = useTransition(), toast = useToast();
  const run = (fn: () => Promise<R>, o: { success?: string | ((d: any) => string); done?: (d: any) => void; error?: (r: any) => boolean | void } = {}) => start(async () => {
    try {
      const r = await fn();
      if (r.ok) { if (o.success) toast(typeof o.success === "string" ? o.success : o.success(r.data)); o.done?.(r.data); } else if (!o.error?.(r)) toast(r.error, true);
    } catch (e) { if (String((e as any)?.digest ?? "").startsWith("NEXT_")) throw e; toast("Could not reach the server. Check your connection and try again.", true); }
  });
  return { run, pending };
}
export function Dialog({ trigger, title, description, children, open, onOpenChange, wide }: { trigger?: React.ReactNode; title: string; description?: string; children: React.ReactNode | ((close: () => void) => React.ReactNode); open?: boolean; onOpenChange?: (o: boolean) => void; wide?: boolean }) {
  const [own, setOwn] = useState(false), isOpen = open ?? own, set = onOpenChange ?? setOwn;
  return <D.Root open={isOpen} onOpenChange={set}>{trigger && <D.Trigger asChild>{trigger}</D.Trigger>}<D.Portal><D.Overlay className="fixed inset-0 z-50 bg-[#030a16]/75" /><D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("rise fixed inset-x-3 top-[6vh] z-50 mx-auto max-h-[88vh] max-w-lg overflow-y-auto rounded-xl border border-line bg-surface p-6 shadow-2xl", wide && "max-w-2xl")}><div className="mb-4 flex items-start justify-between gap-4"><div><D.Title className="text-lg font-semibold">{title}</D.Title>{description && <D.Description className="mt-1 text-sm text-muted">{description}</D.Description>}</div><D.Close aria-label="Close" className="rounded p-1 text-muted hover:text-text"><X className="size-5" /></D.Close></div>{typeof children === "function" ? children(() => set(false)) : children}</D.Content></D.Portal></D.Root>;
}
export function Confirm({ trigger, title, description, label, action, success, done }: { trigger: React.ReactNode; title: string; description: string; label: string; action: () => Promise<R>; success: string; done?: () => void }) {
  const { run, pending } = useRun();
  return <Dialog trigger={trigger} title={title} description={description}>{(close) => <div className="flex justify-end gap-2"><button className={btn("plain")} onClick={close}>Cancel</button><button className={btn("danger")} disabled={pending} onClick={() => run(action, { success, done: () => { close(); done?.(); } })}>{label}</button></div>}</Dialog>;
}
export const CopyText = ({ text }: { text: string }) => { const t = useToast(); return <div className="flex items-center gap-2 rounded-lg border border-line bg-ink px-3 py-2"><code className="min-w-0 flex-1 break-all">{text}</code><button className={btn("ghost", "px-2 py-1")} onClick={() => navigator.clipboard.writeText(text).then(() => t("Copied"), () => t("Could not copy. Select the text instead.", true))}><Copy className="size-4" />Copy</button></div>; };
