import { afterEach, expect, it, vi } from "vitest";
import { acquire, isServerless } from "@/lib/db";
const client = (o: { usedAt?: number; dead?: boolean } = {}) => ({ usedAt: o.usedAt, query: vi.fn(async () => { if (o.dead) throw new Error("Connection terminated unexpectedly"); return { rows: [] }; }), release: vi.fn() });
const pool = (...items: unknown[]) => ({ connect: vi.fn(async () => { const x = items.shift(); if (x instanceof Error) throw x; return x as any; }) });
afterEach(() => vi.unstubAllEnvs());
it("recognises a running Netlify function without the build-only marker", () => {
  for (const k of ["VERCEL", "NETLIFY", "LAMBDA_TASK_ROOT", "WORKER_MODE", "AWS_LAMBDA_FUNCTION_NAME"]) vi.stubEnv(k, "");
  expect(isServerless()).toBe(false); vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "app"); expect(isServerless()).toBe(true);
});
it("retries one interrupted connect, then gives up", async () => {
  const good = client(), late = () => new Error("Connection terminated due to connection timeout");
  expect(await acquire(pool(late(), good))).toBe(good); await expect(acquire(pool(late(), late(), good))).rejects.toThrow(/timeout/);
});
it("does not retry a refused login", async () => { const p = pool(Object.assign(new Error("password"), { code: "28P01" }), client()); await expect(acquire(p)).rejects.toThrow("password"); expect(p.connect).toHaveBeenCalledTimes(1); });
it("replaces connections that died while idle and does not re-check fresh ones", async () => {
  const dead = client({ usedAt: Date.now() - 60000, dead: true }), idle = client({ usedAt: Date.now() - 60000 }), fresh = client({ usedAt: Date.now() });
  expect(await acquire(pool(dead, idle))).toBe(idle); expect(dead.release).toHaveBeenCalledWith(true); expect(idle.release).not.toHaveBeenCalled();
  expect(await acquire(pool(fresh))).toBe(fresh); expect(fresh.query).not.toHaveBeenCalled();
});
