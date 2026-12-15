// Parses the "Daily Target - Rental Operations" Google Sheet. The sheet is one
// tab of stacked day blocks:
//
//   DAILY TARGET - RENTAL OPERATIONS | 11th - Dec'26
//   Sr.no | City | Area Manager | ZH | Deployed Vehicle | Active Vehicle Count | Today's Target | Actual | Yesteday Login | ... | Revenue
//   1     | Delhi | ...
//   Total | ...
//   (newer blocks) AM | Parking Hub | Allocated Vehicle | Active Vehicle | Login Target | Utilisation | Final Logins (prev day) | Utilisation
//
// Column order changed over time, so columns are found by header name.
// "Actual" is usually still 0 on the day itself; the real result appears the
// next day as "Yesterday Login", so a day's achieved logins come from there.
//
// Revenue is rent per vehicle per day: target revenue = login target x rent,
// actual revenue = achieved logins x rent (known once achieved is known).
// On Sundays the rent is half, so a Sunday's rate is half the weekday rent.

export type CityRow = {
  city: string;
  am: string | null;
  deployed: number; // total vehicles
  active: number; // fit vehicles
  unfit: number; // deployed - active, worked out from the sheet on every read
  target: number;
  actual: number | null;
  prevDayLogins: number | null;
  onboarding: number;
  rate: number; // rent per login on this day (rupees; half on Sundays)
  baseRate: number; // full weekday rent per day
  targetRevenue: number; // target x rate
  sheetRevenue: number; // the sheet's own Revenue cell
};

export type HubRow = {
  am: string | null;
  hub: string;
  allocated: number;
  active: number;
  unfit: number; // allocated - active
  target: number;
  prevDayLogins: number | null;
};

export type DayBlock = { day: string; label: string; cities: CityRow[]; hubs: HubRow[] };

export type DayTotals = {
  deployed: number;
  active: number;
  unfit: number;
  target: number;
  targetRevenue: number;
  onboarding: number;
  prevDayLogins: number;
  prevDayRevenue: number; // previous day's logins x rent
};

export type HistoryPoint = {
  day: string;
  target: number;
  achieved: number | null; // null until the result is known
  deployed: number;
  active: number;
  targetRevenue: number;
  actualRevenue: number | null; // achieved x rent; null until the result is known
  onboarding: number;
  cities: Record<string, { target: number; achieved: number | null; rate: number }>;
};

export type TargetsData = { days: DayBlock[]; history: HistoryPoint[] };

