import dns from "node:dns/promises";
import { z } from "zod";
import { J, one, query, tx } from "./db";
import { BACKUP_NOTE, completeJson, UNTRUSTED } from "./ai";
import { task, type Handler, type Task } from "./jobs";
import { CHECKS, guardCheck, streets, validationVerdict, type CheckEvidence, type CheckResult } from "./checks";
import { ADVERSE, getSupplier, isAdverse, jobSources, onSite, ownSite, siteFacts, withoutBoilerplate, yearsSince, type Source, type Supplier } from "./research";
import { claimFor } from "./screening";
import { quoteFound } from "./html";
import { countryCode, countryName, EMBARGOED, HIGH_RISK } from "./countries";
import type { SupplierFit } from "./usfit";
import { getSettings } from "./settings";

export function validationTasks(): Task[] {
  const A = "Collect evidence", B = "Search public records", C = "Assess 17 checks";
  return [
    task("valid.site", A, "Load supplier website evidence"), task("registry.company", A, "Look up the legal entity index"), task("registry.domain", A, "Look up the domain registration"), task("valid.mail", A, "Check the email domain"),
    task("valid.search", B, "Plan public record searches"),
    task("valid.rules", C, "Apply evidence rules", undefined, true),
    ...[[1, 2, 5, 9, 10], [6, 7, 15], [11, 12, 13, 14]].map((n) => task("valid.ai", C, `Analyse checks ${n.join(", ")}`, { n })),
    task("valid.save", C, "Calculate the verdict", undefined, true),
  ];
}
const aiSchema = z.object({ checks: z.array(z.object({
  number: z.number(), status: z.enum(["VERIFIED", "LIKELY", "UNVERIFIED", "WARNING", "FAILED"]), explanation: z.string(), confidence: z.enum(["High", "Medium", "Low"]),
  evidence: z.array(z.object({ source: z.number(), quote: z.string() })), recommended_action: z.string(),
})) });
const RISKY_PAY = /\b(western union|moneygram|gift cards?|cryptocurrency|bitcoin|usdt|wire transfer only|t\/t only|100% (advance|upfront|prepay\w*))\b[^.\n]{0,100}/i;
const ev = (s: Pick<Source, "url" | "title" | "source_type">, quote: string, by: Pick<Supplier, "name" | "domain">): CheckEvidence => ({ quote: quote.slice(0, 300), url: s.url, title: s.title ?? undefined, independent: s.source_type !== "upload" && !ownSite(s.url, by) });

