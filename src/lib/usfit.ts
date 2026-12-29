import { countryCode, EMBARGOED, inText, REGION_220 } from "./countries";
import { isProhibited, rulesFor } from "./rules";
import type { BrandFacts } from "./scoring";

/** Can goods in this category, bought in this country, be sold on Amazon US? Fixed rules decide this, not the AI. */
export type FitStatus = "SELLABLE" | "CHECK" | "BLOCKED" | "UNKNOWN";
export type Fit = { status: FitStatus; reason: string; url?: string };
/** One separate problem, such as radio frequency or shipping size. */
export type Factor = { label: string; text: string };
export type FitRow = Fit & { risks?: string[]; category: string; brands: string[]; count: number };
export type SupplierFit = { status: FitStatus | "PARTIAL"; summary: string; basis: "brands" | "profile" | "none"; rows: FitRow[] };
type Facts = Partial<Pick<BrandFacts, "electrical" | "voltage" | "voltageEvidence" | "usMarketEvidence" | "usVariantEvidence">>;

const MEDICINE = /\b(otc|medicines?|medication|pharma\w*)\b/i, PESTICIDE = /pesticid|insecticid|herbicid|rodenticid|fungicid|flea|tick treatment|disinfect|pest control/i;
const COMPUTER = /\b(memory|ram|ssds?|hard (drives?|disks?)|data storage|processors?|cpus?|motherboards?|embedded boards?|semiconductors?|graphics? (cards?|processors?)|gpus?|solid[- ]state|flash memory|cooling solutions?|pc cooling|computers?|pcs?|laptops?|notebooks?|servers?|peripherals?|displays?|monitors?|printers?|software)\b/i;
/** "Storage" alone means drives here, unless other words show that it is household or energy storage. */
const DRIVES = /\b(storage|flash drives?|usb (drives?|sticks?)|memory cards?|nas)\b/i, OTHER_STORAGE = /food|home|kitchen|household|contain|box|garage|furniture|heat|water|energy|batter|power/i;
const PASSIVE = /fib(er|re)|network cabling|\boptics?\b|patch (cable|cord|panel)|coax|\bracks?\b|network cables?|\bcables? (coax|metal)/i;
/** Two-way radios, phones and similar goods that transmit on bands reserved for something else in the US. */
const TWO_WAY = /two-?way|walkie|\bcb\b|ham radio|amateur radio|\bpmr|public safety comm/i, CORDLESS = /cordless (phone|telephone)|\bdect\b/i, MOBILE = /smart ?phones?|mobile phones?|cell(ular)?\b|\bsim\b|\blte\b|\b[45]g\b/i, WIRELESS_MIC = /wireless (mic|audio|presentation|intercom)|in-ear monitor/i;
const BROADCAST = /\b(portable|fm|dab|internet|clock|digital|table) radios?|radio receivers?|television|\btvs?\b|satellite/i, SMART = /smart (home|plug|lock|door|light|led|switch|button|sensor|thermostat|smoke|bulb|hub)|z-?wave|zigbee|\biot\b|video doorbell|baby monitor|home automation/i;
const WIFI = /wi-?fi|wireless|access points?|routers?|antennas?|mesh|backhaul|radio links?|millimeter-wave|network(ing)?( (equipment|devices?|hardware|gear|products?|distribution))?$/i, ANY_RADIO = /\bradios?\b(?![ -]control)|\brf\b/i;
const FIREARM = /\b(firearms?|gun (parts?|accessor\w*|sights?|cleaning|holsters?)|handguns?|holsters?|muzzle|suppressors?|silencers?|weapon (lights?|sights?|accessor\w*)|rifle ?scopes?|riflescopes?|red dot|reflex sights?|shooting (accessor\w*|optics)|thermal optics|tactical (accessor\w*|gear)|gun magazines?)\b/i;
const INSTRUMENT = /musical instrument|\bguitars?\b|\bbass(es)?\b|synthesi[sz]er|digital piano|electric piano|\bpianos?\b|\bdrums?\b|\bamps?\b|effects? pedals?/i, POWERED_INSTRUMENT = /amplifier|\bamps?\b|synthesi[sz]er|digital piano|electric (piano|drum)|electronic drum|keyboard|pedal/i;
const BULKY = /furniture|sofas?|mattress|\bbeds?\b|treadmill|gym equipment|fitness (equipment|machine)|exercise (equipment|bike)|dumbbell|weight plates|kettlebell|trampoline|kayak|bicycles?|\be-?bikes?|scooters?|generators?|air compressor|home appliances|major appliances|refrigerat|freezers?|washing machine|dishwasher|\bovens?\b|cookers?|air condition|bathtub|\btoilets?\b|\bsinks?\b|tiles?\b|flooring|\bt[iy]res?\b|\bwheels\b|ladders?|machinery|\bsafes\b|\bpianos?\b|\bgrills?\b|lawn ?mowers?|water heaters?|boilers?|radiators?|\bdoors\b|racing seats?|solar panels?|power stations?|televisions?|\btvs?\b|projection screens?|server racks?|industrial equipment|pallet|solar (plates?|modules?)|\bcranes?\b|forklifts?|excavators?|\btractors?\b|heavy (equipment|duty machine\w*|machine\w*|goods)|construction (equipment|materials?)|building materials?|steel (beams?|sheets?|plates?|bars?|pipes?)|sheet metal|scaffold|\bhoists?\b|anvils?|cement|concrete|lumber|timber|plywood|wardrobes?|cabinets?|workbench|\bdesks?\b|hot tubs?|swimming pools?|\bengines\b|\bfridges?\b|barbells?|weight benches|bed frames?/i;
/** Small goods whose names contain a word from BULKY, such as a PC radiator, a grinding wheel or a toy crane. */
const NOT_BULKY = /heat ?sinks?|(grinding|cutting|polishing|flap|abrasive|measuring|hot|steering|caster) wheels?|abrasive|\b(parts?|spares?|accessor\w*|cleaners?|polish|covers?|hardware|hinges?|handles?|knobs?|thermometers?|adhesives?|sealants?|paints?|software|scale models?|models?|filters?|lamps?|lighting|locks?|castors?|casters?|mats?|bedding|organizers?|remotes?|cables?|chargers?|controllers?|tools?)\b|signal generators?|(pc|computer|cpu|water|liquid) (cooling|radiators?|cases?|cabinets?)/i;
const isBulky = (t: string) => BULKY.test(t) && !NOT_BULKY.test(t) && !TOYS.test(t);
const COSTLY = "Large or heavy goods cost so much to ship to the US that little or no margin is left. Duty and Amazon's oversize storage and delivery fees come on top.";
/** Runs on USB or its own battery, so mains voltage is not the problem. */
const USB = /head(phones?|sets?)|earbuds?|earphones?|game controllers?|gaming controllers?|\bvr\b|gps|navigation|microphones?/i;
const HZ60 = new Set(["KR", "PH", "PE", "SA"]);
const RADIO = /\b(wireless|routers?|wi-?fi|access points?|network(ing)?( (equipment|hardware|devices?|gear|products?|switches))?|lan\b.*\bactive)\b/i;
const NETWORK = /\b(network(ing)?|routers?|wi-?fi|access points?|mikrotik|ubiquiti)\b/i;
const TOYS = /\b(toys?|(board|card|trading card|tabletop) games?|games|puzzles?|miniatures?|model (kits?|trains?|cars?)|collectibles?|trading cards?|dolls?|plush)\b/i;
const SPORTS = /\b(sports?|sporting|outdoors?|camping|hiking|fishing|cycling|golf|yoga|climbing|swimming|skiing|tennis|racke?ts?|binoculars?|flashlights?)\b/i;
/** Powered versions of otherwise harmless goods, such as treadmills and games consoles. */
const POWERED = /electric|e-?bikes?|treadmill|heater|grill|console|video|machine|television|\btvs?\b/i;
/** Goods that run on their own battery and are charged by USB or a replaceable charger. */
const BATTERY = /\b(batter(y|ies)|drones?|cameras?|camera lenses|lenses)\b/i, BIG_BATTERY = /storage|solar|power station|inverter|security|cctv|ptz|\bip\b|surveillance|refrigerat/i;
const LOW_VOLTAGE = /adhesive|\btapes?\b|\bglue|\bpaints?\b|automotive|vehicle|\bcars?\b|bicycle|\bbike|marine|battery[- ]operated|non-?electric/i;
const MAINS = /\b(electrical|electric|appliances?|power tools?|lighting|lamps?|light bulbs?|leds?|heaters?|sockets?|plugs?|switchgear|circuit breakers?|control devices?|industrial (control|automation)\w*|automation|transformers?|power suppl(y|ies)|vacuum cleaners?|kettles?|air condition\w*|hair ?dryers?|chargers?|extension leads?)\b/i;
const ELECTRONIC = /electronic|audio|bluetooth|phone|camera|headphone|smart home|television|\btvs?\b/i;

