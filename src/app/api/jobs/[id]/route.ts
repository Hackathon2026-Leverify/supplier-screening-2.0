import { api } from "@/lib/api";
import { AppError, requireUser } from "@/lib/auth";
import { workspaceOf } from "@/lib/permissions";
import { one } from "@/lib/db";
import { kick, progress } from "@/lib/jobs";
export const GET = (_: Request, { params }: { params: Promise<{ id: string }> }) => api(async () => {
  const ws = workspaceOf(await requireUser("view"));
  const { id } = await params;
  const j = /^[0-9a-f-]{36}$/i.test(id) ? await one("select j.*,s.name from research_jobs j join suppliers s on s.id=j.supplier_id where j.id=$1 and s.workspace is not distinct from $2::uuid", [id, ws]) : null;
  if (!j) throw new AppError("This job was not found.", 404);
  if (["QUEUED", "RUNNING"].includes(j.status)) kick();
  const wait = new Date(j.run_after).getTime() - Date.now();
  return Response.json({ id: j.id, kind: j.kind, status: j.status, supplier: { id: j.supplier_id, name: j.name }, error: j.error, limitations: j.limitations, waiting: ["QUEUED", "RUNNING"].includes(j.status) && wait > 1500 ? Math.ceil(wait / 1000) : 0, ...progress(j.tasks) });
});
