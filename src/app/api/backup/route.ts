import { api, sameOrigin } from "@/lib/api";
import { audit } from "@/lib/audit";
import { AppError, requireUser } from "@/lib/auth";
import { createBackup, parseBackup, restoreBackup } from "@/lib/backup";
import { query } from "@/lib/db";
export const maxDuration = 300;
export const GET = () => api(async () => {
  const u = await requireUser("backup"), b = await createBackup();
  await audit({ query }, u, "backup.downloaded", "system", null, null);
  return new Response(JSON.stringify(b), { headers: { "content-type": "application/json", "cache-control": "no-store", "content-disposition": `attachment; filename="supplier-hub-backup-${b.created_at.slice(0, 19).replace(/:/g, "-")}.json"` } });
});
/** ?check=1 validates only. A restore also needs the typed confirmation. */
export const POST = (req: Request) => api(async () => {
  sameOrigin(req); const u = await requireUser("backup"), p = new URL(req.url).searchParams;
  if (Number(req.headers.get("content-length")) > 300_000_000) throw new AppError("The backup is larger than 300 MB.", 413);
  try {
    const b = parseBackup(await req.text());
    const counts = Object.fromEntries(Object.entries(b.data.tables).map(([k, v]) => [k, v.length]));
    if (p.get("check")) return Response.json({ created_at: b.created_at, counts });
    if (req.headers.get("x-confirm") !== "RESTORE") throw new AppError("Type RESTORE to confirm.");
    return Response.json({ restored: await restoreBackup(b, u) });
  } catch (e) { throw e instanceof AppError ? e : new AppError(`${(e as Error).message}`); }
});