const line = (category: string, names: string) => names.split(",").map((n) => [n, category] as const);
/** What well-known single-line brands make. Used when the AI gives no category, a vague one, or just repeats the brand name. */
const KNOWN = new Map<string, string>([
  ...line("Networking Equipment", "ubiquiti,ubiquitinetworks,unifi,mikrotik,netgear,dlink,tplink,linksys,zyxel,tenda,ruckus,arubanetworks,meraki,ciscomeraki,cambiumnetworks,cradlepoint,draytek,peplink,teltonika,junipernetworks,engenius"),
  ...line("Memory", "crucial,kingston,gskill,teamgroup,adata"), ...line("Hard Drives", "seagate,westerndigital,wd,sandisk,lexar"),
  ...line("Processors", "amd,intel"), ...line("Graphics Cards", "nvidia,powercolor,sapphire,zotac"), ...line("Computer Components", "corsair,coolermaster,lianli,noctua,nzxt"),
  ...line("Firearm Accessories", "eotech,holosun,magpul,trijicon,aimpoint,surefire"), ...line("Two-Way Radios", "baofeng,retevis"),
]);
const VAGUE = /^(cooling|(consumer )?electronics?|electronic (components?|devices?)|(tech|computer|it) (accessories|hardware|equipment|products?)|computers?|hardware|optics|telecommunications?|connectivity( accessories)?)$/i;
export function brandCategory(brand: string, category: string | null): string | null {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), k = key(brand), repeats = !!category && key(category) === k;
  // The AI may label everything at a networking distributor as networking, including its memory and drives.
  const mislabelled = !!category && NETWORK.test(category) && !DRIVES.test(category);
  return !category || repeats || mislabelled || VAGUE.test(category.trim()) ? KNOWN.get(k) ?? (repeats ? null : category) : category;
}

