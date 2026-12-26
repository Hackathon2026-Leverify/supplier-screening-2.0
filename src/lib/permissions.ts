export type Role = "admin" | "manager" | "researcher" | "viewer";
export const ROLES: Role[] = ["admin", "manager", "researcher", "viewer"];
const matrix = {
  view: ["admin", "manager", "researcher", "viewer"],
  export: ["admin", "manager", "researcher", "viewer"],
  assistant: ["admin", "manager", "researcher", "viewer"],
  research: ["admin", "manager", "researcher"],
  editBrands: ["admin", "manager", "researcher"],
  note: ["admin", "manager", "researcher"],
  assign: ["admin", "manager"],
  editSupplier: ["admin", "manager"],
  decide: ["admin", "manager"],
  override: ["admin", "manager"],
  viewAudit: ["admin", "manager"],
  deleteRecords: ["admin"],
  manageUsers: ["admin"],
  settings: ["admin"],
  backup: ["admin"],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof matrix;
export const can = (role: Role, p: Permission) => (matrix[p] as Role[]).includes(role);
