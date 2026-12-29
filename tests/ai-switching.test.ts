import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AnswerTooLong, Chain, Down, forGemini, getLinks, getProvider, QuotaUsed, RetryLater, Unavailable, type Fallback } from "@/lib/ai";
import { getDb, query } from "@/lib/db";
import { saveSettings, DEFAULTS } from "@/lib/settings";
const says = (x: string | Error) => ({ complete: vi.fn(async () => { if (x instanceof Error) throw x; return { role: "assistant" as const, content: x }; }) });
const o = { messages: [], operation: "t" }, small: Fallback = { small: true, note: "small" }; let n = 0;
/** One main key, a second main key, and a fallback. */
const run = async (list: (string | Error)[], extra = {}, same = 1) => { const ais = list.map(says), used = vi.fn(), c = new Chain(ais.map((ai, i) => ({ id: `k${n++}`, ai, fallback: i < same ? undefined : small }))); const r = await c.complete({ ...o, onFallback: used, ...extra }).then((x) => x.content, (e) => e); return { r, ais, used, c }; };
describe("order of keys", () => {
  it("falls back only when the main model is out for long", async () => {
    let x = await run(["main", "backup"]); expect(x.r).toBe("main"); expect(x.ais[1].complete).not.toHaveBeenCalled(); expect(x.used).not.toHaveBeenCalled();
    x = await run([new RetryLater(20, "wait"), "backup"]); expect(x.r).toBeInstanceOf(RetryLater); expect(x.ais[1].complete).not.toHaveBeenCalled();
    x = await run([new RetryLater(20, "wait"), "backup"], { interactive: true }); expect(x.r).toBe("backup");
    x = await run([new RetryLater(300, "wait"), "backup"]); expect(x.r).toBe("backup"); expect(x.used).toHaveBeenCalledTimes(1); await x.c.complete(o); expect(x.ais[0].complete).toHaveBeenCalledTimes(1);
    for (const e of [new QuotaUsed(5000), new Unavailable("bad key"), new Down("503")]) expect((await run([e, "backup"])).r).toBe("backup");
    x = await run([new Error("AI provider returned 400"), "backup"]); expect(x.r.message).toContain("400"); expect(x.ais[1].complete).not.toHaveBeenCalled();
  });
  it("moves to the second key at once, without a note", async () => { const x = await run([new RetryLater(20, "wait"), "second", "backup"], {}, 2); expect(x.r).toBe("second"); expect(x.used).not.toHaveBeenCalled(); });
  it("reports the right problem when all are out", async () => {
    expect((await run([new RetryLater(300, "a"), new RetryLater(90, "b")])).r).toMatchObject({ seconds: 90 }); expect((await run([new RetryLater(300, "a"), new QuotaUsed(9000)])).r).toMatchObject({ seconds: 300 });
    expect((await run([new QuotaUsed(9000), new QuotaUsed(9000)])).r).toBeInstanceOf(QuotaUsed); expect((await run([new Unavailable("bad key"), new QuotaUsed(9000)])).r).toBeInstanceOf(QuotaUsed);
    expect((await run([new Unavailable("bad key 1"), new Unavailable("bad key 2")])).r.message).toBe("bad key 1"); expect((await run([new RetryLater(300, "a"), new AnswerTooLong()])).r).toBeInstanceOf(AnswerTooLong);
  });
});
describe("real requests", () => {
  const names = ["AI_API_KEY", "GROQ_API_KEY", "AI_API_KEY_2", "AI_API_KEY_3", "AI_API_KEY_4", "GEMINI_API_KEY"]; let calls: { host: string; key: string; body: any }[], out: Record<string, () => Response>;
  const reply = (m: any) => new Response(JSON.stringify({ choices: [{ message: m }], usage: { prompt_tokens: 1, completion_tokens: 1 } })), full = () => new Response("Rate limit. Please try again in 5h1m2.5s", { status: 429 });
  beforeAll(async () => { await getDb(); }); afterEach(() => { vi.unstubAllGlobals(); for (const k of names) delete process.env[k]; });
  beforeEach(async () => {
    await query("truncate api_usage"); for (const k of names) delete process.env[k]; calls = []; out = {}; const t = `${n++}`; process.env.AI_API_KEY = `one-${t}`; process.env.AI_API_KEY_2 = `two-${t}`; process.env.GEMINI_API_KEY = `gem-${t}`;
    vi.stubGlobal("fetch", async (u: string, i: any) => { const c = { host: new URL(u).hostname, key: i.headers.authorization.slice(7, 10), body: JSON.parse(i.body) }; calls.push(c); return (out[`${c.key} ${c.body.model}`] ?? out[c.key] ?? (() => reply({ content: `${c.key} ${c.body.model}` })))(); });
  });
  const ask = async (extra = {}) => { const used = vi.fn(); const m = await (await getProvider())!.complete({ messages: [{ role: "user", content: "hi" }], operation: "t", onFallback: used, ...extra }); return { m, used }; };
  it("goes Groq 1, Groq 2, Gemini, then the smaller model", async () => {
    expect((await ask()).m.content).toBe("one openai/gpt-oss-120b"); out["one openai/gpt-oss-120b"] = full; expect(await ask().then((x) => [x.m.content, x.used.mock.calls.length])).toEqual(["two openai/gpt-oss-120b", 0]);
    out["two openai/gpt-oss-120b"] = full; let x = await ask(); expect(x.m.content).toBe("gem gemini-3.8-flash"); expect(x.used.mock.calls[0][0]).toMatchObject({ small: false, note: expect.stringContaining("Gemini") });
    const g = calls.at(-1)!; expect(g.host).toBe("generativelanguage.googleapis.com"); expect(g.body).toMatchObject({ reasoning_effort: "low", max_tokens: 5500 }); expect(g.body.max_completion_tokens).toBeUndefined();
    out.gem = () => new Response(JSON.stringify([{ error: { status: "RESOURCE_EXHAUSTED", message: "Please retry in 12.5s", details: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] } }]), { status: 429 });
    x = await ask(); expect(x.m.content).toBe("one openai/gpt-oss-20b"); expect(x.used.mock.calls[0][0].small).toBe(true);
    expect((await query("select 1 from api_usage where provider like 'generative%' and cost_usd is null and ok")).length).toBe(1);
  });
  it("uses keys 3 and 4 before Gemini, also when earlier ones are empty or repeated", async () => {
    process.env.AI_API_KEY_3 = `thr-${n}`; process.env.AI_API_KEY_4 = `fou-${n}`; for (const [k, next] of [["one", "two"], ["two", "thr"], ["thr", "fou"]]) { out[`${k} openai/gpt-oss-120b`] = full; const x = await ask(); expect(x.m.content).toBe(`${next} openai/gpt-oss-120b`); expect(x.used).not.toHaveBeenCalled(); }
    out["fou openai/gpt-oss-120b"] = full; expect((await ask()).m.content).toBe("gem gemini-3.8-flash"); expect((await query("select 1 from api_usage where operation='t (key 4)'")).length).toBe(2);
    out = {}; for (const k of ["AI_API_KEY", "AI_API_KEY_2", "GEMINI_API_KEY"]) delete process.env[k]; process.env.AI_API_KEY_3 = process.env.AI_API_KEY_4 = `new-${n}`; expect((await ask()).m.content).toBe("new openai/gpt-oss-120b"); expect((await getLinks()).map((l) => l.name)).toEqual(["Groq key 3", "Groq key 3, backup model"]);
  });
  it("skips a refused Gemini key and works with Gemini alone", async () => {
    out.one = full; out.two = full; out.gem = () => new Response(JSON.stringify([{ error: { code: 400, message: "Please pass a valid API key" } }]), { status: 400 }); await expect(ask()).rejects.toThrow(/quota|rate limit/i);
    delete process.env.AI_API_KEY; delete process.env.AI_API_KEY_2; await expect(ask()).rejects.toThrow(/rejected the API key/); out = {}; const x = await ask(); expect(x.m.content).toBe("gem gemini-3.8-flash"); expect(x.used).not.toHaveBeenCalled();
    delete process.env.GEMINI_API_KEY; expect(await getProvider()).toBeNull();
  });
  it("does not use the same key twice, and keeps working with settings saved earlier", async () => {
    process.env.AI_API_KEY_2 = process.env.AI_API_KEY; out["one openai/gpt-oss-120b"] = full; expect((await ask()).m.content).toBe("gem gemini-3.8-flash"); expect(calls.length).toBe(2);
    const { geminiModel: _, ...old } = DEFAULTS; await saveSettings(old as any, (await query("insert into users(email,name,password_hash,role) values('s@x.com','S','h','admin') returning id"))[0].id); calls = []; expect((await ask()).m.content).toBe("gem gemini-3.8-flash");
  });
  it("hands lookups to each provider in a form it accepts", async () => {
    const call = (id: string, extra = {}) => ({ id, type: "function" as const, function: { name: "find", arguments: "{}" }, ...extra }), signed = call("g1", { extra_content: { google: { thought_signature: "s" } } });
    const messages: any[] = [{ role: "user", content: "q" }, { role: "assistant", content: null, tool_calls: [call("first_0")] }, { role: "tool", tool_call_id: "first_0", content: "ROWS" }, { role: "assistant", content: null, tool_calls: [signed] }, { role: "tool", tool_call_id: "g1", content: "MORE" }];
    const g = forGemini(messages); expect(g.map((m) => m.role)).toEqual(["user", "user", "assistant", "tool"]); expect(g[1].content).toContain("ROWS"); expect(g[2].tool_calls![0]).toEqual(signed);
    await ask({ messages }); expect(JSON.stringify(calls[0].body)).not.toContain("extra_content"); expect(calls[0].body.messages.length).toBe(5);
  });
});
