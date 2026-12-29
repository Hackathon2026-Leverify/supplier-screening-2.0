import { Backup, GeneralSettings, Keys } from "@/components/admin";
import { Card, Hero } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { getDb, query } from "@/lib/db";
import { getSettings, SECRETS, secretStatus, type SecretName } from "@/lib/settings";
export const metadata = { title: "Settings" };
const HELP: Record<SecretName, string> = { AI_API_KEY: "Used first. Reads sources and extracts brands. Create one at console.groq.com.", AI_API_KEY_2: "Takes over when key 1 runs out. Groq counts limits per organization, so a second key from the same organization adds nothing.", AI_API_KEY_3: "Takes over when keys 1 and 2 run out. Use a key from another Groq organization.", AI_API_KEY_4: "Takes over when keys 1 to 3 run out. Use a key from another Groq organization.", GEMINI_API_KEY: "Takes over when all Groq keys run out. Create one at aistudio.google.com. On the free plan, Google may use what it receives to improve its products.", TAVILY_API_KEY: "Finds independent evidence. Create one at tavily.com." };
export default async function Page() {
  await requirePage("settings");
  const [s, st, db, use] = await Promise.all([getSettings(), secretStatus(), getDb(), query("select provider,operation,count(*)::int calls,count(*) filter (where not ok)::int failed,sum(input_tokens+output_tokens)::int tokens,sum(cost_usd)::float cost from api_usage where created_at>now()-interval '30 days' group by 1,2 order by 3 desc")]);
  const cost = use.reduce((a, x) => a + (x.cost ?? 0), 0);
  return <><Hero title="Settings" /><div className="grid items-start gap-5 lg:grid-cols-2"><Card title="Research and scoring"><GeneralSettings s={s} /></Card><div className="space-y-5"><Card title="API keys"><Keys items={(Object.keys(SECRETS) as SecretName[]).map((n) => ({ name: n, label: SECRETS[n], status: st[n], help: HELP[n] }))} /></Card><Card title="Backup and restore"><Backup /></Card></div>
    <Card title="API usage, last 30 days" pad={false} className="lg:col-span-2" action={<span className="num text-sm text-muted">Estimated AI cost ${cost.toFixed(cost < 1 ? 4 : 2)}</span>}>{use.length ? <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Provider</th><th>Used for</th><th>Calls</th><th>Failed</th><th>Tokens</th><th>Est. cost</th></tr></thead><tbody>{use.map((x) => <tr key={x.provider + x.operation}><td>{x.provider}</td><td>{x.operation}</td><td className="num">{x.calls}</td><td className="num">{x.failed}</td><td className="num">{x.tokens.toLocaleString("en-US")}</td><td className="num">{x.cost ? `$${x.cost.toFixed(4)}` : "–"}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-muted">No API calls yet.</p>}</Card>
    <p className="text-sm text-muted lg:col-span-2">Database: {db.kind === "embedded" ? "local file on this computer. Set DATABASE_URL to use shared PostgreSQL." : "PostgreSQL"}</p></div></>;
}
