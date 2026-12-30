import Papa from "papaparse";
import { evaluations, listMatches, listSuppliers, listWanted, supplierDetail, type Params } from "./queries";
import { query, wsParam } from "./db";
import type { Workspace } from "./permissions";
import { CHECKS } from "./checks";
const FIT: Record<string, string> = { SELLABLE: "Can sell", CHECK: "Check first", BLOCKED: "Not suitable", UNKNOWN: "Unknown" };
export type Table = { title: string; columns: string[]; rows: (string | number | null)[][] };
const d = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : "");
const join = (a: any) => (Array.isArray(a) ? a.join("; ") : "");
const ALL = 100000;
/** Confirmed wishlist brands per supplier, high priority first. The same brand found twice is listed once. */
async function matchedBrands(supplierIds: string[]): Promise<Map<string, string>> {
  const rows = await query<{ id: string; names: string }>("select x.supplier_id id,string_agg(x.name,', ' order by x.rank,lower(x.name)) names from (select distinct b.supplier_id,w.id,w.name,case w.priority when 'High' then 0 when 'Medium' then 1 else 2 end rank from brand_matches m join supplier_brands b on b.id=m.supplier_brand_id join wanted_brands w on w.id=m.wanted_brand_id where m.status='CONFIRMED' and b.supplier_id=any($1::uuid[])) x group by 1", [supplierIds]);
  return new Map(rows.map((r) => [r.id, r.names]));
}
export async function tables(ws: Workspace, type: string, f: Params): Promise<Table[] | null> {
  if (type === "suppliers") { const { rows } = await listSuppliers(ws, { ...f, page: "1" }, ALL), names = await matchedBrands(rows.map((s) => s.id)); return [{ title: "Suppliers", columns: ["Supplier", "Website", "Country", "Type", "Overall score", "Credibility", "Verdict", "Wishlist brands possible", "Validation", "Decision", "Brands", "Confirmed matches", "Matched brands", "High-priority matches", "Screened", "Added by", "Date added"], rows: rows.map((s) => [s.name, s.website, s.country, s.supplier_type, s.overall_score, s.credibility_score, s.verdict, s.buy_count, s.validation_verdict ?? "Not validated", s.decision, s.brand_count, s.match_count, names.get(s.id) ?? "", s.high_matches, d(s.screened_at), s.added_name, d(s.created_at)]) }]; }
  if (type === "wishlist") return [{ title: "Wishlist", columns: ["Brand", "Category", "Subcategory", "Website", "Priority", "Marketplace", "Status", "Aliases", "Notes", "Date added", "Confirmed suppliers", "Uncertain matches"], rows: (await listWanted(ws, { ...f, page: "1" }, ALL)).rows.map((w) => [w.name, w.category, w.subcategory, w.website, w.priority, w.marketplace, w.status, join(w.aliases), w.notes, d(w.created_at), w.confirmed, w.uncertain]) }];
  if (type === "matches") return [{ title: "Brand matches", columns: ["Brand", "Priority", "Found as", "Supplier", "Country", "Website", "Match type", "Confidence %", "Status", "Brand score", "Brand verdict", "Supplier verdict", "Credibility", "Screened"], rows: (await listMatches(ws, { ...f, page: "1" }, ALL)).rows.map((m) => [m.brand, m.priority, m.found_name, m.supplier, m.country, m.website, m.match_type, m.confidence, m.status, m.brand_score, m.brand_verdict, m.supplier_verdict, m.credibility_score, d(m.screened_at)]) }];
  if (type === "research") return [{ title: "Research sources", columns: ["Supplier", "Source type", "Title", "URL", "Search query", "Retrieved (UTC)"], rows: (await query(`select s.name,r.source_type,r.title,r.url,r.query,r.retrieved_at from research_sources r join suppliers s on s.id=r.supplier_id where s.workspace is not distinct from $1::uuid ${f.id ? "and s.id=$2" : ""} order by r.retrieved_at desc limit ${ALL}`, f.id ? [wsParam(ws), f.id] : [wsParam(ws)])).map((r) => [r.name, r.source_type, r.title, r.url, r.query, new Date(r.retrieved_at).toISOString()]) }];
  if (type === "supplier" || type === "validation") {
    const s = await supplierDetail(ws, f.id ?? ""); if (!s) return null;
    const src: Table = { title: "Sources", columns: ["Type", "Title", "URL", "Retrieved (UTC)"], rows: s.sources.map((r: any) => [r.source_type, r.title, r.url, new Date(r.retrieved_at).toISOString()]) };
    if (type === "validation") { const v = s.validation; if (!v) return null; return [
      { title: "Validation", columns: ["Field", "Value"], rows: [["Supplier", s.supplier.name], ["Verdict", v.verdict], ["Reason", v.summary.reason], ["Validated", d(v.created_at)], ["Requested brands", join(v.requested_brands)], ["Limitations", join(v.limitations)]] },
      { title: "Checks", columns: ["No.", "Check", "Category", "Status", "Confidence", "Explanation", "Evidence", "Source URLs", "Recommended action", "Changed by", "Change reason"], rows: v.checks.map((c: any) => [c.number, CHECKS[c.number - 1].name, CHECKS[c.number - 1].category, c.status, c.confidence, c.explanation, c.evidence.map((e: any) => `“${e.quote}”`).join(" "), join(c.evidence.map((e: any) => e.url)), c.recommended_action, c.overridden_name, c.override_reason]) }, src]; }
    const sc = s.screening; if (!sc) return null;
    return [
      { title: "Summary", columns: ["Field", "Value"], rows: [["Supplier", s.supplier.name], ["Website", s.supplier.website], ["Country", s.supplier.country], ["Verdict", sc.verdict], ["Overall score", sc.overall_score], ["Credibility (of 10)", sc.credibility_score], ["Explanation", sc.report.explanation], ["Amazon US selling fit", sc.report.usFit?.summary ?? "Not checked in this report"], ["Matched wishlist brands", (await matchedBrands([s.supplier.id])).get(s.supplier.id) ?? "None"], ["Wishlist brands you can buy", sc.report.buyable?.map((x: any) => `${x.name} (${x.category})`).join(", ")], ["Wishlist brands to avoid", sc.report.avoid?.join(", ")], ["Positive findings", join(sc.report.positives)], ["Negative findings", join(sc.report.negatives)], ["Unverified", join(sc.report.unverified)], ["Next steps", join(sc.report.nextSteps)], ["Limitations", join(sc.limitations)], ["Decision", s.supplier.decision], ["Screened", d(sc.created_at)]] },
      ...(sc.report.usFit ? [{ title: "US selling fit", columns: ["Category", "Result", "Brands", "Reason", "Guidance URL"], rows: sc.report.usFit.rows.map((r: any) => [r.category, FIT[r.status], r.brands.join(", ") + (r.count > r.brands.length && r.brands.length ? ` and ${r.count - r.brands.length} more` : ""), r.reason, r.url ?? null]) }] : []),
      { title: "Brand portfolio", columns: ["Brand", "Category", "Score", "Verdict", "Portfolio /30", "Geographic /20", "Technical /20", "Amazon US /20", "Risk /10", "Wishlist priority", "Explanation", "US risks", "Selling in the US", "Unverified", "Next steps", "Source URL"], rows: (await evaluations(sc.id)).map((e) => [e.name, e.facts.category, e.score, e.verdict, e.portfolio, e.geographic, e.technical, e.amazon, e.risk, e.wanted_priority, e.details.override ? `Changed by ${e.details.override.by}: ${e.details.override.reason}` : e.details.explanation, e.details.usSelling?.risks?.join(", "), e.details.usSelling ? [e.details.usSelling.headline, ...e.details.usSelling.points].join(" ") : null, join(e.details.unverified), join(e.details.nextSteps), e.source_url]) }, src];
  }
  return null;
}
/** Text that a spreadsheet would run as a formula is stored as plain text. */
export const safeCell = (v: string | number | null) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? "");
export const toCsv = (t: Table[]) => "\uFEFF" + t.map((x) => (t.length > 1 ? `${x.title}\r\n` : "") + Papa.unparse({ fields: x.columns, data: x.rows.map((r) => r.map(safeCell)) })).join("\r\n\r\n");
export async function toXlsx(t: Table[]): Promise<Buffer> {
  const { default: write } = await import("write-excel-file/node");
  const cell = (v: any) => (typeof v === "number" ? { value: v, type: Number } : { value: String(v ?? "").slice(0, 32000), type: String, wrap: true });
  const sheets = t.map((x) => ({ sheet: x.title.slice(0, 31), stickyRowsCount: 1, columns: x.columns.map((c, i) => ({ width: Math.min(60, Math.max(c.length + 2, ...x.rows.slice(0, 200).map((r) => Math.min(60, String(r[i] ?? "").length + 2)))) })), data: [x.columns.map((c) => ({ value: c, type: String, fontWeight: "bold" as const, backgroundColor: "#DCE8F7" })), ...x.rows.map((r) => r.map(cell))] }));
  return (await write(sheets as any)).toBuffer();
}
const latin = (s: unknown) => String(s ?? "").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").normalize("NFC").replace(/[^\x09\x0a\x20-\x7e\xa0-\xff]/g, "?");
export async function toPdf(ws: Workspace, type: string, f: Params): Promise<{ name: string; body: Buffer } | null> {
  const s = await supplierDetail(ws, f.id ?? ""), v = s?.validation, sc = s?.screening;
  if (!s || (type === "validation" ? !v : !sc)) return null;
  const { default: PDF } = await import("pdfkit");
  const doc = new PDF({ size: "LETTER", margin: 50, bufferPages: true, info: { Title: latin(`${s.supplier.name} report`) } }), chunks: Buffer[] = [];
  const done = new Promise<Buffer>((res) => { doc.on("data", (c: Buffer) => chunks.push(c)); doc.on("end", () => res(Buffer.concat(chunks))); });
  const C: Record<string, string> = { GO: "#0b7a3b", VERIFIED: "#0b7a3b", LIKELY: "#1f6fb2", CONDITIONAL: "#9a6200", "PROCEED WITH CAUTION": "#9a6200", WARNING: "#9a6200", UNVERIFIED: "#5b6675", "NOT APPLICABLE": "#5b6675", "NO-GO": "#b3261e", FAILED: "#b3261e" };
  const room = (h: number) => { if (doc.y + h > 720) doc.addPage(); };
  const h = (t: string) => { room(60); doc.moveDown(0.9).font("Helvetica-Bold").fontSize(13).fillColor("#12325c").text(latin(t), 50).moveDown(0.3); };
  const p = (t: unknown, o: { size?: number; color?: string; bold?: boolean; indent?: number } = {}) => doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(o.size ?? 9.5).fillColor(o.color ?? "#222b38").text(latin(t), 50 + (o.indent ?? 0), undefined, { width: 512 - (o.indent ?? 0) });
  const list = (a: string[], none: string) => (a?.length ? a : [none]).forEach((x) => { room(26); p(`•  ${x}`, { indent: 6 }); });
  const link = (url: string, indent = 12) => { room(14); doc.font("Helvetica").fontSize(8).fillColor("#1f5fa8").text(latin(url).slice(0, 150), 50 + indent, undefined, { width: 500 - indent, link: /^https?:/.test(url) ? encodeURI(decodeURI(url)) : undefined }); };
  doc.rect(0, 0, 612, 92).fill("#0b1f3d"); doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(19).text(latin(s.supplier.name), 50, 28, { width: 512, height: 24, ellipsis: true });
  doc.font("Helvetica").fontSize(9.5).fillColor("#b8cbe6").text(latin(`${type === "validation" ? "Supplier validation report" : "Supplier screening report"}  |  Research date ${d((type === "validation" ? v : sc)!.created_at)}  |  ${s.supplier.website ?? "No website"}  |  ${s.supplier.country ?? "Country unknown"}`), 50, 58, { width: 512 });
  doc.y = 108;
  if (type === "validation") {
    p(v.verdict, { size: 17, bold: true, color: C[v.verdict] }); p(v.summary.reason);
    let cat = "";
    for (const c of v.checks) {
      const def = CHECKS[c.number - 1]; if (def.category !== cat) h((cat = def.category));
      room(70); doc.moveDown(0.4); p(`${c.number}. ${def.name}`, { bold: true, size: 10 }); p(`${c.status}  |  ${c.confidence} confidence`, { size: 8.5, bold: true, color: C[c.status] }); p(c.explanation);
      for (const e of c.evidence.slice(0, 4)) { room(28); p(`"${e.quote.slice(0, 220)}"`, { size: 8.5, color: "#5b6675", indent: 12 }); link(e.url); }
      p(`Next: ${c.recommended_action}`, { size: 8.5 }); if (c.overridden_name || c.override_reason) p(`Changed from ${c.original_status} by ${c.overridden_name ?? "a former user"}: ${c.override_reason}`, { size: 8.5, color: "#5b6675" });
    }
    h("Limitations"); list(v.limitations, "None recorded.");
  } else {
    p(`${sc!.verdict}   ${sc!.overall_score}/100`, { size: 17, bold: true, color: C[sc!.verdict] }); p(`Credibility ${sc!.credibility_score}/10. ${sc!.report.explanation}`); if (sc!.report.buyable?.length) p(`Wishlist brands you can buy: ${sc!.report.buyable.map((x: any) => x.name).join(", ")}`, { bold: true }); if (sc!.report.avoid?.length) p(`Wishlist brands to avoid: ${sc!.report.avoid.join(", ")}`); if (sc!.override_reason) p(`Verdict changed from ${sc!.original_verdict}: ${sc!.override_reason}`);
    if (sc!.profile.description) { h("Company profile (AI summary of sources)"); p(sc!.profile.description); }
    if (sc!.report.usFit) { h("Can we sell it on Amazon US?"); p(sc!.report.usFit.summary); sc!.report.usFit.rows.slice(0, 20).forEach((r: any) => { room(30); p(`${r.category}: ${FIT[r.status]}`, { bold: true, size: 9 }); p(r.reason, { size: 8.5, color: "#5b6675" }); }); }
    h("Positive findings"); list(sc!.report.positives, "None recorded."); h("Negative findings"); list(sc!.report.negatives, "None recorded."); h("Unverified information"); list(sc!.report.unverified, "None recorded."); h("Recommended next steps"); list(sc!.report.nextSteps, "None.");
    h("Credibility evidence"); sc!.credibility.forEach((c: any) => { room(26); p(`${c.label} ${c.points}/${c.max}: ${c.reason}`); });
    const ev = await evaluations(sc!.id); h(`Brand scores (${ev.length})`);
    ev.slice(0, 150).forEach((e, i) => {
      room(44); doc.moveDown(0.35); p(`${e.name}   ${e.score}/100   ${e.verdict}`, { bold: true, size: 10, color: C[e.verdict] });
      p(`Portfolio ${e.portfolio}/30, geographic ${e.geographic}/20, technical ${e.technical}/20, Amazon US ${e.amazon}/20, risk ${e.risk}/10${e.wanted_priority ? `, ${e.wanted_priority.toLowerCase()}-priority wishlist brand` : ""}`, { size: 8.5 });
      p(e.details.override ? `Changed by ${e.details.override.by}: ${e.details.override.reason}` : e.details.explanation, { size: 8.5, color: "#5b6675" }); if (i < 40) [...e.details.negatives, ...e.details.unverified].slice(0, 4).forEach((x: string) => { room(24); p(`•  ${x}`, { size: 8.5, indent: 8 }); });
    });
    if (ev.length > 150) p(`${ev.length - 150} more brands are in the Excel export.`);
    h("Limitations"); list(sc!.limitations, "None recorded.");
  }
  h("Sources"); s.sources.slice(0, 80).forEach((x: any) => { room(30); p(`${x.title ?? x.url}  (${d(x.retrieved_at)})`, { size: 8.5 }); link(x.url, 0); });
  h("How to read this report"); p("Scores come from fixed rules applied to the collected evidence. AI is used to read sources, and its quotes are checked against the stored text. Missing evidence is marked unverified. This report supports a human decision and is not legal advice. Amazon approval must be checked in Seller Central.", { size: 8.5 });
  const n = doc.bufferedPageRange().count;
  for (let i = 0; i < n; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.font("Helvetica").fontSize(8).fillColor("#7a8696").text(`Supplier Intelligence Hub  |  Page ${i + 1} of ${n}`, 50, 765, { width: 512, align: "center", lineBreak: false }); }
  doc.end();
  return { name: s.supplier.name, body: await done };
}