// ---------- CSV ----------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------- helpers ----------

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const norm = (s: string | undefined) => clean(s).toLowerCase().replace(/[’']/g, "'");

export function num(s: string | undefined): number | null {
  const t = clean(s).replace(/[₹,%\s]/g, "");
  if (!t || t === "-" || t === "#N/A" || t === "#DIV/0!") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

// "26th Aug'26", "17th - Nov'26", "21th - Nov'26", "1st - Dec 2026" -> "2026-11-17"
export function parseDayLabel(label: string): string | null {
  const m = /(\d{1,2})\s*(?:st|nd|rd|th)?\s*[-–]?\s*([A-Za-z]{3,9})\.?\s*['’]?\s*(\d{2,4})/.exec(label);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()] ?? MONTHS[m[2].toLowerCase().slice(0, 3)];
  if (!month) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const day = Number(m[1]);
  if (day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Same city written differently in different blocks.
// ---------- rent ----------

// Rent per vehicle per day, by region. Delhi NCR = Delhi, Gurgaon, Noida and
// their neighbours; anything else falls back to the sheet's revenue ÷ target.
export const NCR_RENT = 550;
export const BANGALORE_RENT = 600;
const NCR = /^(delhi|new delhi|ncr|delhi ncr|gurgaon|gurugram|ggn|noida|greater noida|ghaziabad|faridabad|manesar)$/;
export function rentPerDay(city: string): number | null {
  const c = norm(city);
  if (NCR.test(c)) return NCR_RENT;
  if (/^(bangalore|bengaluru|blr)$/.test(c)) return BANGALORE_RENT;
  return null;
}
// Days the sheet leaves without a login target (mostly Sundays). Vehicles still
// log in and earn rent; there is just no target to measure against.
export const NO_TARGET = "No target set";
export const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
export const noTargetNote = (day: string) => `${NO_TARGET} for ${weekday(day)} in the sheet`;

// Rent is charged at half on Sundays.
export const SUNDAY_RENT_FACTOR = 0.5;
export const isSunday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
export const rentFactor = (day: string) => (isSunday(day) ? SUNDAY_RENT_FACTOR : 1);

export const RENT_NOTE = `₹${NCR_RENT}/day Delhi NCR · ₹${BANGALORE_RENT}/day Bangalore · half rent on Sundays`;

export function cityKey(city: string): string {
  const c = norm(city);
  if (/^(ggn|gurgaon|gurugram)$/.test(c)) return "Gurgaon";
  if (/^(blr|bangalore|bengaluru)$/.test(c)) return "Bangalore";
  if (/^(ncr|new delhi|delhi)$/.test(c)) return "Delhi";
  return clean(city).replace(/\b\w/g, (x) => x.toUpperCase());
}

// Column index of the first header (at or after `from`) matching a pattern.
function findCol(header: string[], from: number, re: RegExp, until = header.length): number {
  for (let i = from; i < until; i++) if (re.test(norm(header[i]))) return i;
  return -1;
}

// ---------- blocks ----------

export function parseTargets(csv: string): TargetsData {
  const rows = parseCsv(csv);
  const byDay = new Map<string, DayBlock>();
  let current: DayBlock | null = null;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];

    // Block title
    const titleIdx = row.findIndex((c) => /daily target/i.test(c));
    if (titleIdx >= 0) {
      const title = clean(row[titleIdx]);
      const label = clean(title.split("|").slice(1).join("|")) || title;
      const day = parseDayLabel(label);
      current = day ? { day, label, cities: [], hubs: [] } : null;
      if (current) byDay.set(current.day, current); // a repeated date keeps the later block
      continue;
    }
    if (!current) continue;

    // City table
    const srIdx = row.findIndex((c) => /^sr\.?\s*no\.?$/i.test(clean(c)));
    if (srIdx >= 0 && norm(row[srIdx + 1]) === "city" && current.cities.length === 0) {
      const end = Math.min(row.length, srIdx + 16);
      const col = {
        city: srIdx + 1,
        am: findCol(row, srIdx, /^area manager|^am( name)?$/, end),
        deployed: findCol(row, srIdx, /deployed vehicle/, end),
        active: findCol(row, srIdx, /active vehicle/, end),
        target: findCol(row, srIdx, /today'?s target|^target$/, end),
        actual: findCol(row, srIdx, /^actual$|^achieved$/, end),
        prev: findCol(row, srIdx, /yeste?r?day login/, end),
        onboarding: findCol(row, srIdx, /onboarding/, end),
        revenue: findCol(row, srIdx, /revenue/, end),
      };
      for (r = r + 1; r < rows.length; r++) {
        const d = rows[r];
        const first = clean(d[srIdx]);
        if (!first || /^total$/i.test(first) || !/^\d+$/.test(first)) break;
        const city = clean(d[col.city]);
        if (!city) continue;
        const get = (i: number) => (i >= 0 ? num(d[i]) : null);
        current.cities.push({
          city: cityKey(city),
          am: col.am >= 0 ? clean(d[col.am]) || null : null,
          deployed: get(col.deployed) ?? 0,
          active: get(col.active) ?? 0,
          unfit: Math.max(0, (get(col.deployed) ?? 0) - (get(col.active) ?? 0)),
          target: get(col.target) ?? 0,
          actual: get(col.actual),
          prevDayLogins: get(col.prev),
          onboarding: get(col.onboarding) ?? 0,
          ...money(city, current.day, get(col.target) ?? 0, get(col.revenue) ?? 0),
        });
      }
      r--; // let the loop see the row that ended the table
      continue;
    }

    // Parking-hub table
    const amIdx = row.findIndex((c, i) => norm(c) === "am" && /parking hub/.test(norm(row[i + 1])));
    if (amIdx >= 0 && current.hubs.length === 0) {
      const end = Math.min(row.length, amIdx + 9);
      const col = {
        hub: amIdx + 1,
        allocated: findCol(row, amIdx, /allocated/, end),
        active: findCol(row, amIdx, /^active vehicle/, end),
        target: findCol(row, amIdx, /login target|^target/, end),
        prev: findCol(row, amIdx, /final logins?|yeste?r?day/, end),
      };
      let am: string | null = null;
      for (r = r + 1; r < rows.length; r++) {
        const d = rows[r];
        const amCell = clean(d[amIdx]);
        const hub = clean(d[col.hub]);
        if (/^total$/i.test(amCell) || (!amCell && !hub)) break;
        if (amCell) am = amCell;
        if (!hub) continue;
        const get = (i: number) => (i >= 0 ? num(d[i]) : null);
        current.hubs.push({
          am,
          hub,
          allocated: get(col.allocated) ?? 0,
          active: get(col.active) ?? 0,
          unfit: Math.max(0, (get(col.allocated) ?? 0) - (get(col.active) ?? 0)),
          target: get(col.target) ?? 0,
          prevDayLogins: get(col.prev),
        });
      }
      r--;
    }
  }

  const days = [...byDay.values()].filter((b) => b.cities.length).sort((a, b) => a.day.localeCompare(b.day));
  return { days, history: buildHistory(days) };
}

// Rate, target revenue and the sheet's revenue for one city row. Fixed rents
// are halved on Sundays; a rate worked out from the sheet's own revenue is
// already that day's rate.
function money(city: string, day: string, target: number, sheetRevenue: number) {
  const fixed = rentPerDay(city);
  const derived = target > 0 && sheetRevenue > 0 ? Math.round(sheetRevenue / target) : 0;
  const rate = fixed !== null ? fixed * rentFactor(day) : derived;
  const baseRate = fixed ?? Math.round(derived / rentFactor(day));
  return { rate, baseRate, targetRevenue: target * rate, sheetRevenue };
}

const prevDayOf = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

export function totals(b: DayBlock): DayTotals {
  const sum = (f: (c: CityRow) => number | null) => b.cities.reduce((s, c) => s + (f(c) ?? 0), 0);
  return {
    deployed: sum((c) => c.deployed),
    active: sum((c) => c.active),
    unfit: sum((c) => c.unfit),
    target: sum((c) => c.target),
    targetRevenue: sum((c) => c.targetRevenue),
    onboarding: sum((c) => c.onboarding),
    prevDayLogins: sum((c) => c.prevDayLogins),
    // Previous day's logins earn that day's rent (half if it was a Sunday).
    prevDayRevenue: sum((c) => (c.prevDayLogins ?? 0) * c.baseRate * rentFactor(prevDayOf(b.day))),
  };
}

// Achieved logins for a day: its own "Actual" when filled in, otherwise the
// next day's "Yesterday Login" (only when that next block is the very next day).
function buildHistory(days: DayBlock[]): HistoryPoint[] {
  const nextDay = (d: string) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    return t.toISOString().slice(0, 10);
  };
  return days.map((b, i) => {
    const next = days[i + 1] && days[i + 1].day === nextDay(b.day) ? days[i + 1] : null;
    const cities: HistoryPoint["cities"] = {};
    for (const c of b.cities) {
      const fromNext = next?.cities.find((n) => n.city === c.city)?.prevDayLogins ?? null;
      const achieved = c.actual && c.actual > 0 ? c.actual : fromNext;
      cities[c.city] = { target: c.target, achieved, rate: c.rate };
    }
    const vals = Object.values(cities);
    const known = vals.some((v) => v.achieved !== null);
    const t = totals(b);
    return {
      day: b.day,
      target: t.target,
      achieved: known ? vals.reduce((s, v) => s + (v.achieved ?? 0), 0) : null,
      deployed: t.deployed,
      active: t.active,
      targetRevenue: t.targetRevenue,
      actualRevenue: known ? vals.reduce((s, v) => s + (v.achieved ?? 0) * v.rate, 0) : null,
      onboarding: t.onboarding,
      cities,
    };
  });
}
