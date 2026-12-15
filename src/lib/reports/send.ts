// Sends the end-of-day report to the Zenflo team list kept in Settings.
// The automatic send runs from the cron route at the chosen India time; each
// person gets it once per day (the outbox event key is unique per day + email).
import { db } from "@/db";
import { getSettings, setSetting } from "@/lib/audit";
import { DEFAULT_REPORT_TIME, REPORT_ROLES, SETTING_KEYS, type ReportRole } from "@/lib/constants";
import { appUrl, enqueueEmail, flushOutbox } from "@/lib/email/outbox";
import type { EmailPayload, EmailSection } from "@/lib/email/template";
import { formatDate } from "@/lib/utils";
import { buildDailyReport, dayLabel, istDay, istTime, type DailyReport } from "./daily";
import { noTargetNote, RENT_NOTE } from "@/lib/targets/parse";

export type ReportRecipient = { name: string; role: ReportRole; email: string };
export type ReportConfig = { recipients: ReportRecipient[]; time: string; enabled: boolean; lastSent: LastSent | null };
export type LastSent = { day: string; at: string; sent: number; failed: number; recipients: number; trigger: "auto" | "manual" };

export function parseRecipients(raw: string | null): ReportRecipient[] {
  try {
    const list = raw ? (JSON.parse(raw) as Partial<ReportRecipient>[]) : [];
    return list
      .filter((r) => r && typeof r.email === "string" && r.email.includes("@"))
      .map((r) => ({
        name: String(r.name ?? "").trim(),
        role: (REPORT_ROLES as readonly string[]).includes(String(r.role)) ? (r.role as ReportRole) : "Other",
        email: String(r.email).trim().toLowerCase(),
      }));
  } catch {
    return [];
  }
}

export async function getReportConfig(): Promise<ReportConfig> {
  const s = await getSettings(db, [SETTING_KEYS.dailyReportRecipients, SETTING_KEYS.dailyReportTime, SETTING_KEYS.dailyReportEnabled, SETTING_KEYS.dailyReportLastSent]);
  let lastSent: LastSent | null = null;
  try {
    lastSent = s[SETTING_KEYS.dailyReportLastSent] ? JSON.parse(s[SETTING_KEYS.dailyReportLastSent]!) : null;
  } catch {
    lastSent = null;
  }
  const time = s[SETTING_KEYS.dailyReportTime];
  return {
    recipients: parseRecipients(s[SETTING_KEYS.dailyReportRecipients]),
    time: time && /^\d{2}:\d{2}$/.test(time) ? time : DEFAULT_REPORT_TIME,
    enabled: s[SETTING_KEYS.dailyReportEnabled] !== "0",
    lastSent,
  };
}

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const shortDay = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const signedRupees = (v: number) => `${v < 0 ? "−" : "+"}${rupees(Math.abs(v))}`;
const signed = (v: number | null) => (v === null ? "-" : v > 0 ? `+${num(v)}` : num(v));

