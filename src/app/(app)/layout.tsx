import { eq, sql } from "drizzle-orm";
import { AppShell, type NavItem } from "@/components/app-shell";
import { db } from "@/db";
import { expenses, vehicleMovements } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const admin = user.role === "admin";
  const showApprovals = user.isMovementApprover || admin;

  // Waiting-for-you counts for the sidebar badges, fetched together.
  const [pending, pendingExpenses] = await Promise.all([
    showApprovals
      ? db
          .select({ n: sql<number>`count(*)`.mapWith(Number) })
          .from(vehicleMovements)
          .where(eq(vehicleMovements.status, "pending_approval"))
          .then(([r]) => r.n)
      : 0,
    user.isExpenseApprover
      ? db
          .select({ n: sql<number>`count(*)`.mapWith(Number) })
          .from(expenses)
          .where(eq(expenses.status, "pending"))
          .then(([r]) => r.n)
      : 0,
  ]);

  // The sidebar only lists what this account may open. Pages and actions
  // check again on the server; this is presentation, not the security boundary.
  const nav: NavItem[] = [];
  if (can(user, "dashboard", "view")) nav.push({ key: "dashboard", label: "Main Dashboard", href: "/dashboard" });
  if (can(user, "vehicles", "view")) nav.push({ key: "vehicles", label: "Vehicle Management", href: "/vehicles" });
  if (can(user, "drivers", "view")) nav.push({ key: "drivers", label: "Driver Management", href: "/drivers" });
  if (can(user, "assignments", "view")) nav.push({ key: "assignments", label: "Vehicle Assignment", href: "/assignments" });
  if (can(user, "movements", "view")) nav.push({ key: "movements", label: "Vehicle Movement", href: "/movements" });
  if (showApprovals) nav.push({ key: "approvals", label: "Movement Approval", href: "/approvals", badge: pending });
  if (can(user, "tickets", "view")) nav.push({ key: "tickets", label: "Service Tickets", href: "/tickets" });
  if (can(user, "expenses", "view") || user.isExpenseApprover) nav.push({ key: "expenses", label: "Expense Management", href: "/expenses", badge: pendingExpenses });
  if (can(user, "targets", "view")) nav.push({ key: "targets", label: "Daily Targets", href: "/targets" });
  if (can(user, "reports", "view")) nav.push({ key: "reports", label: "Reports & Analytics", href: "/reports" });
  if (admin) nav.push({ key: "users", label: "User Management", href: "/users" });
  if (admin) nav.push({ key: "settings", label: "Settings", href: "/settings" });

  return (
    <AppShell nav={nav} user={{ fullName: user.fullName, email: user.email, roleLabel: admin ? "Admin" : "Normal User" }}>
      {children}
    </AppShell>
  );
}
