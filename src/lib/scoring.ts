import type { AppSettings } from "./settings";
import { countryCode, EMBARGOED, HIGH_RISK, inText, REGION_220 } from "./countries";
import { categoryFit, expiry, usFactors, usSelling, type SupplierFit, type UsSelling } from "./usfit";
import { isProhibited, rulesFor, SELLER_CENTRAL } from "./rules";

export type Status = "positive" | "negative" | "unverified";
export type Part = { label: string; points: number; max: number; status: Status; reason: string; url?: string };
export type Dimension = { score: number; max: number; parts: Part[] };
export type Evidence = { quote: string; url: string } | null;
export type BrandFacts = {
  category: string | null; subcategory: string | null; electrical: "yes" | "no" | "unknown"; voltage: "110-120V" | "220-240V" | "dual" | "unknown";
  voltageEvidence: Evidence; usMarketEvidence: Evidence; usRightsEvidence: Evidence; authorizationEvidence: Evidence; standardsEvidence: Evidence; usVariantEvidence: Evidence; riskEvidence: Evidence;
  classifiedBy: "ai" | "wishlist" | "none";
};
export type Wish = { matchType: string; confidence: number; priority: "High" | "Medium" | "Low" } | null;
export type BrandInput = {
  brand: string; facts: BrandFacts; wish: Wish; wantedCategories: string[]; wishlistSize: number; strategy: string;
  productCount: number; mentions: number; supplierCountry: string | null; /** Set when the country is only likely: what points to it. */ countryBasis?: string | null; supplierType: string; credibility: number; conflicts: string[];
};
export type Verdict = "GO" | "CONDITIONAL" | "NO-GO";
export type BrandScore = {
  total: number; verdict: Verdict; explanation: string; dimensions: Record<"portfolio" | "geographic" | "technical" | "amazon" | "risk", Dimension>;
  positives: string[]; negatives: string[]; unverified: string[]; nextSteps: string[]; usSelling?: UsSelling | null;
};
export const emptyFacts = (): BrandFacts => ({ category: null, subcategory: null, electrical: "unknown", voltage: "unknown", voltageEvidence: null, usMarketEvidence: null, usRightsEvidence: null, authorizationEvidence: null, standardsEvidence: null, usVariantEvidence: null, riskEvidence: null, classifiedBy: "none" });
const r1 = (n: number) => Math.round(n * 10) / 10;
const quoted = (e: NonNullable<Evidence>) => `The source says “${e.quote.slice(0, 180)}”.`;
export const dim = (parts: Part[]): Dimension => ({ score: r1(parts.reduce((s, p) => s + p.points, 0)), max: parts.reduce((s, p) => s + p.max, 0), parts });
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3 && !["products", "goods", "other", "general"].includes(w)).map((w) => w.replace(/s$/, "")));
export const categoriesOverlap = (a: string, b: string) => { const x = words(a); return [...words(b)].some((w) => x.has(w)); };

