"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { startScreening } from "@/app/actions";
import { Dialog, useRun } from "./client";
import { btn, Field } from "./ui";
export const TYPES = ["Distributor", "Wholesaler", "Manufacturer", "Importer", "Brand Owner", "Other"];
export function ScreenForm({ countries, supplier }: { countries: string[]; supplier?: { id: string; name: string } }) {
  const { run, pending } = useRun(), r = useRouter(), ref = useRef<HTMLFormElement>(null), [dup, setDup] = useState<{ id: string; date: string | null; text: string } | null>(null), [err, setErr] = useState("");
  const go = (force?: string) => { setErr(""); const f = new FormData(ref.current!); if (force) f.set("force", force); const file = f.get("catalogue"); if (file instanceof File && file.size > 3_500_000) { setErr("The catalogue is larger than 3.5 MB. Split it or save it as CSV."); return; } run(() => startScreening(f), { done: (d) => r.push(`/jobs/${d.job}`), error: (x) => { if (x.duplicate) setDup({ ...x.duplicate, text: x.error }); else setErr(x.error); return true; } }); };
  return <form ref={ref} onSubmit={(e) => { e.preventDefault(); go(); }} className="space-y-5">
    {supplier ? <input type="hidden" name="supplier_id" value={supplier.id} /> : <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Supplier name"><input name="name" required maxLength={200} className="field" /></Field>
      <Field label="Website"><input name="website" placeholder="example.com" maxLength={500} className="field" /></Field>
      <Field label="Country"><select name="country" className="field" defaultValue=""><option value="">Not known</option>{["United States", ...countries.filter((c) => c !== "United States")].map((c) => <option key={c}>{c}</option>)}</select></Field>
      <Field label="Supplier type"><select name="supplier_type" className="field">{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Contact person (optional)"><input name="contact_person" maxLength={200} className="field" /></Field>
      <Field label="Contact email (optional)"><input name="contact_email" type="email" className="field" /></Field></div>}
    <Field label="Brand list (optional)" hint="One brand per line, or separated by commas."><textarea name="brands" rows={4} maxLength={60000} className="field" /></Field>
    <Field label="Catalogue (optional)" hint="CSV, XLSX or PDF up to 3.5 MB. A Brand column is detected automatically."><input name="catalogue" type="file" accept=".csv,.tsv,.xlsx,.pdf" className="field text-sm file:mr-3 file:rounded-md file:border-0 file:bg-raised file:px-3 file:py-1 file:text-text" /></Field>
    {!supplier && <Field label="Notes (optional)"><textarea name="notes" rows={2} maxLength={5000} className="field" /></Field>}
    {err && <p role="alert" className="text-sm text-bad">{err}</p>}
    <button disabled={pending} className={btn("primary", "px-6 py-2.5")}>{pending ? "Starting…" : supplier ? "Scan again" : "Start screening"}</button>
    <Dialog open={!!dup} onOpenChange={(o) => !o && setDup(null)} title="This supplier already exists" description={dup?.text}><p className="mb-5 text-sm">A new scan keeps the old report in the history.</p><div className="flex flex-wrap justify-end gap-2"><Link className={btn()} href={`/suppliers/${dup?.id}`}>Open the record</Link><button type="button" className={btn("primary")} disabled={pending} onClick={() => go(dup!.id)}>Scan again</button></div></Dialog>
  </form>;
}
