import type { Action, Module, Role } from "./constants";

export type PermissionRow = {
  module: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canExport: boolean;
};

export type PermissionSubject = { role: Role; isActive: boolean; permissions: PermissionRow[] };

// Single source of truth for "may this account do X". Admin: everything.
// Normal User: only what an Admin has ticked for them.
export function can(user: PermissionSubject | null | undefined, module: Module, action: Action): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === "admin") return true;
  const row = user.permissions.find((p) => p.module === module);
  if (!row) return false;
  switch (action) {
    case "view":
      return row.canView;
    case "create":
      return row.canView && row.canCreate;
    case "edit":
      return row.canView && row.canEdit;
    case "export":
      return row.canView && row.canExport;
    default:
      return false;
  }
}
