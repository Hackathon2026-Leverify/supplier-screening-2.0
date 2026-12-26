import dns from "node:dns";
import net from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch as ufetch } from "undici";

export const USER_AGENT = "SupplierIntelligenceBot/1.0 (business research; respects robots.txt)";

export function isPublicIp(ip: string) {
  try {
    const a = ipaddr.process(ip); // unwraps IPv4-mapped IPv6
    return a.range() === "unicast";
  } catch { return false; }
}
// Addresses are checked at connection time, so DNS rebinding cannot reach internal hosts.
const agent = new Agent({
  connect: {
    timeout: 10000,
    lookup: (host: string, opts: any, cb: any) => dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = addrs as unknown as dns.LookupAddress[];
      if (!list.length || list.some((a) => !isPublicIp(a.address))) return cb(new Error("Blocked: address is not public"));
      opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    }),
  },
});
export function checkUrl(raw: string): URL {
  const u = new URL(raw);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http and https addresses are allowed");
  if (u.username || u.password) throw new Error("Addresses with credentials are not allowed");
  if (u.port && !["80", "443"].includes(u.port)) throw new Error("Only standard web ports are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) ? !isPublicIp(host) : !host.includes(".") || /\.(local|internal|localhost|test|home|lan)$/i.test(host)) throw new Error("Blocked: address is not public");
  return u;
}
export type Fetched = { url: string; status: number; type: string; body: Buffer };
/** Fetch an untrusted public URL with size, time, redirect and address limits. */
export async function safeFetch(raw: string, { maxBytes = 3_000_000, timeout = 15000, accept = "text/html,application/xhtml+xml,application/pdf;q=0.8,*/*;q=0.5" } = {}): Promise<Fetched> {
  let url = checkUrl(raw);
  const signal = AbortSignal.timeout(timeout);
  for (let hop = 0; hop < 6; hop++) {
    const r = await ufetch(url, { dispatcher: agent, redirect: "manual", signal, headers: { "user-agent": USER_AGENT, accept, "accept-language": "en-US,en;q=0.9" } });
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get("location")) {
      await r.body?.cancel();
      url = checkUrl(new URL(r.headers.get("location")!, url).href);
      continue;
    }
    const chunks: Uint8Array[] = []; let size = 0;
    if (r.body) for await (const c of r.body as any as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); break; }
      chunks.push(c);
    }
    return { url: url.href, status: r.status, type: r.headers.get("content-type") ?? "", body: Buffer.concat(chunks) };
  }
  throw new Error("Too many redirects");
}
/** Minimal robots.txt evaluation: longest matching rule wins, Allow wins ties. */
export function robotsAllows(txt: string, path: string, agentName = "supplierintelligencebot") {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let cur: (typeof groups)[number] | null = null, lastWasAgent = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === "user-agent") {
      if (!lastWasAgent || !cur) groups.push((cur = { agents: [], rules: [] }));
      cur.agents.push(m[2].toLowerCase()); lastWasAgent = true;
    } else { if ((k === "allow" || k === "disallow") && cur && m[2]) cur.rules.push({ allow: k === "allow", path: m[2] }); lastWasAgent = false; }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agentName.includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best = { allow: true, len: -1 };
  for (const r of rules) {
    const re = new RegExp("^" + r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*?").replace(/\$$/, "§").replace(/\$/g, "\\$").replace("§", "$"));
    if (re.test(path) && (r.path.length > best.len || (r.path.length === best.len && r.allow))) best = { allow: r.allow, len: r.path.length };
  }
  return best.allow;
}
export function normalizeWebsite(input: string | null | undefined): { url: string; domain: string } | null {
  if (!input?.trim()) return null;
  const u = checkUrl(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  return { url: u.origin + (u.pathname === "/" ? "" : u.pathname), domain: u.hostname.toLowerCase().replace(/^www\./, "") };
}
