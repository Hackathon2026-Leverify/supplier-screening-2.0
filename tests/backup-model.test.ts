import { expect, it, vi } from "vitest";
import { AnswerTooLong, QuotaUsed, RetryLater, Unavailable, WithBackup } from "@/lib/ai";
const says = (x: string | Error) => ({ complete: vi.fn(async () => { if (x instanceof Error) throw x; return { role: "assistant" as const, content: x }; }) });
const o = { messages: [], operation: "t" }; let n = 0;
const run = async (main: string | Error, backup: string | Error, extra = {}) => { const m = says(main), b = says(backup), used = vi.fn(), p = new WithBackup(m, b, "k" + n++); const r = await p.complete({ ...o, onBackup: used, ...extra }).then((x) => x.content, (e) => e); return { r, m, b, used, p }; };
it("uses the backup only when the main model is out for long", async () => {
  let x = await run("main", "backup"); expect(x.r).toBe("main"); expect(x.b.complete).not.toHaveBeenCalled(); expect(x.used).not.toHaveBeenCalled();
  x = await run(new RetryLater(20, "wait"), "backup"); expect(x.r).toBeInstanceOf(RetryLater); expect(x.b.complete).not.toHaveBeenCalled();
  x = await run(new RetryLater(20, "wait"), "backup", { interactive: true }); expect(x.r).toBe("backup");
  x = await run(new RetryLater(300, "wait"), "backup"); expect(x.r).toBe("backup"); expect(x.used).toHaveBeenCalledTimes(1);
  await x.p.complete(o); expect(x.m.complete).toHaveBeenCalledTimes(1);
  x = await run(new QuotaUsed(5000), "backup"); expect(x.r).toBe("backup");
});
it("reports the right problem when both are out", async () => {
  expect((await run(new RetryLater(300, "a"), new RetryLater(40, "b"))).r).toMatchObject({ seconds: 40 }); expect((await run(new RetryLater(300, "a"), new QuotaUsed(9000))).r).toMatchObject({ seconds: 300 });
  expect((await run(new QuotaUsed(9000), new QuotaUsed(9000))).r).toBeInstanceOf(Unavailable); expect((await run(new QuotaUsed(9000), new RetryLater(30, "b"))).r).toMatchObject({ seconds: 30 });
  expect((await run(new RetryLater(300, "a"), new Unavailable("no such model"))).r).toMatchObject({ seconds: 300 });
  expect((await run(new RetryLater(300, "a"), new AnswerTooLong())).r).toBeInstanceOf(AnswerTooLong);
  const x = await run(new Unavailable("bad key"), "backup"); expect(x.r.message).toBe("bad key"); expect(x.b.complete).not.toHaveBeenCalled();
});
