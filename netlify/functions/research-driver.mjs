import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
const hash = (s) => createHash("sha256").update(s).digest();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Drives research to the end with no page open. Netlify allows 15 minutes; the schedule restarts it if work remains. */
export default async (req, _context, limitMs = 13.5 * 60000) => {
  const auth = `Bearer ${process.env.CRON_SECRET}`, end = Date.now() + limitMs, id = randomUUID();
  if (!process.env.CRON_SECRET || !timingSafeEqual(hash(req.headers.get("authorization") ?? ""), hash(auth))) return new Response("Not allowed", { status: 401 });
  let failed = 0;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${process.env.URL}/api/cron/worker?driver=${id}`, { headers: { authorization: auth }, signal: AbortSignal.timeout(65000) });
      if (!r.ok) throw new Error(`The app answered ${r.status}`);
      const { next } = await r.json();
      failed = 0;
      if (next === null) return;
      await sleep(Math.max(1000, next * 1000 + 200));
    } catch (e) {
      console.error("Research driver:", e instanceof Error ? e.message : e);
      if (++failed >= 5) return;
      await sleep(3000 * failed);
    }
  }
};
export const config = { background: true };
