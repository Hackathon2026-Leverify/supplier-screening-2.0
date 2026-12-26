import { Parser } from "htmlparser2";

export type Page = { title: string; description: string; text: string; links: { url: string; text: string }[]; images: { alt: string; href: string | null }[]; blocked: boolean };
const SKIP = new Set(["script", "style", "noscript", "svg", "template", "iframe"]);
const BLOCK = new Set(["p", "div", "li", "br", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer", "td", "th", "option", "address", "ul", "nav", "a"]);

export function parseHtml(html: string, base: string): Page {
  let title = "", description = "", skip = 0, inTitle = false, passwordField = false, depth = 0;
  const text: string[] = [], links: Page["links"] = [], images: Page["images"] = [];
  let link: { url: string; text: string } | null = null;
  const abs = (h: string) => { try { const u = new URL(h, base); u.hash = ""; return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };
  const p = new Parser({
    onopentag(n, a) {
      depth++;
      if (SKIP.has(n)) skip++;
      if (n === "title") inTitle = true;
      if (n === "meta" && /^(og:)?description$/i.test(a.name || a.property || "")) description ||= a.content || "";
      if (n === "input" && a.type === "password") passwordField = true;
      if (n === "a" && a.href) { const u = abs(a.href); link = u ? { url: u, text: "" } : null; }
      if (n === "img" && a.alt?.trim()) { images.push({ alt: a.alt.trim(), href: link?.url ?? null }); if (link && !link.text) link.text = a.alt.trim(); }
      if (BLOCK.has(n)) text.push("\n");
    },
    ontext(t) {
      if (inTitle) title += t;
      else if (!skip) { text.push(t); if (link) link.text += t; }
    },
    onclosetag(n) {
      depth--;
      if (SKIP.has(n) && skip) skip--;
      if (n === "title") inTitle = false;
      if (n === "a" && link) { link.text = link.text.replace(/\s+/g, " ").trim(); links.push(link); link = null; }
      if (BLOCK.has(n)) text.push("\n");
    },
  }, { decodeEntities: true });
  // Real pages never nest this deeply, and parsing cost grows with depth.
  for (let i = 0; i < html.length && depth < 2000; i += 8192) p.write(html.slice(i, i + 8192));
  if (depth < 2000) p.end();
  const body = text.join("").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  return { title: title.replace(/\s+/g, " ").trim().slice(0, 300), description: description.trim().slice(0, 600), text: body, links, images, blocked: passwordField && body.length < 1500 };
}

const NOISE = /^(home|about( us)?|contact( us)?|login|log in|sign in|register|cart|search|menu|shop( all| now)?|all brands|brands|our brands|products?|view (all|more|products?)|read more|learn more|see (all|more)|next|previous|prev|back|more|news|blog|faqs?|careers|privacy( policy)?|terms.*|logo|image|banner|icon|new|sale|categories|catalog(ue)?s?|download.*|click here|facebook|instagram|linkedin|twitter|youtube|x|[a-z]|\d+|#|0-9|skip to.*)$/i;
export function cleanBrand(s: string): string | null {
  const t = s.replace(/\.(png|jpe?g|svg|webp|gif)$/i, "").replace(/[™®©]/g, "").replace(/\b(brand )?logo\b/gi, "").replace(/\(\d+\)$/, "").replace(/\s+/g, " ").replace(/^[\s\-–|:•]+|[\s\-–|:•]+$/g, "").trim();
  if (t.length < 2 || t.length > 50 || t.split(" ").length > 6 || NOISE.test(t) || /[.!?]$|https?:|@/.test(t) || !/\p{L}/u.test(t)) return null;
  return t;
}
const BRAND_PATH = /\/(brands?|manufacturers?|vendors?|lines?|line-?card|partners?-brands?|our-brands?)(\/|$|\.|\?)/i;
export const isBrandPage = (url: string, title = "") => BRAND_PATH.test(new URL(url).pathname + "/") || /\b(our )?brands\b|line ?card|manufacturers/i.test(title);
/** Names the page itself presents as brands: links to brand pages, and logos on brand pages. */
export function brandsFromPage(page: Page, url: string): string[] {
  const out = new Set<string>();
  for (const l of page.links) {
    const path = new URL(l.url).pathname;
    if (/\/(brands?|manufacturers?|vendors?)\/[^/]+\/?$/i.test(path)) { const b = cleanBrand(l.text); if (b) out.add(b); }
  }
  if (isBrandPage(url, page.title)) for (const i of page.images) { const b = cleanBrand(i.alt); if (b) out.add(b); }
  return [...out];
}
const PRIORITY: [RegExp, number][] = [
  [/brand|line-?card|manufacturer/i, 10], [/about|company|who-we-are|our-story/i, 8], [/contact/i, 7],
  [/distribut|wholesale|authori[sz]ed|reseller|dealer/i, 6], [/catalog/i, 6], [/product|categor|shop|collection/i, 4],
  [/terms|payment|shipping|return/i, 3],
];
export function rankLinks(links: Page["links"], origin: string, limit: number): string[] {
  const host = new URL(origin).hostname.replace(/^www\./, "");
  const scores = new Map<string, number>();
  for (const l of links) {
    const u = new URL(l.url);
    if (u.hostname.replace(/^www\./, "") !== host || /\.(jpe?g|png|gif|svg|webp|zip|mp4|css|js|ico|docx?|xlsx?)$/i.test(u.pathname)) continue;
    if (/login|signin|account|cart|checkout|wishlist|register|logout/i.test(u.pathname)) continue;
    u.search = "";
    const depth = u.pathname.split("/").filter(Boolean).length;
    if (!depth || /^\/(index|default|home)\.\w+$/i.test(u.pathname)) continue;
    const s = PRIORITY.reduce((m, [re, n]) => (re.test(u.pathname) || (re.test(l.text) && l.text.length < 40) ? Math.max(m, n) : m), 0) - depth;
    if (s > 0) scores.set(u.href, Math.max(s, scores.get(u.href) ?? -99));
  }
  const seen = new Set<string>();
  return [...scores].sort((a, b) => b[1] - a[1]).filter(([u]) => { const k = u.toLowerCase().replace(/\/$/, ""); return !seen.has(k) && seen.add(k); }).slice(0, limit).map(([u]) => u);
}
const flat = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const flatten = flat;
/** True only when a quote really appears in the source text. */
export const quoteFound = (quote: string | null | undefined, sourceText: string) => {
  const q = flat(quote ?? "");
  return q.length >= 6 && (" " + flat(sourceText) + " ").includes(" " + q + " ");
};
export function snippetsAround(name: string, text: string, max = 2, width = 130): string[] {
  const out: string[] = []; const re = new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
  for (const m of text.matchAll(re)) {
    out.push(text.slice(Math.max(0, m.index - width), m.index + name.length + width).replace(/\s+/g, " ").trim());
    if (out.length >= max) break;
  }
  return out;
}
