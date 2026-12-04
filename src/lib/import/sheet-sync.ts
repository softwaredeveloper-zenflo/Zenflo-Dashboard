// Keeps vehicles in step with the "Zenflo Vehicle Master" Google Sheet. The
// sheet is the master: new chassis numbers are added and changed fields are
// written to existing vehicles (each change logged in the vehicle's status
// history as "Google Sheet sync"). Runs every 15 minutes from the cron route
// and on demand from the Import page.
import { db } from "@/db";
import { getSetting, setSetting } from "../audit";
import { SETTING_KEYS } from "../constants";
import { commitVehicles, SyncBusyError, TooManyChangesError } from "./commit";
import { readVehicleSheet } from "./excel";
import { normalizeVehicles } from "./normalize";

export type SheetSyncResult = {
  at: string;
  trigger: "auto" | "manual";
  ok: boolean;
  inserted: number;
  updated: number;
  unchanged: number;
  issues: number;
  error?: string;
  // Set when the safety check stopped the sync; the button can then confirm.
  needsConfirm?: boolean;
};

// The sheet must be shared as "Anyone with the link can view" so the server
// can download it without a Google login.
function sheetExportUrl(): string | null {
  const id = process.env.GOOGLE_SHEET_ID?.trim();
  return id ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx` : null;
}

export async function syncVehiclesFromSheet(opts: { userId: string | null; trigger: "auto" | "manual"; confirmLargeChange?: boolean }): Promise<SheetSyncResult> {
  const base = { at: new Date().toISOString(), trigger: opts.trigger, inserted: 0, updated: 0, unchanged: 0, issues: 0 };
  let result: SheetSyncResult;
  try {
    const url = sheetExportUrl();
    if (!url) throw new Error("GOOGLE_SHEET_ID is not set in the environment.");

    const res = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(60_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.includes("spreadsheetml")) {
      throw new Error(
        res.status === 404
          ? "The Google Sheet was not found. Check GOOGLE_SHEET_ID."
          : "Could not download the Google Sheet. It must be shared as 'Anyone with the link can view'.",
      );
    }
    const parsed = await readVehicleSheet(await res.arrayBuffer());
    const { vehicles: list, issues } = normalizeVehicles(parsed.rows);
    if (list.length === 0) throw new Error(`Sheet "${parsed.sheetName}" has no vehicle rows; nothing was changed.`);

    const r = await commitVehicles(list, issues, opts.userId, `Google Sheet (${parsed.sheetName})`, {
      updateExisting: true,
      reason: "Google Sheet sync",
      maxChangeShare: opts.confirmLargeChange ? undefined : 0.3,
    });
    result = { ...base, ok: true, inserted: r.inserted, updated: r.updated, unchanged: r.skippedExisting, issues: r.issues.length };
  } catch (e) {
    result = {
      ...base,
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      needsConfirm: e instanceof TooManyChangesError,
    };
    // A sync already running is not a failure worth recording over its result.
    if (e instanceof SyncBusyError) return result;
  }
  await setSetting(db, SETTING_KEYS.vehicleSheetLastSync, JSON.stringify(result)).catch(() => {});
  return result;
}

export async function lastSheetSync(): Promise<SheetSyncResult | null> {
  const raw = await getSetting(db, SETTING_KEYS.vehicleSheetLastSync);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SheetSyncResult;
  } catch {
    return null;
  }
}
