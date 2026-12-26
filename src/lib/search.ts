import { J, one, query } from "./db";
import { getSecret, getSettings } from "./settings";
import { USER_AGENT } from "./net";
import { Unavailable, RetryLater } from "./ai";

export type Hit = { url: string; title: string; snippet: string };
async function call(url: string, init: RequestInit, name: string): Promise<any> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  await query("insert into api_usage(provider,operation,ok) values($1,'search',$2)", [name, r.ok]);
  if (r.status === 429) { const s = Number(r.headers.get("retry-after")) || 20; if (s > 600) throw new Unavailable(`${name} search quota is used up.`); throw new RetryLater(s, `Waiting for ${name} rate limit`); }
  if ([401, 402, 403, 432, 433].includes(r.status)) throw new Unavailable(`${name} search rejected the request (invalid key or plan limit). Check it in Settings.`);
  if (!r.ok) throw new Error(`${name} search returned ${r.status}`);
  return r.json();
}
const json = { "content-type": "application/json" };
const providers = [
  { name: "Tavily", secret: "TAVILY_API_KEY" as const, run: async (q: string, key: string): Promise<Hit[]> =>
    ((await call("https://api.tavily.com/search", { method: "POST", headers: { ...json, authorization: `Bearer ${key}` }, body: JSON.stringify({ query: q, max_results: 8, search_depth: "basic" }) }, "Tavily")).results ?? [])
      .map((r: any) => ({ url: r.url, title: r.title ?? "", snippet: String(r.content ?? "") })) },
  { name: "Serper", secret: "SERPER_API_KEY" as const, run: async (q: string, key: string): Promise<Hit[]> =>
    ((await call("https://google.serper.dev/search", { method: "POST", headers: { ...json, "x-api-key": key }, body: JSON.stringify({ q, num: 8 }) }, "Serper")).organic ?? [])
      .map((r: any) => ({ url: r.link, title: r.title ?? "", snippet: r.snippet ?? "" })) },
  { name: "Brave", secret: "BRAVE_API_KEY" as const, run: async (q: string, key: string): Promise<Hit[]> =>
    ((await call(`https://api.search.brave.com/res/v1/web/search?count=8&q=${encodeURIComponent(q)}`, { headers: { accept: "application/json", "x-subscription-token": key } }, "Brave")).web?.results ?? [])
      .map((r: any) => ({ url: r.url, title: r.title ?? "", snippet: String(r.description ?? "").replace(/<[^>]+>/g, "") })) },
];
export async function webSearch(q: string): Promise<Hit[]> {
  const { cacheDays } = await getSettings();
  const k = q.toLowerCase().trim();
  const hit = await one<{ results: Hit[] }>("select results from search_cache where key=$1 and created_at > now() - make_interval(days=>$2)", [k, cacheDays]);
  if (hit) return hit.results;
  let last: Error | null = null;
  for (const p of providers) {
    const key = await getSecret(p.secret);
    if (!key) continue;
    try {
      const res = (await p.run(q, key)).filter((h) => /^https?:\/\//.test(h.url)).map((h) => ({ ...h, snippet: h.snippet.slice(0, 1200) }));
      await query("insert into search_cache(key,results) values($1,$2::jsonb) on conflict(key) do update set results=excluded.results,created_at=now()", [k, J(res)]);
      return res;
    } catch (e) { last = e as Error; if (!(e instanceof Unavailable)) throw e; }
  }
  throw last ?? new Unavailable("No web search key is configured. Independent evidence was not collected.");
}
export async function hasSearch() {
  for (const p of providers) if (await getSecret(p.secret)) return true;
  return false;
}
export type Registry = { name: string; status: string; country: string; address: string; created: string | null; lei: string; url: string };
export async function gleifLookup(name: string): Promise<Registry[]> {
  const r = await fetch(`https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(name)}&page[size]=5`, { signal: AbortSignal.timeout(20000), headers: { accept: "application/vnd.api+json", "user-agent": USER_AGENT } });
  if (!r.ok) throw new Error(`GLEIF registry returned ${r.status}`);
  return ((await r.json() as any).data ?? []).map((d: any) => {
    const e = d.attributes.entity, a = e.legalAddress ?? {};
    return { name: e.legalName.name, status: e.status, country: a.country ?? "", address: [...(a.addressLines ?? []), a.city, a.region, a.postalCode, a.country].filter(Boolean).join(", "), created: e.creationDate?.slice(0, 10) ?? null, lei: d.id, url: `https://search.gleif.org/#/record/${d.id}` };
  });
}
export async function domainLookup(domain: string): Promise<{ registered: string | null; expires: string | null; registrar: string | null; url: string } | null> {
  // Registries only know the registrable name, so drop subdomains until one matches.
  let parts = domain.split(".");
  while (parts.length >= 2) {
    const url = `https://rdap.org/domain/${parts.join(".")}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { accept: "application/rdap+json", "user-agent": USER_AGENT } });
    if (r.ok) {
      const j: any = await r.json();
      const ev = (n: string) => j.events?.find((e: any) => e.eventAction === n)?.eventDate?.slice(0, 10) ?? null;
      const reg = j.entities?.find((e: any) => e.roles?.includes("registrar"));
      return { registered: ev("registration"), expires: ev("expiration"), registrar: reg?.vcardArray?.[1]?.find((v: any) => v[0] === "fn")?.[3] ?? null, url };
    }
    if (r.status !== 404 && r.status !== 400) throw new Error(`Domain registry returned ${r.status}`);
    parts = parts.slice(1);
  }
  return null;
}
