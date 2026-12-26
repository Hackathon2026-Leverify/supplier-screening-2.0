import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const site: Record<string, string> = {
  "/": `<title>Harbor Trade Supply</title><p>Harbor Trade Supply is a wholesale distributor serving retailers nationwide since 1998 with thousands of products across tools and kitchen goods. Our warehouse ships daily to stores of every size and we support our partners with fast service.</p><a href="/brands">Brands</a><a href="/about">About</a><a href="/contact">Contact</a><a href="/login">Login</a>`,
  "/brands": `<title>Our Brands</title><a href="/brands/bosch">Bosch</a><a href="/brands/rubermaid">Rubermaid</a><a href="/brands/voltax">Voltax</a><p>We are an authorized distributor of Bosch in the United States.</p><p>Voltax appliances run on 230V only.</p>`,
  "/about": `<title>About</title><p>Harbor Trade Supply, 120 Harbor Street, Newark, NJ 07102</p>`,
  "/contact": `<title>Contact</title><p>sales@harbortrade.com (201) 555-0148</p>`,
};
let siteUp = true;
vi.mock("@/lib/net", async (orig) => ({ ...(await orig<any>()), safeFetch: async (u: string) => {
  if (!siteUp) throw new Error("connect ETIMEDOUT");
  const p = new URL(u).pathname; return { url: u, status: site[p] ? 200 : 404, type: "text/html", body: Buffer.from(site[p] ?? "") };
} }));
import { getDb, J, one, query } from "@/lib/db";
import { claim, progress, runJob, type Handler } from "@/lib/jobs";
import { screeningHandlers, screeningTasks } from "@/lib/screening";
import { validationHandlers, validationTasks } from "@/lib/validation";
import { matchWanted } from "@/lib/match-store";
import { normalizeBrand } from "@/lib/matching";

