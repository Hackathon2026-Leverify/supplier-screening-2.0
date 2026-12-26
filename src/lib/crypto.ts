import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { localDataDir } from "./db";

let cached: Buffer | undefined;
function key(): Buffer {
  if (cached) return cached;
  let secret = process.env.APP_SECRET;
  if (!secret) {
    if (process.env.DATABASE_URL && process.env.NODE_ENV === "production") throw new Error("APP_SECRET is not set. Add a random value of 32 or more characters.");
    const file = path.join(localDataDir(), "secret");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
    secret = fs.readFileSync(file, "utf8");
  }
  if (secret.length < 32) throw new Error("APP_SECRET must be at least 32 characters.");
  return (cached = crypto.createHash("sha256").update(secret).digest());
}
export function encrypt(text: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function decrypt(data: string) {
  const b = Buffer.from(data, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
const N = 32768;
const scrypt = (pw: string, salt: Buffer, n: number) => new Promise<Buffer>((res, rej) =>
  crypto.scrypt(pw.normalize("NFKC"), salt, 64, { N: n, r: 8, p: 1, maxmem: 128 * n * 8 * 2 }, (e, k) => (e ? rej(e) : res(k))));
export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${N}$${salt.toString("base64")}$${(await scrypt(pw, salt, N)).toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [alg, n, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = await scrypt(pw, Buffer.from(salt, "base64"), Number(n));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