/** AI answers use several kinds of dash, as in "Wi‑Fi". */
const clean = (c: string | null) => (c ?? "").replace(/[\u2010-\u2015]/g, "-");
const isNet = (t: string) => NETWORK.test(t) && !PASSIVE.test(t) && !(DRIVES.test(t) && !OTHER_STORAGE.test(t));
const isUsb = (t: string) => USB.test(t) && !WIRELESS_MIC.test(t) && !SMART.test(t);
const isComputer = (t: string) => !isNet(t) && COMPUTER.test(t) && !/lighting|lamps?\b|projector|appliance/i.test(t) || (DRIVES.test(t) && !OTHER_STORAGE.test(t));
/** A band used abroad that needs a US version. Bluetooth and plain computer goods are not in this group. */
const isRadio = (t: string) => !isComputer(t) && !isUsb(t) && [TWO_WAY, CORDLESS, MOBILE, WIRELESS_MIC, ANY_RADIO].some((r) => r.test(t));
const isMains = (t: string, f: Facts) => !LOW_VOLTAGE.test(t) && !TWO_WAY.test(t) && !MOBILE.test(t) && !isUsb(t) && !isComputer(t) && !PASSIVE.test(t) && !/solar (panels?|plates?|modules?)/i.test(t) && !(BATTERY.test(t) && !BIG_BATTERY.test(t)) && !(INSTRUMENT.test(t) && /guitars?|bass/i.test(t) && !POWERED_INSTRUMENT.test(t)) && (MAINS.test(t) || (INSTRUMENT.test(t) && POWERED_INSTRUMENT.test(t)) || (f.electrical === "yes" && !((TOYS.test(t) || SPORTS.test(t)) && !POWERED.test(t))));

