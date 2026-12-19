import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { syncLeasingTicketsFromSheet } from "@/lib/tickets/leasing-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Pulls new leasing service form responses, and Status / Closed Date /
// technician changes to existing leasing tickets. Callers (Vercel Cron, or
// the local dev script) send "Authorization: Bearer <CRON_SECRET>".
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncLeasingTicketsFromSheet({ trigger: "auto" });
  if (result.inserted || result.updated) revalidatePath("/tickets");
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