let ai: (body: any) => any, limited = 0, supplier: string;
beforeAll(async () => { await getDb(); });
beforeEach(async () => {
  siteUp = true; limited = 0;
  await query("truncate suppliers,wanted_brands,search_cache,application_settings,api_usage cascade");
  supplier = (await one<{ id: string }>("insert into suppliers(name,website,domain,country,supplier_type) values('Harbor Trade Supply','https://harbortrade.com','harbortrade.com','United States','Distributor') returning id"))!.id;
  for (const [n, p, c] of [["Bosch", "High", "Tools"], ["Rubbermaid", "Medium", "Kitchen"], ["Makita", "High", "Tools"]]) await query("insert into wanted_brands(name,normalized,priority,category) values($1,$2,$3,$4)", [n, normalizeBrand(n), p, c]);
  vi.stubGlobal("fetch", async (u: any, init: any) => {
    const url = String(u), ok = (b: any) => new Response(JSON.stringify(b), { status: 200 });
    if (url.includes("gleif")) return ok({ data: [] });
    if (url.includes("rdap")) return ok({ events: [{ eventAction: "registration", eventDate: "2001-02-03T00:00:00Z" }] });
    if (url.includes("tavily")) return ok({ results: [{ url: "https://news.example.org/a", title: "Harbor Trade Supply profile", content: "Harbor Trade Supply is a Newark wholesaler." }, { url: "https://other.example.org", title: "Harbor Foods scam", content: "Harbor Foods fraud" }] });
    if (url.includes("groq")) { if (limited-- > 0) return new Response("slow down", { status: 429, headers: { "retry-after": "1" } }); const b = JSON.parse(init.body); return ok({ choices: [{ message: { content: JSON.stringify(ai(b)) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }); }
    throw new Error("unexpected " + url);
  });
});
const start = async (kind: string, tasks: any, state = {}) => (await one<{ id: string }>("insert into research_jobs(kind,supplier_id,tasks,state) values($1,$2,$3::jsonb,$4::jsonb) returning id", [kind, supplier, J(tasks), J(state)]))!.id;
async function drain(id: string, h: Record<string, Handler>) {
  for (let i = 0; i < 80; i++) {
    await query("update research_jobs set run_after=now()");
    const j = await claim(id); if (!j) break; await runJob(j, h, Infinity);
  }
  return (await one("select * from research_jobs where id=$1", [id]))!;
}
const lying = (b: any) => {
  const p = b.messages.at(-1).content as string;
  if (p.startsWith("Describe")) return { description: "A distributor", business_model: "distributor", operating_countries: ["United States"], product_categories: ["Tools"], headquarters_country: "China", headquarters_quote: "Headquartered in Shenzhen, China", business_model_quote: null };
  if (p.startsWith("List the")) return { brands: ["Bosch", "Totally Invented Brand"] };
  if (p.startsWith("Return one")) return { brands: [...p.matchAll(/^Brand (\d+): (.+)$/gm)].map((m) => ({ id: +m[1], is_brand: true, category: "Tools", subcategory: null, electrical: "yes", evidence: [m[2] === "Voltax" ? { kind: "voltage_220_240", quote: "Voltax appliances run on 230V only" } : { kind: "voltage_110_120", quote: "certified for 120V" }, { kind: "certification", quote: "UL listed" }, ...(m[2] === "Rubermaid" ? [{ kind: "authorization", quote: "We are an authorized distributor of Rubermaid" }] : [])] })) };
  return { checks: [{ number: 1, status: "VERIFIED", explanation: "Registered", confidence: "High", evidence: [{ source: 1, quote: "Registered in Delaware under number 12345" }], recommended_action: "x" }, { number: 13, status: "VERIFIED", explanation: "Listed", confidence: "High", evidence: [{ source: 99, quote: "made up" }], recommended_action: "x" }] };
};
const keys = () => { process.env.AI_API_KEY = "k"; process.env.TAVILY_API_KEY = "k"; };

describe("screening", () => {
  it("works with no API keys and says what is missing", async () => {
    delete process.env.AI_API_KEY; delete process.env.TAVILY_API_KEY;
    const j = await drain(await start("screening", screeningTasks()), screeningHandlers);
    expect(j.error).toBeNull(); expect(j.status).toBe("COMPLETED"); expect(j.limitations.join(" ")).toMatch(/No AI provider key/);
    expect((await query("select name from supplier_brands order by name")).map((x) => x.name)).toEqual(["Bosch", "Rubermaid", "Voltax"]);
    expect(await query("select w.name,m.match_type,m.status from brand_matches m join wanted_brands w on w.id=m.wanted_brand_id order by 1")).toEqual([{ name: "Bosch", match_type: "EXACT", status: "CONFIRMED" }, { name: "Rubbermaid", match_type: "SPELLING_VARIATION", status: "NEEDS_REVIEW" }]);
  });
  it("discards fabricated AI brands, quotes and headquarters", async () => {
    keys(); ai = lying; limited = 2;
    const j = await drain(await start("screening", screeningTasks()), screeningHandlers);
    expect(j.status).toBe("COMPLETED");
    const ev = Object.fromEntries((await query("select b.name,e.* from brand_evaluations e join supplier_brands b on b.id=e.supplier_brand_id")).map((x) => [x.name, x]));
    expect(Object.keys(ev).sort()).toEqual(["Bosch", "Rubermaid", "Voltax"]);
    expect(ev.Voltax.verdict).toBe("NO-GO"); expect(ev.Bosch.facts.voltage).toBe("unknown"); expect(ev.Bosch.facts.standardsEvidence).toBeNull();
    expect(ev.Bosch.facts.usRightsEvidence.url).toContain("/brands"); expect(ev.Rubermaid.facts.authorizationEvidence).toBeNull();
    const s = (await one("select * from supplier_screenings"))!; expect(s.profile.headquarters).toBeNull(); expect(JSON.stringify(s.report)).not.toContain("China");
    expect((await query("select * from research_sources where url like '%other.example%'")).length).toBe(0);
    expect((await one("select sum(input_tokens)::int n from api_usage"))!.n).toBeGreaterThan(0);
  });
  it("splits a request whose answer is too long instead of repeating it", async () => {
    keys(); ai = lying; const base = globalThis.fetch, sizes: number[] = [], plain = site["/brands"];
    site["/brands"] += `<p>${Array.from({ length: 700 }, (_, i) => `dense text ${i}`).join(" ")}</p>`;
    vi.stubGlobal("fetch", async (u: any, init: any) => {
      const p = String(u).includes("groq") ? JSON.parse(init.body).messages.at(-1).content as string : "";
      const big = p.startsWith("List the") ? p.length > 4000 : p.startsWith("Return one") && (p.match(/^Brand /gm)?.length ?? 0) > 2;
      if (p.startsWith("List the")) sizes.push(p.length);
      return big ? new Response(JSON.stringify({ error: { code: "json_validate_failed", failed_generation: "max completion tokens reached before generating a valid document" } }), { status: 400 }) : base(u, init);
    });
    try {
      const j = await drain(await start("screening", screeningTasks()), screeningHandlers);
      expect(j.status).toBe("COMPLETED"); expect(j.tasks.every((t: any) => t.status === "done")).toBe(true);
      expect(j.tasks.some((t: any) => /smaller part/.test(t.label))).toBe(true); expect(j.tasks.some((t: any) => /smaller group/.test(t.label))).toBe(true);
      expect(Math.min(...sizes)).toBeLessThan(4000); expect(sizes.length).toBeLessThan(20);
      expect((await one("select facts from brand_evaluations e join supplier_brands b on b.id=e.supplier_brand_id where b.name='Bosch'"))!.facts.classifiedBy).toBe("ai");
    } finally { site["/brands"] = plain; }
  });
  it("keeps earlier reports and allows one active scan per supplier", async () => {
    delete process.env.AI_API_KEY; delete process.env.TAVILY_API_KEY;
    await drain(await start("screening", screeningTasks()), screeningHandlers);
    const id = await start("screening", screeningTasks());
    await expect(start("screening", screeningTasks())).rejects.toThrow();
    await drain(id, screeningHandlers);
    expect(await one("select count(*)::int n,count(*) filter (where is_current)::int c from supplier_screenings")).toEqual({ n: 2, c: 1 });
  });
  it("continues from a pasted list when the site is down", async () => {
    siteUp = false; delete process.env.AI_API_KEY; delete process.env.TAVILY_API_KEY;
    const j = await drain(await start("screening", screeningTasks(), { manualBrands: ["Makita", "Bosch"], catalogueBrands: [{ name: "Bosch", count: 30 }] }), screeningHandlers);
    expect(j.status).toBe("COMPLETED"); expect(j.limitations.join(" ")).toMatch(/could not be reached/);
    expect((await query("select 1 from brand_evaluations")).length).toBe(2);
  });
  it("stops when cancelled and keeps partial results", async () => {
    const id = await start("screening", screeningTasks());
    const j = await claim(id);
    await runJob(j!, { ...screeningHandlers, "registry.company": async () => { await query("update research_jobs set status='CANCELLED' where id=$1", [id]); } }, Infinity);
    const r = (await one("select * from research_jobs where id=$1", [id]))!;
    expect(r.status).toBe("CANCELLED"); expect((await query("select 1 from research_sources")).length).toBeGreaterThan(0); expect(await claim(id)).toBeNull();
  });
  it("fails after three tries on a critical step and reports real progress", async () => {
    const j = await drain(await start("screening", screeningTasks()), { ...screeningHandlers, "screen.score": async () => { throw new Error("boom"); } });
    expect(j.status).toBe("FAILED"); expect(j.error).toMatch(/boom/); const p = progress(j.tasks); expect(p.done).toBeLessThan(p.total); expect((await query("select 1 from supplier_brands")).length).toBe(3);
  });
});
describe("wishlist and validation", () => {
  it("matches a new wishlist brand from stored data without scanning", async () => {
    delete process.env.AI_API_KEY; delete process.env.TAVILY_API_KEY;
    await drain(await start("screening", screeningTasks()), screeningHandlers);
    const w = (await one("insert into wanted_brands(name,normalized) values('Voltax','voltax') returning id"))!;
    expect(await matchWanted([w.id])).toBe(1); expect((await one("select count(*)::int n from research_jobs"))!.n).toBe(1);
  });
  it("produces 17 checks and refuses fabricated evidence", async () => {
    keys(); ai = lying;
    await drain(await start("screening", screeningTasks()), screeningHandlers);
    const j = await drain(await start("validation", validationTasks(), { requested: ["Bosch"] }), { ...screeningHandlers, ...validationHandlers });
    expect(j.error).toBeNull(); expect(j.status).toBe("COMPLETED"); expect(j.state.site.reused).toBe(true);
    const c = await query("select * from validation_checks order by number"); expect(c.length).toBe(17);
    expect(c[0].status).toBe("UNVERIFIED"); expect(c[12].status).toBe("UNVERIFIED"); expect(c[15].status).toBe("UNVERIFIED"); expect(c[7].status).toBe("VERIFIED"); expect(c[10].explanation).toMatch(/claims authorization/);
    expect((await one("select verdict from supplier_validations"))!.verdict).toBe("PROCEED WITH CAUTION");
  });
});