const FOOD = /\b(foods?|foodstuffs?|grocer(y|ies)|gourmet|deli|delicatessen|meats?|beef|pork|poultry|chicken|lamb|ham|jamon|prosciutto|sausages?|salami|charcuterie|bacon|jerky|foie gras|seafoods?|fish|shellfish|shrimps?|lobsters?|crabs?|oysters?|salmon|tuna|caviar|roe|escargots?|truffles?|mushrooms?|cheeses?|dairy|milk|butter|yogh?urts?|eggs?|ice cream|frozen (meals?|desserts?)|breads?|bakery|baked goods|baking mix(es)?|cakes?|cookies?|biscuits?|crackers?|pastry|pastries|desserts?|chocolates?|cand(y|ies)|confection\w*|sweets|snacks?|(potato|tortilla) chips|peanuts?|almonds?|cashews?|(mixed|roasted|edible) nuts|nuts (and|&) (seeds|dried fruits?)|cereals?|granola|oatmeal|pastas?|noodles?|rice|flour|beans?|spices?|seasonings?|sauces?|condiments?|mustards?|ketchup|mayonnaise|vinegars?|(olive|cooking|vegetable) oils?|honey|syrups?|jams|fruit preserves|pickles?|olives?|soups?|fruits?|vegetables?|fresh produce|coffees?|teas?|juices?|sodas?|drinks?|beverages?|bottled water|beers?|liqueurs?|infant formula|protein (bars?|powders?)|(sports|hydration (and|&)) nutrition|electrolytes?|meal (kits?|replacements?)|(pet|dog|cat) treats?)\b/i;
/** Goods used with food, which do not expire, such as a coffee machine, a lunch box or restaurant equipment. */
const NOT_FOOD = /equipment|machin|\bmakers?\b|appliances?|cookers?|grinders?|slicers?|processors?|processing|frothers?|dispensers?|containers?|storage|packag|(?<!tea )\bbags?\b|\bboxes\b|\bbox\b|trays?\b|\w+ware\b|utensils?|cutlery|\btools?\b|supplies|service|warmers?|\bmugs?\b|(?<!k-)\bcups?\b|\bpots?\b|\btables?\b|towels?|thermometers?|\bscales?\b|chemicals?|\btoys?\b|\bgames?\b|plush|mou?lds?\b|\bpans?\b|\bracks?\b|coolers?|filters?|\bbooks?\b|candles?|soaps?|fragrance|displays?|grade\b|labels?|bowls?|feeders?|lures?|baits?|\btraps?\b|trucks?|\bcarts?\b|paints?|tanks?|aquarium|radios?|blasting|toppers?|decorations?|accessor|adhesives?|sensors?|fixtures?|fountains?/i;
/** Food and drink. */
export const isFood = (category: string | null) => { const t = clean(category).normalize("NFD").replace(/\p{M}/gu, ""); return FOOD.test(t) && !NOT_FOOD.test(t); };
const HEALTH = /\b((multi-?)?vitamins?|(dietary|nutritional|health|herbal|sports?|protein|food) supplements?|supplements?|nutraceuticals?|probiotics?|collagen|creatine|pre-?workout|whey|omega-?3|fish oil|melatonin|herbal (remedies|products?))\b/i;
const COSMETIC = /\b(cosmetics?|make-?up|beauty|skin ?care|hair ?care|lipsticks?|mascaras?|eyeliners?|nail polish(es)?|perfumes?|colognes?|fragrances?|sunscreens?|sun care|moisturi[sz]ers?|lotions?|(face|facial|skin|hand|body|anti-?aging) (creams?|serums?|masks?|oils?)|serums?|shampoos?|conditioners?|deodorants?|toiletries)\b/i;
/** Goods used with cosmetics or supplements that do not expire, and other meanings of the same words. */
const NOT_EXPIRING = /equipment|machin|appliances?|devices?|electric|\btools?\b|\bbags?\b|\bcases?\b|\bbox(es)?\b|organi[sz]ers?|containers?|storage|packag|bottles?|mirrors?|brush(es)?|tweezers?|clippers?|trimmers?|dryers?|straighteners?|\birons?\b|curlers?|furniture|\bchairs?\b|accessor|dispensers?|displays?|\bgames?\b|\btoys?\b|\bbooks?\b|expansions?|\bair (fresheners?|conditioners?|care)|water conditioners?|(fabric|leather|surface|power|signal|line) conditioners?|automotive|industrial|\bcar\b/i;
export type Expiry = { label: string; what: string; text: string; url: string };
const EXPIRY = {
  food: { label: "Food and expiry", what: "food or drink", text: "Food and drink expire. Stock can pass its date in storage or on the way, Amazon removes units close to expiry, and many items need cold shipping and approval to sell.", url: "https://www.fda.gov/food" },
  health: { label: "Expiry date", what: "a vitamin or supplement", text: "Vitamins and supplements expire. Stock can pass its date in storage or on the way, Amazon removes units close to expiry, and it asks for testing documents for many supplements.", url: "https://www.fda.gov/food/dietary-supplements" },
  cosmetic: { label: "Expiry date", what: "a cosmetic or beauty product", text: "Cosmetics and skin care expire. Stock can pass its date in storage or on the way, Amazon removes units close to expiry, and many beauty brands are restricted.", url: "https://www.fda.gov/cosmetics" },
} satisfies Record<string, Expiry>;
/** Goods that expire: food, vitamins, supplements and cosmetics. They are a no from every supplier, in the US too. */
export function expiry(category: string | null): Expiry | null {
  if (isFood(category)) return EXPIRY.food;
  const t = clean(category); if (NOT_EXPIRING.test(t)) return null;
  return HEALTH.test(t) ? EXPIRY.health : COSMETIC.test(t) ? EXPIRY.cosmetic : null;
}

