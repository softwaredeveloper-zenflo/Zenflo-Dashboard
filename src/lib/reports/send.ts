// Sends the end-of-day report to the Zenflo team list kept in Settings.
// The automatic send runs from the cron route at the chosen India time; each
// person gets it once per day (the outbox event key is unique per day + email).
import { db } from "@/db";
import { getSettings, setSetting } from "@/lib/audit";
import { DEFAULT_REPORT_TIME, REPORT_ROLES, SETTING_KEYS, type ReportRole } from "@/lib/constants";
import { appUrl, enqueueEmail, flushOutbox } from "@/lib/email/outbox";
import type { EmailKpi, EmailPayload, EmailSection } from "@/lib/email/template";
import { buildDailyReport, dayLabel, istDay, istTime, type DailyReport } from "./daily";
import { BANGALORE_RENT, NCR_RENT } from "@/lib/targets/parse";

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

// The "Daily Business Snapshot" (the format drawn up by the team): six headline
// boxes, then leasing performance, rental performance, people and tickets.
// Expenses, movements and the hub-wise targets stay on the Reports page.
// Big amounts in lakhs / crores with two decimals, cut off (not rounded up):
// ₹4,35,593 -> ₹4.35 L, ₹1,45,86,000 -> ₹1.45 Cr. Under a lakh: full rupees.
export function lakhs(v: number): string {
  const two = (x: number) => (Math.floor(x * 100) / 100).toFixed(2);
  if (Math.abs(v) >= 1e7) return `₹${two(v / 1e7)} Cr`;
  if (Math.abs(v) >= 1e5) return `₹${two(v / 1e5)} L`;
  return rupees(v);
}
const pct = (done: number, of: number) => (of > 0 ? `${Math.round((done / of) * 100)}%` : "-");
// Trial clients are called pilots.
const clientName = (c: string) => c.replace(/^trial\b/i, "Pilot");

