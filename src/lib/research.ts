import { J, one, query } from "./db";
import { safeFetch, robotsAllows } from "./net";
import { brandsFromPage, flatten, isBrandPage, parseHtml, rankLinks } from "./html";
import { domainLookup, gleifLookup, webSearch, type Hit } from "./search";
import { task, type Ctx, type Handler } from "./jobs";
import { getSecret, getSettings } from "./settings";
import { tokens } from "./matching";

export type Supplier = { id: string; name: string; website: string | null; domain: string | null; country: string | null; supplier_type: string; contact_email: string | null; notes: string | null; workspace: string | null };
export type Source = { id: string; url: string; title: string | null; source_type: string; query: string | null; content: string; meta: any; retrieved_at: string };
export const getSupplier = async (id: string) => (await one<Supplier>("select * from suppliers where id=$1", [id]))!;
export const jobSources = (jobId: string) => query<Source>("select * from research_sources where job_id=$1 order by retrieved_at,id", [jobId]);

export async function addSource(ctx: Ctx, s: { url: string; title?: string | null; type: string; query?: string; content: string; meta?: any }) {
  // Delete first so a retried task cannot store the same page twice.
  await query("delete from research_sources where job_id=$1 and url=$2 and source_type=$3 and query is not distinct from $4", [ctx.job.id, s.url, s.type, s.query ?? null]);
  await query("insert into research_sources(supplier_id,job_id,url,title,source_type,query,content,meta) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)",
    [ctx.job.supplier_id, ctx.job.id, s.url, s.title?.slice(0, 300) ?? null, s.type, s.query ?? null, s.content.replace(/\0/g, "").slice(0, 120000), J(s.meta ?? {})]);
}
export const onSite = (url: string, domain: string | null) => { try { const h = new URL(url).hostname.replace(/^www\./, ""); return !!domain && (h === domain || h.endsWith("." + domain) || domain.endsWith("." + h)); } catch { return false; } };
/** Companies often run a second site under their own name. It is still the supplier speaking. */
export const ownSite = (url: string, s: Pick<Supplier, "name" | "domain">) => {
  if (onSite(url, s.domain)) return true;
  const name = flatten(s.name).replace(/ /g, "");
  try { return name.length >= 6 && new URL(url).hostname.replace(/^www\./, "").split(".")[0].replace(/-/g, "") === name; } catch { return false; }
};
/** A search hit counts only when it names this company or its domain. */
export function identifies(hit: Hit, s: Pick<Supplier, "name" | "domain">) {
  const text = " " + flatten(`${hit.title} ${hit.snippet} ${hit.url}`) + " ";
  const core = tokens(s.name).join(" ");
  return (!!s.domain && text.includes(" " + flatten(s.domain) + " ")) || (core.length >= 3 && text.includes(" " + core + " "));
}
export const ADVERSE = /\b(scam|fraud(ulent)?|counterfeit|fake products?|lawsuit|sued|ripoff|rip-off|complaints?|never (received|delivered)|beware|warning letter|indict\w*|convicted)\b/i;
const NEGATED = /\b(no|not a|zero|without|0)\s+(\w+\s+){0,2}(scams?|frauds?|complaints?|lawsuits?)\b/i;
/** Standard wording that directories such as BBB print on every profile, and links that invite complaints. It says nothing about the company. */
const BOILERPLATE = /\bfile a complaint against\b|does your complaint qualify\??|how can i be sure these phone numbers are not scams or fraud lines\??|(?:when considering complaint information|(?:please )?note that the nature of complaints|the nature of complaints and)[^.]*\.?|\b(?:file|submit|leave|make|start) (?:a|your) (?:complaint|review)(?: or (?:a )?(?:complaint|review))?\b|\bcomplaints? (?:process|department|procedure|policy|form)\b/gi;
export const withoutBoilerplate = (h: { title?: string | null; content: string }) => `${h.title ?? ""}. ${h.content}`.replace(BOILERPLATE, " ");
/** Blank complaint forms and contact pages exist for every company, whether or not anyone complained. */
const BLANK_PAGE = /\/file-a-complaint\/|pissedconsumer\.com\/.*customer-service\.html/i;
export const isAdverse = (h: { title?: string | null; content: string; url?: string }) => !BLANK_PAGE.test(h.url ?? "") && ADVERSE.test(withoutBoilerplate(h).replace(new RegExp(NEGATED, "gi"), " "));

