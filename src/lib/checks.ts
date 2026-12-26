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
/** Limits what an AI finding may claim, based on the evidence that survived quote checking. */
export function guardCheck(r: CheckResult): CheckResult {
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
