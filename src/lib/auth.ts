import crypto from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one, query } from "./db";
import { sha256 } from "./crypto";
import { can, type Permission, type Role } from "./permissions";

export type User = { id: string; email: string; name: string; role: Role; must_change_password: boolean };
const COOKIE = "sih_session";
const DAYS = 7;

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  await query("delete from sessions where expires_at < now()");
  await query("insert into sessions(token_hash,user_id,expires_at) values($1,$2,now() + interval '7 days')", [sha256(token), userId]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: DAYS * 86400,
    secure: process.env.NODE_ENV === "production" && process.env.ALLOW_HTTP !== "true",
  });
}
export async function destroySession() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await query("delete from sessions where token_hash=$1", [sha256(t)]);
  jar.delete(COOKIE);
}
export const currentUser = cache(async (): Promise<User | null> => {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  return (await one<User>(
    `select u.id,u.email,u.name,u.role,u.must_change_password from sessions s join users u on u.id=s.user_id
     where s.token_hash=$1 and s.expires_at>now() and u.active and u.approval='APPROVED'`, [sha256(t)])) ?? null;
});
/** For pages. */
export async function requirePage(p: Permission = "view"): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.must_change_password) redirect("/change-password");
  if (!can(u.role, p)) redirect("/?denied=1");
  return u;
}
export class AppError extends Error { constructor(message: string, public status = 400) { super(message); } }
/** For server actions and route handlers. */
export async function requireUser(p: Permission): Promise<User> {
  const u = await currentUser();
  if (!u) throw new AppError("Your session has ended. Sign in again.", 401);
  if (u.must_change_password) throw new AppError("Change your temporary password first.", 403);
  if (!can(u.role, p)) throw new AppError("Your role does not allow this action.", 403);
  return u;
}
export async function rateLimit(key: string, max: number, seconds: number, message = "Too many requests. Wait a few minutes and try again.") {
  const r = await one<{ count: number }>(
    `insert into rate_limits(key,count,reset_at) values($1,1,now()+make_interval(secs=>$2))
     on conflict(key) do update set count=case when rate_limits.reset_at<now() then 1 else rate_limits.count+1 end,
       reset_at=case when rate_limits.reset_at<now() then excluded.reset_at else rate_limits.reset_at end
     returning count`, [key, seconds]);
  if (r!.count > max) throw new AppError(message, 429);
}
