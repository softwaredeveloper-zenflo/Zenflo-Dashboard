import { and, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { EXPENSE_STATUSES, expenses } from "@/db/schema";
import { pick } from "@/lib/constants";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;

// Expense list filters, shared by the Expense Management page and its Excel
// download so both always select exactly the same expenses.
// base: every filter except status (the cards stay comparable across
// statuses). where: base + status.
export function expenseFilters(sp: Params) {
  const f = {
    q: first(sp.q),
    status: first(sp.status),
    city: first(sp.city),
    hub: first(sp.hub),
    category: first(sp.category),
    am: first(sp.am),
    month: first(sp.month),
    check: first(sp.check),
  };

  const conds: SQL[] = [];
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    conds.push(
      or(
        ilike(expenses.submitterEmail, like),
        ilike(expenses.hubName, like),
        ilike(expenses.approvalSubject, like),
        ilike(expenses.notes, like),
        ilike(expenses.amName, like),
        ilike(expenses.category, like),
      )!,
    );
  }
  if (f.city) conds.push(eq(expenses.city, f.city));
  if (f.hub) conds.push(eq(expenses.hubName, f.hub));
  if (f.category) conds.push(eq(expenses.category, f.category));
  if (f.am)
    conds.push(
      sql`initcap(split_part(trim(${expenses.amName}), ' ', 1)) = ${f.am}`,
    );
  if (/^\d{4}-\d{2}$/.test(f.month)) {
    const [y, m] = f.month.split("-").map(Number);
    conds.push(
      gte(expenses.expenseDate, `${f.month}-01`),
      lt(
        expenses.expenseDate,
        m === 12
          ? `${y + 1}-01-01`
          : `${y}-${String(m + 1).padStart(2, "0")}-01`,
      ),
    );
  }
  if (f.check === "1") conds.push(eq(expenses.amountNeedsReview, true));
  const status = pick(f.status, EXPENSE_STATUSES);
  const base = conds.length ? and(...conds) : undefined;
  const where = status ? and(base, eq(expenses.status, status)) : base;
  return { f, base, where, status };
}