/** Every separate problem that applies to this category when it comes from abroad. */
export function usFactors(category: string | null, country: string | null, f: Facts = {}): Factor[] {
  const cc = countryCode(country), t = clean(category), out: Factor[] = [], add = (label: string, text: string) => out.push({ label, text });
  const old = expiry(category); if (old) add(old.label, old.text[0].toLowerCase() + old.text.slice(1));
  if (!cc || cc === "US") return out;
  const from = inText(country), near = ["CA", "MX"].includes(cc), v220 = REGION_220.has(cc), net = isNet(t), mains = isMains(t, f), hz = HZ60.has(cc) ? "" : ", 50 Hz";
  if (FIREARM.test(t) || /firearm|handgun|pistol|\brifle|ammunition/i.test(t)) add("Firearm rules", `guns, ammunition and many gun parts need a US import permit from the ATF, and ${from} may need its own export licence. Amazon also bans many gun parts and accessories. A few items, such as cases and cleaning kits, may be exempt.`);
  if (!near && !isComputer(t)) {
    const radio = TWO_WAY.test(t) ? "two-way radios use different channels. Europe uses PMR446 (446 MHz), while the US uses FRS and GMRS, so foreign models are generally not legal to use in the US."
      : CORDLESS.test(t) ? "cordless phones use 1880–1900 MHz in Europe and 1920–1930 MHz in the US, so European models cannot be used in the US."
      : MOBILE.test(t) ? "phones and mobile devices are built for the networks of one region. Check that the model supports US carrier bands."
      : WIRELESS_MIC.test(t) ? "wireless audio transmits on bands that differ by country, and some are not allowed in the US. Check the exact band of the model."
      : SMART.test(t) ? "many smart-home devices use 868 MHz in Europe but 908–928 MHz in the US, so a European model may not connect to US systems. Wi-Fi, Bluetooth and Zigbee models are less affected."
      : BROADCAST.test(t) ? "TV and radio broadcasts use other standards and channel steps in the US, so the tuner may not work properly."
      : net && WIFI.test(t) || /wi-?fi|access points?|antenna|backhaul|millimeter-wave/i.test(t) ? `Wi-Fi and other wireless channels and power limits in ${from} differ from the US. Access points and routers are often locked to their region, so you need the US model with its own FCC ID.`
      : /drones?/i.test(t) ? "the control and video link can be set to local limits. Check that the model is authorized by the FCC."
      : /microphones?|headsets?/i.test(t) ? "Bluetooth and wired models work anywhere, but DECT headsets and wireless microphones use bands that differ in the US."
      : ANY_RADIO.test(t) || /wireless/i.test(t) ? "radio equipment uses channels and power limits that differ in the US. Check the exact band and the FCC ID." : null;
    if (radio) add("Radio frequency", radio);
  }
  if (v220 && net) add("Voltage and plug", `the power adapter often accepts 100–240V, but units sold in ${from} come with a non-US plug.`);
  else if (v220 && INSTRUMENT.test(t) && !mains) add("Voltage and plug", `the instrument itself may need no mains power, but any amplifier, keyboard, pedal or adapter sold in ${from} is made for 220–240V with a non-US plug.`);
  else if (v220 && mains) {
    add("Voltage and plug", `products sold in ${from} are normally made for 220–240V with a non-US plug. US mains is 120V.`);
    if (hz && /motor|clock|timer|turntable|appliance|vacuum|pump|compressor|refrigerat|washing|tools?\b|machine|fans?\b|air condition|hair ?dryer|mixer|grinder|industrial/i.test(t)) add("Mains frequency", `mains power in ${from} is 50 Hz and in the US 60 Hz. Motors, pumps, clocks and timers can run at the wrong speed even with a voltage converter.`);
  }
  if (isBulky(t)) add("Heavy or oversized", `large or heavy items cost so much to ship from ${from} that little or no margin is left. Duty and Amazon's oversize storage and delivery fees come on top.`);
  return out;
}

/** Goods that expire are always a no, from any country. Heavy and oversized goods are a no from outside the US, because shipping takes the margin. */
export function categoryFit(category: string | null, country: string | null, f: Facts = {}): Fit {
  const fit = baseFit(category, country, f), cc = countryCode(country);
  const old = expiry(category);
  if (old && !(cc && EMBARGOED.has(cc)) && !isProhibited(clean(category))) return { status: "BLOCKED", reason: old.text, url: old.url };
  if (!cc || cc === "US" || !isBulky(clean(category))) return fit;
  return fit.status === "BLOCKED" ? { ...fit, reason: `${fit.reason} ${COSTLY}` } : { status: "BLOCKED", reason: `${/solar/i.test(category!) ? "Solar panels have no voltage problem, but they are large and heavy. " : ""}${COSTLY}`, url: "https://sell.amazon.com/fulfillment-by-amazon" };
}