// The Daily Target sheet section (rental operations), when the sheet is set up.
function targetsSection(tg: NonNullable<DailyReport["targets"]>): EmailSection[] {
  const lr = tg.lastResult;
  const out: EmailSection[] = [
    {
      title: `Daily targets · Rental operations`,
      rows: [
        [`Login target ${shortDay(tg.day)}`, tg.plan.target > 0 ? `${num(tg.plan.target)} of ${num(tg.plan.deployed)} deployed (${num(tg.plan.active)} fit, ${num(tg.plan.unfit)} unfit)` : noTargetNote(tg.day)],
        ...(lr
          ? ([[`Achieved ${shortDay(lr.day)}`, `${num(lr.achieved)} of ${num(lr.target)} (${lr.pct}%), gap ${signed(lr.gap)}`]] as [string, string][])
          : []),
        [`Target revenue ${shortDay(tg.day)}`, tg.plan.target > 0 ? `${rupees(tg.plan.targetRevenue)} (login target × rent: ${RENT_NOTE})` : "Not set"],
        ...(lr
          ? ([[`Actual revenue ${shortDay(lr.day)}`, `${rupees(lr.actualRevenue)} of ${rupees(lr.targetRevenue)} target, gap ${signedRupees(lr.actualRevenue - lr.targetRevenue)}`]] as [string, string][])
          : []),
        ...(tg.plan.onboarding ? ([["Onboarding", `${num(tg.plan.onboarding)} new`]] as [string, string][]) : []),
        ...(tg.month.days
          ? ([
              [
                `Month to date (${tg.month.days} days)`,
                `${num(tg.month.achieved)} of ${num(tg.month.target)} logins (${tg.month.pct ?? 0}%) · revenue ${rupees(tg.month.actualRevenue)} of ${rupees(tg.month.targetRevenue)}` +
                  (tg.month.noTargetDays ? ` · plus ${rupees(tg.month.noTargetRevenue)} (${num(tg.month.noTargetLogins)} logins) on ${tg.month.noTargetDays} day(s) without a target` : ""),
              ],
            ] as [string, string][])
          : []),
      ],
      table: {
        head: ["City", "Area manager", "Deployed", "Active (fit)", "Unfit", `Target ${shortDay(tg.day)}`, ...(lr ? [`Achieved ${shortDay(lr.day)}`, "Gap", "%"] : []), "Target revenue", ...(lr ? [`Actual revenue ${shortDay(lr.day)}`, "Revenue gap"] : [])],
        rows: tg.cities.map((c) => {
          const last = lr?.cities.find((x) => x.city === c.city);
          return [
            c.city,
            c.am ?? "-",
            num(c.deployed),
            num(c.active),
            num(c.unfit),
            c.target > 0 ? num(c.target) : "Not set",
            ...(lr ? [last?.achieved === null || last?.achieved === undefined ? "-" : `${num(last.achieved)} / ${num(last.target)}`, signed(last?.gap ?? null), last?.pct === null || last?.pct === undefined ? "-" : `${last.pct}%`] : []),
            c.target > 0 ? rupees(c.targetRevenue) : "Not set",
            ...(lr
              ? [
                  last?.actualRevenue == null ? "-" : rupees(last.actualRevenue),
                  last?.actualRevenue == null || !last.target ? "-" : signedRupees(last.actualRevenue - last.targetRevenue),
                ]
              : []),
          ];
        }),
      },
      note: tg.exactDay ? "From the Daily Target sheet. A day's achieved logins are known once the next day's sheet is filled." : `The sheet has no block for this day yet; showing ${shortDay(tg.day)}.`,
    },
  ];
  if (tg.hubs.length) {
    out.push({
      title: "Parking hubs",
      table: {
        head: ["Area manager", "Hub", "Allocated", "Active (fit)", "Unfit", `Target ${shortDay(tg.day)}`, "Prev. day logins"],
        rows: tg.hubs.map((x, i) => [tg.hubs[i - 1]?.am === x.am ? "" : (x.am ?? "-"), x.hub, num(x.allocated), num(x.active), num(x.unfit), num(x.target), x.prevDayLogins === null ? "-" : num(x.prevDayLogins)]),
      },
    });
  }
  return out;
}

