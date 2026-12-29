import { api } from "@/lib/api";
import { AppError, requireUser } from "@/lib/auth";
import { bulkDetail } from "@/lib/bulk";
import { query } from "@/lib/db";
import { kick } from "@/lib/jobs";
export const GET = (_: Request, { params }: { params: Promise<{ id: string }> }) => api(async () => {
  const u = await requireUser("bulkScreen"), b = await bulkDetail((await params).id);
  if (!b) throw new AppError("This bulk upload was not found.", 404);
  if (b.open) kick(); else if (!b.seen_at) await query("update bulk_uploads set seen_at=now() where id=$1 and created_by=$2", [b.id, u.id]);
  return Response.json(b);
});
