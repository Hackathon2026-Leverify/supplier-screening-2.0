export type Role = "admin" | "manager" | "researcher" | "viewer" | "user";
/** People who share the company workspace. A "user" is an outside person with a private workspace. */
export const TEAM_ROLES: Role[] = ["admin", "manager", "researcher", "viewer"];
export const ROLES: Role[] = [...TEAM_ROLES, "user"];
/** Access levels an admin can give when approving a sign-up. Admin rights are only given later, on purpose. */
export const SIGNUP_ROLES: Role[] = ["user", "viewer", "researcher", "manager"];
const matrix = {
  view: ["admin", "manager", "researcher", "viewer", "user"],
  export: ["admin", "manager", "researcher", "viewer", "user"],
  assistant: ["admin", "manager", "researcher", "viewer", "user"],
  research: ["admin", "manager", "researcher", "user"],
  bulkScreen: ["admin", "manager"],
  editBrands: ["admin", "manager", "researcher", "user"],
  note: ["admin", "manager", "researcher", "user"],
  assign: ["admin", "manager"],
  editSupplier: ["admin", "manager", "user"],
  decide: ["admin", "manager", "user"],
  override: ["admin", "manager", "user"],
  viewAudit: ["admin", "manager", "user"],
  viewTeam: ["admin", "manager"],
  deleteRecords: ["admin", "user"],
  manageUsers: ["admin"],
  settings: ["admin"],
  backup: ["admin"],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof matrix;
export const can = (role: Role, p: Permission) => (matrix[p] as Role[]).includes(role);
/** Null is the company workspace. Otherwise it is the id of the outside user who owns the records. */
export type Workspace = string | null;
export const workspaceOf = (u: { id: string; role: Role }): Workspace => (u.role === "user" ? u.id : null);
