import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { expenses, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  EXPORT_MAX_ROWS,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { expenseFilters } from "@/lib/filters/expenses";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
};

// GET /expenses/export?<same filters as the list> -> Excel file.
// Allowed: Export permission on Expenses, or the expense approver (who can
// open the page without a module permission).
export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user)
    return new Response("Your session has expired. Please sign in again.", {
      status: 401,
    });
  if (!can(user, "expenses", "export") && !user.isExpenseApprover)
    return new Response(
      "You do not have permission to download this data. Ask an Admin to give you Export access.",
      { status: 403 },
    );

  const { f, base, where } = expenseFilters(paramsOf(req));
  const amount = sql<number>`coalesce(sum(${expenses.amount}), 0)`.mapWith(
    Number,
  );
  const status = (s: string) =>
    sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = ${s}), 0)`.mapWith(
      Number,
    );

  const [rows, byCity, byCategory] = await Promise.all([
    db
      .select({ e: expenses, decidedByName: users.fullName })
      .from(expenses)
      .leftJoin(users, eq(users.id, expenses.decidedBy))
      .where(where)
      .orderBy(desc(expenses.submittedAt))
      .limit(EXPORT_MAX_ROWS + 1),
    // Same city split as the Total expenses card (filters, not status).
    db
      .select({
        city: sql<string>`coalesce(${expenses.city}, 'Not given')`,
        count: sql<number>`count(*)`.mapWith(Number),
        amount,
        approved: status("approved"),
        pending: status("pending"),
        rejected: status("rejected"),
      })
      .from(expenses)
      .where(base)
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
    db
      .select({
        category: sql<string>`coalesce(${expenses.category}, 'Not given')`,
        count: sql<number>`count(*)`.mapWith(Number),
        amount,
      })
      .from(expenses)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
  ]);
  const truncated = rows.length > EXPORT_MAX_ROWS;

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    {
      header: "Submitted at",
      value: (r) => r.e.submittedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Expense date", value: (r) => r.e.expenseDate, type: "date" },
    { header: "City", value: (r) => r.e.city },
    { header: "Hub", value: (r) => r.e.hubName, width: 22 },
    { header: "Category", value: (r) => r.e.category, width: 18 },
    { header: "Sub-category", value: (r) => r.e.subCategory, width: 16 },
    { header: "Amount", value: (r) => r.e.amount, type: "money" },
    { header: "Amount as typed", value: (r) => r.e.amountText },
    {
      header: "Amount needs checking",
      value: (r) => (r.e.amountNeedsReview ? "Yes" : "No"),
    },
    { header: "Area manager", value: (r) => r.e.amName, width: 18 },
    { header: "Submitted by", value: (r) => r.e.submitterEmail, width: 28 },
    {
      header: "Approval subject",
      value: (r) => r.e.approvalSubject,
      width: 30,
    },
    { header: "Notes", value: (r) => r.e.notes, width: 30 },
    { header: "Status", value: (r) => STATUS_LABEL[r.e.status] ?? r.e.status },
    { header: "Decided by", value: (r) => r.decidedByName, width: 18 },
    {
      header: "Decided at",
      value: (r) => r.e.decidedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Decision note", value: (r) => r.e.decisionNote, width: 30 },
    {
      header: "Decided from",
      value: (r) =>
        r.e.decisionSource === "sheet"
          ? "Google Sheet"
          : r.e.decisionSource === "app"
            ? "App"
            : "",
    },
    { header: "Invoice link", value: (r) => r.e.invoiceUrl, width: 40 },
    {
      header: "Approval image link",
      value: (r) => r.e.approvalImageUrl,
      width: 40,
    },
  ];

  type C = (typeof byCity)[number];
  const cityCols: Col<C>[] = [
    { header: "City", value: (r) => r.city, width: 18 },
    { header: "Expenses", value: (r) => r.count, type: "number" },
    {
      header: "Total amount",
      value: (r) => r.amount,
      type: "money",
      width: 16,
    },
    { header: "Approved", value: (r) => r.approved, type: "money", width: 16 },
    {
      header: "Pending approval",
      value: (r) => r.pending,
      type: "money",
      width: 18,
    },
    { header: "Rejected", value: (r) => r.rejected, type: "money", width: 16 },
  ];
  type K = (typeof byCategory)[number];
  const categoryCols: Col<K>[] = [
    { header: "Category", value: (r) => r.category, width: 24 },
    { header: "Expenses", value: (r) => r.count, type: "number" },
    {
      header: "Total amount",
      value: (r) => r.amount,
      type: "money",
      width: 16,
    },
  ];

  return xlsxResponse({
    filename: "zenflo-expenses",
    title: "Expense Management",
    user,
    filters: f,
    truncated,
    sheets: [
      { name: "Expenses", cols, rows: rows.slice(0, EXPORT_MAX_ROWS) },
      { name: "By city", cols: cityCols, rows: byCity },
      { name: "By category", cols: categoryCols, rows: byCategory },
    ],
  });
}
