import { safeEqual } from "@/lib/crypto";
import { tick } from "@/lib/jobs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET;
  if (!s || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${s}`)) return new Response("Not allowed", { status: 401 });
  await tick(45000);
  return Response.json({ ok: true });
}
