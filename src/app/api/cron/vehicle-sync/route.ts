import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { syncVehiclesFromSheet } from "@/lib/import/sheet-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Pulls the Google Sheet every 15 minutes. Callers (Vercel Cron, or the local
// dev script) send "Authorization: Bearer <CRON_SECRET>".
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const result = await syncVehiclesFromSheet({ userId: null, trigger: "auto" });
  if (result.inserted || result.updated) {
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
  }
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