// Shared by the email and the Reports page, so both always show the same.
export function snapshotParts(r: DailyReport): { kpis: EmailKpi[]; sections: EmailSection[] } {
  const s = r.snapshot;
  const L = s.leasing;
  const R = s.rental;
  const P = s.projection;
  const F = r.fitness;
  const d = r.drivers;
  const t = r.tickets;
  const lt = r.leasingTickets;
  const rentalDay = R.revenueDay ? shortDay(R.revenueDay) : null;
  // Vehicles outside leasing / rental (no business model, or a city without rental).
  const otherUnfit = r.fleet.unfit - s.repair;
  const otherFit = r.fleet.total - s.total - otherUnfit;

  return {
    kpis: [
      // Every vehicle on record; the rest are shown as unfit (and idle when fit).
      {
        label: "Total fleet",
        value: num(r.fleet.total),
        note: `Leasing ${num(L.total)} · Rental ${num(R.total)} (3W ${num(R.w3.total)} / 2W ${num(R.w2.total)}) · Unfit ${num(otherUnfit)}${otherFit ? ` · Idle ${num(otherFit)}` : ""}`,
        tone: "slate",
      },
      {
        label: "Active vehicles",
        value: num(s.running),
        note: `Leasing ${num(L.running)} · Rental ${num(R.running)} (3W ${num(R.w3.running)} / 2W ${num(R.w2.running)})`,
        tone: "green",
        // Utilization = active / total fleet.
        aside: { label: "Utilization", value: pct(s.running, r.fleet.total) },
      },
      {
        label: "Daily revenue",
        value: lakhs(s.revenueDay),
        note: `Leasing ${lakhs(L.perDay)} · Rental ${R.revenue === null ? "not available" : `${lakhs(R.revenue)} (${rentalDay})`}`,
        tone: "teal",
      },
      {
        label: "Collection · Rental",
        value: R.monthToDate === null ? "Not available" : `MTD ${lakhs(R.monthToDate)}`,
        note: R.revenue === null ? "Daily Target sheet not available" : `Month ${lakhs(P.rental.projected)}`,
        tone: "green",
      },
      // Every unfit vehicle, including those with no business model set.
      {
        label: "Vehicles under repair",
        value: num(r.fleet.unfit),
        note: `Leasing ${num(L.repair)} · Rental ${num(R.repair)} · Unfit ${num(otherUnfit)}`,
        tone: "red",
      },
      {
        label: "Outstanding receivable · Leasing",
        value: `MTD ${lakhs(L.monthToDate)}`,
        // Month = the target fleet's revenue, as for rental collection.
        note: `Month ${lakhs(P.leasing.projected)}`,
        tone: "amber",
      },
    ],
    sections: [
      // One card: leasing + rental summed, target for the month vs MTD achieved.
      {
        title: `Projected revenue · ${P.month}`,
        highlight: true,
        rows: [
          ["Target (Leasing + Rental)", lakhs(P.projected)],
          ["MTD achieved", lakhs(P.done)],
          ["Utilization", pct(P.done, P.projected)],
        ],
      },
      // Service team's Unfit -> Fit target, from the "Unfit to Fit" sheet tab.
      F
        ? {
            title: `Unfit to Fit Progress · Target ${num(F.target)}`,
            highlight: "red",
            // e.g. "Week 1 (23–29 Dec)" under Planned.
            subs: [F.plannedLabel],
            rows: [
              ["Planned", `${num(F.assigned)} / ${num(F.target)}`],
              ["Fixed", num(F.fixed)],
              // Counts down from the target as vehicles are fixed.
              ["Pending", num(Math.max(F.target - F.fixed, 0))],
              ["Progress", pct(F.fixed, F.target)],
            ],
          }
        : { title: "Unfit to Fit Progress", highlight: "red", rows: [["Status", "Sheet not available"]] },
      {
        title: "Leasing performance",
        rows: [
          ["Running / Total", `${num(L.running)} / ${num(L.total)}`],
          ["Utilization", `${pct(L.running, L.total)} (running / vehicles)`],
          ["Breakdown", num(L.repair)],
          ["Revenue per vehicle", `${rupees(L.ratePerMonth)}/month`],
          ["Revenue", `${lakhs(L.perDay)}/day · MTD ${lakhs(L.monthToDate)} · ${lakhs(L.perMonth)}/month`],
        ],
        table: {
          head: ["Client", "Vehicles", "Running", "Utilization", "Breakdown", "Revenue / month"],
          rows: [
            // "No client" goes last, just above the total.
            ...[...L.clients.filter((c) => c.client !== "No client"), ...L.clients.filter((c) => c.client === "No client")].map((c) => [clientName(c.client), num(c.total), num(c.running), pct(c.running, c.total), num(c.repair), lakhs(c.perMonth)]),
            ["Total", num(L.total), num(L.running), pct(L.running, L.total), num(L.repair), lakhs(L.perMonth)],
          ],
        },
        note: `Revenue = running vehicles × ${rupees(L.ratePerMonth)}/month; per day is one-thirtieth of that.`,
      },
      {
        title: "Rental performance",
        rows: [
          ["Running / Total", `${num(R.running)} / ${num(R.total)}`],
          ["3W / 2W", `3W ${num(R.w3.running)} / ${num(R.w3.total)} · 2W ${num(R.w2.running)} / ${num(R.w2.total)}`],
          ["Utilization", `${pct(R.running, R.total)} (running / vehicles)`],
          ["Breakdown", num(R.repair)],
          ["Rate card", `Delhi NCR ${rupees(NCR_RENT)}/day · Bangalore ${rupees(BANGALORE_RENT)}/day (50% on Sundays)`],
          [
            "Revenue",
            R.revenue === null
              ? "Daily Target sheet not available"
              : `${lakhs(R.revenue)}/day (${rentalDay}, ${num(R.logins ?? 0)} logins) · MTD ${lakhs(R.monthToDate ?? 0)} · ${lakhs(P.rental.projected)}/month`,
          ],
        ],
        table: {
          head: ["City", "Vehicles", "Running", "Utilization", "Breakdown", "Rate / day"],
          rows: [
            ...R.cities.map((c) => [c.city, num(c.total), num(c.running), pct(c.running, c.total), num(c.repair), c.rentPerDay ? rupees(c.rentPerDay) : "-"]),
            ["Total", num(R.total), num(R.running), pct(R.running, R.total), num(R.repair), ""],
          ],
        },
        note: `Month = target ${num(P.rental.vehicles)} vehicles × ${rupees(P.rental.rate)}/day (rate card average) × ${P.rental.days} days.`,
      },
      {
        title: "People (drivers)",
        rows: [
          ["Rental 3W", num(d.active3w)],
          ["Rental 2W", num(d.active2w)],
          ["Total active", num(d.active3w + d.active2w)],
        ],
      },
      {
        title: "Service tickets",
        table: {
          head: ["Service", "Raised today", "Resolved today", "Open now", "Open > 3 days"],
          rows: [
            ["Rental", num(t.raised), num(t.resolved), num(t.openNow + t.inProgressNow), num(t.olderThan3Days)],
            ["Leasing", num(lt.raised), num(lt.resolved), num(lt.openNow), num(lt.olderThan3Days)],
          ],
        },
      },
    ],
  };
}

export function reportEmail(r: DailyReport, recipientName?: string): EmailPayload {
  return {
    title: `Daily Business Snapshot · ${dayLabel(r.day)}`,
    intro: `${recipientName ? `Hello ${recipientName}, here` : "Here"} is the Zenflo business snapshot as of ${istTime(new Date(r.generatedAt))} IST.`,
    rows: [],
    wide: true,
    kpiColumns: 2,
    fromName: "Zenflo Daily Report",
    ...snapshotParts(r),
    linkUrl: appUrl(`/reports?day=${r.day}`),
    linkLabel: "Open the full report",
    footer: "Automatic daily business snapshot from the Zenflo Platform.",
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
  const subject = `Zenflo Daily Business Snapshot · ${dayLabel(day, "short")}`;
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
