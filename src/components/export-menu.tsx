import { Download } from "lucide-react";
import { btn } from "./ui";
export function ExportMenu({ type, params = {}, pdf }: { type: string; params?: Record<string, string | undefined>; pdf?: boolean }) {
  const q = (format: string) => `/api/export/${type}?${new URLSearchParams(Object.entries({ ...params, tab: undefined, page: undefined, format }).filter(([, v]) => v) as [string, string][])}`;
  return <span className="flex items-center gap-1.5"><Download className="size-4 text-muted" aria-hidden />{[...(pdf ? ["pdf"] : []), "xlsx", "csv"].map((f) => <a key={f} download href={q(f)} aria-label={`Export ${type} as ${f.toUpperCase()}`} className={btn("ghost", "px-2.5 py-1 text-[13px]")}>{{ pdf: "PDF", xlsx: "Excel", csv: "CSV" }[f]}</a>)}</span>;
}
