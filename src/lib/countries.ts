const CODES = "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW".split(" ");
const dn = new Intl.DisplayNames(["en"], { type: "region" });
const NAME: Record<string, string> = Object.fromEntries(CODES.map((c) => [c, dn.of(c)!]));
export const COUNTRIES = Object.values(NAME).sort((a, b) => a.localeCompare(b));
const ALIAS: Record<string, string> = { usa: "US", "u.s.": "US", "u.s.a.": "US", america: "US", uk: "GB", england: "GB", scotland: "GB", "great britain": "GB", uae: "AE", turkey: "TR", "hong kong": "HK", "south korea": "KR", korea: "KR", "czech republic": "CZ", holland: "NL" };
const BY_NAME = new Map(Object.entries(NAME).map(([c, n]) => [n.toLowerCase(), c]));
export function countryCode(v: string | null | undefined): string | null {
  if (!v) return null;
  const k = v.trim().toLowerCase();
  return ALIAS[k] ?? BY_NAME.get(k) ?? (NAME[v.trim().toUpperCase()] ? v.trim().toUpperCase() : null);
}
export const countryName = (v: string | null | undefined) => { const c = countryCode(v); return c ? NAME[c] : null; };
/** The name as it reads inside a sentence, such as "in the United Kingdom". */
export const inText = (v: string | null | undefined) => { const n = countryName(v) ?? v ?? "an unknown country"; return /^(United |Netherlands|Bahamas|Philippines|Maldives|Gambia|Dominican Rep|Central African Rep|Comoros|Seychelles)/.test(n) ? `the ${n}` : n; };
/** Comprehensively sanctioned by the US. Confirm current programs with OFAC before relying on this. */
export const EMBARGOED = new Set(["CU", "IR", "KP"]);
/** Extensive but not comprehensive US sanctions or export controls. */
export const HIGH_RISK = new Set(["RU", "BY", "SY", "VE", "MM"]);
export const REGION_220 = new Set("GB IE FR DE IT ES PT NL BE AT CH DK SE NO FI PL CZ SK HU RO BG GR HR SI EE LV LT IN PK BD CN HK SG MY ID TH VN AU NZ ZA AE SA QA KW OM BH EG TR IL KE NG KR PH LK UA RU CY LU MT IS LI MC RS BA ME MK AL MD BY GE AM AZ KZ UZ KG NP MO MM KH LA AR CL UY PY BO PE JO LB IQ SY IR MA TN DZ LY GH TZ UG ZM ZW ET SN CI CM".split(" "));
