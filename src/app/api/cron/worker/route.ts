import { after } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { runAndHandOver } from "@/lib/jobs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET;
  if (!s || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${s}`)) return new Response("Not allowed", { status: 401 });
  after(() => runAndHandOver().catch((e) => console.error("Worker:", e)));
  return Response.json({ ok: true }, { status: 202 });
}
