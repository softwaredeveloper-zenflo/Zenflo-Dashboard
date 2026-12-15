import { describe, expect, it, vi } from "vitest";
import { parseTargets, rentPerDay, totals, type DayBlock } from "@/lib/targets/parse";

const city = (name: string, target: number, prev: number | null, rate: number) => ({
  city: name, am: null, deployed: 0, active: 0, target, actual: null, prevDayLogins: prev, onboarding: 0,
  rate, baseRate: rate, targetRevenue: target * rate, sheetRevenue: 0, unfit: 0,
});

describe("daily targets: rent and revenue", () => {
  it("uses ₹550 for Delhi NCR and ₹600 for Bangalore", () => {
    for (const c of ["Delhi", "Gurgaon", "Gurugram", "Noida", "Faridabad", "Ghaziabad"]) expect(rentPerDay(c)).toBe(550);
    expect(rentPerDay("Bangalore")).toBe(600);
    expect(rentPerDay("Bengaluru")).toBe(600);
    expect(rentPerDay("Pune")).toBeNull();
  });

  it("splits target revenue (target × rent) from actual revenue (logins × rent)", () => {
    // Fri 11 Dec: previous day (Thu) was a weekday
    const b: DayBlock = { day: "2026-12-11", label: "", hubs: [], cities: [city("Delhi", 51, 49, 550), city("Bangalore", 66, 61, 600)] };
    const t = totals(b);
    expect(t.targetRevenue).toBe(51 * 550 + 66 * 600);
    expect(t.prevDayRevenue).toBe(49 * 550 + 61 * 600);
  });

  it("charges half rent for Sunday logins", () => {
    // Mon 14 Dec: its previous-day logins are Sunday's, so they earn half rent
    const mon: DayBlock = { day: "2026-12-14", label: "", hubs: [], cities: [city("Delhi", 51, 49, 550), city("Bangalore", 66, 61, 600)] };
    expect(totals(mon).prevDayRevenue).toBe(49 * 275 + 61 * 300);

    const head = "Sr.no,City,Area Manager,Deployed Vehicle,Active Vehicle Count,Today's Target,Actual,Yesterday Login,Revenue";
    const csv = [
      "DAILY TARGET - RENTAL OPERATIONS | 12th - Dec'26", head, "1,Delhi,A,100,90,80,0,70,", "2,Bangalore,B,100,90,60,0,50,", "Total",
      "DAILY TARGET - RENTAL OPERATIONS | 13th - Dec'26", head, "1,Delhi,A,100,90,40,0,75,", "2,Bangalore,B,100,90,30,0,55,", "Total",
      "DAILY TARGET - RENTAL OPERATIONS | 14th - Dec'26", head, "1,Delhi,A,100,90,80,0,45,", "2,Bangalore,B,100,90,60,0,35,", "Total",
    ].join("\n");
    const { days, history } = parseTargets(csv);
    const sun = days[1];
    expect(sun.cities.map((c) => c.rate)).toEqual([275, 300]);
    expect(totals(sun).targetRevenue).toBe(40 * 275 + 30 * 300);
    expect(history[1].actualRevenue).toBe(45 * 275 + 35 * 300); // Sunday's logins, reported on Monday
    expect(history[0].actualRevenue).toBe(75 * 550 + 55 * 600); // Saturday at full rent
    expect(days[2].cities.map((c) => c.rate)).toEqual([550, 600]);
  });
});

describe("daily targets: days without a target (Sundays)", () => {
  it("keeps them out of achievement but counts their revenue as earned", async () => {
    vi.mock("@/lib/targets/source", () => ({ getTargets: async () => ({ days: [], history: [] }) }));
    const { summarise } = await import("@/lib/targets/summary");
    const block = (day: string, target: number): DayBlock => ({ day, label: "", hubs: [], cities: [city("Delhi", target, null, 550)] });
    const hp = (day: string, target: number, achieved: number) => ({
      day, target, achieved, deployed: 0, active: 0, onboarding: 0,
      targetRevenue: target * 550, actualRevenue: achieved * 550,
      cities: { Delhi: { target, achieved, rate: 550 } },
    });
    const data = {
      days: [block("2026-12-12", 100), block("2026-12-13", 0), block("2026-12-14", 100)],
      history: [hp("2026-12-12", 100, 90), hp("2026-12-13", 0, 40), { ...hp("2026-12-14", 100, 0), achieved: null, actualRevenue: null, cities: { Delhi: { target: 100, achieved: null, rate: 550 } } }],
    };
    const s = summarise(data, "2026-12-14")!;
    expect(s.lastResult?.day).toBe("2026-12-12"); // Sunday skipped
    expect(s.month.pct).toBe(90);
    expect(s.month.noTargetDays).toBe(1);
    expect(s.month.noTargetRevenue).toBe(40 * 550);
  });
});
