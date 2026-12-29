import Papa from "papaparse";
import { cleanBrand } from "./html";
import type { UploadedBrand } from "./screening";
export const MAX_FILE = 3_500_000;
/** Reject spreadsheets that would expand to an unreasonable size. */
export function zipSize(b: Buffer) {
  let total = 0;
  for (let i = b.indexOf("PK\x01\x02", 0, "latin1"); i >= 0 && i + 46 <= b.length; i = b.indexOf("PK\x01\x02", i + 46, "latin1")) total += b.readUInt32LE(i + 24);
  return total;
}
export async function readTable(file: File): Promise<string[][]> {
  if (file.size > MAX_FILE) throw new Error("The file is larger than 3.5 MB. Split it or save it as CSV.");
  const buf = Buffer.from(await file.arrayBuffer());
  if (/\.xlsx$/i.test(file.name)) {
    if (buf.subarray(0, 2).toString("latin1") !== "PK") throw new Error("This is not a valid .xlsx file.");
    if (zipSize(buf) > 80_000_000) throw new Error("The spreadsheet is too large when opened. Save it as CSV and split it.");
    const { default: read } = await import("read-excel-file/node");
    const sheets = (await read(buf)) as unknown as { data: unknown[][] }[];
    return sheets.flatMap((s) => s.data).slice(0, 100000).map((r) => r.map((c) => (c == null ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)).trim()));
  }
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    if (buf.includes(0)) throw new Error("This does not look like a text file.");
    return (Papa.parse<string[]>(buf.toString("utf8").replace(/^\uFEFF/, ""), { skipEmptyLines: true }).data).slice(0, 100000).map((r) => r.map((c) => String(c).trim()));
  }
  throw new Error("Use a .csv or .xlsx file. Older .xls files must be saved as .xlsx first.");
}
const headerAt = (rows: string[][], re: RegExp) => { for (let i = 0; i < Math.min(10, rows.length); i++) { const c = rows[i].findIndex((x) => re.test(x)); if (c >= 0) return { row: i, col: c }; } return null; };
/** Brands and row counts from a catalogue, or its text when no brand column exists. */
export async function readCatalogue(file: File): Promise<{ brands: UploadedBrand[]; text: string }> {
  if (/\.pdf$/i.test(file.name)) {
    if (file.size > MAX_FILE) throw new Error("The file is larger than 3.5 MB.");
    const { extractText } = await import("unpdf");
    const { text } = await extractText(new Uint8Array(await file.arrayBuffer()), { mergePages: true });
    if (!text.trim()) throw new Error("This PDF has no readable text. It may be a scan. Paste the brand list instead.");
    return { brands: [], text: text.slice(0, 100000) };
  }
  const rows = await readTable(file), h = headerAt(rows, /^(brand|brand ?name|brands|manufacturer|mfr|mfg|make|vendor|label)s?$/i);
  if (!h) {
    // One value per line is a brand list.
    if (rows.length && rows.every((r) => r.filter(Boolean).length <= 1)) return { brands: count(rows.map((r) => r.find(Boolean) ?? "")), text: "" };
    return { brands: [], text: rows.map((r) => r.filter(Boolean).join(" | ")).join("\n").slice(0, 100000) };
  }
  return { brands: count(rows.slice(h.row + 1).map((r) => r[h.col] ?? "")), text: "" };
}
function count(names: string[]): UploadedBrand[] {
  const m = new Map<string, UploadedBrand>();
  for (const n of names) { const c = cleanBrand(n); if (!c) continue; const k = c.toLowerCase(), o = m.get(k); o ? o.count++ : m.set(k, { name: c, count: 1 }); }
  return [...m.values()].slice(0, 1000);
}
/** Supplier names and website cells from an uploaded list. Without column titles, the column with the web addresses is found by its content. */
export function supplierRows(rows: string[][]): { name: string; website: string }[] {
  const h = headerAt(rows, /^((supplier|company|vendor|distributor)('s)? ?)?(web ?-?site|web|url|domain|link|site)( ?(link|url|address|name))?$/i);
  let w = h?.col ?? -1, from = h ? h.row + 1 : 0, n = -1;
  if (h) { const t = rows[h.row]; n = t.findIndex((c) => /^(supplier|company|vendor|distributor|business)('s)? ?name$|^name$/i.test(c)); if (n < 0) n = t.findIndex((c, i) => i !== w && /^(suppliers?|company|vendor|distributor)$/i.test(c)); }
  else {
    const score = (c: number) => rows.slice(0, 50).filter((r) => /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(r[c] ?? "")).length, cols = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
    for (let c = 0, best = 0; c < Math.min(cols, 50); c++) { const s = score(c); if (s > best) { best = s; w = c; } }
    if (w < 0) throw new Error("No website column was found. Add a column titled Website.");
  }
  if (n < 0) n = rows.slice(from, from + 1)[0]?.findIndex((c, i) => i !== w && /[a-z]{2}/i.test(c)) ?? -1;
  return rows.slice(from).map((r) => ({ name: (n < 0 ? "" : r[n] ?? "").trim(), website: (r[w] ?? "").trim() })).filter((r) => r.name || r.website);
}
export type WantedRow = { name: string; category?: string; subcategory?: string; website?: string; priority?: string; marketplace?: string; notes?: string; status?: string; aliases?: string };
const COLS: Record<keyof WantedRow, RegExp> = { name: /^(brand|brand ?name|name|brands)$/i, category: /^(product )?category$/i, subcategory: /^sub-? ?category$/i, website: /^(brand )?(website|url|site)$/i, priority: /^priority$/i, marketplace: /^(target )?marketplace$/i, notes: /^(additional )?notes?$/i, status: /^status$/i, aliases: /^(aliases|alternative names?|also known as)$/i };
export function wantedRows(rows: string[][]): WantedRow[] {
  const h = headerAt(rows, COLS.name);
  if (!h) return rows.map((r) => ({ name: r.find(Boolean) ?? "" })).filter((r) => r.name);
  const map = Object.entries(COLS).map(([k, re]) => [k, rows[h.row].findIndex((c) => re.test(c))] as const).filter(([, i]) => i >= 0);
  return rows.slice(h.row + 1).map((r) => Object.fromEntries(map.map(([k, i]) => [k, r[i] ?? ""])) as WantedRow).filter((r) => r.name);
}
