import { J, one, query } from "./db";
import { decrypt, encrypt } from "./crypto";

export const SECRETS = {
  AI_API_KEY: "Groq key 1",
  AI_API_KEY_2: "Groq key 2",
  AI_API_KEY_3: "Groq key 3",
  AI_API_KEY_4: "Groq key 4",
  GEMINI_API_KEY: "Gemini key",
  TAVILY_API_KEY: "Tavily search key",
} as const;
export const GROQ_KEYS = ["AI_API_KEY", "AI_API_KEY_2", "AI_API_KEY_3", "AI_API_KEY_4"] as const;
export type SecretName = keyof typeof SECRETS;

export type AppSettings = {
  aiBaseUrl: string; aiModel: string; aiBackupModel: string; geminiModel: string; aiInputPrice: number; aiOutputPrice: number;
  goThreshold: number; conditionalThreshold: number; maxPages: number; cacheDays: number; strategy: string;
};
export const DEFAULTS: AppSettings = {
  aiBaseUrl: "https://api.groq.com/openai/v1", aiModel: "openai/gpt-oss-120b", aiBackupModel: "openai/gpt-oss-20b", geminiModel: "gemini-3.8-flash", aiInputPrice: 0.33, aiOutputPrice: 0.71,
  goThreshold: 70, conditionalThreshold: 40, maxPages: 12, cacheDays: 7, strategy: "",
};
export async function getSettings(): Promise<AppSettings> {
  const r = await one<{ value: Partial<AppSettings> }>("select value from application_settings where key='general'");
  return { ...DEFAULTS, ...(process.env.AI_BASE_URL ? { aiBaseUrl: process.env.AI_BASE_URL } : {}), ...(process.env.AI_MODEL ? { aiModel: process.env.AI_MODEL } : {}), ...(r?.value ?? {}) };
}
export async function saveSettings(v: AppSettings, userId: string) {
  await query(`insert into application_settings(key,value,updated_by) values('general',$1::jsonb,$2)
    on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=now()`, [J(v), userId]);
}
export async function getSecret(name: SecretName): Promise<string | null> {
  const env = process.env[name] || (name === "AI_API_KEY" ? process.env.GROQ_API_KEY : undefined);
  if (env) return env;
  const r = await one<{ value: string }>("select value from application_settings where key=$1 and is_secret", [name]);
  if (!r) return null;
  try { return decrypt(r.value); } catch { return null; }
}
export async function setSecret(name: SecretName, value: string | null, userId: string) {
  if (!value) return void (await query("delete from application_settings where key=$1", [name]));
  await query(`insert into application_settings(key,value,is_secret,updated_by) values($1,$2::jsonb,true,$3)
    on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=now()`, [name, J(encrypt(value)), userId]);
}
export async function secretStatus() {
  const out = {} as Record<SecretName, "environment" | "saved" | "missing">;
  for (const n of Object.keys(SECRETS) as SecretName[]) {
    const env = process.env[n] || (n === "AI_API_KEY" ? process.env.GROQ_API_KEY : undefined);
    out[n] = env ? "environment" : (await getSecret(n)) ? "saved" : "missing";
  }
  return out;
}
