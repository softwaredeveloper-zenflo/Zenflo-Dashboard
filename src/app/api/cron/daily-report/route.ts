import { NextResponse } from "next/server";
import { sendDailyReportIfDue } from "@/lib/reports/send";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Checked every 15 minutes (Vercel Cron, or the local dev script). Sends the
// end-of-day report once, after the time chosen in Settings (India time).
// Callers send "Authorization: Bearer <CRON_SECRET>".
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await sendDailyReportIfDue();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
