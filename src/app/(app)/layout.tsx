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
  // Sub-pages sit under their parent (Assignment under Vehicles, Approval under
  // Movement, Unfit → Fit under Service Tickets, Daily Targets under Reports). Without access to the parent, a
  // sub-page is listed on its own instead.
  const group = (parent: NavItem | null, kids: (NavItem | null)[]) => {
    const children = kids.filter((k): k is NavItem => k !== null);
    if (parent) nav.push(children.length ? { ...parent, children } : parent);
    else nav.push(...children);
  };
  if (can(user, "dashboard", "view")) nav.push({ key: "dashboard", label: "Main Dashboard", href: "/dashboard" });
  group(can(user, "vehicles", "view") ? { key: "vehicles", label: "Vehicle Management", href: "/vehicles" } : null, [
    can(user, "assignments", "view") ? { key: "assignments", label: "Vehicle Assignment", href: "/assignments" } : null,
  ]);
  if (can(user, "drivers", "view")) nav.push({ key: "drivers", label: "Driver Management", href: "/drivers" });
  group(can(user, "movements", "view") ? { key: "movements", label: "Vehicle Movement", href: "/movements" } : null, [
    showApprovals ? { key: "approvals", label: "Movement Approval", href: "/approvals", badge: pending } : null,
  ]);
  group(can(user, "tickets", "view") ? { key: "tickets", label: "Service Tickets", href: "/tickets" } : null, [
    can(user, "tickets", "view") ? { key: "fitness", label: "Unfit → Fit", href: "/fitness" } : null,
  ]);
  if (can(user, "expenses", "view") || user.isExpenseApprover) nav.push({ key: "expenses", label: "Expense Management", href: "/expenses", badge: pendingExpenses });
  group(can(user, "reports", "view") ? { key: "reports", label: "Reports & Analytics", href: "/reports" } : null, [
    can(user, "targets", "view") ? { key: "targets", label: "Daily Targets", href: "/targets" } : null,
  ]);
  if (admin) nav.push({ key: "users", label: "User Management", href: "/users" });
  if (admin) nav.push({ key: "settings", label: "Settings", href: "/settings" });

  return (
    <AppShell nav={nav} user={{ fullName: user.fullName, email: user.email, roleLabel: admin ? "Admin" : "Normal User" }}>
      {children}
    </AppShell>
  );
}
