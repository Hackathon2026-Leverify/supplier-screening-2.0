import { AddUser, RequestRow, UserRow } from "@/components/admin";
import { AuditTable } from "@/components/audit";
import { Card, Hero, Pager } from "@/components/ui";
import { requirePage } from "@/lib/auth";
import { one, query } from "@/lib/db";
import { can } from "@/lib/permissions";
export const metadata = { title: "Team & Permissions" };
const WHAT = [["Admin", "Everything, including users, settings, deleting suppliers and backups."], ["Manager", "Approve or reject, assign work, change scores and check results, edit suppliers, see the audit log."], ["Researcher", "Screen suppliers, manage the wishlist, run validations, add notes."], ["Viewer", "Read records and dashboards, use the assistant, export reports."], ["User", "For people outside your team. They screen and validate their own suppliers and keep their own wishlist. They never see your records, and you do not see theirs here."]];
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requirePage("viewTeam"), admin = can(u.role, "manageUsers"), page = Math.min(100000, Math.max(1, Math.floor(Number((await searchParams).page)) || 1));
  const [users, log, c, requests] = await Promise.all([query("select id,name,email,phone,role,active,last_login_at from users where approval='APPROVED' order by active desc,name"), query("select * from audit_logs where workspace is null order by created_at desc limit 30 offset $1", [(page - 1) * 30]), one("select count(*)::int n from audit_logs where workspace is null"), admin ? query("select id,name,email,phone,created_at from users where approval='PENDING' order by created_at limit 100") : []]);
  const people = (list: any[]) => <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th>{admin && <th><span className="sr-only">Actions</span></th>}</tr></thead><tbody>{list.map((x) => <UserRow key={x.id} u={x} me={x.id === u.id} admin={admin} />)}</tbody></table></div>;
  const outside = users.filter((x) => x.role === "user");
  return <><Hero title="Team & Permissions" action={admin && <AddUser />} /><div className="space-y-5">{admin && <Card title={`Sign-up requests (${requests.length})`} pad={false}>{requests.length ? <ul>{requests.map((x) => <RequestRow key={x.id} u={x as any} />)}</ul> : <p className="px-5 py-4 text-sm text-muted">No one is waiting. New sign-ups appear here for you to approve.</p>}</Card>}
    <Card title="Your team" pad={false}>{people(users.filter((x) => x.role !== "user"))}</Card>
    {outside.length > 0 && <Card title="Outside users" pad={false}>{people(outside)}</Card>}
    <Card title="What each role can do"><dl className="grid gap-4 text-sm sm:grid-cols-2">{WHAT.map(([r, t]) => <div key={r}><dt className="font-medium">{r}</dt><dd className="text-muted">{t}</dd></div>)}</dl></Card>
    <Card title="Audit log" pad={false}><AuditTable rows={log} /><Pager page={page} pages={Math.max(1, Math.ceil(c!.n / 30))} total={c!.n} params={{}} path="/team" /></Card></div></>;
}
