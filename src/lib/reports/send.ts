// Sends the end-of-day report to the Zenflo team list kept in Settings.
// The automatic send runs from the cron route at the chosen India time; each
// person gets it once per day (the outbox event key is unique per day + email).
import { db } from "@/db";
import { getSettings, setSetting } from "@/lib/audit";
import { DEFAULT_REPORT_TIME, REPORT_ROLES, SETTING_KEYS, type ReportRole } from "@/lib/constants";
import { appUrl, enqueueEmail, flushOutbox } from "@/lib/email/outbox";
import type { EmailPayload, EmailSection } from "@/lib/email/template";
import { buildDailyReport, dayLabel, istDay, istTime, type DailyReport } from "./daily";
import { noTargetNote } from "@/lib/targets/parse";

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

// The Daily Target sheet section (rental operations), when the sheet is set up.
// Kept short: the headline figures and one row per city. Hubs, revenue per
// city and fit/unfit splits stay on the Daily Targets page.
function targetsSection(tg: NonNullable<DailyReport["targets"]>): EmailSection {
  const lr = tg.lastResult;
  const rows: [string, string][] = [[`Login target ${shortDay(tg.day)}`, tg.plan.target > 0 ? num(tg.plan.target) : noTargetNote(tg.day)]];
  if (lr) {
    rows.push([`Achieved ${shortDay(lr.day)}`, `${num(lr.achieved)} of ${num(lr.target)} (${lr.pct}%)`]);
    rows.push([`Revenue ${shortDay(lr.day)}`, `${rupees(lr.actualRevenue)} of ${rupees(lr.targetRevenue)}`]);
  }
  if (tg.month.days) rows.push([`Month to date`, `${num(tg.month.achieved)} of ${num(tg.month.target)} logins (${tg.month.pct ?? 0}%)`]);
  return {
    title: "Daily targets",
    rows,
    table: {
      head: ["City", `Target ${shortDay(tg.day)}`, ...(lr ? [`Achieved ${shortDay(lr.day)}`, "%"] : [])],
      rows: tg.cities.map((c) => {
        const last = lr?.cities.find((x) => x.city === c.city);
        return [
          c.city,
          c.target > 0 ? num(c.target) : "Not set",
          ...(lr ? [last?.achieved == null ? "-" : `${num(last.achieved)} / ${num(last.target)}`, last?.pct == null ? "-" : `${last.pct}%`] : []),
        ];
      }),
    },
    note: tg.exactDay ? undefined : `The sheet has no block for this day yet; showing ${shortDay(tg.day)}.`,
  };
}

// Simple and short on purpose: six headline figures, then one small section per
// area. Expenses are not part of this email; they are on the Reports page.
export function reportEmail(r: DailyReport, recipientName?: string): EmailPayload {
  const f = r.fleet;
  const t = r.tickets;
  const lt = r.leasingTickets;
  const m = r.movements;
  const d = r.drivers;
  const tg = r.targets;
  const lr = tg?.lastResult ?? null;

  return {
    title: `Daily Report · ${dayLabel(r.day)}`,
    intro: `${recipientName ? `Hello ${recipientName}, here` : "Here"} is today's Zenflo summary as of ${istTime(new Date(r.generatedAt))} IST.`,
    rows: [],
    wide: true,
    kpis: [
      { label: "Vehicles deployed", value: num(f.deployed), note: `${f.utilisation}% of ${num(f.total)}`, tone: "teal" },
      { label: "Vehicles idle", value: num(f.idle), note: `${num(f.idleUnfit)} unfit`, tone: "red" },
      { label: "Active drivers", value: num(d.active), note: `${num(d.onVehicleNow)} on a vehicle`, tone: "slate" },
      { label: "Tickets today", value: num(t.raised + lt.raised), note: `Rental ${num(t.raised)} · Leasing ${num(lt.raised)}`, tone: "amber" },
      { label: "Movements today", value: num(m.requested), note: `${num(m.completed)} completed · ${num(m.pendingNow)} awaiting approval`, tone: "teal" },
      ...(tg
        ? [
            {
              label: lr ? `Logins ${shortDay(lr.day)}` : `Login target ${shortDay(tg.day)}`,
              value: lr ? `${num(lr.achieved)} / ${num(lr.target)}` : tg.plan.target > 0 ? num(tg.plan.target) : "Not set",
              note: lr ? `${lr.pct}% of target` : undefined,
              tone: (lr ? (lr.pct >= 95 ? "green" : lr.pct >= 80 ? "amber" : "red") : "teal") as "green" | "amber" | "red" | "teal",
            },
          ]
        : []),
    ],
    sections: [
      ...(tg ? [targetsSection(tg)] : []),
      {
        title: "Fleet",
        rows: [
          ["Total vehicles", num(f.total)],
          ["Deployed", `${num(f.deployed)} (Renting ${num(f.deployedRenting)}, Leasing ${num(f.deployedLeasing)})`],
          ["Idle", `${num(f.idle)} (Fit ${num(f.idleFit)}, Unfit ${num(f.idleUnfit)})`],
        ],
        table: {
          head: ["City", "Total", "Deployed", "Idle", "Unfit"],
          rows: r.cities.slice(0, 10).map((c) => [c.city, num(c.total), num(c.deployed), num(c.idle), num(c.unfit)]),
        },
        note: r.cities.length > 10 ? `Top 10 of ${r.cities.length} cities by fleet size.` : undefined,
      },
      {
        title: "Service tickets · Rental",
        rows: [
          ["Raised today", num(t.raised)],
          ["Resolved today", num(t.resolved)],
          ["Open now", `${num(t.openNow + t.inProgressNow)} (${num(t.olderThan3Days)} older than 3 days)`],
        ],
        ...(t.cities.length ? { table: { head: ["City", "Raised", "Resolved", "Open"], rows: t.cities.map((c) => [c.city, num(c.raised), num(c.resolved), num(c.open)]) } } : {}),
      },
      {
        title: "Service tickets · Leasing",
        rows: [
          ["Raised today", num(lt.raised)],
          ["Resolved today", num(lt.resolved)],
          ["Open now", `${num(lt.openNow)} (${num(lt.olderThan3Days)} older than 3 days)`],
        ],
        ...(lt.cities.length ? { table: { head: ["City", "Raised", "Resolved", "Open"], rows: lt.cities.map((c) => [c.city, num(c.raised), num(c.resolved), num(c.open)]) } } : {}),
      },
      {
        title: "Vehicle movements",
        rows: [
          ["Requested today", num(m.requested)],
          ["Completed today", num(m.completed)],
          ["Awaiting approval", num(m.pendingNow)],
          ["In transit", num(m.inTransitNow)],
        ],
        ...(m.list.length ? { table: { head: ["No.", "Type", "From → To", "Status"], rows: m.list.map((v) => [v.no, v.type, `${v.from} → ${v.to}`, v.status]) } } : {}),
      },
    ],
    linkUrl: appUrl(`/reports?day=${r.day}`),
    linkLabel: "Open the full report",
    footer: "Automatic end-of-day report from the Zenflo Platform.",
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
