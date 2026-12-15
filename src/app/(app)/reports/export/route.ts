import {
  buildDailyReport,
  dailyTrend,
  dayLabel,
  istDay,
  isValidDay,
} from "@/lib/reports/daily";
import {
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { first } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Line = {
  section: string;
  measure: string;
  value: number | string | null;
  money?: boolean;
};

// GET /reports/export?day=YYYY-MM-DD -> the daily report as an Excel
// workbook: Summary (every KPI), one sheet per table in the report, and the
// 14-day trend. Same numbers as the Reports page and the evening email.
export async function GET(req: Request) {
  const user = await exportUser("reports");
  if (user instanceof Response) return user;
  const today = istDay();
  const asked = first(paramsOf(req).day);
  const day = isValidDay(asked) && asked <= today ? asked : today;

  const [r, trend] = await Promise.all([
    buildDailyReport(day),
    dailyTrend(day, 14),
  ]);
  const {
    fleet: f,
    drivers: d,
    movements: m,
    tickets: t,
    expenses: x,
    health: h,
  } = r;

  const lines: Line[] = [
    { section: "Fleet (now)", measure: "Total vehicles", value: f.total },
    { section: "Fleet (now)", measure: "Deployed", value: f.deployed },
    {
      section: "Fleet (now)",
      measure: "Deployed - Renting",
      value: f.deployedRenting,
    },
    {
      section: "Fleet (now)",
      measure: "Deployed - Leasing",
      value: f.deployedLeasing,
    },
    { section: "Fleet (now)", measure: "Utilisation %", value: f.utilisation },
    { section: "Fleet (now)", measure: "Idle", value: f.idle },
    { section: "Fleet (now)", measure: "Idle - Fit", value: f.idleFit },
    { section: "Fleet (now)", measure: "Idle - Unfit", value: f.idleUnfit },
    {
      section: "Fleet (now)",
      measure: "Records needing review",
      value: f.needsReview,
    },
    {
      section: "Fleet (changes on the day)",
      measure: "Became deployed",
      value: f.becameDeployed,
    },
    {
      section: "Fleet (changes on the day)",
      measure: "Became idle",
      value: f.becameIdle,
    },
    {
      section: "Fleet (changes on the day)",
      measure: "Became fit",
      value: f.becameFit,
    },
    {
      section: "Fleet (changes on the day)",
      measure: "Became unfit",
      value: f.becameUnfit,
    },
    {
      section: "Fleet (changes on the day)",
      measure: "Relocated",
      value: f.relocated,
    },
    { section: "Drivers", measure: "Active", value: d.active },
    { section: "Drivers", measure: "Inactive", value: d.inactive },
    { section: "Drivers", measure: "On a vehicle now", value: d.onVehicleNow },
    {
      section: "Drivers",
      measure: "Assigned on the day",
      value: d.assignedToday,
    },
    {
      section: "Drivers",
      measure: "Unassigned on the day",
      value: d.unassignedToday,
    },
    {
      section: "Vehicle movement",
      measure: "Requested on the day",
      value: m.requested,
    },
    {
      section: "Vehicle movement",
      measure: "Approved on the day",
      value: m.approved,
    },
    {
      section: "Vehicle movement",
      measure: "Rejected on the day",
      value: m.rejected,
    },
    {
      section: "Vehicle movement",
      measure: "Dispatched on the day",
      value: m.dispatched,
    },
    {
      section: "Vehicle movement",
      measure: "Arrived on the day",
      value: m.completed,
    },
    {
      section: "Vehicle movement",
      measure: "Waiting for approval (now)",
      value: m.pendingNow,
    },
    {
      section: "Vehicle movement",
      measure: "Approved, not yet moved (now)",
      value: m.approvedNotMoved,
    },
    {
      section: "Vehicle movement",
      measure: "In transit (now)",
      value: m.inTransitNow,
    },
    {
      section: "Vehicle movement",
      measure: "Oldest pending request (days)",
      value: m.oldestPendingDays,
    },
    {
      section: "Service tickets",
      measure: "Raised on the day",
      value: t.raised,
    },
    {
      section: "Service tickets",
      measure: "Resolved on the day",
      value: t.resolved,
    },
    {
      section: "Service tickets",
      measure: "  of which raised the same day",
      value: t.resolvedSameDay,
    },
    {
      section: "Service tickets",
      measure: "  of which raised on earlier days",
      value: t.resolvedEarlier,
    },
    { section: "Service tickets", measure: "Open (now)", value: t.openNow },
    {
      section: "Service tickets",
      measure: "In progress (now)",
      value: t.inProgressNow,
    },
    {
      section: "Service tickets",
      measure: "Open for more than 3 days (now)",
      value: t.olderThan3Days,
    },
    {
      section: "Service tickets",
      measure: "Raised this month",
      value: t.raisedMonth,
    },
    {
      section: "Service tickets",
      measure: "Resolved this month",
      value: t.resolvedMonth,
    },
    {
      section: "Expenses",
      measure: "Submitted on the day",
      value: x.submitted,
    },
    {
      section: "Expenses",
      measure: "Amount submitted on the day",
      value: x.submittedAmount,
      money: true,
    },
    { section: "Expenses", measure: "Approved on the day", value: x.approved },
    {
      section: "Expenses",
      measure: "Amount approved on the day",
      value: x.approvedAmount,
      money: true,
    },
    { section: "Expenses", measure: "Rejected on the day", value: x.rejected },
    {
      section: "Expenses",
      measure: "Pending approval (now)",
      value: x.pendingNow,
    },
    {
      section: "Expenses",
      measure: "Amount pending (now)",
      value: x.pendingAmountNow,
      money: true,
    },
    {
      section: "Expenses",
      measure: "Amount submitted this month",
      value: x.monthAmount,
      money: true,
    },
    { section: `Expenses · ${x.month.label}`, measure: "Expenses this month", value: x.month.count },
    { section: `Expenses · ${x.month.label}`, measure: "Total amount this month", value: x.month.amount, money: true },
    { section: `Expenses · ${x.month.label}`, measure: "Approved amount this month", value: x.month.approved, money: true },
    { section: `Expenses · ${x.month.label}`, measure: "Pending amount this month", value: x.month.pending, money: true },
    { section: `Expenses · ${x.month.label}`, measure: "Rejected amount this month", value: x.month.rejected, money: true },
    {
      section: "Expenses",
      measure: "Pending amounts typed as text",
      value: x.needsReview,
    },
    { section: "Data health", measure: "Failed emails", value: h.failedEmails },
    {
      section: "Data health",
      measure: "Vehicle sheet last synced",
      value: h.vehicleSync,
    },
    {
      section: "Data health",
      measure: "Ticket sheet last synced",
      value: h.ticketSync,
    },
    {
      section: "Data health",
      measure: "Expense sheet last synced",
      value: h.expenseSync,
    },
  ];
  // Sync times are ISO strings; show them in IST like the rest of the app.
  const ist = (iso: string) =>
    new Date(new Date(iso).getTime() + 330 * 60_000)
      .toISOString()
      .slice(0, 16)
      .replace("T", " ");
  const summaryCols: Col<Line>[] = [
    { header: "Section", value: (l) => l.section, width: 28 },
    { header: "Measure", value: (l) => l.measure, width: 36 },
    {
      header: "Value",
      width: 20,
      value: (l) =>
        l.value == null || l.value === ""
          ? "-"
          : typeof l.value === "string"
            ? /^\d{4}-\d{2}-\d{2}T/.test(l.value)
              ? `${ist(l.value)} IST`
              : l.value
            : l.money
              ? `₹${Math.round(l.value).toLocaleString("en-IN")}`
              : l.value,
    },
  ];

  type City = (typeof r.cities)[number];
  type Mv = (typeof m.list)[number];
  type Tk = (typeof t.cities)[number];
  type Rs = (typeof t.resolvedList)[number];
  type Ex = (typeof x.cities)[number];
  type Em = (typeof x.month.cities)[number];
  type Tr = (typeof trend)[number];
  type Tg = NonNullable<typeof r.targets>["cities"][number];

  return xlsxResponse({
    filename: `zenflo-daily-report-for-${day}`,
    title: `Daily report for ${dayLabel(day)}${r.isToday ? " (so far today)" : ""}`,
    user,
    filters: { day },
    sheets: [
      { name: "Summary", cols: summaryCols, rows: lines },
      {
        name: "Fleet by city",
        rows: r.cities,
        cols: [
          { header: "City", value: (c: City) => c.city, width: 20 },
          { header: "Total", value: (c: City) => c.total, type: "number" },
          {
            header: "Deployed",
            value: (c: City) => c.deployed,
            type: "number",
          },
          { header: "Idle", value: (c: City) => c.idle, type: "number" },
          { header: "Unfit", value: (c: City) => c.unfit, type: "number" },
        ],
      },
      {
        // The report keeps the first 25 movements raised on the day.
        name: "Movements raised",
        rows: m.list,
        cols: [
          { header: "Request", value: (v: Mv) => v.no },
          { header: "Type", value: (v: Mv) => v.type, width: 24 },
          { header: "Status", value: (v: Mv) => v.status, width: 18 },
          { header: "Chassis no.", value: (v: Mv) => v.chassis, width: 22 },
          { header: "From", value: (v: Mv) => v.from, width: 24 },
          { header: "To", value: (v: Mv) => v.to, width: 28 },
        ],
      },
      {
        name: "Tickets by city",
        rows: t.cities,
        cols: [
          { header: "City", value: (c: Tk) => c.city, width: 20 },
          {
            header: "Raised on the day",
            value: (c: Tk) => c.raised,
            type: "number",
            width: 18,
          },
          {
            header: "Resolved on the day",
            value: (c: Tk) => c.resolved,
            type: "number",
            width: 20,
          },
          { header: "Open (now)", value: (c: Tk) => c.open, type: "number" },
        ],
      },
      {
        // Service record: every ticket closed on the day, old or new.
        name: "Tickets resolved",
        rows: t.resolvedList,
        cols: [
          { header: "Ticket", value: (r: Rs) => r.ticketNo },
          { header: "Vehicle", value: (r: Rs) => r.vehicle, width: 16 },
          { header: "City", value: (r: Rs) => r.city, width: 16 },
          { header: "Hub", value: (r: Rs) => r.hub, width: 22 },
          { header: "Issue", value: (r: Rs) => r.issue, width: 34 },
          { header: "Raised", value: (r: Rs) => r.submittedAt, type: "datetime" },
          { header: "Resolved", value: (r: Rs) => r.resolvedAt, type: "datetime" },
          { header: "Days open", value: (r: Rs) => r.daysOpen, type: "number" },
          { header: "Technician", value: (r: Rs) => r.technician, width: 20 },
        ],
      },
      {
        name: "Expenses by city",
        rows: x.cities,
        cols: [
          { header: "City", value: (c: Ex) => c.city, width: 20 },
          {
            header: "Submitted on the day",
            value: (c: Ex) => c.count,
            type: "number",
            width: 20,
          },
          {
            header: "Amount",
            value: (c: Ex) => c.amount,
            type: "money",
            width: 16,
          },
        ],
      },
      {
        name: "Expenses this month",
        rows: x.month.cities,
        cols: [
          { header: "City", value: (c: Em) => c.city, width: 20 },
          { header: "Expenses", value: (c: Em) => c.count, type: "number", width: 12 },
          { header: "Total", value: (c: Em) => c.amount, type: "money", width: 16 },
          { header: "Approved", value: (c: Em) => c.approved, type: "money", width: 16 },
          { header: "Pending", value: (c: Em) => c.pending, type: "money", width: 16 },
        ],
      },
      ...(r.targets
        ? [
            {
              name: "Daily targets",
              rows: r.targets.cities,
              cols: [
                { header: "City", value: (c: Tg) => c.city, width: 16 },
                { header: "Area manager", value: (c: Tg) => c.am ?? "", width: 18 },
                { header: "Deployed", value: (c: Tg) => c.deployed, type: "number" as const },
                { header: "Active (fit)", value: (c: Tg) => c.active, type: "number" as const },
                { header: "Unfit", value: (c: Tg) => c.unfit, type: "number" as const },
                { header: `Target ${r.targets.day}`, value: (c: Tg) => c.target, type: "number" as const, width: 18 },
                { header: `Achieved ${r.targets.lastResult?.day ?? ""}`, value: (c: Tg) => r.targets!.lastResult?.cities.find((x) => x.city === c.city)?.achieved ?? null, type: "number" as const, width: 20 },
                { header: `Target ${r.targets.lastResult?.day ?? ""}`, value: (c: Tg) => r.targets!.lastResult?.cities.find((x) => x.city === c.city)?.target ?? null, type: "number" as const, width: 18 },
                { header: "Achievement %", value: (c: Tg) => r.targets!.lastResult?.cities.find((x) => x.city === c.city)?.pct ?? null, type: "number" as const, width: 16 },
                { header: "Rent / day", value: (c: Tg) => c.rate, type: "number" as const },
                { header: `Target revenue ${r.targets.day}`, value: (c: Tg) => c.targetRevenue, type: "number" as const, width: 22 },
                { header: `Actual revenue ${r.targets.lastResult?.day ?? ""}`, value: (c: Tg) => r.targets!.lastResult?.cities.find((x) => x.city === c.city)?.actualRevenue ?? null, type: "number" as const, width: 22 },
                {
                  header: `Revenue gap ${r.targets.lastResult?.day ?? ""}`,
                  value: (c: Tg) => {
                    const x = r.targets!.lastResult?.cities.find((y) => y.city === c.city);
                    return x && x.actualRevenue !== null && x.target ? x.actualRevenue - x.targetRevenue : null;
                  },
                  type: "number" as const,
                  width: 20,
                },
              ],
            },
          ]
        : []),
      {
        name: "14-day trend",
        rows: trend,
        cols: [
          { header: "Day", value: (p: Tr) => p.day, type: "date" },
          {
            header: "Tickets raised",
            value: (p: Tr) => p.ticketsRaised,
            type: "number",
            width: 16,
          },
          {
            header: "Tickets resolved",
            value: (p: Tr) => p.ticketsResolved,
            type: "number",
            width: 16,
          },
          {
            header: "Movements requested",
            value: (p: Tr) => p.movements,
            type: "number",
            width: 20,
          },
          {
            header: "Movements arrived",
            value: (p: Tr) => p.movementsDone,
            type: "number",
            width: 18,
          },
          {
            header: "Expenses submitted",
            value: (p: Tr) => p.expenses,
            type: "number",
            width: 18,
          },
          {
            header: "Expense amount",
            value: (p: Tr) => p.expenseAmount,
            type: "money",
            width: 16,
          },
        ],
      },
    ],
  });
}
