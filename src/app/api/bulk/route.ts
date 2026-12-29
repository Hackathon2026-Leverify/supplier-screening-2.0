import { api } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { bulkNews } from "@/lib/bulk";
export const GET = () => api(async () => Response.json(await bulkNews((await requireUser("bulkScreen")).id)));
