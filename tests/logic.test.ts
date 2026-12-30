import { describe, expect, it } from "vitest";
import { compareBrands, distance, BrandIndex, normalizeBrand, tokens } from "@/lib/matching";
import { credibilityGaps, emptyFacts, scoreBrand, scoreCredibility, supplierVerdict, unreadReason, type BrandInput } from "@/lib/scoring";
import { CHECKS, guardCheck, validationVerdict, type CheckStatus } from "@/lib/checks";
import { checkUrl, isPublicIp, robotsAllows, normalizeWebsite } from "@/lib/net";
import { brandsFromPage, flatten, parseHtml, quoteFound } from "@/lib/html";
import { can, ROLES } from "@/lib/permissions";
import { decrypt, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { verifyQuote, claimFor } from "@/lib/screening";
import { isAdverse, identifies, isRefusal } from "@/lib/research";

const T = { goThreshold: 70, conditionalThreshold: 40 };
const input = (o: Partial<BrandInput> = {}): BrandInput => ({ brand: "Acme", facts: emptyFacts(), wish: null, wantedCategories: ["Tools"], wishlistSize: 5, strategy: "", productCount: 0, mentions: 1, supplierCountry: "United States", supplierType: "Distributor", credibility: 7, conflicts: [], ...o });
const e = { quote: "Authorized distributor of Acme in the United States", url: "https://x.com/a" };

describe("matching", () => {
  const m = (a: string, b: string, aliases: string[] = []) => compareBrands({ name: a, aliases }, b)?.type ?? null;
  it("classifies matches", () => {
    expect(m("Black & Decker", "BLACK AND DECKER")).toBe("EXACT");
    expect(m("Dr. Bronner's", "Dr Bronners")).toBe("EXACT");
    expect(m("Acme Inc.", "Acme")).toBe("EXACT");
    expect(m("Rubbermaid", "Rubermaid")).toBe("SPELLING_VARIATION");
    expect(m("Procter & Gamble", "P&G", ["P&G"])).toBe("ALTERNATIVE_NAME");
    expect(m("Nike", "Nile")).toBe("POSSIBLE_FALSE_MATCH");
    expect(m("Apple", "Apple Valley")).toBe("POSSIBLE_FALSE_MATCH");
    expect(m("Studio 54", "Studio 64")).not.toBe("SPELLING_VARIATION");
    expect(m("Bosch", "Makita")).toBeNull();
    expect(normalizeBrand("株式会社")).not.toBe("");
  });
  it("measures edits", () => { expect(distance("abcd", "abdc")).toBe(1); expect(distance("kitten", "sitting")).toBe(3); expect(distance("abc", "abc", 1)).toBe(0); expect(distance("abcdef", "uvwxyz", 1)).toBe(2); });
  it("index finds everything a full comparison finds", () => {
    const names = ["Rubbermaid", "Rubermaid", "Rubbermiad", "Black Decker", "Black & Decker", "Nike", "Nile", "Mike", "Apple", "Apple Valley", "KitchenAid", "Kitchen Aid", "Kitchenade", "Hamilton Beach", "Hamliton Beach", "Energizer", "Energiser", "Duracell", "Duracel", "3M", "Scotch", "Scotch Brite", "Oxo", "Oxa"];
    const items = names.map((name) => ({ name })), ix = new BrandIndex(items);
    for (const n of names) expect(new Set(ix.find({ name: n }).map((x) => x.item.name)), n).toEqual(new Set(names.filter((x) => compareBrands({ name: n }, x))));
  });
  it("handles 1,000 wishlist brands against 20,000 supplier brands", () => {
    const w = (i: number) => (i * 2654435761 % 4294967296).toString(36).replace(/\d/g, (d) => "bcdfghjklm"[+d]) + "or";
    const ix = new BrandIndex(Array.from({ length: 20000 }, (_, i) => ({ name: w(i + 1) }))), t = Date.now();
    let n = 0; for (let i = 0; i < 1000; i++) n += ix.find({ name: w(i * 20 + 1) }).filter((x) => x.match.type === "EXACT").length;
    expect(n).toBe(1000); expect(Date.now() - t).toBeLessThan(6000);
  });
});
describe("scoring", () => {
  it("dimension maxima are 30/20/20/20/10 and totals add up", () => {
    const s = scoreBrand(input(), T);
    expect(Object.values(s.dimensions).map((d) => d.max)).toEqual([30, 20, 20, 20, 10]);
    for (const c of [input(), input({ supplierCountry: "China" }), input({ wish: { matchType: "EXACT", confidence: 100, priority: "High" }, credibility: 10, productCount: 50, facts: { ...emptyFacts(), electrical: "no", authorizationEvidence: e, usRightsEvidence: e, usMarketEvidence: e, standardsEvidence: e, usVariantEvidence: e, category: "Tools", classifiedBy: "ai" } })]) {
      const r = scoreBrand(c, T); expect(r.total).toBeCloseTo(Object.values(r.dimensions).reduce((a, d) => a + d.score, 0), 1);
      for (const d of Object.values(r.dimensions)) for (const p of d.parts) { expect(p.points).toBeLessThanOrEqual(p.max); expect(p.reason.length).toBeGreaterThan(5); }
    }
  });
  it("needs authorization evidence for GO", () => {
    const strong = { wish: { matchType: "EXACT", confidence: 100, priority: "High" as const }, credibility: 9, productCount: 40 };
    const f = { ...emptyFacts(), category: "Hand tools", electrical: "no" as const, usMarketEvidence: e, standardsEvidence: e, usVariantEvidence: e, classifiedBy: "ai" as const };
    const without = scoreBrand(input({ ...strong, facts: f }), T);
    expect(without.total).toBeGreaterThan(70); expect(without.verdict).toBe("CONDITIONAL");
    expect(scoreBrand(input({ ...strong, facts: { ...f, authorizationEvidence: e, usRightsEvidence: e } }), T).verdict).toBe("GO");
  });
  it("blocks 240V-only goods and embargoed countries, and never claims a brand is ungated", () => {
    expect(scoreBrand(input({ facts: { ...emptyFacts(), electrical: "yes", voltage: "220-240V", voltageEvidence: { quote: "230V", url: "https://x.com" } } }), T).verdict).toBe("NO-GO");
    expect(scoreBrand(input({ supplierCountry: "Iran" }), T).verdict).toBe("NO-GO");
    const g = scoreBrand(input(), T).dimensions.amazon.parts.find((p) => p.label === "Brand gating")!;
    expect(g.status).toBe("unverified"); expect(g.points).toBeLessThan(g.max);
  });
  it("credibility tops out at 10 and is low with no evidence", () => {
    const best = { reachable: true, https: true, pages: 9, nameOnSite: true, emailOnDomain: true, freeEmailOnly: false, phone: true, address: true, registry: "match" as const, domainYears: 20, foundedYear: 1990, countryConflict: false };
    expect(scoreCredibility(best).score).toBe(10); expect(scoreCredibility(best).parts.reduce((a, p) => a + p.max, 0)).toBeCloseTo(10);
    expect(scoreCredibility(best).parts.map((p) => [p.label, p.max])).toEqual([["Website legitimacy", 2.5], ["Identity consistency", 2.5], ["Contact information", 2.5], ["Company history", 2.5]]);
    for (const p of scoreCredibility({ ...best, registry: "none", countryConflict: true, nameOnSite: false }).parts) { expect(p.points).toBeGreaterThanOrEqual(0); expect(p.points).toBeLessThanOrEqual(p.max); }
    expect(scoreCredibility({ ...best, reachable: false, https: false, pages: 0, nameOnSite: false, emailOnDomain: false, phone: false, address: false, registry: "none", domainYears: null, foundedYear: null }).score).toBeLessThan(1);
  });
  it("does not reject a supplier only because no brands were found", () => expect(supplierVerdict([], 5, 0, "Canada", T).verdict).toBe("CONDITIONAL"));
});
describe("validation verdict", () => {
  const all = (s: CheckStatus) => CHECKS.map((c) => ({ number: c.n, status: s }));
  const set = (base: CheckStatus, o: Record<number, CheckStatus>) => all(base).map((c) => ({ ...c, status: o[c.number] ?? c.status }));
  it("has 17 checks", () => expect(CHECKS.map((c) => c.n)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1)));
  it("covers the three outcomes", () => {
    expect(validationVerdict(all("VERIFIED")).verdict).toBe("GO");
    expect(validationVerdict(all("UNVERIFIED")).verdict).toBe("PROCEED WITH CAUTION");
    expect(validationVerdict(set("VERIFIED", { 7: "WARNING" })).verdict).toBe("PROCEED WITH CAUTION");
    expect(validationVerdict(set("VERIFIED", { 1: "FAILED" })).verdict).toBe("NO-GO");
    expect(validationVerdict(set("VERIFIED", { 8: "FAILED" })).verdict).toBe("PROCEED WITH CAUTION");
    expect(validationVerdict(set("VERIFIED", { 13: "UNVERIFIED" })).verdict).toBe("PROCEED WITH CAUTION");
    expect(validationVerdict(set("VERIFIED", { 16: "UNVERIFIED", 11: "NOT APPLICABLE" })).verdict).toBe("GO");
  });
  it("limits AI claims to their evidence", () => {
    const base = { explanation: "x", confidence: "High" as const, action: "a" }, own = { quote: "q", url: "https://s.com/a", independent: false }, ind = { quote: "q", url: "https://news.com/a", independent: true };
    expect(guardCheck({ ...base, number: 1, status: "VERIFIED", evidence: [] }).status).toBe("UNVERIFIED");
    expect(guardCheck({ ...base, number: 13, status: "VERIFIED", evidence: [own] }).status).toBe("UNVERIFIED");
    expect(guardCheck({ ...base, number: 7, status: "FAILED", evidence: [ind] }).status).toBe("WARNING");
    expect(guardCheck({ ...base, number: 7, status: "FAILED", evidence: [{ ...ind, url: "https://www.justice.gov/x" }] }).status).toBe("FAILED");
  });
});
describe("web safety and evidence", () => {
  it("blocks private and odd addresses", () => {
    for (const u of ["http://127.0.0.1", "http://169.254.169.254/x", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://localhost", "http://db.internal", "ftp://a.com", "http://a.com:8080", "http://u:p@a.com", "http://2130706433/"]) expect(() => checkUrl(u), u).toThrow();
    expect(isPublicIp("8.8.8.8")).toBe(true); expect(checkUrl("https://example.com/x").hostname).toBe("example.com");
    expect(normalizeWebsite("WWW.Example.com/")).toEqual({ url: "https://www.example.com", domain: "example.com" });
  });
  it("follows robots rules", () => {
    const r = "User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$\n\nUser-agent: badbot\nDisallow: /";
    expect(robotsAllows(r, "/a")).toBe(true); expect(robotsAllows(r, "/private/x")).toBe(false); expect(robotsAllows(r, "/private/ok")).toBe(true); expect(robotsAllows(r, "/a.pdf")).toBe(false); expect(robotsAllows("User-agent: *\nDisallow: /", "/")).toBe(false);
  });
  it("extracts brands from structure and survives hostile nesting", () => {
    const p = parseHtml(`<title>Our Brands</title><script>x</script><a href="/brands/bosch">Bosch</a><a href="/brands">All Brands</a><img alt="Makita logo" src="m.png">`, "https://s.com/brands");
    expect(brandsFromPage(p, "https://s.com/brands")).toEqual(["Bosch", "Makita"]); expect(p.text).not.toContain("x</");
    const t = Date.now(); expect(parseHtml("start" + "<div>".repeat(600000), "https://s.com").text).toBe("start"); expect(Date.now() - t).toBeLessThan(2000);
  });
  it("rejects invented quotes", () => {
    expect(quoteFound("authorized distributor of Bosch", "We are an Authorized  Distributor of BOSCH.")).toBe(true);
    expect(verifyQuote("exclusive US rights to Bosch", [{ url: "https://s.com", content: "We sell Bosch." }])).toBeNull();
    expect(claimFor("Bosch", [{ url: "https://s.com", content: "We are an authorized distributor of Bosch in the USA. Makita is popular." }]).us).toBeTruthy();
    expect(claimFor("Makita", [{ url: "https://s.com", content: "We are an authorized distributor of Bosch in the USA. Makita is popular." }]).auth).toBeNull();
  });
  it("recognises block pages sent as normal pages", () => {
    expect(isRefusal("https://a.com/AccessDenied.aspx", "Shop", "x".repeat(5000))).toBe(true); expect(isRefusal("https://a.com/", "Just a moment...", "")).toBe(true); expect(isRefusal("https://a.com/brands", "Our Brands", "Bosch Makita")).toBe(false);
  });
  it("keeps other companies out", () => {
    expect(identifies({ url: "https://n.com", title: "Acme Tools reviews", snippet: "" }, { name: "Acme Tools LLC", domain: "acmetools.com" })).toBe(true);
    expect(identifies({ url: "https://n.com", title: "Acme Foods scam", snippet: "" }, { name: "Acme Tools LLC", domain: "acmetools.com" })).toBe(false);
    expect(isAdverse({ title: "Acme", content: "There are no complaints filed" })).toBe(false); expect(isAdverse({ title: "Acme scam", content: "" })).toBe(true);
  });
});
describe("access", () => {
  it("matches the role definitions", () => {
    expect(ROLES.filter((r) => can(r, "research"))).toEqual(["admin", "manager", "researcher", "user"]); expect(ROLES.filter((r) => can(r, "override"))).toEqual(["admin", "manager", "user"]);
    expect(ROLES.filter((r) => can(r, "backup"))).toEqual(["admin"]); expect(ROLES.every((r) => can(r, "export"))).toBe(true); expect(can("viewer", "note")).toBe(false);
  });
  it("hashes passwords and encrypts secrets", async () => {
    const h = await hashPassword("correct horse"); expect(await verifyPassword("correct horse", h)).toBe(true); expect(await verifyPassword("wrong", h)).toBe(false);
    const c = encrypt("gsk_x"); expect(c).not.toContain("gsk"); expect(decrypt(c)).toBe("gsk_x");
  });
});
describe("company names with an ampersand", () => {
  it("match either spelling", () => { for (const t of ["Phillips Pet Food & Supplies", "Phillips Pet Food and Supplies"]) expect(flatten(t)).toBe(tokens("Phillips Pet Food & Supplies").join(" ")); });
});

import { mentioned, routes } from "@/lib/assistant";
it("does not mistake directory small print for a complaint", () => {
  const bbb = "BBB does not verify the accuracy of information. [...] When considering complaint information, please consider the company's size and volume of transactions. Note that the nature of complaints and a company\u2019s responses to them are often more important than the number of complaints. BBB Business Profiles generally cover a three-year reporting period.";
  expect(isAdverse({ title: "Acme | BBB Business Profile", content: bbb })).toBe(false);
  expect(isAdverse({ title: "Acme", content: "File a Complaint. Leave a Review." })).toBe(false);
  expect(isAdverse({ title: "Acme", content: bbb + " 14 complaints closed in the last 3 years." })).toBe(true);
  expect(isAdverse({ title: "Acme sued by distributor", content: bbb })).toBe(true);
  expect(isAdverse({ title: "File a Complaint against Acme | Better Business Bureau", content: "# File a Complaint against Acme ## Does your complaint qualify?" })).toBe(false);
  const help = { title: "Acme Customer Service Phone Number", content: "How can I be sure these phone numbers are not scams or fraud lines? Contact information is not verified." };
  expect(isAdverse(help)).toBe(false); expect(isAdverse({ ...help, content: help.content + " Acme never delivered my order." })).toBe(true);
});
it("does not reject a supplier because its website blocked the app", () => {
  const b = [{ name: "Milwaukee", score: 65, verdict: "CONDITIONAL" as const }], v = (read: boolean, cred = 2.3, score = 65) => supplierVerdict([{ ...b[0], score }], cred, 7, "United States", { goThreshold: 70, conditionalThreshold: 40 } as any, undefined, read, read ? [] : credibilityGaps(["The website refused automated access. This limit is respected."], { reachable: false }));
  expect(v(false).verdict).toBe("CONDITIONAL"); expect(v(false).explanation).toContain("7 page(s) mention complaints");
  expect(v(false).explanation).toContain("The credibility score of 2.3/10 is not complete because the website blocked our bot, so the app could not access it.");
  expect(v(true).verdict).toBe("NO-GO"); expect(v(false, 2.3, 20).verdict).toBe("NO-GO"); expect(v(true, 7).explanation).not.toContain("not complete");
});
it("names the exact reason a website could not be read", () => {
  const down = (c: string) => unreadReason([`The website could not be reached (${c}). Upload a catalogue or paste the brand list to continue without the website.`]);
  expect(down("The website returned 429")).toContain("429"); expect(down("The website returned 503")).toContain("server problem"); expect(down("certificate has expired")).toContain("expired");
  expect(down("Connect Timeout Error (attempted address: a.com:443, timeout: 10000ms)")).toContain("too long"); expect(down("getaddrinfo ENOTFOUND a.com")).toContain("check the link");
  expect(down("Client network socket disconnected before secure TLS connection was established")).toContain("did not accept");
  expect(unreadReason(["The website asks for a login. It was not bypassed."])).toContain("login"); expect(unreadReason(["No website was given."])).toContain("no website");
  expect(credibilityGaps([], { reachable: true, pages: 5 })).toEqual([]);
  const c = scoreCredibility({ reachable: false, unread: "the website blocked our bot", https: false, pages: 0, nameOnSite: false, emailOnDomain: false, freeEmailOnly: false, phone: false, address: false, registry: "none", domainYears: 20, foundedYear: null, countryConflict: false });
  expect(c.parts.filter((p) => p.reason.includes("blocked our bot")).length).toBe(3); expect(c.score).toBe(2.5);
});
it("answers every part of a question without AI", () => {
  expect(routes("Which suppliers have the highest credibility scores, and what are their main risks?").map(([x]) => x)).toEqual(["search_suppliers", "risk_overview"]);
  expect(routes("What are the biggest risks?").map(([x]) => x)).toEqual(["risk_overview"]);
  expect(routes("Hello").map(([x]) => x)).toEqual(["database_summary"]);
  expect(routes("Which suppliers carry health and beauty brands?").length).toBe(1);
});
it("finds the supplier a question names", () => {
  const all = ["Emery Jensen Distribution", "Phillips Pet Food & Supplies", "United States Distributors", "American Wholesale", "Harbor"].map((name) => ({ name })), m = (q: string) => mentioned(q, all).map((x) => x.name);
  expect(m("Summarise the validation result for Emery Jensen Distribution.")).toEqual(["Emery Jensen Distribution"]);
  expect(m("Is emery jensen legit?")).toEqual(["Emery Jensen Distribution"]); expect(m("Tell me about Phillips")).toEqual(["Phillips Pet Food & Supplies"]);
  expect(m("Compare Emery Jensen and Phillips Pet Food")).toHaveLength(2); expect(m("Compare Emery Jensen and Phillips. Which is safer?")).toHaveLength(2); expect(m("What are Harbor's risks?")).toEqual(["Harbor"]);
  for (const q of ["Show me all suppliers in the United States.", "Which American suppliers are best?", "Which suppliers carry pet food?", "What are the biggest risks?"]) expect(m(q), q).toEqual([]);
  expect(mentioned("Tell me about Phillips", [{ name: "Phillips Pet" }, { name: "Phillips Tools" }])).toEqual([]);
});
import { ownSite } from "@/lib/research";
it("does not accept weak proof as verified", () => {
  const base = { explanation: "x", confidence: "High" as const, action: "a", status: "VERIFIED" as const }, e = (url: string, quote: string, independent = true) => ({ url, quote, independent });
  const g = (number: number, evidence: any[], facts = {}) => guardCheck({ ...base, number, evidence }, facts), site = { address: "2915 Jorie Blvd., Oak Brook, IL 60523", brands: ["Bosch"], requested: ["Makita"] };
  expect(g(1, [e("https://delaware-company.com/x", "incorporated in Delaware")]).status).toBe("LIKELY"); expect(g(1, [e("https://sos.ca.gov/x", "Active")]).status).toBe("VERIFIED");
  const two = g(2, [e("https://a.com", "2915 Jorie Blvd, Oak Brook, Illinois 60523"), e("https://b.com", "2200 Kensington Ct, Oak Brook, Illinois, 60523")], site); expect(two.status).toBe("UNVERIFIED"); expect(two.explanation).toMatch(/2915 jorie.*2200 kensington|2200 kensington.*2915 jorie/);
  expect(g(2, [e("https://a.com", "2915 Jorie Boulevard, Oak Brook")], site).status).toBe("VERIFIED"); expect(g(2, [e("https://a.com", "located in Oak Brook Illinois")], site).status).toBe("LIKELY");
  const hidden = g(2, [e("https://a.com", "2915 Jorie Blvd, Oak Brook")], { ...site, otherStreets: [{ street: "2915 jorie", host: "a.com" }, { street: "2200 kensington", host: "b.com" }] }); expect(hidden.status).toBe("LIKELY"); expect(hidden.explanation).toMatch(/b\.com lists 2200 kensington/);
  const pair = [e("https://a.com", "same name"), e("https://b.com", "same name")]; expect(g(10, pair, site).status).toBe("VERIFIED"); expect(g(10, pair, { otherStreets: [{ street: "2915 jorie", host: "a.com" }, { street: "2200 kensington", host: "b.com" }] }).status).toBe("UNVERIFIED");
  expect(g(6, [e("https://www.indeed.com/cmp/x", "4.7 out of 5 stars")]).status).toBe("UNVERIFIED"); expect(g(6, [e("https://www.trustpilot.com/x", "Excellent 4.5")]).status).toBe("LIKELY");
  expect(g(12, [e("https://news.com", "a key wholesale division of Ace Hardware")], site).status).toBe("UNVERIFIED"); expect(g(12, [e("https://news.com", "an authorized distributor of Bosch tools")], site).status).toBe("LIKELY"); expect(g(12, [e("https://www.boschtools.com/dealers", "Bosch authorized distributors: Acme")], site).status).toBe("VERIFIED");
  expect(g(11, [e("https://news.com", "an authorized distributor of Bosch tools")], site).status).toBe("UNVERIFIED");
  expect(g(13, [e("https://www.acehardware.com/vendors", "a national hardline wholesaler")], site).status).toBe("LIKELY"); expect(g(14, [e("https://a.com", "a national distributor in the United States")], site).status).toBe("UNVERIFIED");
  expect(g(15, [e("https://x.com", "Credit card", false)]).status).toBe("UNVERIFIED");
  const s = { name: "Emery Jensen Distribution", domain: "emeryjensen.com" }; expect(ownSite("http://emeryjensendistribution.com/a", s)).toBe(true); expect(ownSite("https://www.acehardware.com", s)).toBe(false); expect(ownSite("https://shop.emeryjensen.com", s)).toBe(true);
});
import { categoryFit, supplierFit } from "@/lib/usfit";
describe("US selling fit", () => {
  const q = { quote: "110-120V", url: "https://x.com" }, b = (name: string, category: string | null, o = {}) => ({ name, facts: { ...emptyFacts(), category, ...o } });
  it("judges category together with country", () => {
    const s = (c: string | null, country: string, f = {}) => categoryFit(c, country, f).status;
    for (const c of ["Circuit Breakers", "Power Tools", "LED Lighting", "Kitchen Appliances", "Network Equipment", "Pesticides"]) expect(s(c, "Germany"), c).toBe("BLOCKED");
    expect(s("Circuit Breakers", "Cyprus")).toBe("BLOCKED"); expect(s("Circuit Breakers", "United States")).toBe("SELLABLE"); expect(s("Power Tools", "Canada")).toBe("CHECK");
    expect(s("Power Tools", "Germany", { voltage: "110-120V", voltageEvidence: q })).toBe("CHECK"); expect(s("Memory & Storage", "Netherlands", { electrical: "yes" })).toBe("CHECK");
    for (const c of ["Storage", "Storage Devices", "USB Flash Drives"]) expect(s(c, "Netherlands", { electrical: "yes" }), c).toBe("CHECK"); expect(s("Energy Storage", "Germany", { electrical: "yes" })).toBe("BLOCKED"); expect(s("Food Storage", "Germany")).not.toBe("BLOCKED");
    expect(s("Hand Tools", "Germany")).not.toBe("BLOCKED"); expect(s("Stationery", "Germany")).toBe("SELLABLE"); expect(s("Water Pumps", "Germany", { electrical: "yes" })).toBe("BLOCKED"); expect(s(null, "Germany")).toBe("UNKNOWN");
  });
  it("rejects a European electrical supplier even when no brands were found", () => {
    const f = supplierFit([], { product_categories: ["electrical devices", "control devices", "components for residential installations"], description: "Wholesale of electrical and control devices" }, "Cyprus");
    expect(f.status).toBe("BLOCKED"); expect(f.rows.some((r) => r.status === "SELLABLE")).toBe(false); const v = supplierVerdict([], 5, 0, "Cyprus", T, f); expect(v.verdict).toBe("NO-GO"); expect(v.explanation).toContain("220–240V");
  });
  it("keeps mixed suppliers open for the categories that work", () => {
    expect(supplierFit([b("A", "Stationery"), b("B", "Toys"), b("C", "Power Tools")], null, "Germany").status).toBe("PARTIAL");
    expect(supplierFit([b("A", "Dog Toys"), b("B", "Stationery")], null, "Germany").status).toBe("CHECK"); expect(supplierFit([], null, "Germany").status).toBe("UNKNOWN");
  });
  it("does not let a wishlist match rescue a blocked brand", () => {
    const r = scoreBrand(input({ supplierCountry: "Germany", facts: { ...emptyFacts(), category: "Power Tools", electrical: "yes", classifiedBy: "ai" }, wish: { matchType: "EXACT", confidence: 100, priority: "High" } }), T);
    expect(r.verdict).toBe("NO-GO"); expect(r.explanation).toContain("120V");
  });
});
import { detectCountry } from "@/lib/country-detect";
import { usSelling } from "@/lib/usfit";
import { withUsSelling } from "@/lib/scoring";
describe("supplier country and US selling notes", () => {
  const abroad = (o = {}, x = {}) => scoreBrand(input({ supplierCountry: "United Kingdom", facts: { ...emptyFacts(), category: "Stationery", electrical: "no", classifiedBy: "ai", ...o }, ...x }), T);
  const part = (r: any, l = "Supplier country") => r.dimensions.geographic.parts.find((p: any) => p.label === l);
  it("finds the country from independent signs and never from the AI alone", () => {
    const d = (o: any) => detectCountry({ text: "", ...o });
    expect(d({ domain: "shop.co.uk", text: "Call +44 20 3790 8599" })).toMatchObject({ country: "United Kingdom", sure: true }); expect(d({ domain: "a.pl", aiCountry: "Poland" })).toMatchObject({ country: "Poland", sure: true });
    expect(d({ domain: "a.de" })).toMatchObject({ country: "Germany", sure: false }); expect(d({ domain: "a.com", text: "8403 Cross Park Dr, Austin, TX 78754. 866-369-3394" })).toMatchObject({ country: "United States", sure: true });
    expect(d({ domain: "a.com", aiCountry: "Germany" })).toBeNull(); expect(d({ domain: "a.io" })).toBeNull(); expect(d({ domain: "a.de", text: "+44 20 3790 8599" })).toBeNull();
    expect(d({ domain: "a.eu", text: "1600 Amphitheatre Parkway, Mountain View, CA 94043\n+420 597 444 111" })).toMatchObject({ country: "Czechia", sure: false });
    expect(d({ aiCountry: "Germany", headquarters: { quote: "Based in Berlin" } })).toMatchObject({ country: "Germany", sure: true }); expect(d({ registry: [{ exact: true, country: "US" }, { exact: true, country: "IN" }] })).toBeNull();
  });
  it("treats a known foreign country as a US selling problem, not as unverified", () => {
    const r = abroad(); expect(part(r)).toMatchObject({ status: "negative", points: 2.5 }); expect(part(r).reason).toContain("in the United Kingdom, but you sell in the US"); expect(r.unverified.join()).not.toContain("Supplier country"); expect(part(r, "Import complications").status).toBe("negative");
    expect(r.usSelling!.points.join(" ")).toMatch(/US version.*US rights.*Import/); expect(scoreBrand(input(), T).usSelling).toBeNull(); expect(part(scoreBrand(input({ supplierCountry: null }), T)).status).toBe("unverified");
    expect(part(abroad({}, { countryBasis: "its .uk web address" })).reason).toMatch(/probably in the United Kingdom.*\.uk web address, so confirm/);
  });
  it("names the category problem for each brand", () => {
    const s = (c: string | null, f = {}) => usSelling(c, "Germany", f)!; expect(s("Power Tools")).toMatchObject({ status: "BLOCKED", headline: "Do not buy Power Tools from Germany for Amazon US." }); expect(s("Power Tools").points[0]).toContain("120V");
    expect(s("Board Games")).toMatchObject({ status: "CHECK" }); expect(s("Board Games").points[0]).toContain("Children's Product Certificate"); expect(s(null).status).toBe("UNKNOWN"); expect(s("Stationery", { usVariantEvidence: e }).points[0]).toContain(e.quote);
  });
  it("corrects older reports when they are opened, without changing scores", () => {
    const details = { dimensions: { geographic: { score: 5, parts: [{ label: "Supplier country", points: 2.5, max: 5, status: "unverified", reason: "The supplier is in Germany, so goods must be imported." }] } }, unverified: ["Supplier country: The supplier is in Germany, so goods must be imported.", "x"], negatives: [] };
    const o = { details: details as any, facts: { category: "Power Tools" }, country: "Germany", verdict: "CONDITIONAL" }, r = withUsSelling(o); expect(part(r.details)).toMatchObject({ status: "negative", points: 2.5 }); expect(r.details.unverified).toEqual(["x"]); expect(r.details.usSelling.points.at(-1)).toContain("Scan the supplier again");
    expect(details.unverified.length).toBe(2); expect(withUsSelling({ ...o, country: null }).details).toBe(details);
  });
});
import { brandCategory, wishlistSplit } from "@/lib/usfit";
describe("category rules for non-US suppliers", () => {
  const st = (c: string, country = "Hungary", el = "yes") => categoryFit(c, country, { electrical: el as any }).status;
  const wish = { matchType: "EXACT", confidence: 100, priority: "Low" as const };
  it("blocks networking and mains goods, and leaves sourceable categories open", () => {
    for (const c of ["Networking Equipment", "Network Equipment", "Computer Networking", "Routers", "Networking", "Wi-Fi Access Points", "IP Phones", "Home Appliances", "Power Tools", "Vacuum Cleaners", "Treadmills", "Electric Grills", "Outdoor Lighting", "Gaming Consoles", "Energy Storage", "Security Cameras", "Lighting & Displays"]) expect(st(c), c).toBe("BLOCKED");
    for (const c of ["Toys", "Board Games", "Model Kits", "Memory", "CPU", "Hard Drives", "Solid State Drives", "Motherboards", "Graphics Cards", "Graphics Processors", "Network Attached Storage", "PC Components", "Sports & Outdoors", "Sports Equipment", "Camping", "Flashlights", "Batteries", "Drones", "Digital Cameras"]) expect(st(c), c).toBe("CHECK");
    expect(st("Networking", "Taiwan", "unknown")).toBe("BLOCKED"); expect(st("Networking", "Canada")).toBe("CHECK"); expect(st("Networking", "United States")).not.toBe("BLOCKED"); expect(st("Network Cabling")).toBe("SELLABLE");
  });
  it("lets the category decide for wishlist brands", () => {
    const b = (category: string, w: any = wish) => scoreBrand(input({ supplierCountry: "Poland", credibility: 1, wantedCategories: [], wish: w, facts: { ...emptyFacts(), category, electrical: "yes", classifiedBy: "ai" } }), T).verdict;
    expect(b("Networking Equipment", { ...wish, priority: "High" })).toBe("NO-GO"); expect(b("Memory")).toBe("CONDITIONAL"); expect(b("Toys")).toBe("CONDITIONAL"); expect(b("Memory", null)).toBe("NO-GO");
  });
  it("knows single-line brands when the AI category is missing, vague or repeats the name", () => {
    expect(brandCategory("MikroTik", null)).toBe("Networking Equipment"); expect(brandCategory("Ubiquiti Networks", "Computer Hardware")).toBe("Networking Equipment"); expect(brandCategory("AMD", "AMD")).toBe("Processors"); expect(brandCategory("Kingston", "Network Equipment")).toBe("Memory"); expect(brandCategory("Seagate", "Network Attached Storage")).toBe("Network Attached Storage"); expect(brandCategory("APC", "Network Equipment")).toBe("Network Equipment"); expect(brandCategory("Crucial", "Memory Modules")).toBe("Memory Modules"); expect(brandCategory("Lenovo", "Lenovo")).toBeNull(); expect(brandCategory("Asus", "Computers")).toBe("Computers");
  });
  it("lists wishlist brands that can be bought even when the supplier is NO-GO", () => {
    const x = (name: string, category: string | null, firm = true, verdict = "CONDITIONAL") => ({ name, firm, verdict, facts: { ...emptyFacts(), category, electrical: "yes" as const } });
    const s = wishlistSplit([x("Intel", "CPU"), x("MikroTik", "Routers", true, "NO-GO"), x("Dyson", "Vacuum Cleaners", true, "NO-GO"), x("Other", "Memory", false), { ...x("Italy", null), facts: emptyFacts() }], "Hungary")!;
    expect(s.buyable.map((b) => b.name)).toEqual(["Intel"]); expect(s.avoid).toEqual(["MikroTik", "Dyson"]); expect(wishlistSplit([x("Intel", "CPU")], "United States")).toBeNull(); expect(wishlistSplit([], null)).toBeNull();
  });
});
import { usFactors } from "@/lib/usfit";
describe("separate US problems", () => {
  const F = (c: string, country = "Germany", el = "yes") => usFactors(c, country, { electrical: el as any }).map((x) => x.label), st = (c: string, country = "Germany", el = "yes") => categoryFit(c, country, { electrical: el as any }).status;
  it("names radio frequency, not only voltage", () => {
    for (const c of ["Two-Way Radios", "CB Radios", "Portable Radios", "Cordless Phones", "Smartphones", "Wireless Microphones", "Wi‑Fi Access Points", "Routers"]) { expect(F(c), c).toContain("Radio frequency"); expect(st(c), c).toBe("BLOCKED"); }
    expect(F("WiFi Access Points")).toEqual(["Radio frequency", "Voltage and plug"]); expect(F("Network Switches")).toEqual(["Voltage and plug"]); expect(F("Smart Locks")).toContain("Radio frequency"); expect(F("Two-Way Radios", "Canada")).toEqual([]); expect(F("Two-Way Radios", "Taiwan")).toContain("Radio frequency");
    expect(usFactors("Two-Way Radios", "Germany")[0].text).toContain("PMR446"); expect(usFactors("Cordless Phones", "Germany")[0].text).toContain("1920–1930"); expect(F("Two-Way Radios")).toEqual(["Radio frequency"]); expect(F("Filters", "Germany", "no")).toEqual([]); expect(F("Radio Control Toys", "Germany", "no")).not.toContain("Radio frequency");
  });
  it("adds 50/60 Hz for motors only where the mains differ", () => { expect(F("Power Tools")).toEqual(["Voltage and plug", "Mains frequency"]); expect(F("Power Tools", "South Korea")).toEqual(["Voltage and plug"]); expect(F("Lighting")).toEqual(["Voltage and plug"]); expect(F("Power Tools", "United States")).toEqual([]); });
  it("separates powered music equipment from plain instruments", () => {
    for (const c of ["Guitar Amplifiers", "Synthesizers", "Digital Pianos", "Audio Amplifiers"]) { expect(st(c), c).toBe("BLOCKED"); expect(F(c), c).toContain("Voltage and plug"); }
    expect(st("Electric Guitars")).toBe("CHECK"); expect(F("Electric Guitars")).toEqual(["Voltage and plug"]); expect(st("Guitars", "Germany", "no")).toBe("CHECK");
  });
  it("blocks heavy and oversized goods from any non-US country because of shipping", () => {
    for (const c of ["Solar Panels", "Solar Plates", "Furniture", "Cranes", "Freezers", "Heavy Machinery", "Steel Beams", "Racing Seats", "Treadmills", "Outdoor Furniture", "Bicycles"]) for (const x of ["Spain", "Taiwan", "Canada"]) { expect(st(c, x, "no"), c).toBe("BLOCKED"); expect(F(c, x, "no"), c).toContain("Heavy or oversized"); }
    expect(categoryFit("Solar Panels", "Spain", { electrical: "yes" }).reason).toMatch(/no voltage problem.*margin/); expect(F("Solar Panels", "Spain")).toEqual(["Heavy or oversized"]); expect(categoryFit("Home Appliances", "Spain", { electrical: "yes" }).reason).toMatch(/220–240V.*margin/);
    expect(categoryFit("Solar Panels", "Spain", { usVariantEvidence: { quote: "US version", url: "https://a.b" } as any }).status).toBe("BLOCKED"); expect(st("Solar Panels", "United States", "no")).not.toBe("BLOCKED");
    for (const c of ["Heat Sinks", "Grinding Wheels", "PC Radiators", "Toy Cranes", "Model Cranes", "Furniture Hardware", "Bicycle Accessories", "Signal Generators", "Computer Cabinets", "Board Games", "Memory", "Saw Chains"]) expect(F(c, "Germany", "no"), c).not.toContain("Heavy or oversized");
  });
  it("blocks guns and gun accessories, but not other kinds of gun", () => {
    for (const c of ["Firearms", "Handguns", "Firearm Accessories", "Shooting Accessories", "Muzzle Devices", "Weapon Lights", "Rifle Scopes", "Ammunition"]) { expect(st(c, "Germany", "no"), c).toBe("BLOCKED"); expect(F(c, "Germany", "no"), c).toContain("Firearm rules"); }
    for (const c of ["Glue Guns", "Heat Guns", "Nail Guns", "Fiber Optics"]) expect(F(c, "Germany", "no"), c).not.toContain("Firearm rules"); expect(brandCategory("EOTech", "Optics")).toBe("Firearm Accessories"); for (const c of ["Firearm Accessories", "Firearms", "Handguns", "Rifles"]) expect(st(c, "United States", "no"), c).toBe("BLOCKED");
  });
  it("does not blame voltage for USB, battery or solar goods", () => { for (const c of ["Headphones", "Headsets", "VR Headsets", "Game Controllers", "GPS Navigation", "Industrial Adhesives", "Memory", "Drones"]) { expect(st(c), c).not.toBe("BLOCKED"); expect(F(c), c).not.toContain("Voltage and plug"); } });
  it("sums the reasons up for the supplier and lists them for the brand", () => {
    const b = (name: string, category: string) => ({ name, facts: { ...emptyFacts(), category, electrical: "yes" as const } }), f = supplierFit([b("A", "Routers"), b("B", "Two-Way Radios"), b("C", "Power Tools")], null, "Germany");
    expect(f.summary).toMatch(/Reasons: (radio frequency|voltage and plug) \(2\)/); expect(f.summary).toContain("mains frequency (1)"); const u = usSelling("Two-Way Radios", "Germany", { electrical: "yes" })!; expect(u.points[0]).toMatch(/^Radio frequency: /); expect(u.points.join()).not.toContain("220–240V"); expect(u.risks).toEqual(["Radio frequency"]);
  });
});
import { isFood } from "@/lib/usfit";
describe("food and drink that expire", () => {
  const food = ["Caviar", "foie gras", "Truffles", "wild mushrooms", "cheeses", "jamón", "prosciutto", "escargots", "pastas", "seafood", "meats", "gourmet groceries", "Mustard", "Emergency Food", "Snacks", "Beverages", "Coffee", "Tea Bags", "Coffee pods", "Liqueurs", "Cakes", "Sports Nutrition", "Hydration & Nutrition", "Pet Food", "Grocery & Gourmet Food"];
  const not = ["Coffee Machines", "Commercial kitchen equipment", "food service supplies", "Food Storage Containers", "Drinkware", "Drinking Fountains", "Kitchen Appliances", "Kitchen Sinks", "Industrial and Food Service Chemicals", "Rice Cookers", "Meat Grinders", "Fish Tanks", "Fishing", "Ham Radio", "Semiconductor Chips", "Nuts & Bolts", "Game Supplements and Expansions", "Bean Bags", "Coffee Tables", "Toy Food", "Cosmetics", "Office Supplies", "Board Games"];
  it("recognises food, but not goods used with food", () => { for (const c of food) expect(isFood(c), c).toBe(true); for (const c of not) expect(isFood(c), c).toBe(false); expect(isFood(null)).toBe(false); });
  it("is a no from US, foreign and unknown countries", () => { for (const x of ["United States", "Italy", "Canada", null]) for (const c of food) { const f = categoryFit(c, x); expect(f.status, `${c} ${x}`).toBe("BLOCKED"); expect(f.reason).toMatch(/expire/); expect(usFactors(c, x).map((r) => r.label)).toContain("Food and expiry"); } expect(usSelling("Caviar", "United States")!.headline).toContain("even from a US supplier"); expect(usSelling("Memory", "United States")).toBeNull(); });
  it("makes a US food supplier NO-GO, but only warns about a few food brands", () => {
    const b = (name: string, category: string) => ({ name, facts: { ...emptyFacts(), category } }), v = (l: any[], p: any = null) => { const f = supplierFit(l, p, "United States"); return { f, v: supplierVerdict(l.map((x) => ({ name: x.name, score: 60, verdict: "CONDITIONAL" as const })), 6, 0, "United States", { goThreshold: 70, conditionalThreshold: 45 } as any, f) }; };
    const all = v([b("A", "Caviar"), b("B", "Mustard"), b("C", "Truffles")]); expect(all.v.verdict).toBe("NO-GO"); expect(all.v.explanation).toContain("Reasons: food and expiry (3)"); expect(all.v.explanation).not.toContain("bought in");
    const few = v([b("A", "Snacks"), b("B", "Office Supplies"), b("C", "Memory"), b("D", "Hand Tools")]); expect(few.f.status).toBe("PARTIAL"); expect(few.v.verdict).toBe("CONDITIONAL");
    expect(v([], { product_categories: ["seafood", "cheeses", "Gift sets"] }).v.verdict).toBe("NO-GO"); expect(v([], { product_categories: ["commercial kitchen equipment", "cutlery"] }).v.verdict).toBe("CONDITIONAL");
  });
});
import { expiry } from "@/lib/usfit";
describe("vitamins, supplements and cosmetics that expire", () => {
  const yes = ["Vitamins", "Multivitamins", "Dietary Supplements", "Vitamins & Supplements", "Probiotics", "Herbal Supplements", "Cosmetics", "Makeup", "Beauty Products", "Skincare", "Skin Care", "Hair Care", "Hair Conditioners", "Perfumes", "Sunscreen", "Shampoo", "Nail Polish", "Fragrances"];
  const no = ["Game Supplements and Expansions", "Makeup Brushes", "Cosmetic Bags", "Beauty Tools", "Hair Dryers", "Personal Care", "Beauty Devices", "Makeup Mirrors", "Air Conditioners", "Water Conditioners", "Air Fresheners", "Salon Equipment", "Pill Organizers", "Industrial Adhesives", "Air Care and Deodorizers", "Memory", "Board Games"];
  it("recognises them, but not the goods used with them", () => { for (const c of yes) expect(expiry(c)?.label, c).toBe("Expiry date"); for (const c of no) expect(expiry(c), c).toBeNull(); expect(expiry("Caviar")!.label).toBe("Food and expiry"); expect(expiry(null)).toBeNull(); });
  it("is a no from every country", () => { for (const x of ["United States", "Germany", null]) for (const c of yes) { expect(categoryFit(c, x).status, `${c} ${x}`).toBe("BLOCKED"); expect(usFactors(c, x)[0].label).toBe("Expiry date"); } expect(usSelling("Cosmetics", "United States")!.risks).toEqual(["Expiry date"]); expect(usSelling("Cosmetics", "Germany")!.points[0]).toMatch(/^Expiry date: cosmetics/); });
});
