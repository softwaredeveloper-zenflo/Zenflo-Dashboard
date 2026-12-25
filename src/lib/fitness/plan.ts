// The service team's Unfit → Fit plan: fix 450 unfit vehicles in 60 days.
// Read from the "Unfit to Fit" tab of the fleet fitness sheet (shared "Anyone
// with the link can view") as CSV. Vehicles given a Phase ("Week 1", "Week 2"
// ...) are that week's target. Everything comes from this one tab: a vehicle
// counts as fixed when its "Fit / Unfit" column says Fit.
import { parseCsv } from "@/lib/targets/parse";

export const FITNESS_TARGET = 450;
// Week 1 runs 23-29 Dec 2026; each next week is the following 7 days.
export const FITNESS_WEEK1_START = "2026-12-23";

const DAY_MS = 86_400_000;
const short = (t: number, month: boolean) =>
  new Date(t).toLocaleDateString("en-IN", { day: "numeric", ...(month ? { month: "short" } : {}), timeZone: "UTC" });
// "23–29 Dec", or "30 Dec – 5 Jan" when the range crosses a month.
function rangeLabel(from: number, to: number): string {
  const sameMonth = new Date(from).getUTCMonth() === new Date(to).getUTCMonth();
  return sameMonth ? `${short(from, false)}–${short(to, true)}` : `${short(from, true)} – ${short(to, true)}`;
}
const weekStart = (n: number) => Date.parse(`${FITNESS_WEEK1_START}T00:00:00Z`) + (n - 1) * 7 * DAY_MS;
// Dates of a Phase such as "Week 2"; null when it has no week number.
export function weekDates(phase: string): string | null {
  const n = Number(phase.match(/(\d+)/)?.[1]);
  if (!Number.isFinite(n) || n < 1) return null;
  return rangeLabel(weekStart(n), weekStart(n) + 6 * DAY_MS);
}

// The "Unfit to Fit" tab unless FITNESS_PLAN_SHEET_GID says otherwise.
const DEFAULT_GID = "1736455330";
// Same as the page's auto refresh: a sheet edit shows within about 30 seconds.
const TTL_MS = 30_000;

export type PlanVehicle = {
  chassis: string;
  registration: string | null;
  variant: string | null;
  model: string | null;
  client: string | null;
  city: string;
  hub: string;
  sheetFit: boolean;
  phase: string | null;
  cost: number | null;
};

export function fitnessSheetId(): string | null {
  return process.env.FITNESS_PLAN_SHEET_ID?.trim() || null;
}
export function fitnessSheetLink(): string | null {
  const id = fitnessSheetId();
  if (!id) return null;
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit#gid=${process.env.FITNESS_PLAN_SHEET_GID?.trim() || DEFAULT_GID}`;
}

