import { api } from "@/lib/api";
import { AppError, requireUser } from "@/lib/auth";
import { workspaceOf } from "@/lib/permissions";
import { adderList } from "@/lib/queries";
import { tables, toCsv, toPdf, toXlsx } from "@/lib/export";
export const maxDuration = 60;
export const GET = (req: Request, { params }: { params: Promise<{ type: string }> }) => api(async () => {
  const ws = workspaceOf(await requireUser("export"));
  const { type } = await params, f = Object.fromEntries(new URL(req.url).searchParams), format = f.format ?? "csv";
  const none = new AppError("There is no report to export yet.", 404);
  const send = (body: BodyInit, mime: string, name: string) => new Response(body, { headers: { "content-type": mime, "cache-control": "no-store", "content-disposition": `attachment; filename="${name.replace(/[^\w.-]+/g, "-").slice(0, 80)}-${new Date().toISOString().slice(0, 10)}.${format}"` } });
  if (format === "pdf") { if (type !== "supplier" && type !== "validation") throw new AppError("PDF is available for supplier and validation reports."); const r = await toPdf(ws, type, f); if (!r) throw none; return send(new Uint8Array(r.body), "application/pdf", `${r.name}-${type}`); }
  const t = await tables(ws, type, f); if (!t) throw none;
  const by = type === "suppliers" && !ws && f.added ? (await adderList()).find((x) => x.id === f.added)?.name : null, name = by ? `${type}-${by}` : type;
  if (format === "xlsx") return send(new Uint8Array(await toXlsx(t)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name);
  if (format !== "csv") throw new AppError("Unknown format.");
  return send(toCsv(t), "text/csv; charset=utf-8", name);
});
