// Data tools the AI assistant may call. Each one is a fixed, read-only query
// that respects the signed-in user's module permissions: the model never
// writes SQL and never sees a module the user cannot open in the app.
import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { cities, drivers, expenses, hubs, serviceTickets, vehicleMovements, vehicles } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import type { Module } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { buildDailyReport, dailyTrend, istDay, isValidDay } from "@/lib/reports/daily";
import { attentionStats, driverStats, expenseStats, movementStats, ticketStats, vehicleStats, vehiclesByCity } from "@/lib/stats";
import { totals as targetTotals } from "@/lib/targets/parse";
import { getTargets } from "@/lib/targets/source";
import { movementNo } from "@/lib/utils";

type Args = Record<string, unknown>;
type Schema = { type: string; description?: string; enum?: string[]; properties?: Record<string, Schema>; required?: string[] };

type Tool = {
  name: string;
  description: string;
  parameters?: Schema;
  allowed: (u: SessionUser) => boolean;
  run: (args: Args, u: SessionUser) => Promise<unknown>;
};

const MAX_ROWS = 25;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined);
const limitOf = (v: unknown) => Math.min(MAX_ROWS, Math.max(1, Math.floor(Number(v) || 10)));
const oneOf = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined);
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const perm = (m: Module) => (u: SessionUser) => can(u, m, "view");

