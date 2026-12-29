import { countryCode, EMBARGOED, inText, REGION_220 } from "./countries";
import { isProhibited, rulesFor } from "./rules";
import type { BrandFacts } from "./scoring";

/** Can goods in this category, bought in this country, be sold on Amazon US? Fixed rules decide this, not the AI. */
export type FitStatus = "SELLABLE" | "CHECK" | "BLOCKED" | "UNKNOWN";
export type Fit = { status: FitStatus; reason: string; url?: string };
export type FitRow = Fit & { category: string; brands: string[]; count: number };
export type SupplierFit = { status: FitStatus | "PARTIAL"; summary: string; basis: "brands" | "profile" | "none"; rows: FitRow[] };
type Facts = Partial<Pick<BrandFacts, "electrical" | "voltage" | "voltageEvidence" | "usMarketEvidence" | "usVariantEvidence">>;

const MEDICINE = /\b(otc|medicines?|medication|pharma\w*)\b/i, PESTICIDE = /pesticid|insecticid|herbicid|rodenticid|fungicid|flea|tick treatment|disinfect|pest control/i;
const COMPUTER = /\b(memory|ram|ssds?|hard (drives?|disks?)|data storage|processors?|cpus?|motherboards?|graphics? cards?|gpus?|computers?|pcs?|laptops?|notebooks?|servers?|peripherals?|displays?|monitors?|printers?|software)\b/i;
/** "Storage" alone means drives here, unless other words show that it is household or energy storage. */
const DRIVES = /\b(storage|flash drives?|usb (drives?|sticks?)|memory cards?|nas)\b/i, OTHER_STORAGE = /food|home|kitchen|household|contain|box|garage|furniture|heat|water|energy|batter|power/i;
const PASSIVE = /fib(er|re)|\boptics?\b|patch (cable|cord|panel)|coax|\bracks?\b|network cables?|\bcables? (coax|metal)/i;
const RADIO = /\b(wireless|routers?|wi-?fi|access points?|network(ing)?( (equipment|hardware|devices?|gear|products?|switches))?|lan\b.*\bactive)\b/i;
const LOW_VOLTAGE = /automotive|vehicle|\bcars?\b|bicycle|\bbike|marine|battery[- ]operated|non-?electric/i;
const MAINS = /\b(electrical|electric|appliances?|power tools?|lighting|lamps?|light bulbs?|leds?|heaters?|sockets?|plugs?|switchgear|circuit breakers?|control devices?|industrial (control|automation)\w*|automation|transformers?|power suppl(y|ies)|vacuum cleaners?|kettles?|air condition\w*|hair ?dryers?|chargers?|extension leads?)\b/i;
const ELECTRONIC = /electronic|audio|bluetooth|phone|camera|headphone|smart home|television|\btvs?\b/i;

