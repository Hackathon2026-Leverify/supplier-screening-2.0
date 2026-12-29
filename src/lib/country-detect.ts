import { countryCode, countryName } from "./countries";

/** How the supplier's country was worked out. "sure" needs a checked quote or two independent signs that agree. */
export type Detected = { country: string; sure: boolean; basis: string };

/** Endings such as .co, .io, .me and .tv are used worldwide, so they say nothing about the country. */
const TLD: Record<string, string> = { uk: "GB", ...Object.fromEntries("de fr it es pt nl be at ch dk se no fi pl cz sk hu ro bg gr hr si ee lv lt ie cy lu mt is ua ru by tr il ae sa in pk cn hk tw jp kr sg my th vn id ph au nz za eg ng ke mx br ar cl pe ca us".split(" ").map((c) => [c, c.toUpperCase()])) };
const DIAL: Record<string, string> = { "44": "GB", "49": "DE", "33": "FR", "39": "IT", "34": "ES", "351": "PT", "31": "NL", "32": "BE", "43": "AT", "41": "CH", "45": "DK", "46": "SE", "47": "NO", "358": "FI", "48": "PL", "420": "CZ", "421": "SK", "36": "HU", "40": "RO", "359": "BG", "30": "GR", "385": "HR", "386": "SI", "372": "EE", "371": "LV", "370": "LT", "353": "IE", "357": "CY", "352": "LU", "356": "MT", "380": "UA", "90": "TR", "972": "IL", "971": "AE", "966": "SA", "91": "IN", "92": "PK", "86": "CN", "852": "HK", "886": "TW", "81": "JP", "82": "KR", "65": "SG", "60": "MY", "66": "TH", "84": "VN", "61": "AU", "64": "NZ", "27": "ZA", "52": "MX", "55": "BR" };
const STATES = "AL|AK|AZ|AR|CA|CO|CT|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const US_ADDRESS = new RegExp(`[A-Z][A-Za-z.]+,?\\s+(?:${STATES})\\.?,?\\s+\\d{5}(?:-\\d{4})?\\b`);
/** Google's own address, which website templates leave on other companies' pages. */
const TEMPLATE = /mountain view,?\s+ca\.?,?\s+94043/gi;
const TOLL_FREE = /(?:^|[^\d+])(?:1[\s.-]?)?\(?8(?:00|33|44|55|66|77|88)\)?[\s.-]\d{3}[\s.-]?\d{4}\b/;

export function detectCountry(i: { headquarters?: { quote: string } | null; aiCountry?: string | null; registry?: { exact: boolean; country: string }[]; domain?: string | null; text: string }): Detected | null {
  const ai = countryCode(i.aiCountry);
  if (i.headquarters && ai) return { country: countryName(ai)!, sure: true, basis: `the supplier's pages say “${i.headquarters.quote.slice(0, 120)}”` };
  const signs = new Map<string, string[]>(), add = (c: string | null | undefined, why: string) => { if (c) signs.set(c, [...(signs.get(c) ?? []), why]); };
  const reg = [...new Set((i.registry ?? []).filter((r) => r.exact).map((r) => countryCode(r.country)).filter(Boolean))];
  if (reg.length === 1) add(reg[0], "a legal entity record with the same name");
  const end = i.domain?.split(".").at(-1)?.toLowerCase();
  if (end) add(TLD[end], `its .${end} web address`);
  // The calling code seen most often wins, because pages may also list a few foreign offices.
  const codes = new Map<string, number>();
  for (const m of i.text.matchAll(/(?:\+|\b00)(\d{1,3})(?=[\s.()-]*\d)/g)) for (let n = 3; n > 0; n--) { const c = DIAL[m[1].slice(0, n)]; if (c && m[1].length >= n) { codes.set(c, (codes.get(c) ?? 0) + 1); break; } }
  const top = [...codes].sort((a, b) => b[1] - a[1]);
  if (top.length && (top.length === 1 || top[0][1] > top[1][1])) add(top[0][0], "the phone number on its website");
  if (i.text.replace(TEMPLATE, "").search(US_ADDRESS) >= 0) add("US", "a US address on its website");
  if (TOLL_FREE.test(i.text)) add("US", "a US toll-free number on its website");
  // An unchecked AI answer can support another sign, but never counts alone.
  if (ai && signs.size) add(ai, "the AI's reading of its pages");
  const rank = [...signs].sort((a, b) => b[1].length - a[1].length);
  if (!rank.length || (rank[1] && rank[1][1].length === rank[0][1].length)) return null;
  const [code, why] = rank[0];
  return { country: countryName(code)!, sure: why.length >= 2, basis: why.length > 1 ? `${why.slice(0, -1).join(", ")} and ${why.at(-1)}` : why[0] };
}