export function reportEmail(r: DailyReport, recipientName?: string): EmailPayload {
  const f = r.fleet;
  const t = r.tickets;
  const m = r.movements;
  const x = r.expenses;
  const d = r.drivers;
  const label = dayLabel(r.day);
  const resolution = t.raised ? `${Math.round((t.resolved / t.raised) * 100)}% of today's count` : "no new tickets";

  // A few plain sentences up top, so the email reads well without the tables.
  const highlights: string[] = [];
  highlights.push(`${num(f.deployed)} of ${num(f.total)} vehicles are deployed (${f.utilisation}%), ${num(f.idle)} are idle (${num(f.idleUnfit)} unfit).`);
  highlights.push(
    `${num(t.raised)} service ticket(s) raised and ${num(t.resolved)} resolved today${t.resolvedEarlier ? ` (${num(t.resolvedEarlier)} of them raised on earlier days)` : ""}; ${num(t.openNow + t.inProgressNow)} still open.`,
  );
  const tg = r.targets;
  if (tg?.lastResult) {
    const lr = tg.lastResult;
    const behind = lr.cities.find((c) => (c.gap ?? 0) < 0);
    highlights.push(
      `Rental logins on ${shortDay(lr.day)}: ${num(lr.achieved)} of ${num(lr.target)} target (${lr.pct}%)${behind ? `, ${behind.city} furthest behind (${signed(behind.gap)})` : ""}; ${tg.plan.target > 0 ? `target for ${shortDay(tg.day)} is ${num(tg.plan.target)}` : `no target set for ${shortDay(tg.day)}`}.`,
    );
  }
  if (m.requested || m.completed || m.pendingNow) highlights.push(`${num(m.requested)} movement(s) requested, ${num(m.completed)} completed; ${num(m.pendingNow)} waiting for approval.`);
  if (x.submitted || x.pendingNow) highlights.push(`${num(x.submitted)} expense(s) worth ${rupees(x.submittedAmount)} submitted; ${num(x.pendingNow)} (${rupees(x.pendingAmountNow)}) pending approval.`);

  return {
    title: `Daily Report · ${label}`,
    intro: `${recipientName ? `Hello ${recipientName}, here` : "Here"} is today's Zenflo situation as of ${istTime(new Date(r.generatedAt))} IST. ${highlights.join(" ")}`,
    rows: [],
    wide: true,
    kpis: [
      { label: "Vehicles deployed", value: num(f.deployed), note: `${f.utilisation}% of ${num(f.total)} · Renting ${num(f.deployedRenting)} · Leasing ${num(f.deployedLeasing)}`, tone: "teal" },
      { label: "Vehicles idle", value: num(f.idle), note: `Fit ${num(f.idleFit)} · Unfit ${num(f.idleUnfit)}`, tone: "red" },
      { label: "Active drivers", value: num(d.active), note: `${num(d.onVehicleNow)} on a vehicle now`, tone: "slate" },
      { label: "Tickets raised today", value: num(t.raised), note: `${num(t.resolved)} resolved today (${resolution})`, tone: "amber" },
      { label: "Movements today", value: num(m.requested), note: `${num(m.completed)} completed · ${num(m.pendingNow)} awaiting approval`, tone: "teal" },
      { label: "Expenses today", value: rupees(x.submittedAmount), note: `${num(x.submitted)} submitted · this month ${rupees(x.month.amount)}, ${rupees(x.month.approved)} approved`, tone: "green" },
      ...(tg
        ? [
            {
              label: "Rental logins",
              value: tg.lastResult ? `${num(tg.lastResult.achieved)} / ${num(tg.lastResult.target)}` : num(tg.plan.target),
              note: tg.lastResult
                ? `${tg.lastResult.pct}% on ${shortDay(tg.lastResult.day)} · target ${shortDay(tg.day)}: ${tg.plan.target > 0 ? num(tg.plan.target) : "not set"}`
                : `Target ${shortDay(tg.day)}`,
              tone: (tg.lastResult ? (tg.lastResult.pct >= 95 ? "green" : tg.lastResult.pct >= 80 ? "amber" : "red") : "teal") as "green" | "amber" | "red" | "teal",
            },
            tg.lastResult
              ? {
                  label: "Rental revenue",
                  value: rupees(tg.lastResult.actualRevenue),
                  note: `Actual on ${shortDay(tg.lastResult.day)} of ${rupees(tg.lastResult.targetRevenue)} target · target ${shortDay(tg.day)}: ${tg.plan.target > 0 ? rupees(tg.plan.targetRevenue) : "not set"}`,
                  tone: "slate" as const,
                }
              : { label: "Target revenue", value: rupees(tg.plan.targetRevenue), note: `For ${shortDay(tg.day)}`, tone: "slate" as const },
          ]
        : []),
    ],
    sections: [
      ...(tg ? targetsSection(tg) : []),
      {
        title: "Fleet",
        rows: [
          ["Total vehicles", num(f.total)],
          ["Deployed", `${num(f.deployed)} (Renting ${num(f.deployedRenting)}, Leasing ${num(f.deployedLeasing)})`],
          ["Idle", `${num(f.idle)} (Fit ${num(f.idleFit)}, Unfit ${num(f.idleUnfit)})`],
          ["Changes today", `${num(f.becameDeployed)} deployed, ${num(f.becameIdle)} went idle, ${num(f.becameUnfit)} became unfit, ${num(f.becameFit)} fixed, ${num(f.relocated)} relocated`],
        ],
        table: {
          head: ["City", "Total", "Deployed", "Idle", "Unfit"],
          rows: r.cities.slice(0, 12).map((c) => [c.city, num(c.total), num(c.deployed), num(c.idle), num(c.unfit)]),
        },
        note: r.cities.length > 12 ? `Top 12 of ${r.cities.length} cities by fleet size.` : undefined,
      },
      {
        title: "Service tickets",
        rows: [
          ["Raised today", num(t.raised)],
          ["Resolved today", `${num(t.resolved)} (${num(t.resolvedSameDay)} raised today, ${num(t.resolvedEarlier)} raised earlier)`],
          ["Open now", `${num(t.openNow)} open, ${num(t.inProgressNow)} in progress`],
          ["Open for more than 3 days", num(t.olderThan3Days)],
          ["This month", `${num(t.raisedMonth)} raised, ${num(t.resolvedMonth)} resolved`],
        ],
        table: { head: ["City", "Raised today", "Resolved today", "Still open"], rows: t.cities.map((c) => [c.city, num(c.raised), num(c.resolved), num(c.open)]) },
      },
      ...(t.resolvedList.length
        ? [
            {
              title: "Tickets resolved today",
              table: {
                head: ["Ticket", "Vehicle", "City", "Raised", "Days open", "Technician"],
                rows: t.resolvedList.slice(0, 30).map((x) => [x.ticketNo, x.vehicle, x.city, formatDate(x.submittedAt), x.daysOpen ? String(x.daysOpen) : "same day", x.technician ?? "-"]),
              },
              note: t.resolvedList.length > 30 ? `First 30 of ${num(t.resolved)}. The full list is on the Reports page.` : undefined,
            },
          ]
        : []),
      {
        title: "Vehicle movements",
        rows: [
          ["Requested today", num(m.requested)],
          ["Decided today", `${num(m.approved)} approved, ${num(m.rejected)} rejected`],
          ["Dispatched / completed today", `${num(m.dispatched)} / ${num(m.completed)}`],
          ["Open now", `${num(m.pendingNow)} awaiting approval${m.oldestPendingDays ? ` (oldest ${m.oldestPendingDays} day(s))` : ""}, ${num(m.approvedNotMoved)} approved not yet moved, ${num(m.inTransitNow)} in transit`],
        ],
        table: { head: ["No.", "Type", "Chassis", "From → To", "Status"], rows: m.list.map((v) => [v.no, v.type, v.chassis, `${v.from} → ${v.to}`, v.status]) },
      },
      {
        title: "Drivers",
        rows: [
          ["Active / inactive", `${num(d.active)} / ${num(d.inactive)}`],
          ["Assigned to a vehicle today", num(d.assignedToday)],
          ["Taken off a vehicle today", num(d.unassignedToday)],
        ],
      },
      {
        title: "Expenses",
        rows: [
          ["Submitted today", `${num(x.submitted)} worth ${rupees(x.submittedAmount)}`],
          ["Decided today", `${num(x.approved)} approved (${rupees(x.approvedAmount)}), ${num(x.rejected)} rejected`],
          ["Pending approval", `${num(x.pendingNow)} worth ${rupees(x.pendingAmountNow)}${x.needsReview ? ` (${num(x.needsReview)} with an unclear amount)` : ""}`],
        ],
        table: { head: ["City", "Expenses today", "Amount"], rows: x.cities.map((c) => [c.city, num(c.count), rupees(c.amount)]) },
      },
      {
        title: `Expenses · ${x.month.label} so far`,
        rows: [
          ["Total", `${rupees(x.month.amount)} (${num(x.month.count)} raised)`],
          ["Approved", `${rupees(x.month.approved)} (${num(x.month.approvedCount)}, ${x.month.approvedPct}% of the total)`],
          ["Pending approval", `${rupees(x.month.pending)} (${num(x.month.pendingCount)})`],
          ["Rejected", `${rupees(x.month.rejected)} (${num(x.month.rejectedCount)})`],
        ],
        table: {
          head: ["City", "Expenses", "Total", "Approved", "Pending"],
          rows: x.month.cities.map((c) => [c.city, num(c.count), rupees(c.amount), rupees(c.approved), rupees(c.pending)]),
        },
      },
      {
        title: "Data health",
        rows: [
          ["Vehicle records needing review", num(f.needsReview)],
          ["Emails that failed to send", num(r.health.failedEmails)],
          ["Last Google Sheet syncs", [["Vehicles", r.health.vehicleSync], ["Tickets", r.health.ticketSync], ["Expenses", r.health.expenseSync]].map(([k, v]) => `${k} ${v ? istTime(new Date(v)) : "never"}`).join(" · ")],
        ],
      },
    ],
    linkUrl: appUrl(`/reports?day=${r.day}`),
    linkLabel: "Open the full report",
    footer: "Automatic end-of-day report from the Zenflo Platform. Figures are counted live from the platform's records; fleet figures are as of the time above.",
  };
}

