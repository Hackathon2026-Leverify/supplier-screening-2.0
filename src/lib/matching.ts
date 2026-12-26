export type MatchType = "EXACT" | "SPELLING_VARIATION" | "ALTERNATIVE_NAME" | "POSSIBLE_FALSE_MATCH";
export type Match = { type: MatchType; confidence: number };
const SUFFIX = new Set(["inc", "llc", "ltd", "limited", "corp", "corporation", "co", "company", "gmbh", "sa", "srl", "spa", "bv", "plc", "brand", "brands"]);
export function tokens(name: string): string[] {
  const t = name.normalize("NFKD").replace(/[\u0300-\u036f™®©]/g, "").toLowerCase().replace(/[&+]/g, " and ").replace(/['’`.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  const core = [...t];
  while (core.length > 1 && SUFFIX.has(core[core.length - 1])) core.pop();
  if (core.length > 1 && core[0] === "the") core.shift();
  return core;
}
export const normalizeBrand = (name: string) => tokens(name).join("") || name.trim().toLowerCase();
const rows = [new Uint8Array(256), new Uint8Array(256), new Uint8Array(256)];
/** Edit distance counting adjacent swaps as one edit. Stops early and returns limit + 1 once the limit is passed. */
export function distance(a: string, b: string, limit = 100): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  if (a.length > 250 || b.length > 250) return a === b ? 0 : limit + 1;
  let [prev2, prev, cur] = rows;
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const ca = a.charCodeAt(i - 1); let low = (cur[0] = i);
    for (let j = 1; j <= b.length; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = prev[j - 1] + (ca === cb ? 0 : 1);
      if (prev[j] + 1 < v) v = prev[j] + 1;
      if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb && prev2[j - 2] + 1 < v) v = prev2[j - 2] + 1;
      cur[j] = v; if (v < low) low = v;
    }
    if (low > limit) return limit + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[b.length];
}
type Prepared = { norm: string; toks: string[]; digits: string };
const prepare = (name: string): Prepared => { const toks = tokens(name), norm = toks.join("") || name.trim().toLowerCase(); return { norm, toks, digits: norm.replace(/\D/g, "") }; };
export const compareBrands = (wanted: { name: string; aliases?: string[] }, found: string): Match | null => compare(prepare(wanted.name), (wanted.aliases ?? []).map(normalizeBrand), prepare(found));
function compare(w: Prepared, aliases: string[], f: Prepared): Match | null {
  const a = w.norm, b = f.norm;
  if (!a || !b) return null;
  if (a === b) return { type: "EXACT", confidence: 100 };
  if (aliases.includes(b)) return { type: "ALTERNATIVE_NAME", confidence: 95 };
  const max = Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) <= 3) {
    const d = distance(a, b, Math.max(1, Math.floor(max * 0.17))), ratio = 1 - d / max;
    // Different digits usually mean a different product line, not a typo.
    const digits = w.digits !== f.digits;
    if (!digits && max >= 6 && ratio >= 0.83) return { type: "SPELLING_VARIATION", confidence: Math.round(ratio * 95) };
    if (max >= 4 && d === 1) return { type: "POSSIBLE_FALSE_MATCH", confidence: Math.round(ratio * 65) };
  }
  const ta = w.toks, tb = f.toks;
  const [s, l] = ta.length < tb.length ? [ta, tb] : [tb, ta];
  if (s.length < l.length && s.join("").length >= 3 && s.every((t, i) => l[i] === t)) return { type: "POSSIBLE_FALSE_MATCH", confidence: Math.round(35 + 30 * (s.length / l.length)) };
  return null;
}
const grams = (s: string) => { const p = `^${s}$`, out = new Set<string>(); for (let i = 0; i < p.length - 1; i++) out.add(p.slice(i, i + 2)); return out; };
/** Candidate index, so thousands of brands do not need comparing pair by pair. */
export class BrandIndex<T extends { name: string }> {
  private byGram = new Map<string, number[]>(); private byNorm = new Map<string, number[]>(); private byFirst = new Map<string, number[]>();
  private push(m: Map<string, number[]>, k: string, i: number) { const l = m.get(k); l ? l.push(i) : m.set(k, [i]); }
  private counts: Uint16Array; private prepared: Prepared[];
  constructor(private items: T[]) {
    this.counts = new Uint16Array(items.length);
    this.prepared = items.map((it) => prepare(it.name));
    this.prepared.forEach(({ norm: n, toks }, i) => {
      this.push(this.byNorm, n, i); this.push(this.byFirst, toks[0] ?? n, i);
      for (const g of grams(n)) this.push(this.byGram, g, i);
    });
  }
  find(w: { name: string; aliases?: string[] }): { item: T; match: Match }[] {
    const p = prepare(w.name), aliases = (w.aliases ?? []).map(normalizeBrand), cand = new Set<number>(), n = p.norm, gs = grams(n), touched: number[] = [];
    for (const k of [n, ...aliases]) this.byNorm.get(k)?.forEach((i) => cand.add(i));
    this.byFirst.get(p.toks[0] ?? n)?.forEach((i) => cand.add(i));
    for (const g of gs) for (const i of this.byGram.get(g) ?? []) if (this.counts[i]++ === 0) touched.push(i);
    // One edit changes at most three bigrams, and matches allow roughly one edit per six letters.
    const need = Math.max(1, gs.size - 3 * Math.max(1, Math.floor((n.length + 3) * 0.17)));
    for (const i of touched) { if (this.counts[i] >= need) cand.add(i); this.counts[i] = 0; }
    const out: { item: T; match: Match }[] = [];
    for (const i of cand) { const m = compare(p, aliases, this.prepared[i]); if (m) out.push({ item: this.items[i], match: m }); }
    return out.sort((x, y) => y.match.confidence - x.match.confidence);
  }
}
/** Only exact names and aliases entered by the team are confirmed without a person. */
export const initialStatus = (m: Match) => (m.type === "EXACT" || m.type === "ALTERNATIVE_NAME" ? "CONFIRMED" : "NEEDS_REVIEW");