/** Block pages often arrive as a normal 200 response after a redirect. */
export const isRefusal = (url: string, title: string, text: string) => /access-?_?denied|forbidden|captcha|\/blocked|challenge/i.test(new URL(url).pathname) || /^(access denied|forbidden|403\b|just a moment|attention required|are you (a )?(human|robot)|security check|pardon our interruption)/i.test(title.trim()) || (text.length < 1500 && /verify (that )?you are (a )?human|unusual traffic|enable javascript and cookies to continue|you don.t have permission to access/i.test(text));
async function readPage(ctx: Ctx, url: string, robots: string) {
  const u = new URL(url);
  if (!robotsAllows(robots, u.pathname + u.search)) { ctx.limit(`${u.pathname} was not read because the site's robots.txt disallows it.`); return null; }
  const r = await safeFetch(url);
  if (r.status >= 400) {
    if (r.status === 429 || r.status >= 500) throw new Error(`The website returned ${r.status}`);
    return { status: r.status, page: null, url: r.url };
  }
  if (/pdf/i.test(r.type)) {
    const { extractText } = await import("unpdf");
    const { text } = await extractText(new Uint8Array(r.body), { mergePages: true });
    return { status: 200, url: r.url, page: { title: decodeURIComponent(u.pathname.split("/").pop() || "PDF"), description: "", text, links: [], images: [], blocked: false } };
  }
  if (!/html|text\/plain/i.test(r.type)) return { status: 200, page: null, url: r.url };
  const page = parseHtml(r.body.toString("utf8"), r.url);
  if (isRefusal(r.url, page.title, page.text)) return { status: 403, page: null, url: r.url };
  if (page.text.length < 250 && !page.blocked) {
    const key = await getSecret("TAVILY_API_KEY");
    if (key) {
      const x = await fetch("https://api.tavily.com/extract", { method: "POST", signal: AbortSignal.timeout(25000), headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ urls: r.url, format: "text" }) }).then((q) => (q.ok ? q.json() : null)).catch(() => null) as any;
      await query("insert into api_usage(provider,operation,ok) values('Tavily','extract',$1)", [!!x]);
      if (x?.results?.[0]?.raw_content) page.text = x.results[0].raw_content;
    }
  }
  return { status: 200, page, url: r.url };
}
const storePage = (ctx: Ctx, url: string, page: ReturnType<typeof parseHtml>) =>
  addSource(ctx, { url, title: page.title, type: "supplier_site", content: page.text, meta: { description: page.description, brandPage: isBrandPage(url, page.title), brands: brandsFromPage(page, url), labels: [...page.links.map((l) => l.text), ...page.images.map((i) => i.alt)].filter((t) => t && t.length < 60).slice(0, 1500) } });

