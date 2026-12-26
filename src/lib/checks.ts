export type CheckStatus = "VERIFIED" | "LIKELY" | "UNVERIFIED" | "WARNING" | "FAILED" | "NOT APPLICABLE";
export const CHECK_STATUSES: CheckStatus[] = ["VERIFIED", "LIKELY", "UNVERIFIED", "WARNING", "FAILED", "NOT APPLICABLE"];
export type Confidence = "High" | "Medium" | "Low";
export type CheckDef = { n: number; name: string; category: string; action: string; critical?: boolean; required?: boolean; independent?: boolean };
const A = "Business legitimacy", B = "Reputation and history", C = "Digital footprint", D = "Brand authorization", E = "Payment and operational risk";
export const CHECKS: CheckDef[] = [
  { n: 1, name: "Company registration and legal existence", category: A, action: "Ask for the registration number and look it up in the state or national registry.", critical: true, required: true, independent: true },
  { n: 2, name: "Business address verification", category: A, action: "Match the address to a registry record or utility bill, and check that it is a commercial site.", required: true, independent: true },
  { n: 3, name: "Website ownership and consistency", category: A, action: "Confirm that the domain, email and legal name belong to the same company.", critical: true },
  { n: 4, name: "Contact information validity", category: A, action: "Call the published phone number and email a company-domain address.", required: true },
  { n: 5, name: "Public business history", category: B, action: "Ask for trade references and the year of incorporation.", independent: true },
  { n: 6, name: "Independent reviews and reputation", category: B, action: "Check BBB, Trustpilot and trade references by hand.", independent: true },
  { n: 7, name: "Complaints, fraud allegations or suspicious reports", category: B, action: "Read the linked reports and search court and consumer-complaint records.", critical: true, required: true, independent: true },
  { n: 8, name: "Website quality and domain history", category: C, action: "Compare the domain age with the company's claimed history." },
  { n: 9, name: "Professional business presence", category: C, action: "Look for a LinkedIn page with real employees and a trade directory listing.", independent: true },
  { n: 10, name: "Consistency across public business profiles", category: C, action: "Compare name, address and phone across public profiles.", independent: true },
  { n: 11, name: "Authorization from specifically requested brands", category: D, action: "Ask each requested brand to confirm the supplier in writing.", critical: true, independent: true },
  { n: 12, name: "Authorization for discovered portfolio brands", category: D, action: "Ask for authorization letters for the brands you plan to buy.", critical: true, independent: true },
  { n: 13, name: "Distributor or reseller status", category: D, action: "Check the brands' official distributor lists.", critical: true, required: true, independent: true },
  { n: 14, name: "Brand distribution territory compatibility", category: D, action: "Confirm in writing that US and Amazon resale are allowed.", independent: true },
  { n: 15, name: "Payment method and transaction risk", category: E, action: "Use a traceable method with buyer protection for the first order.", critical: true },
  { n: 16, name: "Bank account and company-name consistency", category: E, action: "Get bank details on a signed invoice and verify them by calling a known number.", critical: true },
  { n: 17, name: "Import, shipping and operational risk", category: E, action: "Confirm Incoterms, HTS codes, duties, lead times and importer of record." },
];
export type ValidationVerdict = "GO" | "PROCEED WITH CAUTION" | "NO-GO";
export function validationVerdict(checks: { number: number; status: CheckStatus }[]): { verdict: ValidationVerdict; reason: string; counts: Record<CheckStatus, number> } {
  const counts = Object.fromEntries(CHECK_STATUSES.map((s) => [s, checks.filter((c) => c.status === s).length])) as Record<CheckStatus, number>;
  const def = (n: number) => CHECKS[n - 1];
  const failed = checks.filter((c) => c.status === "FAILED");
  const names = (l: { number: number }[]) => l.map((c) => def(c.number).name.toLowerCase()).join("; ");
  if (failed.some((c) => def(c.number).critical) || failed.length >= 2) return { verdict: "NO-GO", reason: `Serious red flags: ${names(failed)}.`, counts };
  const applicable = checks.filter((c) => c.status !== "NOT APPLICABLE");
  const good = applicable.filter((c) => c.status === "VERIFIED" || c.status === "LIKELY");
  const open = applicable.filter((c) => def(c.number).required && c.status === "UNVERIFIED");
  const warn = checks.filter((c) => c.status === "WARNING" || c.status === "FAILED");
  if (checks.length === CHECKS.length && !warn.length && !open.length && applicable.length && good.length / applicable.length >= 0.7) return { verdict: "GO", reason: `${good.length} of ${applicable.length} applicable checks are verified or likely, with no warnings.`, counts };
  return { verdict: "PROCEED WITH CAUTION", reason: warn.length ? `Needs manual review: ${names(warn)}.` : open.length ? `Key checks are still unverified: ${names(open)}.` : `Only ${good.length} of ${applicable.length} applicable checks have supporting evidence.`, counts };
}
export type CheckEvidence = { quote: string; url: string; title?: string; independent: boolean };
export type CheckResult = { number: number; status: CheckStatus; explanation: string; confidence: Confidence; evidence: CheckEvidence[]; action: string };
const OFFICIAL = /\.gov(\.[a-z]{2})?$|\.gov$|\.gouv\.|europa\.eu$/i;
const REGISTRY = /(^|\.)(gleif\.org|opencorporates\.com)$/i, STAFF = /(^|\.)(indeed|glassdoor|comparably|ziprecruiter|careerbliss|simplyhired|salary)\./i;
const AUTHORIZED = /\b(authori[sz]ed|official|exclusive|appointed|approved)\b[^.]{0,80}\b(distribut\w*|dealers?|resellers?|partners?|wholesalers?)\b/i;
const TERRITORY = /\b(territor\w+|united states|u\.s\.a?\.?|usa?|north america|nationwide)\b/i;
const STREET = /\b(\d{1,6}(?:-\d+)?)\s+((?:[A-Za-z0-9.'-]+\s+){0,4}?[A-Za-z0-9.'-]+)\s+(?:street|st|avenue|ave|boulevard|blvd|road|rd|drive|dr|court|ct|lane|ln|way|parkway|pkwy|highway|hwy|place|pl|plaza|circle|cir|terrace|ter|square|sq)\b/gi;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const streets = (s: string) => [...s.matchAll(STREET)].map((m) => `${m[1]} ${m[2]}`.toLowerCase().replace(/[.']/g, ""));
export type GuardFacts = { brands?: string[]; requested?: string[]; address?: string | null; /** Street addresses in every independent source, whether or not the AI quoted them. */ otherStreets?: { street: string; host: string }[] };
/** What each check really needs. An AI tends to call a plausible page proof, so the rules here decide, not the AI. */
function limit(r: CheckResult, f: GuardFacts): CheckResult {
  if (r.status !== "VERIFIED" && r.status !== "LIKELY") return r;
  const none = (explanation: string): CheckResult => ({ ...r, status: "UNVERIFIED", confidence: "Low", explanation });
  const likely = (why: string): CheckResult => (r.status === "VERIFIED" ? { ...r, status: "LIKELY", confidence: r.confidence === "High" ? "Medium" : r.confidence, explanation: `${r.explanation} ${why}` } : r);
  const ind = r.evidence.filter((e) => e.independent), host = (e: CheckEvidence) => new URL(e.url).hostname, said = (e: CheckEvidence) => `${e.title ?? ""}. ${e.quote}`;
  const official = ind.some((e) => OFFICIAL.test(host(e)) || REGISTRY.test(host(e)));
  switch (r.number) {
    case 1: case 5: return official ? r : likely("Based on directories, not an official register.");
    case 2: {
      const found = [...new Set(ind.flatMap((e) => streets(e.quote)))], own = streets(f.address ?? "")[0], all = [...new Set([...found, ...(own ? [own] : [])])];
      if (all.length > 1) return none(`Sources give different street addresses (${all.slice(0, 3).join("; ")}). Find out which one is current.`);
      const other = (f.otherStreets ?? []).find((x) => !all.includes(x.street));
      if (other && all.length) return { ...likely(""), status: "LIKELY", confidence: "Low", explanation: `Sources support ${all[0]}, but ${other.host} lists ${other.street}. Find out which one is current.` };
      return found.length && own ? r : likely("No independent source confirms the exact street address on the website.");
    }
    case 6: {
      const e = r.evidence.filter((x) => !STAFF.test(host(x)));
      return e.length ? { ...likely("Reviews can be selective."), evidence: e } : none("Only employee reviews were found. They say nothing about the company as a supplier.");
    }
    case 7: return likely("Finding no complaints does not prove that none exist.");
    case 10: {
      const listed = [...new Set((f.otherStreets ?? []).map((x) => x.street))];
      if (listed.length > 1) return none(`Public sources list different street addresses (${listed.slice(0, 3).join("; ")}), so the profiles do not fully agree.`);
      return new Set(ind.map(host)).size >= 2 ? r : likely("Only one independent profile was compared.");
    }
    case 11: case 12: case 13: case 14: {
      const list = (r.number === 11 ? f.requested : [...(f.requested ?? []), ...(f.brands ?? [])]) ?? [];
      const proof = ind.filter((e) => AUTHORIZED.test(said(e)) && list.some((b) => squash(b).length > 2 && squash(said(e)).includes(squash(b))) && (r.number !== 14 || TERRITORY.test(said(e))));
      const byBrand = proof.some((e) => list.some((b) => squash(b).length > 2 && squash(host(e)).includes(squash(b))));
      if (byBrand) return r;
      if (proof.length) return likely("The brand itself has not confirmed it.");
      if (r.number === 13 && ind.some((e) => /\b(distributor|wholesaler|distribution)\b/i.test(said(e)))) return { ...likely("This shows that it works as a distributor, not that any brand authorized it."), status: "LIKELY" };
      return none(r.number === 14 ? "No source states a sales territory agreed with a brand." : "No independent source says that a brand authorized this supplier.");
    }
    case 15: return ind.length ? likely("Confirm the terms in writing.") : none("Only the supplier describes its payment terms, so the risk is not verified.");
    default: return r;
  }
}
/** Limits what an AI finding may claim, based on the evidence that survived quote checking. */
export function guardCheck(input: CheckResult, facts: GuardFacts = {}): CheckResult {
  const r = input.evidence.length ? limit(input, facts) : input;
  const d = CHECKS[r.number - 1];
  if (r.status === "NOT APPLICABLE") return r;
  if (!r.evidence.length) return { ...r, status: "UNVERIFIED", confidence: "Low", explanation: r.status === "UNVERIFIED" ? r.explanation : "No quotable public evidence supports a conclusion for this check." };
  const indep = r.evidence.filter((e) => e.independent), hosts = new Set(indep.map((e) => new URL(e.url).hostname));
  let { status, explanation, confidence } = r;
  if (status === "FAILED" && !(hosts.size >= 2 || [...hosts].some((h) => OFFICIAL.test(h)))) { status = "WARNING"; explanation += " Kept as a warning because it rests on a single unofficial source."; }
  if (d.independent && !indep.length && (status === "VERIFIED" || status === "LIKELY")) {
    if (r.number >= 11 && r.number <= 14) { status = "UNVERIFIED"; confidence = "Low"; explanation += " Only the supplier itself makes this claim, so it is not counted as evidence of authorization."; }
    else if (status === "VERIFIED") { status = "LIKELY"; confidence = "Low"; explanation += " Only the supplier's own site supports this."; }
  }
  if (status === "UNVERIFIED") confidence = "Low";
  return { ...r, status, explanation, confidence };
}
