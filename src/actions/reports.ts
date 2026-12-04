"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { AppError, run, type ActionResult } from "@/lib/action";
import { audit, setSetting } from "@/lib/audit";
import { authorize, authorizeAdmin } from "@/lib/auth";
import { REPORT_ROLES, SETTING_KEYS, pick } from "@/lib/constants";
import { isValidDay } from "@/lib/reports/daily";
import { sendDailyReport, type ReportRecipient } from "@/lib/reports/send";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Settings > Daily report: the team list, the send time and on/off.
export async function saveDailyReportSettings(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const names = fd.getAll("name").map((v) => String(v).trim());
    const roles = fd.getAll("role").map(String);
    const emails = fd.getAll("email").map((v) => String(v).trim().toLowerCase());

    const recipients: ReportRecipient[] = [];
    const seen = new Set<string>();
    emails.forEach((email, i) => {
      if (!email && !names[i]) return; // empty row
      if (!EMAIL.test(email)) throw new AppError(`Row ${i + 1}: "${email || "(blank)"}" is not a valid email address.`);
      if (seen.has(email)) throw new AppError(`${email} is on the list twice.`);
      seen.add(email);
      recipients.push({ name: names[i] ?? "", role: pick(roles[i], REPORT_ROLES) ?? "Other", email });
    });

    const time = String(fd.get("time") ?? "").trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new AppError("Choose the time to send the report.");
    const enabled = fd.get("enabled") === "on";

    await db.transaction(async (tx) => {
      await setSetting(tx, SETTING_KEYS.dailyReportRecipients, JSON.stringify(recipients));
      await setSetting(tx, SETTING_KEYS.dailyReportTime, time);
      await setSetting(tx, SETTING_KEYS.dailyReportEnabled, enabled ? "1" : "0");
      await audit(tx, admin.id, "settings.daily_report", "setting", null, { recipients: recipients.length, time, enabled });
    });
    revalidatePath("/settings");
    revalidatePath("/reports");
    return {
      ok: true,
      message: enabled
        ? `Saved. The report goes to ${recipients.length} ${recipients.length === 1 ? "person" : "people"} every day at ${time} (India time).`
        : "Saved. The daily report is paused.",
    };
  });
}

// Admin: send the report for a day to the whole list right now.
export async function sendDailyReportNow(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const admin = await authorizeAdmin();
    const day = String(fd.get("day") ?? "");
    const r = await sendDailyReport({ day: isValidDay(day) ? day : undefined, trigger: "manual" });
    if (!r.ok) throw new AppError(r.error);
    await audit(db, admin.id, "report.send", "report", null, { day: r.day, queued: r.queued, sent: r.sent, failed: r.failed });
    revalidatePath("/settings");
    revalidatePath("/reports");
    return {
      ok: true,
      message: `Report for ${r.day} sent to ${r.sent} of ${r.queued}.${r.failed ? ` ${r.failed} failed; see Settings > Email log (they retry automatically).` : ""}`,
    };
  });
}

// Anyone who can see Reports: email the report to themselves only.
export async function sendDailyReportToMe(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("reports", "view");
    const day = String(fd.get("day") ?? "");
    const r = await sendDailyReport({
      day: isValidDay(day) ? day : undefined,
      trigger: "test",
      to: [{ name: user.fullName, role: "Other", email: user.email }],
    });
    if (!r.ok) throw new AppError(r.error);
    return { ok: true, message: r.sent ? `Sent to ${user.email}.` : `Queued for ${user.email}, but sending failed. See Settings > Email log.` };
  });
}