/** Findings that follow directly from records, without AI. */
export function ruleChecks(s: Supplier, src: Source[], st: any, requested: string[], portfolio: string[]): CheckResult[] {
  const f = siteFacts(src, s), d = s.domain;
  const mk = (number: number, status: CheckResult["status"], explanation: string, confidence: CheckResult["confidence"] = "Low", evidence: CheckEvidence[] = []): CheckResult => ({ number, status, explanation, confidence, evidence, action: CHECKS[number - 1].action });
  const hits = src.filter((x) => x.source_type === "search_result" && x.meta.match && x.meta.independent && !ownSite(x.url, s));
  const regs = src.filter((x) => x.source_type === "registry"), exact = regs.find((r) => (st.registry ?? []).some((g: any) => g.url === r.url && g.exact));
  const domSrc = src.find((x) => x.source_type === "domain_registry"), age = yearsSince(st.domain?.registered);
  const out: CheckResult[] = [];
  if (exact) {
    const m = exact.meta, sameCountry = !s.country || countryName(m.country) === countryName(s.country);
    out.push(m.status !== "ACTIVE" ? mk(1, "WARNING", `The legal entity record for ${m.name} is not active (${m.status}).`, "Medium", [ev(exact, `Status: ${m.status}`, s)])
      : sameCountry ? mk(1, "VERIFIED", `An active legal entity record matches the supplier name${s.country ? " and country" : ""}.`, "High", [ev(exact, `Legal name: ${m.name}`, s), ev(exact, `Status: ${m.status}`, s)])
      : mk(1, "UNVERIFIED", `A record with this name exists in ${countryName(m.country) ?? m.country}, not ${s.country}. It may be a different company.`, "Low", [ev(exact, `Legal address: ${m.address}`, s)]));
  } else out.push(mk(1, "UNVERIFIED", "No matching legal entity record was found. Many small companies are not in this index."));
  const zip = exact?.meta.address?.match(/\b[A-Z0-9-]*\d[A-Z0-9-]{3,}\b(?=, [A-Z]{2}$)/)?.[0]?.slice(0, 5);
  out.push(exact && zip && f.text.includes(zip) ? mk(2, "VERIFIED", "The postal code on the website matches the registered address.", "Medium", [ev(exact, `Legal address: ${exact.meta.address}`, s)])
    : f.address ? mk(2, "UNVERIFIED", "The website lists an address, but no independent record confirms it.", "Low", [{ quote: f.address.quote, url: f.address.url, independent: false }])
    : mk(2, "UNVERIFIED", "No business address was found."));
  out.push(!f.site.length ? mk(3, "UNVERIFIED", "The website could not be read.")
    : f.nameOnSite && f.emailOnDomain ? mk(3, "LIKELY", "The company name appears on the site and its email uses the same domain. Registrant details are usually private.", "Medium", [{ quote: f.emails.find((e) => onSite("https://" + e.split("@")[1], d))!, url: f.site[0].url, independent: false }])
    : mk(3, "UNVERIFIED", f.nameOnSite ? "The company name appears on the site, but no company-domain email was found." : "The company name was not found on its own website. Check that the site belongs to this company."));
  const contact = [f.phone && { quote: f.phone.quote, url: f.phone.url, independent: false }, f.emails[0] && { quote: f.emails[0], url: f.site[0].url, independent: false }].filter(Boolean) as CheckEvidence[];
  out.push(f.freeEmailOnly ? mk(4, "WARNING", "Only free email addresses are published, which is unusual for an established distributor.", "Medium", contact)
    : f.emailOnDomain && f.phone && st.mx ? mk(4, "LIKELY", "A phone number and a company-domain email are published, and the domain accepts mail. Neither was contacted.", "Medium", contact)
    : mk(4, "UNVERIFIED", contact.length ? "Some contact details were found, but they are incomplete or could not be checked." : "No contact details were found.", "Low", contact));
  out.push(exact?.meta.created && (yearsSince(exact.meta.created) ?? 0) >= 2 ? mk(5, "VERIFIED", `The legal entity was created on ${exact.meta.created}.`, "High", [ev(exact, `Created: ${exact.meta.created}`, s)])
    : domSrc && age != null && age >= 5 ? mk(5, "LIKELY", `The domain has been registered for about ${age} years. This suggests, but does not prove, a trading history.`, "Low", [ev(domSrc, `Registered: ${st.domain.registered}`, s)])
    : mk(5, "UNVERIFIED", "No independent record of the company's history was found."));
  out.push(mk(6, "UNVERIFIED", st.searched ? "No clear independent reviews were identified." : "Web search was not available."));
  const adverse = hits.filter(isAdverse), topicRan = (st.topics ?? []).includes("adverse");
  out.push(adverse.length ? mk(7, "WARNING", `${adverse.length} page(s) mention this company together with complaint or fraud terms. They may be unrelated, so read them.`, "Low", adverse.slice(0, 5).map((a) => ev(a, (withoutBoilerplate(a).match(new RegExp(`[^.]{0,120}${ADVERSE.source}[^.]{0,120}`, "i"))?.[0] ?? a.title ?? "").trim(), s)))
    : topicRan ? mk(7, "LIKELY", "No complaint or fraud reports naming this company appeared in the searches run. This is not proof that none exist.", "Low")
    : mk(7, "UNVERIFIED", "Web search was not available, so complaints were not checked."));
  out.push(!f.site.length ? mk(8, "UNVERIFIED", "The website could not be read.")
    : age == null ? mk(8, "UNVERIFIED", "Domain age is not published for this domain.")
    : age < 1 ? mk(8, "WARNING", `The domain was registered less than a year ago (${st.domain.registered}).`, "High", [ev(domSrc!, `Registered: ${st.domain.registered}`, s)])
    : mk(8, "VERIFIED", `The site is live and the domain has been registered for about ${age} year(s). This says nothing about the business itself.`, "High", [ev(domSrc!, `Registered: ${st.domain.registered}`, s)]));
  const prof = hits.filter((h) => /linkedin\.com|bbb\.org|dnb\.com|crunchbase|bloomberg|opencorporates|zoominfo|thomasnet|kompass/i.test(h.url));
  out.push(prof.length ? mk(9, "LIKELY", `Listed on ${prof.length} business profile page(s).`, "Medium", prof.slice(0, 4).map((p) => ev(p, p.title ?? "", s))) : mk(9, "UNVERIFIED", "No independent business profile was found."));
  out.push(mk(10, "UNVERIFIED", "Too few independent profiles to compare."));
  const claims = (list: string[]) => list.flatMap((b) => { const c = claimFor(b, f.site).auth; return c ? [{ quote: c.quote, url: c.url, independent: false }] : []; }).slice(0, 5);
  const auth = (n: number, list: string[], none: string) => { const c = claims(list); return !list.length ? mk(n, "NOT APPLICABLE", none) : mk(n, "UNVERIFIED", c.length ? "The supplier claims authorization on its own site. No independent source confirms it." : "No public evidence of authorization was found.", "Low", c); };
  out.push(auth(11, requested, "No specific brands were requested."), auth(12, portfolio, "No portfolio brands have been recorded."));
  out.push(mk(13, "UNVERIFIED", "No brand or independent source confirming distributor status was found."), mk(14, "UNVERIFIED", "No territory terms were found."));
  const pay = f.site.map((p) => ({ p, m: p.content.match(RISKY_PAY) })).find((x) => x.m);
  out.push(pay ? mk(15, "WARNING", "The site mentions a payment method with little or no buyer protection.", "Medium", [{ quote: pay.m![0].trim(), url: pay.p.url, independent: false }]) : mk(15, "UNVERIFIED", "Payment terms are not published."));
  out.push(mk(16, "UNVERIFIED", "Bank details are not public. Verify them from signed documents, then record the result here."));
  const cc = countryCode(s.country);
  out.push(!cc ? mk(17, "UNVERIFIED", "The supplier country is unknown.")
    : EMBARGOED.has(cc) ? { ...mk(17, "FAILED", `${s.country} is under a comprehensive US embargo. Get legal advice before any contact.`, "High", [{ quote: `Supplier country: ${s.country}`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information", title: "OFAC sanctions programs", independent: true }]) }
    : HIGH_RISK.has(cc) ? mk(17, "WARNING", `${s.country} is subject to extensive US sanctions or trade controls.`, "High", [{ quote: `Supplier country: ${s.country}`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information", title: "OFAC sanctions programs", independent: true }])
    : cc === "US" ? mk(17, "LIKELY", "The supplier is listed in the United States, so no import by us is expected. Product origin still needs checking.", "Medium")
    : mk(17, "WARNING", `Goods from ${s.country} must be imported. Duties, customs documents and lead times need review.`, "Medium", [{ quote: `Supplier country: ${s.country}`, url: "https://www.cbp.gov/trade/basic-import-export", title: "CBP importing guidance", independent: true }]));
  return out;
}

export const validationHandlers: Record<string, Handler> = {
  "valid.site": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), { cacheDays } = await getSettings();
    // Reuse recent screening pages rather than visiting the site again.
    const recent = await query<Source>(`select distinct on (url) * from research_sources where supplier_id=$1 and source_type in ('supplier_site','upload') and job_id<>$2 and retrieved_at>now()-make_interval(days=>$3) order by url,retrieved_at desc limit 40`, [s.id, ctx.job.id, cacheDays]);
    const site = recent.filter((r) => r.source_type === "supplier_site");
    if (!site.length) { ctx.add(task("site.home", "Collect evidence", "Open the supplier website")); return; }
    for (const r of recent) await query("insert into research_sources(supplier_id,job_id,url,title,source_type,content,meta,retrieved_at) select $1,$2,$3,$4,$5,$6,$7::jsonb,$8 where not exists(select 1 from research_sources where job_id=$2 and url=$3)", [s.id, ctx.job.id, r.url, r.title, r.source_type, r.content, J(r.meta), r.retrieved_at]);
    ctx.state.site = { reachable: true, pages: site.length, reused: true };
  },
  "valid.mail": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), d = s.contact_email?.split("@")[1] ?? s.domain;
    if (!d) return;
    ctx.state.mx = (await dns.resolveMx(d).catch(() => [])).length > 0;
  },
  "valid.search": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), requested: string[] = ctx.state.requested ?? [];
    const top = (await query<{ name: string }>(`select sb.name from supplier_brands sb left join brand_evaluations e on e.supplier_brand_id=sb.id left join supplier_screenings sc on sc.id=e.screening_id and sc.is_current where sb.supplier_id=$1 group by sb.id,sb.name order by max(e.score) filter (where sc.id is not null) desc nulls last limit 3`, [s.id])).map((x) => x.name);
    const S = (label: string, q: string, topic: string) => task("search", "Search public records", label, { q, topic });
    ctx.add(
      S("Search registration and address", `"${s.name}" company registration address ${s.country ?? ""}`, "registration"),
      S("Search reviews", `"${s.name}" reviews`, "reputation"), S("Search complaints and fraud reports", `"${s.name}" scam OR fraud OR complaint OR lawsuit`, "adverse"),
      S("Search business profiles", `"${s.name}" linkedin OR bbb OR dnb company profile`, "profile"),
      ...[...new Set([...requested.slice(0, 5), ...top])].map((b) => S(`Search ${b} distributors`, `${b} authorized distributors United States "${s.name}"`, "brand")),
    );
  },
  "valid.rules": async (ctx) => {
    const s = await getSupplier(ctx.job.supplier_id), portfolio = (await query<{ name: string }>("select name from supplier_brands where supplier_id=$1", [s.id])).map((x) => x.name);
    ctx.state.results = ruleChecks(s, await jobSources(ctx.job.id), ctx.state, ctx.state.requested ?? [], portfolio);
    const fit = (await one<{ fit: SupplierFit | null }>("select report->'usFit' as fit from supplier_screenings where supplier_id=$1 and is_current", [s.id]))?.fit;
    if (fit && ["BLOCKED", "PARTIAL"].includes(fit.status)) ctx.state.results = (ctx.state.results as CheckResult[]).map((c) => (c.number === 17 && c.status === "WARNING" ? { ...c, explanation: `US selling fit from the latest screening: ${fit.summary} ${c.explanation}` } : c));
  },
  "valid.ai": async (ctx, { n }: { n: number[] }) => {
    const s = await getSupplier(ctx.job.supplier_id), results = ctx.state.results as CheckResult[];
    // Findings already settled by an official record, or not applicable, need no AI opinion.
    const open = n.filter((i) => !["VERIFIED", "NOT APPLICABLE"].includes(results[i - 1].status) && !(i === 15 && results[14].status === "WARNING") && !(i === 1 && results[0].status === "WARNING"));
    if (!open.length) return;
    const topics = n[0] === 1 ? ["registration", "profile"] : n[0] === 6 ? ["reputation", "adverse"] : ["brand"];
    const all = await jobSources(ctx.job.id);
    const src = [...all.filter((x) => x.source_type === "search_result" && topics.includes(x.meta.topic)), ...all.filter((x) => x.source_type === "registry" && n[0] === 1), ...all.filter((x) => x.source_type === "supplier_site" && /about|contact|terms|payment|brand|distribut/i.test(x.url)).slice(0, 3)];
    if (!src.length) return;
    let left = 11000; const used: Source[] = [], text: string[] = [];
    for (const x of src) { const c = x.content.slice(0, x.source_type === "supplier_site" ? 1500 : 700); if ((left -= c.length + 150) < 0) break; used.push(x); text.push(`<source id="${used.length}" url="${x.url}" own_site="${ownSite(x.url, s)}">\n${x.title ?? ""}\n${c}\n</source>`); }
    const brands = (await query<{ name: string }>("select name from supplier_brands where supplier_id=$1 order by name", [s.id])).map((x) => x.name), portfolio = brands.slice(0, 25), address = siteFacts(all, s).address?.quote;
    const otherStreets = n.includes(2) || n.includes(10) ? all.filter((x) => x.source_type === "search_result" && x.meta.match && !ownSite(x.url, s)).flatMap((x) => streets(x.content).map((street) => ({ street, host: new URL(x.url).hostname }))) : [];
    let backup = false;
    const r = await completeJson(aiSchema, { operation: "validation analysis", jobId: ctx.job.id, onBackup: () => { backup = true; ctx.limit(BACKUP_NOTE); }, maxTokens: 3000, messages: [
      { role: "system", content: `You are a cautious due diligence analyst. ${UNTRUSTED} A supplier's own claims are not independent evidence. Use UNVERIFIED when evidence is missing. Use FAILED only for serious problems proven by the sources, and make sure each source is about this exact company and not one with a similar name.` },
      { role: "user", content: `Supplier: ${s.name}\nWebsite: ${s.domain ?? "none"}\nCountry: ${s.country ?? "unknown"}\nRequested brands: ${(ctx.state.requested ?? []).join(", ") || "none"}\nPortfolio: ${portfolio.join(", ") || "none"}\n\nAssess only these checks:\n${open.map((i) => `${i}. ${CHECKS[i - 1].name}`).join("\n")}\n\n${text.join("\n")}` },
    ] });
    for (const c of r.checks) {
      if (!open.includes(c.number)) continue;
      const evidence = c.evidence.flatMap((e) => { const x = used[e.source - 1]; return x && (x.source_type !== "search_result" || x.meta.match) && quoteFound(e.quote, `${x.title ?? ""}\n${x.content}`) ? [ev(x, e.quote, s)] : []; });
      const g = guardCheck({ number: c.number, status: c.status, explanation: c.explanation, confidence: backup && c.confidence === "High" ? "Medium" : c.confidence, evidence, action: c.recommended_action || CHECKS[c.number - 1].action }, { brands, requested: ctx.state.requested ?? [], address, otherStreets });
      // An inconclusive AI answer never erases a finding already supported by records.
      if (g.status === "UNVERIFIED" && results[c.number - 1].status !== "UNVERIFIED") continue;
      if (g.status === "UNVERIFIED" && !g.evidence.length) continue;
      results[c.number - 1] = g;
    }
  },
  "valid.save": async (ctx) => {
    const results = ctx.state.results as CheckResult[], v = validationVerdict(results), sid = ctx.job.supplier_id;
    await tx(async (q) => {
      await q.query("delete from supplier_validations where job_id=$1", [ctx.job.id]);
      await q.query("update supplier_validations set is_current=false where supplier_id=$1 and is_current", [sid]);
      const [row] = await q.query("insert into supplier_validations(supplier_id,job_id,requested_brands,verdict,summary,limitations,created_by) values($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) returning id", [sid, ctx.job.id, ctx.state.requested ?? [], v.verdict, J({ reason: v.reason, counts: v.counts }), J([...new Set(ctx.job.limitations)]), ctx.job.created_by]);
      for (const r of results) await q.query("insert into validation_checks(validation_id,number,status,original_status,evidence,explanation,confidence,recommended_action) values($1,$2,$3,$3,$4::jsonb,$5,$6,$7)", [row.id, r.number, r.status, J(r.evidence), r.explanation, r.confidence, r.action]);
      await q.query("update suppliers set needs_review=true,updated_at=now() where id=$1", [sid]);
    });
  },
};
