import { AppError } from "./auth";
export function sameOrigin(req: Request) {
  const o = req.headers.get("origin"), h = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!o || new URL(o).host !== h) throw new AppError("Request blocked: wrong origin.", 403);
}
export async function api(fn: () => Promise<Response>) {
  try { return await fn(); } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e); return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
  }
}
