import { NextResponse } from "next/server";
import { flushOutbox } from "@/lib/email/outbox";

export const dynamic = "force-dynamic";

// Retries queued and failed emails. Vercel Cron sends
// "Authorization: Bearer <CRON_SECRET>" automatically when CRON_SECRET is set.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await flushOutbox(100);
  return NextResponse.json({ ok: true, ...result });
}
