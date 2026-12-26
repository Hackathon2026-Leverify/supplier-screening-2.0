import { AddUser, UserRow } from "@/components/admin";
import { AuditTable } from "@/components/audit";
import { Card, Hero, Pager } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { one, query } from "@/lib/db";
import { can } from "@/lib/permissions";
export const metadata = { title: "Team & Permissions" };
const WHAT = [["Admin", "Everything, including users, settings, deleting suppliers and backups."], ["Manager", "Approve or reject, assign work, change scores and check results, edit suppliers, see the audit log."], ["Researcher", "Screen suppliers, manage the wishlist, run validations, add notes."], ["Viewer", "Read records and dashboards, use the assistant, export reports."]];
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requirePage("viewAudit"), admin = can(u.role, "manageUsers"), page = Math.min(100000, Math.max(1, Math.floor(Number((await searchParams).page)) || 1));
  const [users, log, c] = await Promise.all([query("select id,name,email,role,active,last_login_at from users order by active desc,name"), query("select * from audit_logs order by created_at desc limit 30 offset $1", [(page - 1) * 30]), one("select count(*)::int n from audit_logs")]);
  return <><Hero title="Team & Permissions" action={admin && <AddUser />} /><div className="space-y-5"><Card title="People" pad={false}><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th>{admin && <th><span className="sr-only">Actions</span></th>}</tr></thead><tbody>{users.map((x) => <UserRow key={x.id} u={x} me={x.id === u.id} admin={admin} />)}</tbody></table></div></Card>
    <Card title="What each role can do"><dl className="grid gap-4 text-sm sm:grid-cols-2">{WHAT.map(([r, t]) => <div key={r}><dt className="font-medium">{r}</dt><dd className="text-muted">{t}</dd></div>)}</dl></Card>
    <Card title="Audit log" pad={false}><AuditTable rows={log} /><Pager page={page} pages={Math.max(1, Math.ceil(c!.n / 30))} total={c!.n} params={{}} path="/team" /></Card></div></>;
}