function baseFit(category: string | null, country: string | null, f: Facts = {}): Fit {
  const cc = countryCode(country), us = cc === "US", t = clean(category), from = inText(country), v220 = !!cc && REGION_220.has(cc);
  if (cc && EMBARGOED.has(cc)) return { status: "BLOCKED", reason: `${country} is under a comprehensive US embargo.`, url: "https://ofac.treasury.gov/sanctions-programs-and-country-information" };
  if (isProhibited(t)) { const r = rulesFor(t).at(-1)!; return { status: "BLOCKED", reason: r.concern, url: r.url }; }
  if (f.voltage === "220-240V" && f.voltageEvidence) return { status: "BLOCKED", reason: "A source states that these products are 220–240V only. US mains is 120V." };
  const rule = rulesFor(t)[0];
  if (cc && !us && FIREARM.test(t)) return { status: "BLOCKED", reason: `Gun accessories should not be bought in ${from} for the US. Many need an import permit from the ATF, and Amazon bans many gun parts and accessories.`, url: "https://www.atf.gov/firearms/import-firearms-ammunition-and-implements-war" };
  if (us) return rule ? { status: "CHECK", reason: rule.concern, url: rule.url } : t ? { status: "SELLABLE", reason: "Bought in the US, with no category-specific barrier identified." } : { status: "UNKNOWN", reason: "The category could not be identified." };
  if (cc && MEDICINE.test(t)) return { status: "BLOCKED", reason: "Medicines made for another market are generally unapproved drugs in the US.", url: "https://www.fda.gov/drugs" };
  if (cc && PESTICIDE.test(t)) return { status: "BLOCKED", reason: "Pesticides need their own US EPA registration and label. Versions for other markets do not have it.", url: "https://www.epa.gov/pesticide-registration" };
  const usVersion = f.usVariantEvidence ?? f.usMarketEvidence, volts = (f.voltage === "110-120V" || f.voltage === "dual") && f.voltageEvidence;
  const net = isNet(t), near = !!cc && ["CA", "MX"].includes(cc);
  if (net && !usVersion && cc && !near) return { status: "BLOCKED", reason: `Networking devices sold in ${from} normally ${WIFI.test(t) ? "use local radio channels and power limits, and have a non-US plug" : "have a non-US plug and local certification"}. US sale needs FCC-authorized US versions, and none were found. This applies to wishlist brands too.`, url: "https://www.fcc.gov/oet/ea" };
  if (cc && !near && isRadio(t) && !(TOYS.test(t) && !POWERED.test(t))) return usVersion ? { status: "CHECK", reason: "A source mentions US versions. Confirm the radio band and FCC ID of each model.", url: "https://www.fcc.gov/oet/ea" }
    : { status: "BLOCKED", reason: `Radio and phone equipment sold in ${from} uses other frequencies than the US. US sale needs FCC-authorized US versions, and none were found.`, url: "https://www.fcc.gov/oet/ea" };
  if (isComputer(t)) return { status: "CHECK", reason: "Mains voltage is usually not a barrier for computer goods, but check the power cord, regional warranty or licence, and FCC marking.", url: "https://www.fcc.gov/oet/ea" };
  if (PASSIVE.test(t)) return { status: "SELLABLE", reason: "Passive network goods have no mains plug or voltage barrier. Duties still apply." };
  const own = !MAINS.test(t) && !POWERED.test(t);
  if (own && TOYS.test(t)) return { status: "CHECK", reason: "Toys and games can be sourced outside the US. Get a Children's Product Certificate if they are for children, and check English packaging and Amazon's toy approval.", url: "https://www.cpsc.gov/Business--Manufacturing/Business-Education/Toy-Safety" };
  if (own && SPORTS.test(t)) return { status: "CHECK", reason: "Sports and outdoor goods can usually be sourced outside the US. Check sizes and units, labels, and the charger on anything powered.", url: "https://hts.usitc.gov/" };
  if (cc && isUsb(t)) return { status: "CHECK", reason: "These run on USB or their own battery, so mains voltage is not a barrier. Check the charger plug, FCC ID, US warranty and, for navigation, US maps.", url: "https://www.fcc.gov/oet/ea" };
  if (own && BATTERY.test(t) && !BIG_BATTERY.test(t)) return { status: "CHECK", reason: "These do not depend on mains voltage. Check the charger plug, FCC approval, battery shipping rules and US warranty for each model.", url: "https://www.fcc.gov/oet/ea" };
  if (RADIO.test(t)) return usVersion ? { status: "CHECK", reason: "A source mentions US versions. Confirm the FCC ID and US plug for each model.", url: "https://www.fcc.gov/oet/ea" }
    : v220 ? { status: "BLOCKED", reason: `Network and radio devices sold in ${from} use local radio channels and normally have a non-US plug. US sale needs FCC-authorized US versions, and none were found.`, url: "https://www.fcc.gov/oet/ea" }
    : { status: "CHECK", reason: "Confirm FCC authorization and the US version of each model.", url: "https://www.fcc.gov/oet/ea" };
  const mains = isMains(t, f);
  if (mains) return volts || usVersion ? { status: "CHECK", reason: "A source mentions 110–120V or US versions. Confirm voltage, US plug and UL or ETL certification for each model.", url: "https://www.cpsc.gov/Business--Manufacturing" }
    : v220 ? { status: "BLOCKED", reason: SMART.test(t) ? `Smart-home devices sold in ${from} may use local radio frequencies, plugs or wiring that do not suit US homes, and no US versions were found.`
      : INSTRUMENT.test(t) ? `Powered music equipment sold in ${from} is made for 220–240V with non-US plugs. US mains is 120V, and no US versions were found.`
      : `Electrical goods sold in ${from} are made for 220–240V${HZ60.has(cc!) ? "" : ", 50 Hz"} power with non-US plugs. US mains is 120V, 60 Hz, and no US versions were found.`, url: "https://www.cpsc.gov/Business--Manufacturing" }
    : { status: "CHECK", reason: "Electrical goods. Confirm 110–120V, US plug and UL or ETL certification.", url: "https://www.cpsc.gov/Business--Manufacturing" };
  if (cc && INSTRUMENT.test(t)) return { status: "CHECK", reason: "Unpowered instruments have no voltage barrier. Check amplifiers, adapters and pedals separately, and compare the shipping cost.", url: "https://hts.usitc.gov/" };
  if (ELECTRONIC.test(t)) return { status: "CHECK", reason: "Confirm the charger or plug, voltage and FCC authorization for each model.", url: "https://www.fcc.gov/oet/ea" };
  if (rule) return { status: "CHECK", reason: `${rule.concern} Goods packed for another market often need US labels.`, url: rule.url };
  if (!t) return { status: "UNKNOWN", reason: "The category could not be identified." };
  return { status: "SELLABLE", reason: "No voltage, plug or category-specific barrier was identified. Duties and origin labels still apply.", url: "https://hts.usitc.gov/" };
}