export function categoryFit(category: string | null, country: string | null, f: Facts = {}): Fit {
  const cc = countryCode(country), us = cc === "US", t = category ?? "", from = inText(country), v220 = !!cc && REGION_220.has(cc);
  if (cc && EMBARGOED.has(cc)) return { status: "BLOCKED", reason: `${country} is under a comprehensive US embargo.`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information" };
  if (isProhibited(t)) { const r = rulesFor(t).at(-1)!; return { status: "BLOCKED", reason: r.concern, url: r.url }; }
  if (f.voltage === "220-240V" && f.voltageEvidence) return { status: "BLOCKED", reason: "A source states that these products are 220–240V only. US mains is 120V." };
  const rule = rulesFor(t)[0];
  if (us) return rule ? { status: "CHECK", reason: rule.concern, url: rule.url } : t ? { status: "SELLABLE", reason: "Bought in the US, with no category-specific barrier identified." } : { status: "UNKNOWN", reason: "The category could not be identified." };
  if (cc && MEDICINE.test(t)) return { status: "BLOCKED", reason: "Medicines made for another market are generally unapproved drugs in the US.", url: "https://www.fda.gov/drugs" };
  if (cc && PESTICIDE.test(t)) return { status: "BLOCKED", reason: "Pesticides need their own US EPA registration and label. Versions for other markets do not have it.", url: "https://www.epa.gov/pesticide-registration" };
  const usVersion = f.usVariantEvidence ?? f.usMarketEvidence, volts = (f.voltage === "110-120V" || f.voltage === "dual") && f.voltageEvidence;
  if (COMPUTER.test(t) || (DRIVES.test(t) && !OTHER_STORAGE.test(t))) return { status: "CHECK", reason: "Mains voltage is usually not a barrier for computer goods, but check the power cord, regional warranty or licence, and FCC marking.", url: "https://www.fcc.gov/oet/ea" };
  if (PASSIVE.test(t)) return { status: "SELLABLE", reason: "Passive network goods have no mains plug or voltage barrier. Duties still apply." };
  if (RADIO.test(t)) return usVersion ? { status: "CHECK", reason: "A source mentions US versions. Confirm the FCC ID and US plug for each model.", url: "https://www.fcc.gov/oet/ea" }
    : v220 ? { status: "BLOCKED", reason: `Network and radio devices sold in ${from} normally have a non-US plug and local radio settings. US sale needs FCC-authorized US versions, and none were found.`, url: "https://www.fcc.gov/oet/ea" }
    : { status: "CHECK", reason: "Confirm FCC authorization and the US version of each model.", url: "https://www.fcc.gov/oet/ea" };
  const mains = !LOW_VOLTAGE.test(t) && (MAINS.test(t) || f.electrical === "yes");
  if (mains) return volts || usVersion ? { status: "CHECK", reason: "A source mentions 110–120V or US versions. Confirm voltage, US plug and UL or ETL certification for each model.", url: "https://www.cpsc.gov/Business--Manufacturing" }
    : v220 ? { status: "BLOCKED", reason: `Electrical goods sold in ${from} are made for 220–240V with non-US plugs and standards. US mains is 120V, and no US versions were found.`, url: "https://www.cpsc.gov/Business--Manufacturing" }
    : { status: "CHECK", reason: "Electrical goods. Confirm 110–120V, US plug and UL or ETL certification.", url: "https://www.cpsc.gov/Business--Manufacturing" };
  if (ELECTRONIC.test(t)) return { status: "CHECK", reason: "Confirm the charger or plug, voltage and FCC authorization for each model.", url: "https://www.fcc.gov/oet/ea" };
  if (rule) return { status: "CHECK", reason: `${rule.concern} Goods packed for another market often need US labels.`, url: rule.url };
  if (!t) return { status: "UNKNOWN", reason: "The category could not be identified." };
  return { status: "SELLABLE", reason: "No voltage, plug or category-specific barrier was identified. Duties and origin labels still apply.", url: "https://hts.usitc.gov/" };
}

export type UsSelling = { status: FitStatus; headline: string; points: string[]; url?: string };
type Rights = Partial<Pick<BrandFacts, "usRightsEvidence">>;
/** What can go wrong when this brand is bought from this supplier and sold on Amazon US. Null when the supplier is in the US. */
export function usSelling(category: string | null, country: string | null, f: Facts & Rights = {}): UsSelling | null {
  const cc = countryCode(country), what = category ?? "this brand's products";
  if (cc === "US") return null;
  if (!cc) return { status: "UNKNOWN", headline: "The supplier's country is not known, so US selling problems cannot be judged.", points: ["Find out where the supplier ships from, add the country with Edit, then scan again."] };
  const from = inText(country), fit = categoryFit(category, country, f), stock = f.usVariantEvidence ?? f.usMarketEvidence;
  if (EMBARGOED.has(cc)) return { status: "BLOCKED", headline: `Do not buy from ${from} for Amazon US.`, points: [fit.reason], url: fit.url };
  const headline = fit.status === "BLOCKED" ? `Do not buy ${what} from ${from} for Amazon US.`
    : fit.status === "UNKNOWN" ? `You sell in the US, but this supplier is in ${from}. The category is unknown, so check what the products are first.`
    : fit.status === "CHECK" ? `You sell in the US, but this supplier is in ${from}. Expect problems with ${what} unless the points below are cleared.`
    : `You sell in the US, but this supplier is in ${from}. The category itself has no known barrier, but check these points.`;
  return { status: fit.status, headline, url: fit.url, points: [
    fit.status !== "UNKNOWN" && fit.status !== "SELLABLE" && fit.reason,
    stock ? `US version: the source says “${stock.quote.slice(0, 160)}”. Confirm it for each product you order.` : `US version: nothing shows that this supplier stocks US versions. Goods sold in ${from} are often made for that market, with different model numbers, barcodes and labels. Ask for US versions with UPC codes and English labels.`,
    f.usRightsEvidence ? "US rights: the supplier claims US rights for this brand. Confirm that with the brand." : `US rights: a distributor in ${from} is often allowed to sell only in its own region. Ask the brand for written permission to sell in the US, or Amazon may remove your listing.`,
    `Import: you would import from ${from}, so add duty, freight and customs documents to the cost.`,
  ].filter(Boolean) as string[] };
}

const ORDER: FitStatus[] = ["BLOCKED", "CHECK", "SELLABLE", "UNKNOWN"];
/** Judges the whole supplier. Brands come first. If too few could be classified, the supplier's own category list is used. */
export function supplierFit(brands: { name: string; facts: Facts & { category: string | null } }[], profile: { product_categories?: string[]; description?: string | null } | null | undefined, country: string | null): SupplierFit {
  const group = (items: { category: string | null; name?: string; fit: Fit }[]) => {
    const m = new Map<string, FitRow>();
    for (const x of items) { const c = x.category ?? "Not identified", k = `${c.toLowerCase()}|${x.fit.status}`, r = m.get(k) ?? { ...x.fit, category: c, brands: [], count: 0 }; r.count++; if (x.name && r.brands.length < 8) r.brands.push(x.name); m.set(k, r); }
    return [...m.values()].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.count - a.count).slice(0, 40);
  };
  const byBrand = brands.map((b) => ({ category: b.facts.category, name: b.name, fit: categoryFit(b.facts.category, country, b.facts) })), known = byBrand.filter((x) => x.fit.status !== "UNKNOWN");
  const useBrands = known.length > 0 && known.length >= brands.length * 0.2;
  const cats = useBrands ? [] : [...new Set((profile?.product_categories ?? []).map((c) => c.trim()).filter(Boolean))].map((category) => ({ category, fit: categoryFit(category, country) }));
  // The supplier's own description settles a borderline list, such as "wholesale of electrical devices" with vague category names.
  const core = !useBrands && !!profile?.description && categoryFit(profile.description, country).status === "BLOCKED";
  if (core) for (const c of cats) if (c.fit.status === "SELLABLE") c.fit = { status: "CHECK", reason: "Too vague to judge. It may belong to the unsuitable range, so ask what it includes." };
  const items = useBrands ? known : cats, rows = group(useBrands ? byBrand : cats), what = useBrands ? "brands" : "product categories";
  if (!items.length) return { status: "UNKNOWN", basis: "none", rows, summary: "Product categories could not be identified, so US selling fit is unknown. Upload a catalogue or paste the brand list." };
  const basis = useBrands ? "brands" as const : "profile" as const, blocked = items.filter((x) => x.fit.status === "BLOCKED").length, share = blocked / items.length;
  if (share >= 0.5 || (core && share >= 0.3)) return { status: "BLOCKED", basis, rows, summary: `${blocked} of ${items.length} ${what} cannot be bought in ${inText(country)} and sold on Amazon US as they are. ${rows[0].reason}` };
  if (blocked) return { status: "PARTIAL", basis, rows, summary: `${blocked} of ${items.length} ${what} are not suitable for Amazon US. Buy only from the other categories.` };
  return items.some((x) => x.fit.status === "CHECK") ? { status: "CHECK", basis, rows, summary: "Nothing rules out Amazon US, but some categories need the checks below before you buy." }
    : { status: "SELLABLE", basis, rows, summary: "No category barrier to selling on Amazon US was identified." };
}
