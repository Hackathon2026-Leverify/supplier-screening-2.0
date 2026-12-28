import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { Workspace } from "./permissions";

export type Row = Record<string, any>;
export interface Q { query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>; }
export interface Database extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; kind: "postgres" | "embedded"; }

/** Kept outside the project so cloud-synced folders cannot corrupt live database files. */
export const localDataDir = () => process.env.LOCAL_DATA_DIR || path.join(os.homedir(), ".supplier-intelligence-hub");

/** True where functions are paused between requests. Netlify sets NETLIFY only while building, so the running function is recognised by its Lambda variables. */
export const isServerless = () => !!(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT || process.env.WORKER_MODE === "serverless");

const schema = () => fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
// Parameters that are plain objects or arrays of objects are JSON; arrays of scalars are Postgres arrays.
const json = (v: unknown) => v !== null && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v;
const prep = (p: unknown[] = []) => p.map((v) => (v === undefined ? null : json(v)));

type Client = { query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>; release(destroy?: boolean): void; usedAt?: number };
/** Database errors carry a five-character code. Anything else means the connection itself failed. */
const broken = (e: unknown) => !/^[0-9A-Z]{5}$/.test(String((e as { code?: string })?.code ?? "")) || /^(08|57P)/.test((e as { code: string }).code);
/** Hosts can pause a function for minutes, which kills idle connections. Check an idle one before trusting it, and retry one failed connect. */
export async function acquire(pool: { connect(): Promise<Client> }, idleMs = 10000): Promise<Client> {
  let failed = 0;
  for (;;) {
    let c: Client;
    try { c = await pool.connect(); } catch (e) { if (failed++ || !broken(e)) throw e; continue; }
    if (!c.usedAt || Date.now() - c.usedAt < idleMs) return c;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([c.query("select 1"), new Promise((_, no) => { timer = setTimeout(() => no(new Error("The idle connection did not answer")), 3000); })]);
      return c;
    } catch { c.release(true); } finally { clearTimeout(timer); }
  }
}
const giveBack = (c: Client, e?: unknown) => { c.usedAt = Date.now(); c.release(e !== undefined && broken(e)); };

async function connect(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  if (url && url !== "memory://") {
    const { default: pg } = await import("pg");
    // Keep the same JS types from both engines.
    pg.types.setTypeParser(1700, Number);
    pg.types.setTypeParser(20, Number);
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    const ca = process.env.DATABASE_CA_CERT;
    const pool = new pg.Pool({
      connectionString: url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, ""),
      max: Number(process.env.DATABASE_POOL_SIZE || 5),
      ssl: local ? undefined : ca ? { ca: ca.replace(/\\n/g, "\n") } : { rejectUnauthorized: process.env.DATABASE_SSL_VERIFY === "true" },
      connectionTimeoutMillis: 15000,
    });
    pool.on("error", (e) => console.error("Database pool error:", e.message));
    const clients = pool as unknown as { connect(): Promise<Client> };
    const c = await acquire(clients);
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(727274)");
      await c.query(schema());
      await c.query("commit");
      giveBack(c);
    } catch (e) { await c.query("rollback").catch(() => {}); giveBack(c, e); throw e; }
    return {
      kind: "postgres",
      query: async (sql, params) => {
        const client = await acquire(clients);
        try { const { rows } = await client.query(sql, prep(params)); giveBack(client); return rows as any; } catch (e) { giveBack(client, e); throw e; }
      },
      tx: async (fn) => {
        const client = await acquire(clients);
        try {
          await client.query("begin");
          const out = await fn({ query: async (sql, params) => (await client.query(sql, prep(params))).rows as any });
          await client.query("commit");
          giveBack(client);
          return out;
        } catch (e) { await client.query("rollback").catch(() => {}); giveBack(client, e); throw e; }
      },
    };
  }
  if (!url && isServerless()) throw new Error("DATABASE_URL is not set. A hosted deployment needs a managed PostgreSQL database.");
  const { PGlite } = await import("@electric-sql/pglite");
  let dir: string | undefined;
  if (!url) { dir = path.join(localDataDir(), "db"); fs.mkdirSync(dir, { recursive: true }); }
  const lite = new PGlite({ dataDir: dir, parsers: { 1700: Number, 20: Number } });
  await lite.waitReady;
  await lite.exec(schema());
  return {
    kind: "embedded",
    query: async (sql, params) => (await lite.query(sql, prep(params))).rows as any,
    tx: (fn) => lite.transaction(async (t) => fn({ query: async (sql, params) => (await t.query(sql, prep(params))).rows as any })) as any,
  };
}

const g = globalThis as unknown as { __sihDb?: Promise<Database> };
export function getDb(): Promise<Database> {
  if (!g.__sihDb) g.__sihDb = connect().catch((e) => { g.__sihDb = undefined; throw e; });
  return g.__sihDb;
}
export const query = async <T = Row>(sql: string, params?: unknown[]) => (await getDb()).query<T>(sql, params);
export const one = async <T = Row>(sql: string, params?: unknown[]) => (await query<T>(sql, params))[0] as T | undefined;
export const tx = async <T>(fn: (q: Q) => Promise<T>) => (await getDb()).tx(fn);
/** Stops a query that forgot to say whose records it wants, instead of falling back to the company's. */
export function wsParam(ws: Workspace): Workspace {
  if (ws !== null && (typeof ws !== "string" || !/^[0-9a-f-]{36}$/i.test(ws))) throw new Error("A workspace is required.");
  return ws;
}
/** Put before a SELECT, with the workspace as $1. Every table name then holds that workspace's rows only. */
export const SCOPED = `with suppliers as (select * from suppliers where workspace is not distinct from $1::uuid), wanted_brands as (select * from wanted_brands where workspace is not distinct from $1::uuid),
  supplier_brands as (select x.* from supplier_brands x join suppliers s on s.id=x.supplier_id), supplier_screenings as (select x.* from supplier_screenings x join suppliers s on s.id=x.supplier_id),
  supplier_validations as (select x.* from supplier_validations x join suppliers s on s.id=x.supplier_id), research_jobs as (select x.* from research_jobs x join suppliers s on s.id=x.supplier_id),
  brand_matches as (select x.* from brand_matches x join wanted_brands w on w.id=x.wanted_brand_id join supplier_brands b on b.id=x.supplier_brand_id) `;
/** Serialise a value for a jsonb column (needed for arrays, which drivers treat as Postgres arrays). */
export const J = (v: unknown) => JSON.stringify(v ?? null);