export type UsSelling = { status: FitStatus; headline: string; points: string[]; risks?: string[]; url?: string };
type Rights = Partial<Pick<BrandFacts, "usRightsEvidence">>;
/** What can go wrong when this brand is bought from this supplier and sold on Amazon US. Null when the supplier is in the US. */
export function usSelling(category: string | null, country: string | null, f: Facts & Rights = {}): UsSelling | null {
  const cc = countryCode(country), what = category ?? "this brand's products";
  const old = expiry(category);
  if (old && (!cc || cc === "US")) return { status: "BLOCKED", headline: `Do not buy ${what} for Amazon US${cc ? ", even from a US supplier" : ""}.`, points: usFactors(category, country, f).map((r) => `${r.label}: ${r.text}`), risks: [old.label], url: old.url };
  if (cc === "US") return null;
  if (!cc) return { status: "UNKNOWN", headline: "The supplier's country is not known, so US selling problems cannot be judged.", points: ["Find out where the supplier ships from, add the country with Edit, then scan again."] };
  const from = inText(country), fit = categoryFit(category, country, f), risks = usFactors(category, country, f), stock = f.usVariantEvidence ?? f.usMarketEvidence;
  if (EMBARGOED.has(cc)) return { status: "BLOCKED", headline: `Do not buy from ${from} for Amazon US.`, points: [fit.reason], url: fit.url };
  const headline = fit.status === "BLOCKED" ? `Do not buy ${what} from ${from} for Amazon US.`
    : fit.status === "UNKNOWN" ? `You sell in the US, but this supplier is in ${from}. The category is unknown, so check what the products are first.`
    : fit.status === "CHECK" ? `You sell in the US, but this supplier is in ${from}. Expect problems with ${what} unless the points below are cleared.`
    : `You sell in the US, but this supplier is in ${from}. The category itself has no known barrier, but check these points.`;
  return { status: fit.status, headline, url: fit.url, risks: risks.map((r) => r.label), points: [
    !(fit.status === "BLOCKED" && risks.length) && fit.status !== "UNKNOWN" && fit.status !== "SELLABLE" && fit.reason,
    ...risks.map((r) => `${r.label}: ${r.text}`),
    stock ? `US version: the source says “${stock.quote.slice(0, 160)}”. Confirm it for each product you order.` : `US version: nothing shows that this supplier stocks US versions. Goods sold in ${from} are often made for that market, with different model numbers, barcodes and labels. Ask for US versions with UPC codes and English labels.`,
    f.usRightsEvidence ? "US rights: the supplier claims US rights for this brand. Confirm that with the brand." : `US rights: a distributor in ${from} is often allowed to sell only in its own region. Ask the brand for written permission to sell in the US, or Amazon may remove your listing.`,
    `Import: you would import from ${from}, so add duty, freight and customs documents to the cost.`,
  ].filter(Boolean) as string[] };
}

