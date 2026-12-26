import type { Q } from "./db";
import { J } from "./db";
export async function audit(q: Q, user: { id: string; name: string } | null, action: string, type: string, id: string | null, label: string | null, prev: unknown = null, next: unknown = null) {
  await q.query(
    "insert into audit_logs(user_id,user_name,action,entity_type,entity_id,entity_label,previous_value,new_value) values($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)",
    [user?.id ?? null, user?.name ?? "System", action, type, id, label, prev == null ? null : J(prev), next == null ? null : J(next)]);
}
