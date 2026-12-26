import { z } from "zod";
import { api, sameOrigin } from "@/lib/api";
import { AppError, rateLimit, requireUser } from "@/lib/auth";
import { answer, recentMessages } from "@/lib/assistant";
import { J, query } from "@/lib/db";
export const maxDuration = 60;
export const GET = () => api(async () => Response.json({ messages: await recentMessages((await requireUser("assistant")).id) }));
export const POST = (req: Request) => api(async () => {
  sameOrigin(req); const u = await requireUser("assistant"); await rateLimit(`chat:${u.id}`, 60, 3600);
  const b = z.object({ question: z.string().trim().min(1).max(2000) }).safeParse(await req.json().catch(() => null));
  if (!b.success) throw new AppError("Type a question of up to 2,000 characters.");
  const a = await answer(u, b.data.question);
  await query("insert into assistant_messages(user_id,role,content,created_at) values($1,'user',$2,clock_timestamp())", [u.id, b.data.question]);
  await query("insert into assistant_messages(user_id,role,content,records,created_at) values($1,'assistant',$2,$3::jsonb,clock_timestamp())", [u.id, a.content, J(a.records)]);
  return Response.json(a);
});