const manual = "Upload a catalogue or paste the brand list to continue without the website.";
export const researchHandlers: Record<string, Handler> = {
  "site.home": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), { maxPages } = await getSettings();
    ctx.state.site = { reachable: false, pages: 0 };
    if (!s.website) { ctx.limit(`No website was given. ${manual}`); return; }
    const origin = new URL(s.website).origin;
    let robots = "", got: Awaited<ReturnType<typeof readPage>> = null;
    try {
      const r = await safeFetch(`${origin}/robots.txt`, { maxBytes: 300000, timeout: 8000 }).catch(() => null);
      if (r?.status === 200 && !/html/i.test(r.type)) robots = r.body.toString("utf8");
      got = await readPage(ctx, s.website, robots);
    } catch (e) {
      const cause = (e as any).cause?.message ?? (e as Error).message;
      ctx.limit(`The website could not be reached (${cause}). ${manual}`); return;
    }
    if (!got?.page) {
      ctx.limit(!got ? `The site's robots.txt does not allow bots to read the home page. This limit is respected. ${manual}`
        : got.status === 404 || got.status === 410 ? `The website address was not found (error ${got.status}). Check the link with Edit, then scan again. ${manual}`
        : got.status === 200 ? `The website address does not open a normal web page. Check the link with Edit, then scan again. ${manual}`
        : `The website refused automated access. This limit is respected. ${manual}`);
      return;
    }
    if (got.page.blocked) { ctx.limit(`The website asks for a login. It was not bypassed. ${manual}`); return; }
    if (got.page.text.length < 250) ctx.limit(`The home page has almost no readable text and may need JavaScript. ${manual}`);
    await storePage(ctx, got.url, got.page);
    ctx.state.site = { reachable: true, pages: 1, https: got.url.startsWith("https:"), finalUrl: got.url };
    const sitemapLinks: { url: string; text: string }[] = [];
    try {
      const m = await safeFetch(`${origin}/sitemap.xml`, { maxBytes: 1_500_000, timeout: 8000 });
      if (m.status === 200) for (const x of m.body.toString("utf8").matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) if (/brand|line-?card|about|contact|distribut/i.test(x[1]) && sitemapLinks.length < 200) { try { sitemapLinks.push({ url: new URL(x[1]).href, text: "" }); } catch {} }
    } catch {}
    const seen = new Set([got.url.replace(/\/$/, "")]);
    const urls = rankLinks([...got.page.links, ...sitemapLinks], got.url, maxPages * 2).filter((u) => !seen.has(u.replace(/\/$/, "")) && seen.add(u.replace(/\/$/, ""))).slice(0, maxPages - 1);
    ctx.state.robots = robots.slice(0, 50000);
    ctx.add(...urls.map((u) => task("site.page", "Read website", `Read ${new URL(u).pathname}`, { url: u })));
  },
  "site.page": async (ctx, { url }) => {
    const got = await readPage(ctx, url, ctx.state.robots ?? "");
    if (!got?.page || got.page.blocked) return;
    await storePage(ctx, got.url, got.page);
    ctx.state.site.pages++;
  },
  "registry.company": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), found = await gleifLookup(s.name);
    const core = tokens(s.name).join(" ");
    const good = found.filter((f) => { const n = tokens(f.name).join(" "); return n === core || n.startsWith(core + " "); });
    ctx.state.registry = good.map((f) => ({ ...f, exact: tokens(f.name).join(" ") === core }));
    for (const f of good) await addSource(ctx, { url: f.url, title: `GLEIF legal entity record: ${f.name}`, type: "registry", content: `Legal name: ${f.name}\nStatus: ${f.status}\nLegal address: ${f.address}\nCreated: ${f.created ?? "not stated"}\nLEI: ${f.lei}`, meta: f });
    if (!good.length) ctx.limit("No record in the GLEIF legal entity index. Many small companies have none, so check the state or national registry.");
  },
  "registry.domain": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id);
    if (!s.domain) return;
    const d = await domainLookup(s.domain);
    if (!d) { ctx.limit("The domain registry publishes no record for this domain, so its age is unknown."); return; }
    ctx.state.domain = d;
    await addSource(ctx, { url: d.url, title: `Domain registration record: ${s.domain}`, type: "domain_registry", content: `Domain: ${s.domain}\nRegistered: ${d.registered ?? "not stated"}\nExpires: ${d.expires ?? "not stated"}\nRegistrar: ${d.registrar ?? "not stated"}`, meta: d });
  },
  "search": async (ctx, { q, topic }) => {
    const s = await getSupplier(ctx.job.supplier_id);
    const hits = await webSearch(q);
    ctx.state.searched = true; ctx.state.topics = [...new Set([...(ctx.state.topics ?? []), topic])];
    for (const h of hits) {
      const match = identifies(h, s);
      // Pages about other companies with similar names are dropped, except when researching a brand.
      if (!match && topic !== "brand") continue;
      await addSource(ctx, { url: h.url, title: h.title, type: "search_result", query: q, content: h.snippet, meta: { topic, match, independent: !onSite(h.url, s.domain) } });
    }
  },
};
export const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
export const PHONE = /(?:\+\d{1,3}[\s.-]?)?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]?\d{3,4}\b/;
export const ADDRESS = /\b\d{1,6}\s+[\p{L}0-9.' -]{3,40}\s(?:street|st|avenue|ave|road|rd|blvd|boulevard|drive|dr|lane|ln|way|parkway|pkwy|court|ct|suite|highway|hwy|place|pl|circle)\b[^\n]{0,80}/iu;
export const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|aol|qq|163|126|proton(mail)?|icloud|gmx|mail)\./i;
export function siteFacts(sources: Source[], s: Supplier) {
  const site = sources.filter((x) => x.source_type === "supplier_site"), text = site.map((x) => x.content).join("\n");
  const emails = [...new Set((text.match(EMAIL) ?? []).map((e) => e.toLowerCase()))].filter((e) => !/\.(png|jpg|webp|gif)$/.test(e)).slice(0, 10);
  const src = (re: RegExp) => { for (const p of site) { const m = p.content.match(re); if (m) return { quote: m[0].trim().slice(0, 160), url: p.url }; } return null; };
  const founded = text.match(/\b(?:since|established(?: in)?|founded(?: in)?|est\.?)\s+((?:18|19|20)\d{2})\b/i);
  const fy = founded ? Number(founded[1]) : null;
  return {
    site, text, emails, emailOnDomain: emails.some((e) => onSite("https://" + e.split("@")[1], s.domain)),
    freeEmailOnly: emails.length > 0 && emails.every((e) => FREE_MAIL.test(e)), phone: src(PHONE), address: src(ADDRESS),
    founded: fy && fy <= new Date().getFullYear() ? { year: fy, ...src(/\b(?:since|established(?: in)?|founded(?: in)?|est\.?)\s+(?:18|19|20)\d{2}\b/i)! } : null,
    nameOnSite: (" " + flatten(text + " " + site.map((x) => x.title).join(" ")) + " ").includes(" " + tokens(s.name).join(" ") + " "),
    policies: /terms (of|and)|return policy|privacy policy|shipping policy/i.test(text), documents: site.some((x) => x.meta.brandPage || /catalog|line card/i.test(x.title ?? "")),
  };
}
export const yearsSince = (d: string | null | undefined) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 31557600000) : null);