export function scoreBrand(i: BrandInput, t: Pick<AppSettings, "goThreshold" | "conditionalThreshold">): BrandScore {
  const f = i.facts, cc = countryCode(i.supplierCountry), us = cc === "US";
  const catText = [f.category, f.subcategory].filter(Boolean).join(" ");
  const P: Part[] = [];
  const firm = i.wish && ["EXACT", "ALTERNATIVE_NAME"].includes(i.wish.matchType);
  P.push(firm ? { label: "Wishlist match", points: 14, max: 14, status: "positive", reason: `${i.wish!.matchType === "EXACT" ? "Exact" : "Alternative name"} match with a ${i.wish!.priority.toLowerCase()}-priority wishlist brand.` }
    : i.wish ? { label: "Wishlist match", points: 4, max: 14, status: "unverified", reason: `Uncertain wishlist match (${i.wish.confidence}% confidence). A person must confirm it.` }
    : { label: "Wishlist match", points: 0, max: 14, status: i.wishlistSize ? "negative" : "unverified", reason: i.wishlistSize ? "Not on the wishlist." : "The wishlist is empty, so fit cannot be judged." });
  const rel = firm || (catText && i.wantedCategories.some((c) => categoriesOverlap(c, catText)));
  P.push(rel ? { label: "Relevant category", points: 7, max: 7, status: "positive", reason: catText ? `${catText} is a category we source.` : "The matched wishlist brand sets the category." }
    : !catText || !i.wantedCategories.length ? { label: "Relevant category", points: 2, max: 7, status: "unverified", reason: catText ? `Category appears to be ${catText}, but the wishlist has no categories to compare.` : "Category could not be identified." }
    : { label: "Relevant category", points: 1, max: 7, status: "negative", reason: `${catText} does not overlap with wishlist categories.` });
  P.push(i.productCount >= 10 ? { label: "Product selection", points: 5, max: 5, status: "positive", reason: `${i.productCount} catalogue rows list this brand.` }
    : i.productCount > 0 ? { label: "Product selection", points: 3, max: 5, status: "positive", reason: `${i.productCount} catalogue row(s) list this brand, a narrow selection.` }
    : { label: "Product selection", points: i.mentions >= 3 ? 2.5 : 1.5, max: 5, status: "unverified", reason: "No product counts were available. Ask for a catalogue." });
  const strat = i.strategy && catText && categoriesOverlap(i.strategy, catText);
  P.push(firm ? { label: "Sourcing strategy", points: { High: 4, Medium: 3, Low: 2 }[i.wish!.priority], max: 4, status: "positive", reason: `Wishlist priority is ${i.wish!.priority}.` }
    : strat ? { label: "Sourcing strategy", points: 3, max: 4, status: "positive", reason: "The category appears in the sourcing strategy in Settings." }
    : { label: "Sourcing strategy", points: 1, max: 4, status: "unverified", reason: "No direct link to the current sourcing strategy." });

  const G: Part[] = [], from = inText(i.supplierCountry), sell = usSelling(f.category, i.supplierCountry, f), likely = i.countryBasis ? ` This comes from ${i.countryBasis}, so confirm it.` : "";
  G.push(us ? { label: "Supplier country", points: likely ? 4 : 5, max: 5, status: likely ? "unverified" : "positive", reason: likely ? `The supplier is probably in the United States.${likely}` : "The supplier operates in the United States." }
    : !cc ? { label: "Supplier country", points: 1, max: 5, status: "unverified", reason: "No country could be found for this supplier. Add it with Edit, then scan again." }
    : EMBARGOED.has(cc) ? { label: "Supplier country", points: 0, max: 5, status: "negative", reason: `${i.supplierCountry} is under a comprehensive US embargo.`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information" }
    : HIGH_RISK.has(cc) ? { label: "Supplier country", points: 0.5, max: 5, status: "negative", reason: `${i.supplierCountry} is subject to extensive US sanctions or trade controls.`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information" }
    : { label: "Supplier country", points: ["CA", "MX"].includes(cc) ? 3.5 : 2.5, max: 5, status: "negative", reason: abroad(i.supplierCountry!, !!likely) + likely });
  G.push(f.usMarketEvidence ? { label: "US market products", points: 5, max: 5, status: "positive", reason: quoted(f.usMarketEvidence), url: f.usMarketEvidence.url }
    : { label: "US market products", points: us ? 3 : 1, max: 5, status: "unverified", reason: us ? "Likely intended for the US market because the supplier is US-based, but not stated." : cc ? `Nothing shows that these are US versions. Goods sold in ${from} are often made for that market, so ask for US versions.` : "No evidence that these are US-market products." });
  G.push(f.usRightsEvidence ? { label: "US distribution rights", points: 6, max: 6, status: "positive", reason: `${quoted(f.usRightsEvidence)} This is the supplier's own claim, so confirm it with the brand.`, url: f.usRightsEvidence.url }
    : f.authorizationEvidence ? { label: "US distribution rights", points: us ? 4 : 2, max: 6, status: "unverified", reason: "The supplier claims authorization, but no US territory is stated.", url: f.authorizationEvidence.url }
    : { label: "US distribution rights", points: us ? 1.5 : 0, max: 6, status: "unverified", reason: cc && !us ? `No evidence of US distribution rights. A distributor in ${from} is often allowed to sell only in its own region.` : "No evidence of US distribution rights." });
  G.push(us ? { label: "Import complications", points: 4, max: 4, status: "positive", reason: "Domestic purchase, so no import by us is expected." }
    : { label: "Import complications", points: cc && !EMBARGOED.has(cc) && !HIGH_RISK.has(cc) ? 1.5 : 0, max: 4, status: cc ? "negative" : "unverified", reason: cc ? `You would import from ${from}. Check duty, tariffs and customs documents for each product.` : "Duties, tariffs and customs documents must be checked for each product.", url: "https://hts.usitc.gov/" });

  const T: Part[] = [];
  const mainsRisk = !!cc && REGION_220.has(cc);
  T.push(f.electrical === "no" && f.classifiedBy === "ai" ? { label: "Voltage and plug", points: 7, max: 8, status: "unverified", reason: "AI estimate: the products are not electrical. Check any item that plugs in." }
    : f.electrical === "no" ? { label: "Voltage and plug", points: 8, max: 8, status: "positive", reason: "Not applicable: products appear to be non-electrical." }
    : f.voltage === "220-240V" ? { label: "Voltage and plug", points: 0, max: 8, status: "negative", reason: `220–240V only, so unsuitable for US mains. ${f.voltageEvidence ? quoted(f.voltageEvidence) : ""}`.trim(), url: f.voltageEvidence?.url }
    : f.voltage !== "unknown" && f.voltageEvidence ? { label: "Voltage and plug", points: f.voltage === "dual" ? 7 : 8, max: 8, status: "positive", reason: `${f.voltage === "dual" ? "Dual voltage; confirm the plug type." : "110–120V compatible."} ${quoted(f.voltageEvidence)}`, url: f.voltageEvidence.url }
    : f.electrical === "yes" ? { label: "Voltage and plug", points: us ? 4 : mainsRisk ? 1 : 2, max: 8, status: "unverified", reason: mainsRisk ? "Electrical goods from a 220–240V region. Get written 110–120V and US plug confirmation." : "Electrical goods with no voltage evidence. Confirm 110–120V and US plug." }
    : { label: "Voltage and plug", points: 4, max: 8, status: "unverified", reason: "Could not tell whether the products are electrical." });
  const rules = rulesFor(catText), risk = usFactors(f.category, i.supplierCountry, f), radio = risk.find((r) => r.label === "Radio frequency"), plug = risk.find((r) => r.label === "Voltage and plug");
  if (cc && !us && f.electrical === "yes" && T[0].status === "unverified") T[0].reason = plug ? `Get written confirmation: ${plug.text}` : "Not tied to mains voltage. Check the charger plug on each model.";
  T.push(f.standardsEvidence ? { label: "Product standards", points: 4, max: 4, status: "positive", reason: quoted(f.standardsEvidence), url: f.standardsEvidence.url }
    : { label: "Product standards", points: rules.length ? 1.5 : 2, max: 4, status: "unverified", reason: radio ? `Radio frequency: ${radio.text}` : rules.length ? `${rules[0].regulator} rules may apply: ${rules[0].concern}` : "No certification or standards evidence found.", url: radio ? "https://www.fcc.gov/oet/ea" : rules[0]?.url });
  T.push({ label: "Labels and packaging", points: us ? 2.5 : 1, max: 4, status: "unverified", reason: us ? "US labels are likely from a US supplier, but no label was checked." : "Check for English labels, country of origin and US units." });
  T.push(f.usVariantEvidence ? { label: "US product variants", points: 4, max: 4, status: "positive", reason: quoted(f.usVariantEvidence), url: f.usVariantEvidence.url }
    : { label: "US product variants", points: us ? 2.5 : 1, max: 4, status: "unverified", reason: "US-specific model numbers or UPCs were not confirmed." });

  const banned = isProhibited(catText), gate = rules.some((r) => r.approval);
  const A: Part[] = [];
  A.push(banned ? { label: "Category restrictions", points: 0, max: 6, status: "negative", reason: rules[rules.length - 1].concern, url: rules[rules.length - 1].url }
    : gate ? { label: "Category restrictions", points: 2, max: 6, status: "negative", reason: `${rules.find((r) => r.approval)!.label} commonly needs approval on Amazon.`, url: SELLER_CENTRAL }
    : { label: "Category restrictions", points: catText ? 4.5 : 2.5, max: 6, status: "unverified", reason: catText ? "No common category restriction applies, but check Seller Central." : "Category unknown, so restrictions are unknown.", url: SELLER_CENTRAL });
  A.push({ label: "Brand gating", points: 2, max: 5, status: "unverified", reason: "Gating status needs a check in your own Seller Central account (Add a Product).", url: SELLER_CENTRAL });
  A.push(f.riskEvidence ? { label: "IP and trademark", points: 0, max: 5, status: "negative", reason: quoted(f.riskEvidence), url: f.riskEvidence.url }
    : { label: "IP and trademark", points: f.authorizationEvidence || f.usRightsEvidence ? 4 : 2, max: 5, status: "unverified", reason: f.authorizationEvidence || f.usRightsEvidence ? "The authorization claim lowers IP risk. Get the letter and invoices." : "No authorization evidence to defend against an IP complaint.", url: "https://tmsearch.uspto.gov/" });
  A.push({ label: "Compliance and marketplace fit", points: banned ? 0 : rules.length ? 2 : 3, max: 4, status: "unverified", reason: rules.length ? rules[0].concern : "No category-specific compliance issue was identified.", url: rules[0]?.url });

  const R: Part[] = [];
  R.push({ label: "Supplier credibility", points: r1(i.credibility * 0.3), max: 3, status: i.credibility >= 6 ? "positive" : i.credibility < 3.5 ? "negative" : "unverified", reason: `Supplier credibility is ${i.credibility}/10.` });
  R.push(f.authorizationEvidence || f.usRightsEvidence ? { label: "Brand authorization", points: 2, max: 3, status: "positive", reason: `${quoted((f.usRightsEvidence ?? f.authorizationEvidence)!)} Supplier claim only.`, url: (f.usRightsEvidence ?? f.authorizationEvidence)!.url }
    : { label: "Brand authorization", points: i.supplierType === "Brand Owner" || i.supplierType === "Manufacturer" ? 1.5 : 0.5, max: 3, status: "unverified", reason: "No authorization evidence found. Ask for a letter from the brand." });
  R.push(f.riskEvidence ? { label: "Counterfeit indicators", points: 0, max: 2, status: "negative", reason: quoted(f.riskEvidence), url: f.riskEvidence.url }
    : { label: "Counterfeit indicators", points: 1.5, max: 2, status: "unverified", reason: "No counterfeit indicators in the collected sources. This does not prove authenticity." });
  R.push(i.conflicts.length ? { label: "Missing or conflicting data", points: 0.5, max: 2, status: "negative", reason: i.conflicts[0] }
    : { label: "Missing or conflicting data", points: f.classifiedBy === "none" ? 0.5 : 1.5, max: 2, status: "unverified", reason: f.classifiedBy === "none" ? "Little is known about this brand from the collected sources." : "No conflicts found in the collected sources." });

  const dimensions = { portfolio: dim(P), geographic: dim(G), technical: dim(T), amazon: dim(A), risk: dim(R) };
  const all = Object.values(dimensions).flatMap((d) => d.parts);
  const total = r1(Object.values(dimensions).reduce((s, d) => s + d.score, 0));
  const authorized = !!(f.authorizationEvidence || f.usRightsEvidence);
  const fit = categoryFit(catText || null, i.supplierCountry, f), listed = !!cc && EMBARGOED.has(cc) || f.voltage === "220-240V" || banned;
  const blockers = [!listed && fit.status === "BLOCKED" && (expiry(catText) ? `it is ${expiry(catText)!.what}` : "it is not suitable for Amazon US from this country"),cc && EMBARGOED.has(cc) && "the supplier country is embargoed", f.voltage === "220-240V" && "the products are 220–240V only", banned && "Amazon prohibits or tightly restricts this category", f.riskEvidence && "a counterfeit or IP warning was found"].filter(Boolean) as string[];
  // The category decides for non-US suppliers: a wishlist brand whose category can be sourced there stays open.
  const open = !!firm && !!cc && !us && !HIGH_RISK.has(cc) && ["CHECK", "SELLABLE"].includes(fit.status);
  let verdict: Verdict, explanation: string;
  if (blockers.length) { verdict = "NO-GO"; explanation = `Scored ${total}/100, but ${blockers.join(" and ")}.${!listed && fit.status === "BLOCKED" ? ` ${fit.reason}` : ""}`; }
  else if (total < t.conditionalThreshold && open) { verdict = "CONDITIONAL"; explanation = `Scored ${total}/100, which is low, but it is on your wishlist and its category can be sourced from ${from}.`; }
  else if (total < t.conditionalThreshold) { verdict = "NO-GO"; explanation = `Scored ${total}/100, below the ${t.conditionalThreshold}-point minimum. This reflects low fit or missing evidence, not proof of a problem.`; }
  else if (total >= t.goThreshold && authorized) { verdict = "GO"; explanation = `Scored ${total}/100, with authorization claimed by the supplier. Confirm it with the brand before ordering.`; }
  else { verdict = "CONDITIONAL"; explanation = total >= t.goThreshold ? `Scored ${total}/100, but held at CONDITIONAL because no brand authorization evidence was found.` : `Scored ${total}/100. Resolve the open points before ordering.`; }
  if (sell && cc && verdict !== "NO-GO") explanation += ` The supplier is ${likely ? "probably " : ""}in ${from} and you sell in the US${fit.status === "CHECK" ? `: ${fit.reason}` : ", so check US versions, US selling rights and import costs."}`;
  const next = [
    cc && !us && !f.usMarketEvidence && !f.usVariantEvidence && "Ask the supplier in writing whether it stocks US versions with UPC codes.",
    cc && !us && !f.usRightsEvidence && "Ask the brand for written permission to sell in the US.",
    !authorized && "Ask for a letter of authorization or a recent brand invoice.",
    "Check gating for sample ASINs in Seller Central.",
    f.electrical !== "no" && f.voltage === "unknown" && (f.electrical === "yes" ? "Get written confirmation of voltage and plug type." : "If the products are electrical, get written confirmation of voltage and plug type."),
    !i.productCount && "Ask for a price list with UPCs.",
    !us && "Check duty rates and get an import cost estimate.",
    i.wish && !firm && "Confirm or reject the uncertain wishlist match.",
    rules[0] && rules[0].regulator !== "Amazon" && `Collect the documents needed for ${rules[0].label.toLowerCase()} (${rules[0].regulator}).`,
  ].filter(Boolean) as string[];
  const pick = (s: Status) => all.filter((p) => p.status === s).map((p) => `${p.label}: ${p.reason}`);
  return { total, verdict, explanation, dimensions, positives: pick("positive"), negatives: pick("negative"), unverified: pick("unverified"), nextSteps: next, usSelling: sell };
}
const abroad = (country: string, likely = false) => `The supplier is ${likely ? "probably " : ""}in ${inText(country)}, but you sell in the US. Its goods must be imported and may not be US versions.`;
/** Reports made before US selling notes existed get them when opened. Scores and verdicts stay as they were. */
export function withUsSelling<T extends { details: any; facts: any; country: string | null; verdict: string }>(e: T): T {
  if (!e.details || e.details.usSelling !== undefined) return e;
  const d = { ...e.details }, parts = d.dimensions?.geographic?.parts as Part[] | undefined, cc = countryCode(e.country), old = parts?.find((p) => p.label === "Supplier country");
  if (!old || !cc) return e;
  const unknown = /unknown/.test(old.reason);
  d.usSelling = usSelling(e.facts?.category ?? null, e.country, e.facts ?? {});
  if (d.usSelling && (unknown || (d.usSelling.status === "BLOCKED" && e.verdict !== "NO-GO"))) d.usSelling.points = [...d.usSelling.points, "This score was made before these checks. Scan the supplier again to update the score and verdict."];
  if (cc !== "US" && !EMBARGOED.has(cc) && !HIGH_RISK.has(cc)) {
    const fixed: Part = { ...old, status: "negative", reason: abroad(e.country!) }, was = `Supplier country: ${old.reason}`;
    d.dimensions = { ...d.dimensions, geographic: { ...d.dimensions.geographic, parts: parts!.map((p) => (p === old ? fixed : p)) } };
    d.unverified = (d.unverified ?? []).filter((x: string) => x !== was); d.negatives = [...(d.negatives ?? []).filter((x: string) => x !== was), `Supplier country: ${fixed.reason}`];
  }
  return { ...e, details: d };
}

/** The exact reason the supplier's website could not be read, taken from the limits noted during the scan. */
export function unreadReason(limits: string[]): string {
  const l = limits.join("\n"), down = l.match(/The website could not be reached \(([\s\S]*?)\)\. Upload/)?.[1];
  if (/refused automated access/.test(l)) return "the website blocked our bot, so the app could not access it";
  if (/robots\.txt does not allow bots to read the home page/.test(l)) return "the website's robots.txt file does not allow bots, so the app did not open it";
  if (/website asks for a login/.test(l)) return "the website can only be read after a login, and the app does not sign in";
  if (/No website was given/.test(l)) return "no website was given for this supplier";
  if (/website address was not found/.test(l)) return "the website address was not found, so check the link";
  if (/does not open a normal web page/.test(l)) return "the website address does not open a normal web page, so check the link";
  if (!down) return "the website could not be read";
  if (/429/.test(down)) return "the website limited our bot for sending too many requests (error 429)";
  if (/returned 5\d\d/.test(down)) return `the website had a server problem during the scan (error ${down.match(/5\d\d/)![0]})`;
  if (/certificate|self.signed|altname/i.test(down)) return `the website's security certificate has a problem${/expired/i.test(down) ? " (it has expired)" : ""}, so the app did not open it`;
  if (/timeout|timed out|aborted/i.test(down)) return "the website took too long to answer";
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(down)) return "the website address could not be found, so check the link";
  return "the website did not accept the connection during the scan";
}
/** Why parts of the credibility score could not be checked. Empty when everything was checked. */
export function credibilityGaps(limits: string[], site: { reachable?: boolean; pages?: number } | null | undefined, searched: boolean): string[] {
  return [
    !site?.reachable ? unreadReason(limits) : (site.pages ?? 0) <= 1 && limits.some((l) => /almost no readable text/.test(l)) && "the website's home page showed almost no text to the app, probably because it needs JavaScript",
    !searched && "web search was not available, so reviews and reputation were not checked",
  ].filter(Boolean) as string[];
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export type Signals = {
  reachable: boolean; https: boolean; pages: number; nameOnSite: boolean; emailOnDomain: boolean; freeEmailOnly: boolean; phone: boolean; address: boolean;
  registry: "match" | "partial" | "none" | "unchecked"; domainYears: number | null; foundedYear: number | null; independentHits: number; profileHits: number; adverseHits: number; searched: boolean;
  documents: boolean; policies: boolean; countryConflict: boolean; /** Why the website could not be read. */ unread?: string | null;
};
export function scoreCredibility(s: Signals): { score: number; parts: Part[] } {
  const p = (label: string, points: number, max: number, status: Status, reason: string): Part => ({ label, points: r1(points), max, status, reason });
  const years = Math.max(s.domainYears ?? 0, s.foundedYear ? new Date().getFullYear() - s.foundedYear : 0);
  const unread = !s.reachable ? s.unread ?? "the website could not be read" : null, skipped = `Not checked, because ${unread}.`;
  const parts = [
    p("Website legitimacy", !s.reachable ? 0 : (s.https ? 0.5 : 0) + (s.pages >= 3 ? 0.4 : 0.2) + ((s.domainYears ?? 0) >= 2 ? 0.6 : 0), 1.5, !s.reachable ? "unverified" : (s.domainYears ?? 9) < 1 ? "negative" : s.https ? "positive" : "negative",
      unread ? `Not scored. ${cap(unread)}.` : `${s.https ? "Secure site" : "No HTTPS"}, ${s.pages} page(s) read${s.domainYears != null ? `, domain registered ${s.domainYears} year(s) ago` : ", domain age unknown"}. Design quality is not scored.`),
    p("Identity consistency", (s.nameOnSite ? 0.7 : 0) + (s.emailOnDomain ? 0.4 : 0) + (s.registry === "match" ? 0.4 : 0) - (s.countryConflict ? 0.6 : 0) < 0 ? 0 : (s.nameOnSite ? 0.7 : 0) + (s.emailOnDomain ? 0.4 : 0) + (s.registry === "match" ? 0.4 : 0) - (s.countryConflict ? 0.6 : 0), 1.5, s.countryConflict ? "negative" : s.nameOnSite ? "positive" : "unverified",
      s.countryConflict ? "The country entered differs from the country found in research." : s.nameOnSite ? "The company name appears on its own website." : unread ? skipped : "The company name was not found on the website."),
    p("Public business presence", s.registry === "match" ? 1.5 : Math.min(1, (s.registry === "partial" ? 0.4 : 0) + s.profileHits * 0.3 + s.independentHits * 0.1), 1.5, s.registry === "match" ? "positive" : s.independentHits ? "positive" : "unverified",
      s.registry === "match" ? "An active legal entity record matches the name." : s.searched ? `${s.independentHits} independent page(s) mention the company. No registry record was confirmed.` : "No registry match, and web search was not available."),
    p("Contact information", (s.emailOnDomain ? 0.5 : 0) + (s.phone ? 0.4 : 0) + (s.address ? 0.6 : 0), 1.5, s.freeEmailOnly ? "negative" : s.phone && s.address ? "positive" : "unverified",
      s.freeEmailOnly ? "Only a free email address was found." : unread && !s.emailOnDomain && !s.phone && !s.address ? skipped : `Found: ${[s.emailOnDomain && "company email", s.phone && "phone", s.address && "address"].filter(Boolean).join(", ") || "none"}.`),
    p("Company history", years >= 10 ? 1.3 : years >= 5 ? 1 : years >= 2 ? 0.6 : 0.1, 1.3, years >= 5 ? "positive" : years ? "unverified" : "unverified", years ? `About ${years} year(s) of history indicated by the domain record or the company's own statement.` : "No history evidence found."),
    p("Independent reputation", !s.searched ? 0 : s.adverseHits ? 0 : Math.min(1.5, 0.5 + s.independentHits * 0.2), 1.5, s.adverseHits ? "negative" : s.independentHits >= 3 ? "positive" : "unverified",
      !s.searched ? "Web search was not available, so reputation is unknown." : s.adverseHits ? `${s.adverseHits} page(s) mention complaints or fraud together with this name. Review them manually.` : `No complaints in the pages found, from ${s.independentHits} independent mention(s).`),
    p("Available documentation", (s.documents ? 0.7 : 0) + (s.policies ? 0.5 : 0), 1.2, s.documents || s.policies ? "positive" : "unverified", s.documents || s.policies ? `Found: ${[s.documents && "catalogue or brand list", s.policies && "terms or policies"].filter(Boolean).join(", ")}.` : unread ? skipped : "No catalogue, terms or policies found."),
  ];
  return { score: r1(parts.reduce((a, b) => a + b.points, 0)), parts };
}
export function supplierVerdict(brands: { score: number; verdict: Verdict; name: string }[], credibility: number, adverse: number, country: string | null, t: Pick<AppSettings, "goThreshold" | "conditionalThreshold">, fit?: SupplierFit, siteRead = true, gaps: string[] = []) {
  const top = [...brands].sort((a, b) => b.score - a.score).slice(0, 10);
  const avg = top.length ? top.reduce((s, b) => s + b.score, 0) / top.length : 0;
  const score = r1(top.length ? avg * 0.7 + credibility * 3 : credibility * 3);
  const cc = countryCode(country), go = brands.filter((b) => b.verdict === "GO").length;
  let verdict: Verdict, explanation: string;
  if (cc && EMBARGOED.has(cc)) { verdict = "NO-GO"; explanation = `${country} is under a comprehensive US embargo.`; }
  else if (fit?.status === "BLOCKED") { verdict = "NO-GO"; explanation = `Not suitable for Amazon US. ${fit.summary}${brands.length ? "" : " No brands could be confirmed, so this is based on what the supplier says it sells."}`; }
  else if (!brands.length) { verdict = "CONDITIONAL"; explanation = "No brands could be confirmed, so the portfolio cannot be judged. Add a brand list or catalogue and scan again."; }
  else if (brands.every((b) => b.verdict === "NO-GO")) { verdict = "NO-GO"; explanation = `None of the ${brands.length} brands reached the minimum score.`; }
  // An unread website loses its credibility points only because nothing could be checked, so a low score proves nothing there.
  else if (siteRead && credibility < 3 && adverse > 0) { verdict = "NO-GO"; explanation = `Credibility is ${credibility}/10 and public complaints were found.`; }
  else if (score < t.conditionalThreshold) { verdict = "NO-GO"; explanation = `The overall score is ${score}/100, below the ${t.conditionalThreshold}-point minimum. This reflects low fit or missing evidence, not proof of a problem.`; }
  else if (score >= t.goThreshold && credibility >= 6 && go) { verdict = "GO"; explanation = `${go} brand(s) scored GO and credibility is ${credibility}/10.`; }
  else { verdict = "CONDITIONAL"; explanation = `${go} of ${brands.length} brands scored GO and credibility is ${credibility}/10. Resolve the open points first.`; }
  if (gaps.length) explanation += ` The credibility score of ${credibility}/10 is not complete because ${gaps.join(". Also, ")}.${siteRead ? "" : " So its company identity and contact details could not be checked on the site."}`;
  if (!siteRead && adverse && verdict === "CONDITIONAL") explanation += ` ${adverse} page(s) mention complaints, so read them before you order.`;
  return { score, verdict, explanation: `${explanation} ${top.length ? `The overall score is 70% the average of the top ${top.length} brand(s) and 30% credibility.` : "The overall score counts credibility only."}` };
}
