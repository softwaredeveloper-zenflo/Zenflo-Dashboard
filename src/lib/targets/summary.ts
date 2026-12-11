// The Daily Target sheet, summarised for one report day: that day's plan, the
// most recent day whose result is known, and month-to-date figures. Used by
// the Reports page and the end-of-day email.
import { totals, type TargetsData } from "./parse";
import { getTargets } from "./source";

export type TargetCityLine = {
  city: string;
  am: string | null;
  deployed: number;
  active: number;
  target: number;
  achieved: number | null;
  gap: number | null;
  pct: number | null;
  revenue: number;
};

export type TargetsSummary = {
  day: string; // the sheet block used (the report day, or the latest before it)
  exactDay: boolean;
  plan: { deployed: number; active: number; target: number; revenue: number; onboarding: number };
  cities: TargetCityLine[];
  lastResult: { day: string; target: number; achieved: number; gap: number; pct: number; cities: TargetCityLine[] } | null;
  month: { days: number; target: number; achieved: number; pct: number | null; revenue: number };
  hubs: { am: string | null; hub: string; allocated: number; target: number; prevDayLogins: number | null }[];
};

const pctOf = (a: number | null, b: number) => (a === null || !b ? null : Math.round((a / b) * 1000) / 10);

export function summarise(data: TargetsData, day: string): TargetsSummary | null {
  let i = -1;
  for (let k = data.days.length - 1; k >= 0; k--)
    if (data.days[k].day <= day) {
      i = k;
      break;
    }
  if (i < 0) return null;
  const b = data.days[i];
  const h = data.history[i];
  const t = totals(b);

  const lines = (hist: (typeof data.history)[number], blockIdx: number): TargetCityLine[] =>
    data.days[blockIdx].cities.map((c) => {
      const achieved = hist.cities[c.city]?.achieved ?? null;
      return {
        city: c.city,
        am: c.am,
        deployed: c.deployed,
        active: c.active,
        target: c.target,
        achieved,
        gap: achieved === null ? null : achieved - c.target,
        pct: pctOf(achieved, c.target),
        revenue: c.revenue,
      };
    });

  // Most recent day (up to the report day) with a known result.
  let k = i;
  while (k >= 0 && data.history[k].achieved === null) k--;
  const done = k >= 0 ? data.history[k] : null;

  // Month to date: days of the report's month up to the report day with a known result.
  const month = day.slice(0, 7);
  const inMonth = data.history.slice(0, i + 1).filter((x) => x.day.startsWith(month));
  const known = inMonth.filter((x) => x.achieved !== null);
  const mTarget = known.reduce((s, x) => s + x.target, 0);
  const mAchieved = known.reduce((s, x) => s + (x.achieved ?? 0), 0);

  return {
    day: b.day,
    exactDay: b.day === day,
    plan: { deployed: t.deployed, active: t.active, target: t.target, revenue: t.revenue, onboarding: t.onboarding },
    cities: lines(h, i),
    lastResult: done
      ? {
          day: done.day,
          target: done.target,
          achieved: done.achieved ?? 0,
          gap: (done.achieved ?? 0) - done.target,
          pct: pctOf(done.achieved, done.target) ?? 0,
          cities: lines(done, k).sort((x, y) => (x.gap ?? 0) - (y.gap ?? 0)),
        }
      : null,
    month: { days: known.length, target: mTarget, achieved: mAchieved, pct: pctOf(mAchieved, mTarget), revenue: inMonth.reduce((s, x) => s + x.revenue, 0) },
    hubs: b.hubs.map((x) => ({ am: x.am, hub: x.hub, allocated: x.allocated, target: x.target, prevDayLogins: x.prevDayLogins })),
  };
}

// Never breaks a report: a missing or unreadable sheet just leaves the section out.
export async function targetsSummaryFor(day: string): Promise<TargetsSummary | null> {
  if (!process.env.TARGETS_SHEET_ID?.trim()) return null;
  try {
    return summarise(await getTargets(), day);
  } catch (e) {
    console.error("[targets] summary failed", (e as Error).message);
    return null;
  }
}
