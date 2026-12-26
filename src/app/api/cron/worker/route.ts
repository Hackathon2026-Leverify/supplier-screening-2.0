import { after } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { runAndHandOver, step } from "@/lib/jobs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET;
  if (!s || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${s}`)) return new Response("Not allowed", { status: 401 });
  // The Netlify background driver names itself and waits for each step.
  const driver = new URL(req.url).searchParams.get("driver");
  if (driver) return /^[\w-]{8,64}$/.test(driver) ? Response.json({ next: await step(driver) }) : new Response("Bad request", { status: 400 });
  after(() => runAndHandOver().catch((e) => console.error("Worker:", e)));
  return Response.json({ ok: true }, { status: 202 });
}
