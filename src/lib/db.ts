import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Row = Record<string, any>;
export interface Q { query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>; }
export interface Database extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; kind: "postgres" | "embedded"; }

/** Kept outside the project so cloud-synced folders cannot corrupt live database files. */
export const localDataDir = () => process.env.LOCAL_DATA_DIR || path.join(os.homedir(), ".supplier-intelligence-hub");

const schema = () => fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
// Parameters that are plain objects or arrays of objects are JSON; arrays of scalars are Postgres arrays.
const json = (v: unknown) => v !== null && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : v;
const prep = (p: unknown[] = []) => p.map((v) => (v === undefined ? null : json(v)));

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
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(727274)");
      await c.query(schema());
      await c.query("commit");
    } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
    return {
      kind: "postgres",
      query: async (sql, params) => (await pool.query(sql, prep(params))).rows as any,
      tx: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const out = await fn({ query: async (sql, params) => (await client.query(sql, prep(params))).rows as any });
          await client.query("commit");
          return out;
        } catch (e) { await client.query("rollback").catch(() => {}); throw e; } finally { client.release(); }
      },
    };
  }
  if (!url && (process.env.VERCEL || process.env.NETLIFY)) throw new Error("DATABASE_URL is not set. A hosted deployment needs a managed PostgreSQL database.");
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
/** Serialise a value for a jsonb column (needed for arrays, which drivers treat as Postgres arrays). */
export const J = (v: unknown) => JSON.stringify(v ?? null);
