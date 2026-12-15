import { and, asc, desc, eq, gte, ilike, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import { syncExpenseSheetNow } from "@/actions/expenses";
import { ExpenseList, type ExpenseRow } from "@/components/expense-list";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { SheetSync } from "@/components/sheet-sync";
import { MonthPicker } from "@/components/month-picker";
import { StatCard } from "@/components/stat-card";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { EXPENSE_STATUSES, expenses } from "@/db/schema";
import { requireExpensesPage } from "@/lib/auth";
import { lastExpenseSheetSync } from "@/lib/expenses/sheet-sync";
import { pick } from "@/lib/constants";
import { first, pageNumber, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { ExpensesShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { DownloadButton } from "@/components/download-button";
import { expenseFilters } from "@/lib/filters/expenses";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;
const STATUS_LABEL = { pending: "Pending approval", approved: "Approved", rejected: "Rejected" } as const;

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export default async function ExpensesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireExpensesPage();
  const sp = await searchParams;
  const { f, base, where } = expenseFilters(sp);
  const page = pageNumber(sp.page);

  const amount = sql<number>`coalesce(sum(${expenses.amount}), 0)`.mapWith(Number);
  const monthKey = sql<string>`to_char(coalesce(${expenses.expenseDate}, (${expenses.submittedAt} at time zone 'Asia/Kolkata')::date), 'YYYY-MM')`;
  const [[stats], [{ total }], rows, byCategory, cities, categories, hubs, ams, months, lastSync, cardSplit, byMonth, byHubMonth] = await Promise.all([
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount,
        pendingCount: sql<number>`count(*) filter (where ${expenses.status} = 'pending')`.mapWith(Number),
        pendingAmount: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'pending'), 0)`.mapWith(Number),
        approvedAmount: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved'), 0)`.mapWith(Number),
        rejectedCount: sql<number>`count(*) filter (where ${expenses.status} = 'rejected')`.mapWith(Number),
        checkCount: sql<number>`count(*) filter (where ${expenses.amountNeedsReview})`.mapWith(Number),
      })
      .from(expenses)
      .where(base),
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(expenses).where(where),
    db
      .select({
        id: expenses.id,
        submittedAt: expenses.submittedAt,
        expenseDate: expenses.expenseDate,
        city: expenses.city,
        hubName: expenses.hubName,
        category: expenses.category,
        subCategory: expenses.subCategory,
        amount: expenses.amount,
        amountText: expenses.amountText,
        amountNeedsReview: expenses.amountNeedsReview,
        amName: expenses.amName,
        submitterEmail: expenses.submitterEmail,
        status: expenses.status,
        invoiceUrl: expenses.invoiceUrl,
      })
      .from(expenses)
      .where(where)
      .orderBy(desc(expenses.submittedAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ category: sql<string>`coalesce(${expenses.category}, 'Not given')`, amount, count: sql<number>`count(*)`.mapWith(Number) })
      .from(expenses)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`)
      .limit(8),
    db.selectDistinct({ v: expenses.city }).from(expenses).where(isNotNull(expenses.city)).orderBy(asc(expenses.city)),
    db.selectDistinct({ v: expenses.category }).from(expenses).where(isNotNull(expenses.category)).orderBy(asc(expenses.category)),
    db
      .selectDistinct({ city: expenses.city, hub: expenses.hubName })
      .from(expenses)
      .where(and(isNotNull(expenses.hubName), f.city ? eq(expenses.city, f.city) : undefined))
      .orderBy(asc(expenses.city), asc(expenses.hubName)),
    // Area manager names are typed freely ("Anay", "Anay dwivedi", "Anay sir"): group by first name.
    db
      .selectDistinct({ v: sql<string>`initcap(split_part(trim(${expenses.amName}), ' ', 1))` })
      .from(expenses)
      .where(isNotNull(expenses.amName))
      .orderBy(sql`1`),
    db
      .selectDistinct({ v: sql<string>`to_char(${expenses.expenseDate}, 'YYYY-MM')` })
      .from(expenses)
      .where(isNotNull(expenses.expenseDate))
      .orderBy(sql`1 desc`),
    lastExpenseSheetSync(),
    // Split for the Total expenses card, with how much was approved: month by
    // month for all time, city by city once a month is picked (follows the
    // filters, not the status).
    db
      .select({
        key: f.month ? sql<string>`coalesce(${expenses.city}, 'Not given')` : monthKey,
        amount,
        approved: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved'), 0)`.mapWith(Number),
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(expenses)
      .where(base)
      .groupBy(sql`1`)
      .orderBy(f.month ? sql`2 desc` : sql`1 desc`),
    // Month-wise summary (month of the expense; submission month when the date is missing).
    db
      .select({
        month: monthKey,
        count: sql<number>`count(*)`.mapWith(Number),
        amount,
        approved: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved'), 0)`.mapWith(Number),
        pending: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'pending'), 0)`.mapWith(Number),
        rejected: sql<number>`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'rejected'), 0)`.mapWith(Number),
      })
      .from(expenses)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`1 desc`),
    // Hub x month amounts for the hub-wise table.
    db
      .select({
        city: sql<string>`coalesce(${expenses.city}, 'Not given')`,
        hub: sql<string>`coalesce(${expenses.hubName}, 'Not given')`,
        month: monthKey,
        amount,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(expenses)
      .where(where)
      .groupBy(sql`1`, sql`2`, sql`3`),
  ]);

  // Hub-wise table: one row per city / hub, one column per month (latest 6 in view).
  const hubMonths = [...new Set(byHubMonth.map((r) => r.month))].sort().reverse().slice(0, 6);
  const hubRows = [
    ...byHubMonth
      .reduce((map, r) => {
        const key = `${r.city}|${r.hub}`;
        const h = map.get(key) ?? { city: r.city, hub: r.hub, total: 0, count: 0, months: {} as Record<string, number> };
        h.total += r.amount;
        h.count += r.count;
        h.months[r.month] = (h.months[r.month] ?? 0) + r.amount;
        return map.set(key, h);
      }, new Map<string, { city: string; hub: string; total: number; count: number; months: Record<string, number> }>())
      .values(),
  ].sort((a, b) => b.total - a.total);
  // One option per hub name: the same name can exist in two cities
  // (e.g. Ghazipur in Delhi and Noida), so list its cities instead of repeating it.
  const hubOptions = [
    ...hubs
      .reduce((map, h) => map.set(h.hub!, [...(map.get(h.hub!) ?? []), h.city ?? "-"]), new Map<string, string[]>())
      .entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hub, inCities]) => ({ value: hub, label: f.city || inCities.length === 1 ? (f.city ? hub : `${inCities[0]} / ${hub}`) : `${hub} (${inCities.join(", ")})` }));
  const monthName = (m: string, short = false) =>
    new Date(`${m}-01T00:00:00+05:30`).toLocaleDateString("en-IN", { month: short ? "short" : "long", year: short ? "2-digit" : "numeric", timeZone: "Asia/Kolkata" });

  const sheetId = process.env.EXPENSES_SHEET_ID?.trim();
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : null;
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/expenses?${s}` : "/expenses";
  };
  const maxCategory = Math.max(1, ...byCategory.map((c) => c.amount));
  const list: ExpenseRow[] = rows.map((r) => ({ ...r, submittedAt: r.submittedAt.toISOString() }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expense Management"
        description="Expenses come from the Zenflo Expense Google Form. The expense approver approves or rejects each one here."
      >
        {can(user, "expenses", "export") || user.isExpenseApprover ? <DownloadButton href="/expenses/export" params={f} /> : null}
      </PageHeader>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Google Form responses</CardTitle>
          <p className="text-sm text-muted-foreground">
            New expenses arrive automatically every 15 minutes and the expense approver is emailed for each one.
            {user.isExpenseApprover ? " You are the expense approver." : ""}
          </p>
        </CardHeader>
        <CardContent>
          <SheetSync last={lastSync} sheetUrl={sheetUrl} action={syncExpenseSheetNow} noun="expense" issueHint="those rows have no valid timestamp in the sheet" />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">{f.month ? monthName(f.month) : "All time"}</h2>
          <p className="text-sm text-muted-foreground">
            {f.month ? "Expenses dated in this month. Pick another month or All time." : "Every expense so far. Pick a month to see only that month."}
          </p>
        </div>
        <MonthPicker basePath="/expenses" params={f} value={f.month} months={months.map((m) => m.v)} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          title={f.month ? `Total expenses · ${monthName(f.month, true)}` : "Total expenses"}
          total={Math.round(stats.amount)}
          display={rupees(stats.amount)}
          note={`${stats.count.toLocaleString("en-IN")} expense(s) raised`}
          accent="border-t-slate-700"
          breakdownHint={f.month ? "Click to see city-wise total and approved amount" : "Click to see each month's total and approved amount"}
          breakdown={cardSplit.map((m) => ({
            label: f.month ? m.key : monthName(m.key),
            value: Math.round(m.amount),
            display: rupees(m.amount),
            note: `${rupees(m.approved)} approved (${m.amount > 0 ? Math.round((m.approved / m.amount) * 100) : 0}%) · ${m.count.toLocaleString("en-IN")} raised`,
            href: f.month ? (m.key === "Not given" ? undefined : qs({ city: m.key, page: "" })) : qs({ month: m.key, page: "" }),
            barClass: "bg-slate-300",
            part: Math.round(m.approved),
            partClass: "bg-emerald-600",
          }))}
        />
        <StatCard
          title={f.month ? `Pending · ${monthName(f.month, true)}` : "Pending approval"}
          total={stats.pendingCount}
          note={`${rupees(stats.pendingAmount)} waiting for a decision`}
          href={qs({ status: "pending" })}
          accent="border-t-amber-500"
        />
        <StatCard title={f.month ? `Approved · ${monthName(f.month, true)}` : "Approved"} note={stats.amount > 0 ? `${Math.round((stats.approvedAmount / stats.amount) * 100)}% of the total` : undefined} total={Math.round(stats.approvedAmount)} display={rupees(stats.approvedAmount)} href={qs({ status: "approved" })} accent="border-t-emerald-600" />
        <StatCard
          title={f.month ? `Rejected · ${monthName(f.month, true)}` : "Rejected"}
          total={stats.rejectedCount}
          note={stats.checkCount ? `${stats.checkCount} amount(s) typed as text need checking` : undefined}
          href={qs({ status: "rejected" })}
          accent="border-t-red-500"
        />
      </div>

      {byCategory.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>By category</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-x-8 gap-y-2.5 md:grid-cols-2">
            {byCategory.map((c) => (
              <a key={c.category} href={qs({ category: c.category === "Not given" ? "" : c.category, page: "" })} className="group block">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate group-hover:text-primary">{c.category}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {rupees(c.amount)} <span className="font-normal text-muted-foreground">({c.count})</span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-1.5 origin-left animate-grow rounded-full bg-teal-500" style={{ width: `${(c.amount / maxCategory) * 100}%` }} />
                </div>
              </a>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {byMonth.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Month-wise</CardTitle>
            <p className="text-sm text-muted-foreground">By month of the expense. Click a month to see its expenses.</p>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Month</Th>
                <Th className="text-right">Expenses</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Approved</Th>
                <Th className="text-right">Pending</Th>
                <Th className="text-right">Rejected</Th>
              </tr>
            </thead>
            <tbody>
              {byMonth.map((m) => (
                <tr key={m.month}>
                  <Td>
                    <a href={qs({ month: m.month, page: "" })} className="font-medium text-primary hover:underline">
                      {monthName(m.month)}
                    </a>
                  </Td>
                  <Td className="text-right tabular-nums">{m.count}</Td>
                  <Td className="text-right font-semibold tabular-nums">{rupees(m.amount)}</Td>
                  <Td className="text-right tabular-nums text-emerald-700">{m.approved ? rupees(m.approved) : "-"}</Td>
                  <Td className="text-right tabular-nums text-amber-700">{m.pending ? rupees(m.pending) : "-"}</Td>
                  <Td className="text-right tabular-nums text-red-700">{m.rejected ? rupees(m.rejected) : "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      {hubRows.length ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>Hub-wise</CardTitle>
            <p className="text-sm text-muted-foreground">
              Amount raised per hub{hubMonths.length > 1 ? `, month by month (latest ${hubMonths.length} months shown; Total covers every month in view)` : ""}. Click a hub to see its
              expenses.
            </p>
          </CardHeader>
          <div className="max-h-[32rem] overflow-y-auto">
            <Table>
              <thead className="sticky top-0 z-[1]">
                <tr>
                  <Th>City</Th>
                  <Th>Hub</Th>
                  {hubMonths.map((m) => (
                    <Th key={m} className="text-right">
                      {monthName(m, true)}
                    </Th>
                  ))}
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Expenses</Th>
                </tr>
              </thead>
              <tbody>
                {hubRows.map((h) => (
                  <tr key={`${h.city}|${h.hub}`}>
                    <Td className="whitespace-nowrap text-muted-foreground">{h.city}</Td>
                    <Td>
                      {h.hub === "Not given" ? (
                        h.hub
                      ) : (
                        <a href={qs({ hub: h.hub, city: h.city === "Not given" ? "" : h.city, page: "" })} className="font-medium text-primary hover:underline">
                          {h.hub}
                        </a>
                      )}
                    </Td>
                    {hubMonths.map((m) => (
                      <Td key={m} className="whitespace-nowrap text-right tabular-nums">
                        {h.months[m] ? rupees(h.months[m]) : <span className="text-slate-300">-</span>}
                      </Td>
                    ))}
                    <Td className="whitespace-nowrap text-right font-semibold tabular-nums">{rupees(h.total)}</Td>
                    <Td className="text-right tabular-nums">{h.count}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      ) : null}

      <Card>
        <FilterBar basePath="/expenses">
          <SearchInput value={f.q} placeholder="Email, hub, subject, notes" />
          <FilterSelect name="status" label="Status" value={f.status} options={EXPENSE_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
          <FilterSelect name="city" label="City" value={f.city} options={cities.map((c) => ({ value: c.v!, label: c.v! }))} />
          <FilterSelect name="hub" label="Hub" value={f.hub} options={hubOptions} />
          <FilterSelect name="category" label="Category" value={f.category} options={categories.map((c) => ({ value: c.v!, label: c.v! }))} />
          <FilterSelect name="am" label="Area manager" value={f.am} options={ams.map((a) => ({ value: a.v, label: a.v }))} />
          <FilterSelect
            name="month"
            label="Month of expense"
            value={f.month}
            options={months.map((m) => ({ value: m.v, label: new Date(`${m.v}-01T00:00:00+05:30`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) }))}
          />
          <FilterSelect name="check" label="Amount" value={f.check} options={[{ value: "1", label: "Needs checking" }]} />
        </FilterBar>
        {list.length === 0 ? (
          <EmptyState
            title={stats.count === 0 && !base ? "No expenses yet" : "No expenses match these filters"}
            hint={stats.count === 0 && !base ? "Press Sync now to bring in the Google Form responses." : "Clear the filters to see all expenses."}
          />
        ) : (
          <ExpenseList rows={list} canDecide={user.isExpenseApprover} />
        )}
        <Pagination basePath="/expenses" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <ExpensesShowcase />
      </Suspense>
    </div>
  );
}
