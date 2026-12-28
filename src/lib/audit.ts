import type { Q } from "./db";
import { J } from "./db";
import { workspaceOf, type Role } from "./permissions";
export async function audit(q: Q, user: { id: string; name: string; role?: Role } | null, action: string, type: string, id: string | null, label: string | null, prev: unknown = null, next: unknown = null) {
  await q.query(
    "insert into audit_logs(user_id,user_name,action,entity_type,entity_id,entity_label,previous_value,new_value,workspace) values($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)",
    [user?.id ?? null, user?.name ?? "System", action, type, id, label, prev == null ? null : J(prev), next == null ? null : J(next), user?.role ? workspaceOf({ id: user.id, role: user.role }) : null]);
}
