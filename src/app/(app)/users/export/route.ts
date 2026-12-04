import { asc, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { userPermissions, users } from "@/db/schema";
import { getSetting } from "@/lib/audit";
import { MODULES, MODULE_LABEL, SETTING_KEYS } from "@/lib/constants";
import {
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { first } from "@/lib/utils";

export const dynamic = "force-dynamic";

// GET /users/export[?removed=1] -> Excel file of accounts and their module
// permissions. Admins only. Never includes passwords (they live in Supabase
// Auth, not in this table).
export async function GET(req: Request) {
  const user = await exportUser("admin");
  if (user instanceof Response) return user;
  const showRemoved = first(paramsOf(req).removed) === "1";

  const [rows, perms, movementApprover, expenseApprover] = await Promise.all([
    db
      .select()
      .from(users)
      .where(showRemoved ? isNotNull(users.removedAt) : isNull(users.removedAt))
      .orderBy(asc(users.fullName)),
    db.select().from(userPermissions),
    getSetting(db, SETTING_KEYS.movementApproverUserId),
    getSetting(db, SETTING_KEYS.expenseApproverUserId),
  ]);
  const permsOf = new Map<string, Map<string, (typeof perms)[number]>>();
  for (const p of perms) {
    const m = permsOf.get(p.userId) ?? new Map();
    m.set(p.module, p);
    permsOf.set(p.userId, m);
  }

  type R = (typeof rows)[number];
  const yes = (b: boolean) => (b ? "Yes" : "");
  const access = (
    r: R,
    module: string,
    key: "canView" | "canCreate" | "canEdit" | "canExport",
  ) => {
    if (r.role === "admin") return "Yes";
    const p = permsOf.get(r.id)?.get(module);
    // Create / Edit / Export only count together with View (see can()).
    return yes(!!p && p.canView && p[key]);
  };
  const ACTIONS = [
    ["View", "canView"],
    ["Create", "canCreate"],
    ["Edit", "canEdit"],
    ["Export", "canExport"],
  ] as const;
  const cols: Col<R>[] = [
    { header: "Name", value: (r) => r.fullName, width: 24 },
    {
      header: "Email",
      value: (r) => r.email.replace(/#removed-.*$/, ""),
      width: 30,
    },
    {
      header: "Account type",
      value: (r) => (r.role === "admin" ? "Admin" : "Normal User"),
      width: 14,
    },
    {
      header: "Status",
      value: (r) =>
        r.removedAt ? "Removed" : r.isActive ? "Active" : "Inactive",
    },
    {
      header: "Movement approver",
      value: (r) => yes(r.id === movementApprover),
      width: 18,
    },
    {
      header: "Expense approver",
      value: (r) => yes(r.id === expenseApprover),
      width: 18,
    },
    { header: "Created", value: (r) => r.createdAt, type: "date" },
    { header: "Removed", value: (r) => r.removedAt, type: "date" },
    ...MODULES.flatMap((m) =>
      ACTIONS.map(([label, key]): Col<R> => ({
        header: `${MODULE_LABEL[m]}: ${label}`,
        value: (r) => access(r, m, key),
        width: 14,
      })),
    ),
  ];

  return xlsxResponse({
    filename: showRemoved ? "zenflo-removed-users" : "zenflo-users",
    title: showRemoved ? "User Management (removed users)" : "User Management",
    user,
    filters: { removed: showRemoved ? "Removed users only" : "" },
    sheets: [{ name: showRemoved ? "Removed users" : "Users", cols, rows }],
  });
}