export type SendResult = { ok: true; day: string; queued: number; sent: number; failed: number } | { ok: false; error: string };

// trigger "auto": once per person per day. "manual" / "test": always sends a fresh copy.
export async function sendDailyReport(opts: { day?: string; trigger: "auto" | "manual" | "test"; to?: ReportRecipient[] }): Promise<SendResult> {
  const day = opts.day ?? istDay();
  const config = opts.to ? null : await getReportConfig();
  const recipients = opts.to ?? config!.recipients;
  if (!recipients.length) return { ok: false, error: "No one is on the daily report list yet. Add people in Settings > Daily report." };

  const report = await buildDailyReport(day);
  const stamp = opts.trigger === "auto" ? "" : `:${opts.trigger}:${Date.now()}`;
  const subject = `Zenflo Daily Report · ${dayLabel(day, "short")}`;
  for (const person of recipients) {
    await enqueueEmail(db, {
      eventKey: `daily-report:${day}:${person.email}${stamp}`,
      to: person.email,
      subject,
      payload: reportEmail(report, person.name || undefined),
    });
  }
  const { sent, failed } = await flushOutbox(recipients.length + 10);
  if (opts.trigger !== "test") {
    const last: LastSent = { day, at: new Date().toISOString(), sent, failed, recipients: recipients.length, trigger: opts.trigger === "auto" ? "auto" : "manual" };
    await setSetting(db, SETTING_KEYS.dailyReportLastSent, JSON.stringify(last));
  }
  return { ok: true, day, queued: recipients.length, sent, failed };
}

// Called every 15 minutes: sends today's report once the chosen time has passed.
export async function sendDailyReportIfDue(): Promise<SendResult | { ok: true; skipped: string }> {
  const config = await getReportConfig();
  const today = istDay();
  if (!config.enabled) return { ok: true, skipped: "paused in Settings" };
  if (!config.recipients.length) return { ok: true, skipped: "no recipients" };
  if (istTime() < config.time) return { ok: true, skipped: `not yet ${config.time} IST` };
  if (config.lastSent?.day === today && config.lastSent.trigger === "auto") return { ok: true, skipped: "already sent today" };
  return sendDailyReport({ day: today, trigger: "auto", to: config.recipients });
}
