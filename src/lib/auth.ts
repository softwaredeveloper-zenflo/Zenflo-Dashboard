import { eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { systemSettings, userPermissions, users } from "@/db/schema";
import { AppError } from "./action";
import { SETTING_KEYS, type Action, type Module } from "./constants";
import { can, type PermissionRow } from "./permissions";
import { createClient } from "./supabase/server";

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: "admin" | "user";
  isActive: boolean;
  permissions: PermissionRow[];
  // True only for the single account an Admin has designated in Settings.
  isMovementApprover: boolean;
  // True only for the single expense approver account chosen in Settings.
  isExpenseApprover: boolean;
};

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // All three lookups only need the auth user id, so they run together: every
  // page waits for one database round trip here instead of three.
  const [[row], permissionRows, approvers] = await Promise.all([
    db.select().from(users).where(eq(users.id, user.id)).limit(1),
    db.select().from(userPermissions).where(eq(userPermissions.userId, user.id)),
    db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(inArray(systemSettings.key, [SETTING_KEYS.movementApproverUserId, SETTING_KEYS.expenseApproverUserId])),
  ]);
  const approverFor = (key: string) => approvers.find((a) => a.key === key)?.value === user.id;
  if (!row || !row.isActive) return null;
  const permissions = row.role === "admin" ? [] : permissionRows;

  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    isActive: row.isActive,
    permissions,
    isMovementApprover: approverFor(SETTING_KEYS.movementApproverUserId),
    isExpenseApprover: approverFor(SETTING_KEYS.expenseApproverUserId),
  };
});

// ----- For pages (redirect on failure) -----

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePage(module: Module, action: Action = "view"): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, module, action)) redirect("/no-access");
  return user;
}

export async function requireAdminPage(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/no-access");
  return user;
}

// ----- For Server Actions and API routes (throw on failure) -----
// Every mutation calls one of these first; hiding a button is never the only check.

export async function authorize(module: Module, action: Action): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Your session has expired. Please sign in again.");
  if (!can(user, module, action)) throw new AppError("You do not have permission to do this.");
  return user;
}

export async function authorizeAdmin(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Your session has expired. Please sign in again.");
  if (user.role !== "admin") throw new AppError("Only an Admin can do this.");
  return user;
}

export async function authorizeExpenseApprover(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Your session has expired. Please sign in again.");
  if (!user.isExpenseApprover) throw new AppError("Only the expense approver chosen in Settings can approve or reject expenses.");
  return user;
}

export async function authorizeMovementApprover(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Your session has expired. Please sign in again.");
  if (!user.isMovementApprover) throw new AppError("Only the designated movement approver can approve or reject requests.");
  return user;
}

// Expenses: anyone with Expense Management "view", plus the expense approver
// (who must always reach what they are asked to approve).
export async function requireExpensesPage(): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, "expenses", "view") && !user.isExpenseApprover) redirect("/no-access");
  return user;
}

export async function authorizeExpensesView(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Your session has expired. Please sign in again.");
  if (!can(user, "expenses", "view") && !user.isExpenseApprover) throw new AppError("You do not have permission to do this.");
  return user;
}
