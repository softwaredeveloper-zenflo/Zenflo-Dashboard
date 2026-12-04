import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { syncFormResponse } from "@/lib/tickets/ingest";

export const dynamic = "force-dynamic";

function secretMatches(given: string | null): boolean {
  const expected = process.env.SERVICE_FORM_WEBHOOK_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Called by the Apps Script attached to the form's response sheet
// (docs/google-form-sync.gs). Body: { "row": { "<sheet header>": value, ... } }
// Safe to call more than once for the same response: duplicates are ignored.
export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-zenflo-secret"))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Body must be JSON" }, { status: 400 });
  }
  const row = (body as { row?: unknown })?.row;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return NextResponse.json({ ok: false, error: 'Expected { "row": { ... } }' }, { status: 400 });
  }

  const outcome = await syncFormResponse(row as Record<string, unknown>);
  if (!outcome.ok) {
    // The payload is stored in service_form_sync, so an Admin can retry it.
    return NextResponse.json({ ok: false, error: outcome.error }, { status: 422 });
  }
  return NextResponse.json({ ok: true, ...outcome.result });
}
