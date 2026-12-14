// Reads the Daily Target sheet (shared "Anyone with the link can view") as
// CSV. The parsed result is kept for 5 minutes per server instance, so the
// dashboard, the Daily Targets page and the AI share one download.
import { parseTargets, type TargetsData } from "./parse";

// Short, so edits in the sheet show up within a minute.
const TTL_MS = 60_000;
let cache: { at: number; data: TargetsData } | null = null;
let inflight: Promise<TargetsData> | null = null;

export function targetsSheetUrl(): string | null {
  const id = process.env.TARGETS_SHEET_ID?.trim();
  if (!id) return null;
  const gid = process.env.TARGETS_SHEET_GID?.trim() || "0";
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
}

export class TargetsUnavailable extends Error {}

export async function getTargets(): Promise<TargetsData> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.data;
  if (inflight) return inflight;
  const url = targetsSheetUrl();
  if (!url) throw new TargetsUnavailable("TARGETS_SHEET_ID is not set.");
  inflight = (async () => {
    try {
      const res = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(15_000) });
      const type = res.headers.get("content-type") ?? "";
      // A private sheet answers with a Google sign-in page, not CSV.
      if (!res.ok || !type.includes("text/csv")) throw new TargetsUnavailable(`The Daily Target sheet could not be read (HTTP ${res.status}). Share it as "Anyone with the link can view".`);
      const data = parseTargets(await res.text());
      if (!data.days.length) throw new TargetsUnavailable("No day blocks were found in the Daily Target sheet.");
      cache = { at: Date.now(), data };
      return data;
    } catch (e) {
      if (cache) return cache.data; // serve the last good copy if Google hiccups
      throw e instanceof TargetsUnavailable ? e : new TargetsUnavailable("The Daily Target sheet could not be reached.");
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// For pages that should still render when the sheet is unreachable.
export async function tryGetTargets(): Promise<{ data: TargetsData | null; error: string | null }> {
  try {
    return { data: await getTargets(), error: null };
  } catch (e) {
    return { data: null, error: (e as Error).message };
  }
}