const TOOLS: Tool[] = [
  {
    name: "fleet_overview",
    description:
      "Live vehicle fleet counts: total, deployed (renting/leasing/no model), idle (fit/unfit), fit, unfit, registration status, 2W/3W categories, deployed-but-unfit, needs review.",
    allowed: perm("vehicles"),
    run: () => vehicleStats(),
  },
  {
    name: "vehicles_by_city",
    description: "Vehicle counts per city (total, deployed, idle), largest cities first.",
    parameters: { type: "object", properties: { limit: { type: "integer", description: "How many cities, 1-25 (default 10)." } } },
    allowed: perm("vehicles"),
    run: (a) => vehiclesByCity(limitOf(a.limit)),
  },
  {
    name: "search_vehicles",
    description:
      "Find individual vehicles by chassis number, registration number, make, model, client or city, optionally filtered by deployment, condition and category. Returns at most 25 rows plus the total match count.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text to search for (chassis, registration, make, model, client, city, hub)." },
        deployment: { type: "string", enum: ["deployed", "idle"] },
        condition: { type: "string", enum: ["fit", "unfit"] },
        category: { type: "string", enum: ["2w", "3w"] },
        limit: { type: "integer" },
      },
    },
    allowed: perm("vehicles"),
    run: async (a) => {
      const q = str(a.query);
      const where: (SQL | undefined)[] = [
        q
          ? or(
              ilike(vehicles.chassisNo, like(q)),
              ilike(vehicles.iotNumber, like(q)),
              ilike(vehicles.registrationNo, like(q)),
              ilike(vehicles.make, like(q)),
              ilike(vehicles.model, like(q)),
              ilike(vehicles.client, like(q)),
              ilike(cities.name, like(q)),
              ilike(hubs.name, like(q)),
            )
          : undefined,
        oneOf(a.deployment, ["deployed", "idle"] as const) ? eq(vehicles.deploymentStatus, a.deployment as "deployed" | "idle") : undefined,
        oneOf(a.condition, ["fit", "unfit"] as const) ? eq(vehicles.condition, a.condition as "fit" | "unfit") : undefined,
        oneOf(a.category, ["2w", "3w"] as const) ? eq(vehicles.category, a.category as "2w" | "3w") : undefined,
      ];
      const cond = and(...where);
      const base = () => db.select().from(vehicles).leftJoin(cities, eq(cities.id, vehicles.cityId)).leftJoin(hubs, eq(hubs.id, vehicles.hubId)).where(cond).$dynamic();
      const [[{ total }], rows] = await Promise.all([
        db
          .select({ total: sql<number>`count(*)`.mapWith(Number) })
          .from(vehicles)
          .leftJoin(cities, eq(cities.id, vehicles.cityId))
          .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
          .where(cond),
        base().orderBy(vehicles.chassisNo).limit(limitOf(a.limit)),
      ]);
      return {
        totalMatches: total,
        vehicles: rows.map((r) => ({
          chassisNo: r.vehicles.chassisNo,
          registrationNo: r.vehicles.registrationNo,
          category: r.vehicles.category,
          make: r.vehicles.make,
          model: r.vehicles.model,
          client: r.vehicles.client,
          businessModel: r.vehicles.businessModel,
          deployment: r.vehicles.deploymentStatus,
          condition: r.vehicles.condition,
          city: r.cities?.name ?? null,
          hub: r.hubs?.name ?? null,
          insuranceExpiry: r.vehicles.insuranceExpiry,
          statusNote: r.vehicles.statusNote,
        })),
      };
    },
  },
  {
    name: "driver_overview",
    description: "Live driver counts: total, active/inactive (with 2W/3W split) and drivers on Renting.",
    allowed: perm("drivers"),
    run: () => driverStats(),
  },
  {
    name: "search_drivers",
    description: "Find drivers by name, driver code or city, optionally by status. At most 25 rows plus total match count. Phone numbers are not returned.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        status: { type: "string", enum: ["active", "inactive"] },
        limit: { type: "integer" },
      },
    },
    allowed: perm("drivers"),
    run: async (a) => {
      const q = str(a.query);
      const status = oneOf(a.status, ["active", "inactive"] as const);
      const cond = and(
        q ? or(ilike(drivers.name, like(q)), ilike(drivers.driverCode, like(q)), ilike(cities.name, like(q))) : undefined,
        status ? eq(drivers.status, status) : undefined,
      );
      const [[{ total }], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(drivers).leftJoin(cities, eq(cities.id, drivers.cityId)).where(cond),
        db
          .select({
            driverCode: drivers.driverCode,
            name: drivers.name,
            category: drivers.category,
            status: drivers.status,
            businessModel: drivers.businessModel,
            licenceExpiry: drivers.licenceExpiry,
            city: cities.name,
          })
          .from(drivers)
          .leftJoin(cities, eq(cities.id, drivers.cityId))
          .where(cond)
          .orderBy(drivers.name)
          .limit(limitOf(a.limit)),
      ]);
      return { totalMatches: total, drivers: rows };
    },
  },
  {
    name: "movement_overview",
    description: "Vehicle movement pipeline counts: awaiting approval, approved, in transit.",
    allowed: perm("movements"),
    run: () => movementStats(),
  },
  {
    name: "list_movements",
    description: "Recent vehicle movement requests, newest first, optionally filtered by status.",
    parameters: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending_approval", "approved", "rejected", "in_transit", "arrived", "cancelled"] },
        limit: { type: "integer" },
      },
    },
    allowed: perm("movements"),
    run: async (a) => {
      const status = str(a.status);
      const rows = await db
        .select({
          seq: vehicleMovements.seq,
          status: vehicleMovements.status,
          type: vehicleMovements.movementType,
          purpose: vehicleMovements.purpose,
          estimatedCost: vehicleMovements.estimatedCost,
          proposedDate: vehicleMovements.proposedDate,
          chassisNo: vehicles.chassisNo,
          toCity: cities.name,
          createdAt: vehicleMovements.createdAt,
        })
        .from(vehicleMovements)
        .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
        .leftJoin(cities, eq(cities.id, vehicleMovements.toCityId))
        .where(status ? sql`${vehicleMovements.status}::text = ${status}` : undefined)
        .orderBy(desc(vehicleMovements.createdAt))
        .limit(limitOf(a.limit));
      return rows.map(({ seq, ...r }) => ({ movementNo: movementNo(seq), ...r }));
    },
  },
  {
    name: "ticket_overview",
    description: "Service ticket counts: issued, open, in progress, resolved; plus stale tickets (open > 7 days) and ticket/vehicle condition mismatches.",
    allowed: perm("tickets"),
    run: async (_a, u) => ({ ...(await ticketStats()), ...(can(u, "vehicles", "view") ? await attentionStats() : {}) }),
  },
  {
    name: "list_tickets",
    description: "Service tickets, newest first, optionally by status and a text search over ticket number, city, hub, chassis, registration and issue.",
    parameters: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "in_progress", "resolved"] },
        query: { type: "string" },
        limit: { type: "integer" },
      },
    },
    allowed: perm("tickets"),
    run: async (a) => {
      const q = str(a.query);
      const status = str(a.status);
      const t = serviceTickets;
      const cond = and(
        status ? sql`${t.status}::text = ${status}` : undefined,
        q
          ? or(
              ilike(t.ticketNo, like(q)),
              ilike(t.cityText, like(q)),
              ilike(t.hubText, like(q)),
              ilike(t.chassisText, like(q)),
              ilike(t.registrationText, like(q)),
              ilike(t.issueTypes, like(q)),
              ilike(t.issueDescription, like(q)),
            )
          : undefined,
      );
      const [[{ total }], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(t).where(cond),
        db
          .select({
            ticketNo: t.ticketNo,
            status: t.status,
            raiseDate: t.raiseDate,
            city: t.cityText,
            hub: t.hubText,
            issueTypes: t.issueTypes,
            issue: sql<string>`left(${t.issueDescription}, 160)`,
            chassis: t.chassisText,
            registration: t.registrationText,
            technician: t.technicianName,
            resolvedAt: t.resolvedAt,
          })
          .from(t)
          .where(cond)
          .orderBy(desc(t.submittedAt))
          .limit(limitOf(a.limit)),
      ]);
      return { totalMatches: total, tickets: rows };
    },
  },
  {
    name: "expense_overview",
    description: "Expense totals in rupees: pending (count and amount), this month's spend and approvals, all-time total.",
    allowed: (u) => can(u, "expenses", "view") || u.isExpenseApprover,
    run: () => expenseStats(),
  },
  {
    name: "expenses_breakdown",
    description: "Expense amounts grouped by city or by category for an optional date range (YYYY-MM-DD) and status.",
    parameters: {
      type: "object",
      properties: {
        groupBy: { type: "string", enum: ["city", "category", "status", "month"] },
        from: { type: "string", description: "Start date YYYY-MM-DD (inclusive)" },
        to: { type: "string", description: "End date YYYY-MM-DD (inclusive)" },
        status: { type: "string", enum: ["pending", "approved", "rejected"] },
      },
      required: ["groupBy"],
    },
    allowed: (u) => can(u, "expenses", "view") || u.isExpenseApprover,
    run: async (a) => {
      const e = expenses;
      const key = { city: sql`coalesce(${e.city}, 'Unknown')`, category: sql`coalesce(${e.category}, 'Unknown')`, status: sql`${e.status}`, month: sql`to_char(${e.expenseDate}, 'YYYY-MM')` }[
        oneOf(a.groupBy, ["city", "category", "status", "month"] as const) ?? "city"
      ];
      const from = str(a.from);
      const to = str(a.to);
      const status = oneOf(a.status, ["pending", "approved", "rejected"] as const);
      return db
        .select({
          group: sql<string>`${key}`,
          count: sql<number>`count(*)`.mapWith(Number),
          amount: sql<number>`coalesce(sum(${e.amount}), 0)`.mapWith(Number),
        })
        .from(e)
        .where(
          and(
            from && isValidDay(from) ? sql`${e.expenseDate} >= ${from}::date` : undefined,
            to && isValidDay(to) ? sql`${e.expenseDate} <= ${to}::date` : undefined,
            status ? eq(e.status, status) : undefined,
          ),
        )
        .groupBy(key)
        .orderBy(desc(sql`coalesce(sum(${e.amount}), 0)`))
        .limit(40);
    },
  },
  {
    name: "daily_trend",
    description: "Per-day counts (India time) for the last N days ending today: tickets raised/resolved, movements requested/arrived, expenses submitted and amount.",
    parameters: { type: "object", properties: { days: { type: "integer", description: "1-90, default 14" } } },
    allowed: (u) => can(u, "tickets", "view") || can(u, "movements", "view") || can(u, "expenses", "view"),
    run: (a) => dailyTrend(istDay(), Math.min(90, Math.max(1, Math.floor(Number(a.days) || 14)))),
  },
  {
    name: "daily_targets",
    description:
      "Rental operations daily targets from the Daily Target Google Sheet: per city (Delhi, Gurgaon, Noida, Bangalore) area manager, deployed vehicles (total), active vehicles (fit) and unfit vehicles (deployed − active), login target, achieved logins, previous-day logins, onboarding, rent per day (Delhi NCR ₹550, Bangalore ₹600, half on Sundays: ₹275 and ₹300), target revenue (login target × rent) and actual revenue (achieved logins × rent); parking-hub targets (allocated, active, unfit = allocated − active); and day-by-day history of target vs achieved. Achieved for a day is known once the next day's sheet is filled. A target of 0 means no target was set that day (mostly Sundays): report its logins and revenue as earned, never as 0% or a missed target.",
    parameters: {
      type: "object",
      properties: {
        day: { type: "string", description: "YYYY-MM-DD; default the latest day in the sheet" },
        historyDays: { type: "integer", description: "How many days of history to include, 1-60 (default 14)" },
      },
    },
    allowed: perm("targets"),
    run: async (a) => {
      const data = await getTargets();
      const want = str(a.day);
      const i = want ? data.days.findIndex((d) => d.day === want) : data.days.length - 1;
      if (i < 0) return { error: `No sheet block for ${want}.`, availableFrom: data.days[0]?.day, availableTo: data.days.at(-1)?.day };
      const b = data.days[i];
      const h = data.history[i];
      const n = Math.min(60, Math.max(1, Math.floor(Number(a.historyDays) || 14)));
      // The most recent day whose result is known, worked out per city so
      // the model never has to pair targets and logins across days itself.
      let k = i;
      while (k >= 0 && (data.history[k].achieved === null || !data.history[k].target)) k--;
      const done = k >= 0 ? data.history[k] : null;
      const lastResult = done
        ? {
            day: done.day,
            target: done.target,
            achieved: done.achieved,
            gap: (done.achieved ?? 0) - done.target,
            achievementPct: done.target ? Math.round(((done.achieved ?? 0) / done.target) * 1000) / 10 : null,
            targetRevenue: done.targetRevenue,
            actualRevenue: done.actualRevenue,
            revenueGap: (done.actualRevenue ?? 0) - done.targetRevenue,
            citiesMostBehindFirst: Object.entries(done.cities)
              .map(([city, c]) => ({
                city,
                target: c.target,
                achieved: c.achieved,
                gap: (c.achieved ?? 0) - c.target,
                achievementPct: c.target ? Math.round(((c.achieved ?? 0) / c.target) * 1000) / 10 : null,
                rentPerDay: c.rate,
                targetRevenue: c.target * c.rate,
                actualRevenue: c.achieved === null ? null : c.achieved * c.rate,
                revenueGap: c.achieved === null ? null : c.achieved * c.rate - c.target * c.rate,
              }))
              .sort((x, y) => x.gap - y.gap),
          }
        : null;
      return {
        day: b.day,
        latestDayInSheet: data.days.at(-1)?.day,
        lastKnownResult: lastResult,
        totals: { ...targetTotals(b), achieved: h.achieved, actualRevenue: h.actualRevenue },
        cities: b.cities.map(({ sheetRevenue: _sheet, ...c }) => {
          const achieved = h.cities[c.city]?.achieved ?? null;
          return { ...c, achieved, actualRevenue: achieved === null ? null : achieved * c.rate };
        }),
        hubs: b.hubs,
        history: data.history.slice(Math.max(0, i - n + 1), i + 1).map(({ cities, ...r }) => ({ ...r, cities })),
      };
    },
  },
  {
    name: "daily_report",
    description: "The full end-of-day report for one India-time day: fleet changes, movements, tickets, expenses and data health.",
    parameters: { type: "object", properties: { day: { type: "string", description: "YYYY-MM-DD; default today" } } },
    allowed: perm("reports"),
    run: (a) => {
      const day = str(a.day);
      return buildDailyReport(day && isValidDay(day) ? day : istDay());
    },
  },
];

export function toolsFor(user: SessionUser) {
  return TOOLS.filter((t) => t.allowed(user));
}

export function declarations(tools: Tool[]) {
  return tools.map((t) => ({ name: t.name, description: t.description, ...(t.parameters ? { parameters: t.parameters } : {}) }));
}

export async function runTool(tools: Tool[], name: string, args: Args, user: SessionUser): Promise<unknown> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { error: `Unknown or not permitted tool: ${name}` };
  try {
    return await tool.run(args ?? {}, user);
  } catch (e) {
    console.error(`[ai] tool ${name} failed`, e);
    return { error: "The query failed." };
  }
}