export type Buyable = { name: string; category: string; note: string };
/** Wishlist brands at a non-US supplier, split by whether their category can be sourced from there. */
export function wishlistSplit(brands: { name: string; facts: Facts & { category: string | null }; firm: boolean; verdict: string }[], country: string | null): { buyable: Buyable[]; avoid: string[] } | null {
  const cc = countryCode(country); if (!cc || cc === "US") return null;
  const wished = brands.filter((b) => b.firm).map((b) => ({ b, fit: categoryFit(b.facts.category, country, b.facts) }));
  return { buyable: wished.filter((x) => ["CHECK", "SELLABLE"].includes(x.fit.status) && x.b.verdict !== "NO-GO").map((x) => ({ name: x.b.name, category: x.b.facts.category!, note: x.fit.reason })), avoid: wished.filter((x) => x.fit.status === "BLOCKED").map((x) => x.b.name) };
}

const ORDER: FitStatus[] = ["BLOCKED", "CHECK", "SELLABLE", "UNKNOWN"];
/** Judges the whole supplier. Brands come first. If too few could be classified, the supplier's own category list is used. */
export function supplierFit(brands: { name: string; facts: Facts & { category: string | null } }[], profile: { product_categories?: string[]; description?: string | null } | null | undefined, country: string | null): SupplierFit {
  const group = (items: { category: string | null; name?: string; fit: Fit; risks?: string[] }[]) => {
    const m = new Map<string, FitRow>();
    for (const x of items) { const c = x.category ?? "Not identified", k = `${c.toLowerCase()}|${x.fit.status}`, r = m.get(k) ?? { ...x.fit, risks: x.risks ?? [], category: c, brands: [], count: 0 }; r.count++; if (x.name && r.brands.length < 8) r.brands.push(x.name); m.set(k, r); }
    return [...m.values()].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.count - a.count).slice(0, 40);
  };
  const byBrand = brands.map((b) => ({ category: b.facts.category, name: b.name, fit: categoryFit(b.facts.category, country, b.facts), risks: usFactors(b.facts.category, country, b.facts).map((r) => r.label) })), known = byBrand.filter((x) => x.fit.status !== "UNKNOWN");
  const useBrands = known.length > 0 && known.length >= brands.length * 0.2;
  const cats = useBrands ? [] : [...new Set((profile?.product_categories ?? []).map((c) => c.trim()).filter(Boolean))].map((category) => ({ category, fit: categoryFit(category, country), risks: usFactors(category, country).map((r) => r.label) }));
  // The supplier's own description settles a borderline list, such as "wholesale of electrical devices" with vague category names.
  const core = !useBrands && !!profile?.description && baseFit(profile.description, country).status === "BLOCKED";
  if (core) for (const c of cats) if (c.fit.status === "SELLABLE") c.fit = { status: "CHECK", reason: "Too vague to judge. It may belong to the unsuitable range, so ask what it includes." };
  const items = useBrands ? known : cats, rows = group(useBrands ? byBrand : cats), what = useBrands ? "brands" : "product categories";
  if (!items.length) return { status: "UNKNOWN", basis: "none", rows, summary: "Product categories could not be identified, so US selling fit is unknown. Upload a catalogue or paste the brand list." };
  const basis = useBrands ? "brands" as const : "profile" as const, blocked = items.filter((x) => x.fit.status === "BLOCKED").length, share = blocked / items.length;
  const why = new Map<string, number>(); for (const x of items) if (x.fit.status === "BLOCKED") for (const l of x.risks) why.set(l, (why.get(l) ?? 0) + 1);
  const main = [...why].sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l.toLowerCase()} (${n})`).join(", ");
  if (share >= 0.5 || (core && share >= 0.3)) return { status: "BLOCKED", basis, rows, summary: `${blocked} of ${items.length} ${what} ${!countryCode(country) || countryCode(country) === "US" ? "are not suitable for Amazon US" : `cannot be bought in ${inText(country)} and sold on Amazon US as they are`}.${main ? ` Reasons: ${main}.` : ""} ${rows[0].reason}` };
  if (blocked) return { status: "PARTIAL", basis, rows, summary: `${blocked} of ${items.length} ${what} are not suitable for Amazon US.${main ? ` Reasons: ${main}.` : ""} Buy only from the other categories.` };
  return items.some((x) => x.fit.status === "CHECK") ? { status: "CHECK", basis, rows, summary: "Nothing rules out Amazon US, but some categories need the checks below before you buy." }
    : { status: "SELLABLE", basis, rows, summary: "No category barrier to selling on Amazon US was identified." };
}