const clean = (s: string | undefined) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t && !/^(-|na|n\/a|not registered)$/i.test(t) ? t : null;
};
const money = (s: string | undefined) => {
  const v = Number((s ?? "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(v) && v > 0 ? v : null;
};

// Columns are found by their header, so moving them in the sheet is fine.
export function parsePlan(csv: string): PlanVehicle[] {
  const rows = parseCsv(csv);
  const head = (rows[0] ?? []).map((h) => h.replace(/\s+/g, " ").trim().toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const c = {
    chassis: col(/^chassis/),
    reg: col(/^vehicle no/),
    variant: col(/^variant/),
    model: col(/^business model/),
    client: col(/^client/),
    city: col(/^city/),
    hub: col(/^parking|^hub/),
    fit: col(/^fit ?\/ ?unfit/),
    phase: col(/^phase/),
    cost: col(/^estimated cost/),
  };
  if (c.chassis < 0 || c.phase < 0) throw new Error('The "Unfit to Fit" tab needs "Chassis No." and "Phase" columns.');
  const seen = new Set<string>();
  const out: PlanVehicle[] = [];
  for (const r of rows.slice(1)) {
    const chassis = (r[c.chassis] ?? "").replace(/\s+/g, "").toUpperCase();
    if (!chassis || seen.has(chassis)) continue;
    seen.add(chassis);
    out.push({
      chassis,
      registration: clean(r[c.reg]),
      variant: clean(r[c.variant]),
      model: clean(r[c.model]),
      client: clean(r[c.client]),
      city: clean(r[c.city]) ?? "Not given",
      hub: clean(r[c.hub]) ?? "Not given",
      sheetFit: /^fit$/i.test((r[c.fit] ?? "").trim()),
      phase: clean(r[c.phase]),
      cost: c.cost >= 0 ? money(r[c.cost]) : null,
    });
  }
  return out;
}

let cache: { at: number; rows: PlanVehicle[] } | null = null;

// fresh = true skips the 30-second copy (?refresh=1).
async function readPlan(fresh = false): Promise<PlanVehicle[]> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  const id = fitnessSheetId();
  if (!id) throw new Error("FITNESS_PLAN_SHEET_ID is not set.");
  const gid = process.env.FITNESS_PLAN_SHEET_GID?.trim() || DEFAULT_GID;
  try {
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv&gid=${encodeURIComponent(gid)}`, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    // A private sheet answers with a Google sign-in page, not CSV.
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/csv")) {
      throw new Error(`The fitness sheet could not be read (HTTP ${res.status}). Share it as "Anyone with the link can view".`);
    }
    const rows = parsePlan(await res.text());
    cache = { at: Date.now(), rows };
    return rows;
  } catch (e) {
    if (cache) return cache.rows; // last good copy if Google hiccups
    throw e;
  }
}

// "Week 2" -> 2, for ordering; anything else after the weeks.
const weekNo = (p: string) => Number(p.match(/(\d+)/)?.[1] ?? 999);

export type FitnessPlan = Awaited<ReturnType<typeof buildPlan>>;

async function buildPlan(fresh = false) {
  const all = await readPlan(fresh);
  const list = all
    .filter((v) => v.phase)
    .map((v) => ({ ...v, fixed: v.sheetFit }))
    .sort((a, b) => weekNo(a.phase!) - weekNo(b.phase!) || Number(a.fixed) - Number(b.fixed) || a.city.localeCompare(b.city) || a.hub.localeCompare(b.hub));

  const group = <K extends string>(key: (v: (typeof list)[number]) => K) => {
    const m = new Map<K, { assigned: number; fixed: number; cost: number }>();
    for (const v of list) {
      const g = m.get(key(v)) ?? { assigned: 0, fixed: 0, cost: 0 };
      g.assigned++;
      if (v.fixed) g.fixed++;
      g.cost += v.cost ?? 0;
      m.set(key(v), g);
    }
    return [...m.entries()].map(([name, g]) => ({ name, ...g, pending: g.assigned - g.fixed }));
  };

  const fixed = list.filter((v) => v.fixed).length;
  const weeks = group((v) => v.phase!)
    .sort((a, b) => weekNo(a.name) - weekNo(b.name))
    .map((w) => ({ ...w, dates: weekDates(w.name) }));
  return {
    // When this copy was read from the sheet.
    readAt: new Date(cache?.at ?? Date.now()).toISOString(),
    target: FITNESS_TARGET,
    unfitInSheet: all.filter((v) => !v.sheetFit).length,
    assigned: list.length,
    fixed,
    pending: list.length - fixed,
    cost: list.reduce((t, v) => t + (v.cost ?? 0), 0),
    weeks,
    // "Week 1 (23–29 Dec)", or "Week 1 – Week 2 (23 Dec – 5 Jan)" once more weeks are planned.
    plannedLabel: weeksLabel(weeks),
    places: group((v) => `${v.city} · ${v.hub}`).sort((a, b) => b.assigned - a.assigned || a.name.localeCompare(b.name)),
    vehicles: list,
  };
}

function weeksLabel(weeks: { name: string }[]): string {
  if (!weeks.length) return "No week yet";
  const first = weeks[0].name;
  const last = weeks[weeks.length - 1].name;
  const a = weekNo(first);
  const b = weekNo(last);
  const dates = a < 999 && b < 999 ? rangeLabel(weekStart(a), weekStart(b) + 6 * DAY_MS) : null;
  const name = weeks.length === 1 ? first : `${first} – ${last}`;
  return dates ? `${name} (${dates})` : name;
}

// For the page: never throws, so the page can explain what is wrong.
export async function getFitnessPlan(fresh = false): Promise<{ plan: FitnessPlan | null; error: string | null }> {
  try {
    return { plan: await buildPlan(fresh), error: null };
  } catch (e) {
    return { plan: null, error: (e as Error).message };
  }
}
