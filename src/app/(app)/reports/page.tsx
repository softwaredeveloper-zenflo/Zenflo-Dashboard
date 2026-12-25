import { ChevronLeft, ChevronRight, Mail } from "lucide-react";
import Link from "next/link";
import { sendDailyReportNow, sendDailyReportToMe } from "@/actions/reports";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ReportTrend } from "@/components/report-trend";
import { TargetsReport } from "@/components/targets-report";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { requirePage } from "@/lib/auth";
import { DownloadButton } from "@/components/download-button";
import { can } from "@/lib/permissions";
import { buildDailyReport, dailyTrend, dayLabel, istDay, istTime, isValidDay, type DailyReport } from "@/lib/reports/daily";
import { getReportConfig, snapshotParts } from "@/lib/reports/send";
import { HIGHLIGHT, noteParts } from "@/lib/email/template";
import { cn, first, formatDate, formatDateTime, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const shiftDay = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

// Box colours for the snapshot: [top border, figure].
const KPI_TONE = {
  teal: ["border-t-teal-600", "text-teal-700"],
  green: ["border-t-green-600", "text-green-700"],
  red: ["border-t-red-500", "text-red-700"],
  amber: ["border-t-amber-500", "text-amber-700"],
  slate: ["border-t-slate-700", "text-slate-800"],
} as const;

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("reports");
  const today = istDay();
  const asked = first((await searchParams).day);
  const day = isValidDay(asked) && asked <= today ? asked : today;
  const admin = user.role === "admin";

  const [r, trend, config] = await Promise.all([buildDailyReport(day), dailyTrend(day, 14), admin ? getReportConfig() : null]);
  const snap = snapshotParts(r);
  const f = r.fleet;
  const t = r.tickets;
  const lt = r.leasingTickets;
  const m = r.movements;
  const x = r.expenses;
  const d = r.drivers;
  const trendTotals = trend.reduce(
    (a, p) => ({ raised: a.raised + p.ticketsRaised, resolved: a.resolved + p.ticketsResolved, mv: a.mv + p.movements, amount: a.amount + p.expenseAmount }),
    { raised: 0, resolved: 0, mv: 0, amount: 0 },
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        description={`Daily report for ${dayLabel(day)}${r.isToday ? `, as of ${istTime()} IST` : ""}. The Daily Business Snapshot below is what the team gets by email.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/reports?day=${shiftDay(day, -1)}`} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Previous day" title="Previous day">
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <form action="/reports" className="flex items-center gap-2">
            <Input type="date" name="day" defaultValue={day} max={today} aria-label="Report day" className="w-40" />
            <button type="submit" className={buttonVariants({ variant: "outline" })}>
              Show
            </button>
          </form>
          {day < today ? (
            <Link href={`/reports?day=${shiftDay(day, 1)}`} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Next day" title="Next day">
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : null}
          {!r.isToday ? (
            <Link href="/reports" className={buttonVariants({ variant: "outline" })}>
              Today
            </Link>
          ) : null}
        </div>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 text-sm">
            <Mail className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div>
              {config ? (
                <>
                  <p className="font-medium">
                    {config.enabled && config.recipients.length
                      ? `Emailed automatically every day at ${config.time} IST to ${config.recipients.length} ${config.recipients.length === 1 ? "person" : "people"}.`
                      : config.recipients.length
                        ? "The automatic daily email is paused."
                        : "No one is on the daily email list yet."}{" "}
                    <Link href="/settings#daily-report" className="text-primary underline">
                      Change in Settings
                    </Link>
                  </p>
                  <p className="text-muted-foreground">
                    {config.lastSent ? `Last sent ${formatDateTime(config.lastSent.at)} (report for ${config.lastSent.day}).` : "Not sent yet."}
                    {config.recipients.length ? ` Recipients: ${config.recipients.map((p) => `${p.name || p.email} (${p.role})`).join(", ")}.` : ""}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">This report is emailed to the Zenflo team every evening. You can email this day&apos;s report to yourself.</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {can(user, "reports", "export") ? <DownloadButton href="/reports/export" params={{ day }} /> : null}
            <ActionForm action={sendDailyReportToMe}>
              <input type="hidden" name="day" value={day} />
              <SubmitButton variant="outline">Email to me</SubmitButton>
            </ActionForm>
            {admin && config?.recipients.length ? (
              <ActionForm action={sendDailyReportNow} confirm={`Email the report for ${dayLabel(day)} to all ${config.recipients.length} people on the list now?`}>
                <input type="hidden" name="day" value={day} />
                <SubmitButton>Email the team now</SubmitButton>
              </ActionForm>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Daily Business Snapshot: the same boxes and sections as the daily email. */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Daily Business Snapshot</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {snap.kpis.map((k) => (
            <Card key={k.label} className={cn("border-t-4", KPI_TONE[k.tone ?? "teal"][0])}>
              <CardContent className="px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{k.label}</p>
                <div className="flex items-end justify-between gap-3">
                  <p className={cn("text-2xl font-bold tabular-nums", KPI_TONE[k.tone ?? "teal"][1])}>{k.value}</p>
                  {k.aside ? (
                    <div className="text-right">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{k.aside.label}</p>
                      <p className={cn("text-lg font-bold tabular-nums", KPI_TONE[k.tone ?? "teal"][1])}>{k.aside.value}</p>
                    </div>
                  ) : null}
                </div>
                {k.note ? (
                  <p className="text-sm text-muted-foreground">
                    {noteParts(k.note).map((p, i) => (
                      <span key={i}>
                        {i ? " · " : ""}
                        <span className={cn("whitespace-nowrap", p.color && "font-semibold")} style={p.color ? { color: p.color } : undefined}>
                          {p.text}
                        </span>
                      </span>
                    ))}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
        {snap.sections
          .filter((sec) => sec.highlight)
          .map((sec) => (
            <Projected key={sec.title} title={sec.title} figures={sec.rows ?? []} note={sec.note} subs={sec.subs} red={sec.highlight === "red"} />
          ))}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {snap.sections
            .filter((sec) => !sec.highlight)
            .map((sec) => (
              <Section key={sec.title} title={sec.title} lines={sec.rows ?? []} head={sec.table?.head ?? []} rows={sec.table?.rows ?? []} note={sec.note} empty="" />
            ))}
        </div>
      </section>

      <h2 className="pt-2 text-lg font-semibold">More detail</h2>

      {r.targets ? <TargetsReport tg={r.targets} /> : null}

      <MonthExpenses mx={x.month} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Last 14 days</CardTitle>
          <p className="text-sm text-muted-foreground">
            {num(trendTotals.raised)} tickets raised and {num(trendTotals.resolved)} resolved, {num(trendTotals.mv)} movements requested, {rupees(trendTotals.amount)} of expenses
            submitted. Hover a bar for the day&apos;s figure.
          </p>
        </CardHeader>
        <CardContent>
          <ReportTrend data={trend} />
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-primary">Show as a table</summary>
            <div className="mt-2 overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th>Day</Th>
                    <Th className="text-right">Tickets raised</Th>
                    <Th className="text-right">Tickets resolved</Th>
                    <Th className="text-right">Movements</Th>
                    <Th className="text-right">Completed</Th>
                    <Th className="text-right">Expenses</Th>
                    <Th className="text-right">Amount</Th>
                  </tr>
                </thead>
                <tbody>
                  {[...trend].reverse().map((p) => (
                    <tr key={p.day} className={p.day === day ? "bg-muted/60" : undefined}>
                      <Td>
                        <Link href={`/reports?day=${p.day}`} className="font-medium text-primary hover:underline">
                          {dayLabel(p.day, "short")}
                        </Link>
                      </Td>
                      <Td className="text-right tabular-nums">{p.ticketsRaised}</Td>
                      <Td className="text-right tabular-nums">{p.ticketsResolved}</Td>
                      <Td className="text-right tabular-nums">{p.movements}</Td>
                      <Td className="text-right tabular-nums">{p.movementsDone}</Td>
                      <Td className="text-right tabular-nums">{p.expenses}</Td>
                      <Td className="text-right tabular-nums">{p.expenseAmount ? rupees(p.expenseAmount) : "-"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </details>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Section
          title="Fleet by city"
          lines={[
            ["Changes on this day", `${num(f.becameDeployed)} deployed, ${num(f.becameIdle)} went idle, ${num(f.becameUnfit)} became unfit, ${num(f.becameFit)} fixed, ${num(f.relocated)} relocated`],
            ["Vehicle records needing review", num(f.needsReview)],
          ]}
          head={["City", "Total", "Deployed", "Idle", "Unfit"]}
          rows={r.cities.map((c) => [c.city, num(c.total), num(c.deployed), num(c.idle), num(c.unfit)])}
          scroll
        />
        <Section
          title="Service tickets · Rental"
          lines={[
            ["Raised on this day", num(t.raised)],
            ["Resolved on this day", `${num(t.resolved)} (${num(t.resolvedSameDay)} raised the same day, ${num(t.resolvedEarlier)} raised earlier)`],
            ["Open now", `${num(t.openNow)} open, ${num(t.inProgressNow)} in progress (${num(t.olderThan3Days)} older than 3 days)`],
            ["This month to date", `${num(t.raisedMonth)} raised, ${num(t.resolvedMonth)} resolved`],
          ]}
          head={["City", "Raised", "Resolved", "Still open"]}
          rows={t.cities.map((c) => [c.city, num(c.raised), num(c.resolved), num(c.open)])}
          empty="No tickets raised or resolved on this day."
        />
        <Section
          title="Service tickets · Leasing"
          lines={[
            ["Raised on this day", num(lt.raised)],
            ["Resolved on this day", num(lt.resolved)],
            ["Open now", `${num(lt.openNow)} (${num(lt.olderThan3Days)} older than 3 days)`],
            ["This month to date", `${num(lt.raisedMonth)} raised, ${num(lt.resolvedMonth)} resolved`],
          ]}
          head={["City", "Raised", "Resolved", "Still open"]}
          rows={lt.cities.map((c) => [c.city, num(c.raised), num(c.resolved), num(c.open)])}
          empty="No leasing tickets raised or resolved on this day."
        />
        <Section
          title="Vehicle movements"
          lines={[
            ["Decided on this day", `${num(m.approved)} approved, ${num(m.rejected)} rejected`],
            ["Dispatched / completed", `${num(m.dispatched)} / ${num(m.completed)}`],
            [
              "Open now",
              `${num(m.pendingNow)} awaiting approval${m.oldestPendingDays ? ` (oldest ${m.oldestPendingDays} day(s))` : ""}, ${num(m.approvedNotMoved)} approved not yet moved, ${num(m.inTransitNow)} in transit`,
            ],
          ]}
          head={["No.", "Type", "Chassis", "From → To", "Status"]}
          rows={m.list.map((v) => [v.no, v.type, v.chassis, `${v.from} → ${v.to}`, v.status])}
          empty="No movements requested on this day."
        />
        <Section
          title="Expenses"
          lines={[
            ["Decided on this day", `${num(x.approved)} approved (${rupees(x.approvedAmount)}), ${num(x.rejected)} rejected`],
            ["Pending approval now", `${num(x.pendingNow)} worth ${rupees(x.pendingAmountNow)}${x.needsReview ? ` (${num(x.needsReview)} with an unclear amount)` : ""}`],
            ["Drivers assigned / taken off a vehicle", `${num(d.assignedToday)} / ${num(d.unassignedToday)}`],
          ]}
          head={["City", "Expenses", "Amount"]}
          rows={x.cities.map((c) => [c.city, num(c.count), rupees(c.amount)])}
          empty="No expenses submitted on this day."
        />
      </div>

      <ResolvedTickets day={day} isToday={r.isToday} list={t.resolvedList} total={t.resolved} earlier={t.resolvedEarlier} />


      <p className="text-xs text-muted-foreground">
        Fleet and driver totals, and everything marked &quot;now&quot;, are the current position. Day figures use India time. Last syncs: vehicles{" "}
        {r.health.vehicleSync ? formatDateTime(r.health.vehicleSync) : "never"}, tickets {r.health.ticketSync ? formatDateTime(r.health.ticketSync) : "never"}, expenses{" "}
        {r.health.expenseSync ? formatDateTime(r.health.expenseSync) : "never"}. {r.health.failedEmails ? `${r.health.failedEmails} email(s) failed to send.` : ""}
      </p>
    </div>
  );
}

// Service record: every ticket closed on the day, including ones raised days
// earlier, with how long each was open and who fixed it.
function ResolvedTickets({
  day,
  isToday,
  list,
  total,
  earlier,
}: {
  day: string;
  isToday: boolean;
  list: DailyReport["tickets"]["resolvedList"];
  total: number;
  earlier: number;
}) {
  const avg = list.length ? list.reduce((a, r) => a + r.daysOpen, 0) / list.length : 0;
  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 pb-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Tickets resolved {isToday ? "today" : "on this day"}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {total
              ? `${num(total)} resolved: ${num(total - earlier)} raised the same day, ${num(earlier)} raised on earlier days. Open for ${avg.toFixed(1)} day(s) on average before being fixed.`
              : "No tickets were resolved on this day."}
          </p>
        </div>
        <Link href={`/tickets?status=resolved&rfrom=${day}&rto=${day}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Open in Service Tickets
        </Link>
      </CardHeader>
      {list.length ? (
        <div className="max-h-[28rem] overflow-auto">
          <Table>
            <thead className="sticky top-0 z-[1]">
              <tr>
                <Th>Ticket</Th>
                <Th>Vehicle</Th>
                <Th>City / hub</Th>
                <Th>Issue</Th>
                <Th>Raised</Th>
                <Th className="text-right">Days open</Th>
                <Th>Technician</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <Td>
                    <Link href={`/tickets/${r.id}`} className="font-medium text-primary hover:underline">
                      {r.ticketNo}
                    </Link>
                  </Td>
                  <Td className="font-mono text-xs">{r.vehicle}</Td>
                  <Td>{r.hub ? `${r.city} / ${r.hub}` : r.city}</Td>
                  <Td className="max-w-[16rem] truncate" title={r.issue ?? undefined}>
                    {r.issue ?? "-"}
                  </Td>
                  <Td className="whitespace-nowrap">{formatDate(r.submittedAt)}</Td>
                  <Td className="text-right tabular-nums">
                    {r.daysOpen === 0 ? (
                      <span className="text-muted-foreground">same day</span>
                    ) : (
                      <span className={r.daysOpen > 3 ? "font-medium text-amber-700 dark:text-amber-400" : undefined}>{r.daysOpen}</span>
                    )}
                  </Td>
                  <Td>{r.technician ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : null}
      {total > list.length ? <p className="px-6 pb-4 text-xs text-muted-foreground">Showing the first {list.length} of {num(total)}. Open in Service Tickets to see all.</p> : null}
    </Card>
  );
}

// This month's expenses (1st to the report day): total, approved, pending and
// rejected, then a city-wise split with the approved share of each city.
function MonthExpenses({ mx }: { mx: DailyReport["expenses"]["month"] }) {
  const range = `${formatDate(mx.from)} – ${formatDate(mx.to)}`;
  const max = Math.max(1, ...mx.cities.map((c) => c.amount));
  const figs = [
    { label: "Total expenses", value: rupees(mx.amount), note: `${num(mx.count)} raised`, cls: "text-slate-900" },
    { label: "Approved", value: rupees(mx.approved), note: `${num(mx.approvedCount)} · ${mx.approvedPct}% of the total`, cls: "text-emerald-700" },
    { label: "Pending approval", value: rupees(mx.pending), note: `${num(mx.pendingCount)} waiting`, cls: "text-amber-600" },
    { label: "Rejected", value: rupees(mx.rejected), note: `${num(mx.rejectedCount)} rejected`, cls: "text-red-600" },
  ];
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle>Expenses · {mx.label}</CardTitle>
          <Link href={`/expenses?month=${mx.from.slice(0, 7)}`} className="text-sm font-medium text-primary hover:underline">
            Open in Expense Management
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">By month of the expense, {range}.</p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {figs.map((g) => (
            <div key={g.label} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              <p className="text-xs font-medium text-muted-foreground">{g.label}</p>
              <p className={`mt-0.5 text-xl font-semibold tabular-nums ${g.cls}`}>{g.value}</p>
              <p className="text-xs text-muted-foreground">{g.note}</p>
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>Approved {mx.approvedPct}%</span>
            <span>{rupees(mx.approved)} of {rupees(mx.amount)}</span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
            {mx.amount > 0 ? (
              <>
                <div className="bg-emerald-600" style={{ width: `${(mx.approved / mx.amount) * 100}%` }} title="Approved" />
                <div className="bg-amber-400" style={{ width: `${(mx.pending / mx.amount) * 100}%` }} title="Pending" />
                <div className="bg-red-400" style={{ width: `${(mx.rejected / mx.amount) * 100}%` }} title="Rejected" />
              </>
            ) : null}
          </div>
        </div>
      </CardContent>
      {mx.cities.length ? (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>City</Th>
                <Th className="text-right">Expenses</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Approved</Th>
                <Th className="text-right">Pending</Th>
                <Th className="w-1/4">Approved share</Th>
              </tr>
            </thead>
            <tbody>
              {mx.cities.map((c) => (
                <tr key={c.city}>
                  <Td className="font-medium">{c.city}</Td>
                  <Td className="text-right tabular-nums">{num(c.count)}</Td>
                  <Td className="text-right font-semibold tabular-nums">{rupees(c.amount)}</Td>
                  <Td className="text-right tabular-nums text-emerald-700">{c.approved ? rupees(c.approved) : "-"}</Td>
                  <Td className="text-right tabular-nums text-amber-600">{c.pending ? rupees(c.pending) : "-"}</Td>
                  <Td>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100" title={`${rupees(c.approved)} approved of ${rupees(c.amount)}`}>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-300" style={{ width: `${(c.amount / max) * 100}%` }}>
                        <div className="h-2 bg-emerald-600" style={{ width: `${c.amount > 0 ? (c.approved / c.amount) * 100 : 0}%` }} />
                      </div>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : (
        <CardContent>
          <p className="text-sm text-muted-foreground">No expenses this month yet.</p>
        </CardContent>
      )}
    </Card>
  );
}

function Section({
  title,
  lines,
  head,
  rows,
  empty,
  scroll,
  note,
}: {
  title: string;
  lines: [string, string][];
  head: string[];
  rows: string[][];
  empty?: string;
  scroll?: boolean;
  note?: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>{title}</CardTitle>
        <dl className="mt-1 space-y-0.5 text-sm">
          {lines.map(([k, v]) => (
            <div key={k} className="flex flex-wrap gap-x-1.5">
              <dt className="text-muted-foreground">{k}:</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </CardHeader>
      {rows.length ? (
        <div className={scroll ? "max-h-80 overflow-y-auto" : "overflow-x-auto"}>
          <Table>
            <thead className={scroll ? "sticky top-0 z-[1]" : undefined}>
              <tr>
                {head.map((h, i) => (
                  <Th key={h} className={i === 0 ? undefined : "text-right"}>
                    {h}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((v, i) => (
                    <Td key={i} className={i === 0 ? "font-medium" : "text-right tabular-nums"}>
                      {v}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : empty === "" ? null : (
        <CardContent>
          <p className="text-sm text-muted-foreground">{empty ?? "Nothing to show."}</p>
        </CardContent>
      )}
      {note ? <p className="px-6 pb-4 pt-2 text-xs text-muted-foreground">{note}</p> : null}
    </Card>
  );
}

// Projected revenue: one long card in the Zenflo logo colours. Title on the
// left, the figures side by side.
function Projected({ title, figures, note, subs, red }: { title: string; figures: [string, string][]; note?: string; subs?: (string | null)[]; red?: boolean }) {
  const [name, month] = title.split(" · ");
  const c = HIGHLIGHT[red ? "red" : "green"];
  return (
    <div className="rounded-lg border-l-[6px] px-5 py-4 text-white shadow-sm" style={{ backgroundColor: c.bg, borderLeftColor: c.edge }}>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="md:w-52 md:shrink-0">
          <p className="text-xs font-medium uppercase tracking-wide" style={{ color: c.soft }}>{name}</p>
          {month ? <p className={cn("whitespace-nowrap font-semibold", red ? "text-2xl" : "text-lg")} style={{ color: c.accent }}>{month}</p> : null}
        </div>
        <div className="grid flex-1 divide-x divide-white/15" style={{ gridTemplateColumns: `repeat(${Math.max(figures.length, 1)}, minmax(0, 1fr))` }}>
          {figures.map(([label, value], i) => (
            <div key={label} className="px-4 text-center">
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: c.soft }}>{label}</p>
              <p className="text-2xl font-bold tabular-nums" style={{ color: i === figures.length - 1 ? c.accent : "#ffffff" }}>{value}</p>
              {subs?.[i] ? <p className="whitespace-nowrap text-xs" style={{ color: c.soft }}>{subs[i]}</p> : null}
            </div>
          ))}
        </div>
      </div>
      {note ? <p className="mt-2 text-xs" style={{ color: c.soft }}>{note}</p> : null}
    </div>
  );
}
