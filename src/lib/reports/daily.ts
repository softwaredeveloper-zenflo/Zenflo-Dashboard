// The end-of-day report: what happened today (India time) plus where things
// stand right now. Used by the Reports page and by the daily email, so both
// always show the same numbers. Every figure is counted live from the records.
import { and, eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { cities, drivers, emailOutbox, expenses, hubs, movementApprovals, serviceTickets, vehicleAssignments, vehicleMovements, vehicleStatusHistory, vehicles } from "@/db/schema";
import { getSettings } from "@/lib/audit";
import { LEASE_DAYS_PER_MONTH, LEASE_RENT_PER_MONTH, LEASING_TARGET_VEHICLES, RENTAL_SNAPSHOT_EXCLUDED_CITIES, RENTAL_TARGET_VEHICLES, RENTAL_WORKING_DAYS, MOVEMENT_STATUS_LABEL, MOVEMENT_TYPE_LABEL, RENTAL_2W_DRIVERS_DEFAULT, RENTAL_3W_DRIVERS_DEFAULT, SETTING_KEYS, type MovementStatus, type MovementType } from "@/lib/constants";
import { NCR_RENT, rentPerDay } from "@/lib/targets/parse";
import { targetsSummaryFor } from "@/lib/targets/summary";
import { getFitnessPlan } from "@/lib/fitness/plan";
import { movementNo } from "@/lib/utils";

const TZ = "Asia/Kolkata";
const n = (expr: SQL) => sql<number>`${expr}`.mapWith(Number);
// True when a timestamp falls on the given India-time calendar day.
const onDay = (col: AnyColumn, day: string) => sql`(${col} at time zone 'Asia/Kolkata')::date = ${day}::date`;
// Ticket figures are per service: rental (the main section) and leasing.
const rentalTickets = sql`${serviceTickets.service} = 'rental'`;
const leasingTickets = sql`${serviceTickets.service} = 'leasing'`;
// Month of an expense, as on the Expenses page: its expense date, or the
// India-time submission date when the form left the date out.
const expenseDate = sql`coalesce(${expenses.expenseDate}, (${expenses.submittedAt} at time zone 'Asia/Kolkata')::date)`;
// Expenses of the report day's month, from the 1st up to the report day.
const expenseInMonth = (day: string) => sql`${expenseDate} between date_trunc('month', ${day}::date)::date and ${day}::date`;
const inMonthOf = (col: AnyColumn, day: string) =>
  sql`(${col} at time zone 'Asia/Kolkata')::date between date_trunc('month', ${day}::date)::date and ${day}::date`;

// "2026-12-03" for the current India date.
export function istDay(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
// "20:05" for the current India time.
export function istTime(d = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}
export function dayLabel(day: string, style: "long" | "short" = "long"): string {
  return new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", {
    timeZone: TZ,
    weekday: style === "long" ? "long" : "short",
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
  });
}
export function isValidDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
}

export type DailyReport = Awaited<ReturnType<typeof buildDailyReport>>;

export async function buildDailyReport(day: string) {
  // Rental operations targets come from the Daily Target sheet, not the database.
  const targetsPromise = targetsSummaryFor(day);
  // Unfit -> Fit plan, read from its sheet (null when the sheet cannot be read).
  const fitnessPromise = getFitnessPlan().then((f) => f.plan);
  // Leasing service tickets: the day's counts and the cities active that day.
  const leasingPromise = Promise.all([
    db
      .select({
        raised: n(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)})`),
        resolved: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)})`),
        openNow: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
        olderThan3Days: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved' and ${serviceTickets.submittedAt} < now() - interval '3 days')`),
        raisedMonth: n(sql`count(*) filter (where ${inMonthOf(serviceTickets.submittedAt, day)})`),
        resolvedMonth: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${inMonthOf(serviceTickets.resolvedAt, day)})`),
      })
      .from(serviceTickets)
      .where(leasingTickets),
    db
      .select({
        city: sql<string>`coalesce(nullif(trim(${serviceTickets.cityText}), ''), 'Not given')`,
        raised: n(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)})`),
        resolved: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)})`),
        open: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
      })
      .from(serviceTickets)
      .where(leasingTickets)
      .groupBy(sql`1`)
      .having(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)}) > 0 or count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)}) > 0`)
      .orderBy(sql`2 desc`, sql`1`),
  ]);
  // Daily business snapshot: leasing vs rental fleet, by client and by city.
  // Running = deployed; under repair / breakdown = unfit.
  const fleetCount = {
    total: n(sql`count(*)`),
    running: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
    repair: n(sql`count(*) filter (where ${vehicles.condition} = 'unfit')`),
  };
  const snapshotPromise = Promise.all([
    db
      .select({ model: vehicles.businessModel, ...fleetCount })
      .from(vehicles)
      .where(sql`${vehicles.businessModel} is not null`)
      .groupBy(vehicles.businessModel),
    db
      .select({ client: sql<string>`coalesce(nullif(trim(${vehicles.client}), ''), 'No client')`, ...fleetCount })
      .from(vehicles)
      .where(eq(vehicles.businessModel, "leasing"))
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`, sql`1`),
    db
      .select({
        city: sql<string>`coalesce(${cities.name}, 'Not recorded')`,
        ...fleetCount,
        // Rental is split into 3W and 2W.
        total2w: n(sql`count(*) filter (where ${vehicles.category} = '2w')`),
        running2w: n(sql`count(*) filter (where ${vehicles.category} = '2w' and ${vehicles.deploymentStatus} = 'deployed')`),
        repair2w: n(sql`count(*) filter (where ${vehicles.category} = '2w' and ${vehicles.condition} = 'unfit')`),
      })
      .from(vehicles)
      .leftJoin(cities, eq(cities.id, vehicles.cityId))
      .where(eq(vehicles.businessModel, "renting"))
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`, sql`1`),
  ]);
  const fromHub = alias(hubs, "from_hub");
  const toHub = alias(hubs, "to_hub");
  const toCity = alias(cities, "to_city");

  const [
    [fleet],
    [changes],
    cityRows,
    [driverRow],
    [assignRow],
    [mv],
    mvList,
    [tk],
    tkCities,
    tkResolved,
    [ex],
    exCities,
    [exMonth],
    exMonthCities,
    [health],
    syncs,
  ] = await Promise.all([
    // Fleet: where things stand now.
    db
      .select({
        total: n(sql`count(*)`),
        deployed: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
        deployedRenting: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.businessModel} = 'renting')`),
        deployedLeasing: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.businessModel} = 'leasing')`),
        idle: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle')`),
        idleFit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'fit')`),
        idleUnfit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'unfit')`),
        unfit: n(sql`count(*) filter (where ${vehicles.condition} = 'unfit')`),
        needsReview: n(sql`count(*) filter (where ${vehicles.registrationStatus} = 'needs_review' or ${vehicles.category} is null)`),
      })
      .from(vehicles),
    // Fleet: what changed on the day (from the status history; new records not counted).
    db
      .select({
        becameDeployed: n(sql`count(*) filter (where ${vehicleStatusHistory.field} = 'deployment_status' and ${vehicleStatusHistory.newValue} = 'deployed')`),
        becameIdle: n(sql`count(*) filter (where ${vehicleStatusHistory.field} = 'deployment_status' and ${vehicleStatusHistory.newValue} = 'idle')`),
        becameUnfit: n(sql`count(*) filter (where ${vehicleStatusHistory.field} = 'condition' and ${vehicleStatusHistory.newValue} = 'unfit')`),
        becameFit: n(sql`count(*) filter (where ${vehicleStatusHistory.field} = 'condition' and ${vehicleStatusHistory.newValue} = 'fit')`),
        relocated: n(sql`count(*) filter (where ${vehicleStatusHistory.field} = 'location')`),
      })
      .from(vehicleStatusHistory)
      .where(and(onDay(vehicleStatusHistory.changedAt, day), sql`${vehicleStatusHistory.oldValue} is not null`)),
    // City-wise fleet (biggest first).
    db
      .select({
        city: sql<string>`coalesce(${cities.name}, 'Not recorded')`,
        total: n(sql`count(*)`),
        deployed: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
        idle: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle')`),
        unfit: n(sql`count(*) filter (where ${vehicles.condition} = 'unfit')`),
      })
      .from(vehicles)
      .leftJoin(cities, eq(cities.id, vehicles.cityId))
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`),
    db
      .select({
        active: n(sql`count(*) filter (where ${drivers.status} = 'active')`),
        active3w: n(sql`count(*) filter (where ${drivers.status} = 'active' and ${drivers.category} = '3w')`),
        active2w: n(sql`count(*) filter (where ${drivers.status} = 'active' and ${drivers.category} = '2w')`),
        inactive: n(sql`count(*) filter (where ${drivers.status} = 'inactive')`),
      })
      .from(drivers),
    db
      .select({
        onVehicleNow: n(sql`count(*) filter (where ${vehicleAssignments.unassignedAt} is null)`),
        assignedToday: n(sql`count(*) filter (where ${onDay(vehicleAssignments.assignedAt, day)})`),
        unassignedToday: n(sql`count(*) filter (where ${vehicleAssignments.unassignedAt} is not null and ${onDay(vehicleAssignments.unassignedAt, day)})`),
      })
      .from(vehicleAssignments),
    // Movements.
    db
      .select({
        requested: n(sql`count(*) filter (where ${onDay(vehicleMovements.createdAt, day)})`),
        approved: n(sql`count(*) filter (where ${movementApprovals.decision} = 'approved' and ${onDay(movementApprovals.decidedAt, day)})`),
        rejected: n(sql`count(*) filter (where ${movementApprovals.decision} = 'rejected' and ${onDay(movementApprovals.decidedAt, day)})`),
        dispatched: n(sql`count(*) filter (where ${vehicleMovements.dispatchedAt} is not null and ${onDay(vehicleMovements.dispatchedAt, day)})`),
        completed: n(sql`count(*) filter (where ${vehicleMovements.arrivedAt} is not null and ${onDay(vehicleMovements.arrivedAt, day)})`),
        pendingNow: n(sql`count(*) filter (where ${vehicleMovements.status} = 'pending_approval')`),
        approvedNotMoved: n(sql`count(*) filter (where ${vehicleMovements.status} = 'approved')`),
        inTransitNow: n(sql`count(*) filter (where ${vehicleMovements.status} = 'in_transit')`),
        oldestPendingDays: sql<number | null>`max(extract(day from now() - ${vehicleMovements.createdAt})) filter (where ${vehicleMovements.status} = 'pending_approval')`.mapWith(
          (v) => (v === null ? null : Number(v)),
        ),
      })
      .from(vehicleMovements)
      .leftJoin(movementApprovals, eq(movementApprovals.movementId, vehicleMovements.id)),
    // Movements raised on the day, one line each.
    db
      .select({
        seq: vehicleMovements.seq,
        type: vehicleMovements.movementType,
        status: vehicleMovements.status,
        chassis: vehicles.chassisNo,
        from: fromHub.name,
        to: sql<string>`${toHub.name} || ', ' || ${toCity.name}`,
      })
      .from(vehicleMovements)
      .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
      .leftJoin(fromHub, eq(fromHub.id, vehicleMovements.fromHubId))
      .innerJoin(toHub, eq(toHub.id, vehicleMovements.toHubId))
      .innerJoin(toCity, eq(toCity.id, vehicleMovements.toCityId))
      .where(onDay(vehicleMovements.createdAt, day))
      .orderBy(vehicleMovements.seq)
      .limit(25),
    // Service tickets.
    db
      .select({
        raised: n(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)})`),
        resolved: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)})`),
        // Of those: raised that same day vs. older tickets finally closed.
        resolvedSameDay: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)} and ${onDay(serviceTickets.submittedAt, day)})`),
        openNow: n(sql`count(*) filter (where ${serviceTickets.status} = 'open')`),
        inProgressNow: n(sql`count(*) filter (where ${serviceTickets.status} = 'in_progress')`),
        raisedMonth: n(sql`count(*) filter (where ${inMonthOf(serviceTickets.submittedAt, day)})`),
        resolvedMonth: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${inMonthOf(serviceTickets.resolvedAt, day)})`),
        olderThan3Days: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved' and ${serviceTickets.submittedAt} < now() - interval '3 days')`),
      })
      .from(serviceTickets)
      .where(rentalTickets),
    db
      .select({
        city: sql<string>`coalesce(nullif(trim(${serviceTickets.cityText}), ''), 'Not given')`,
        raised: n(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)})`),
        resolved: n(sql`count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)})`),
        open: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
      })
      .from(serviceTickets)
      .where(rentalTickets)
      .groupBy(sql`1`)
      .having(sql`count(*) filter (where ${onDay(serviceTickets.submittedAt, day)}) > 0 or count(*) filter (where ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)}) > 0`)
      .orderBy(sql`2 desc`, sql`1`),
    // Every ticket resolved on the day (service record), oldest raised first.
    db
      .select({
        id: serviceTickets.id,
        ticketNo: serviceTickets.ticketNo,
        vehicle: sql<string>`coalesce(${serviceTickets.registrationText}, ${serviceTickets.chassisText}, '-')`,
        city: sql<string>`coalesce(nullif(trim(${serviceTickets.cityText}), ''), '-')`,
        hub: serviceTickets.hubText,
        issue: serviceTickets.issueTypes,
        technician: serviceTickets.technicianName,
        submittedAt: serviceTickets.submittedAt,
        resolvedAt: serviceTickets.resolvedAt,
        daysOpen: n(sql`greatest(0, (${serviceTickets.resolvedAt} at time zone 'Asia/Kolkata')::date - (${serviceTickets.submittedAt} at time zone 'Asia/Kolkata')::date)`),
      })
      .from(serviceTickets)
      .where(sql`${rentalTickets} and ${serviceTickets.resolvedAt} is not null and ${onDay(serviceTickets.resolvedAt, day)}`)
      .orderBy(serviceTickets.submittedAt)
      .limit(200),
    // Expenses.
    db
      .select({
        submitted: n(sql`count(*) filter (where ${onDay(expenses.submittedAt, day)})`),
        submittedAmount: n(sql`coalesce(sum(${expenses.amount}) filter (where ${onDay(expenses.submittedAt, day)}), 0)`),
        approved: n(sql`count(*) filter (where ${expenses.status} = 'approved' and ${expenses.decidedAt} is not null and ${onDay(expenses.decidedAt, day)})`),
        approvedAmount: n(
          sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved' and ${expenses.decidedAt} is not null and ${onDay(expenses.decidedAt, day)}), 0)`,
        ),
        rejected: n(sql`count(*) filter (where ${expenses.status} = 'rejected' and ${expenses.decidedAt} is not null and ${onDay(expenses.decidedAt, day)})`),
        pendingNow: n(sql`count(*) filter (where ${expenses.status} = 'pending')`),
        pendingAmountNow: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'pending'), 0)`),
        monthAmount: n(sql`coalesce(sum(${expenses.amount}) filter (where ${inMonthOf(expenses.submittedAt, day)}), 0)`),
        needsReview: n(sql`count(*) filter (where ${expenses.amountNeedsReview} and ${expenses.status} = 'pending')`),
      })
      .from(expenses),
    db
      .select({
        city: sql<string>`coalesce(${expenses.city}, 'Not given')`,
        count: n(sql`count(*)`),
        amount: n(sql`coalesce(sum(${expenses.amount}), 0)`),
      })
      .from(expenses)
      .where(onDay(expenses.submittedAt, day))
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
    // Expenses of the month so far (by month of the expense), and how much was approved.
    db
      .select({
        count: n(sql`count(*)`),
        amount: n(sql`coalesce(sum(${expenses.amount}), 0)`),
        approvedCount: n(sql`count(*) filter (where ${expenses.status} = 'approved')`),
        approved: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved'), 0)`),
        pendingCount: n(sql`count(*) filter (where ${expenses.status} = 'pending')`),
        pending: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'pending'), 0)`),
        rejectedCount: n(sql`count(*) filter (where ${expenses.status} = 'rejected')`),
        rejected: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'rejected'), 0)`),
      })
      .from(expenses)
      .where(expenseInMonth(day)),
    db
      .select({
        city: sql<string>`coalesce(${expenses.city}, 'Not given')`,
        count: n(sql`count(*)`),
        amount: n(sql`coalesce(sum(${expenses.amount}), 0)`),
        approved: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'approved'), 0)`),
        pending: n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = 'pending'), 0)`),
      })
      .from(expenses)
      .where(expenseInMonth(day))
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
    db
      .select({ failedEmails: n(sql`count(*) filter (where ${emailOutbox.status} = 'failed')`) })
      .from(emailOutbox),
    getSettings(db, [SETTING_KEYS.vehicleSheetLastSync, SETTING_KEYS.ticketSheetLastSync, SETTING_KEYS.expenseSheetLastSync]),
  ]);

  const leasing = await leasingPromise;
  const [byModel, leaseClients, rentalCities] = await snapshotPromise;
  const targets = await targetsPromise;
  const fitness = await fitnessPromise;

  const syncAt = (raw: string | null) => {
    try {
      const at = raw ? (JSON.parse(raw) as { finishedAt?: string; at?: string; startedAt?: string }) : null;
      return at?.finishedAt ?? at?.at ?? at?.startedAt ?? null;
    } catch {
      return null;
    }
  };

  return {
    day,
    isToday: day === istDay(),
    generatedAt: new Date().toISOString(),
    fleet: { ...fleet, ...changes, utilisation: fleet.total ? Math.round((fleet.deployed / fleet.total) * 100) : 0 },
    cities: cityRows,
    // No 3W / 2W driver data yet: count the default rental drivers instead.
    drivers: {
      ...driverRow,
      ...assignRow,
      active: driverRow.active + (driverRow.active3w === 0 ? RENTAL_3W_DRIVERS_DEFAULT : 0) + (driverRow.active2w === 0 ? RENTAL_2W_DRIVERS_DEFAULT : 0),
      active3w: driverRow.active3w || RENTAL_3W_DRIVERS_DEFAULT,
      active2w: driverRow.active2w || RENTAL_2W_DRIVERS_DEFAULT,
    },
    movements: {
      ...mv,
      list: mvList.map((m) => ({
        no: movementNo(m.seq),
        type: MOVEMENT_TYPE_LABEL[m.type as MovementType],
        status: MOVEMENT_STATUS_LABEL[m.status as MovementStatus],
        chassis: m.chassis,
        from: m.from ?? "Not recorded",
        to: m.to,
      })),
    },
    tickets: { ...tk, resolvedEarlier: tk.resolved - tk.resolvedSameDay, cities: tkCities, resolvedList: tkResolved },
    leasingTickets: { ...leasing[0][0], cities: leasing[1] },
    expenses: {
      ...ex,
      cities: exCities,
      month: {
        ...exMonth,
        label: new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: TZ, month: "long", year: "numeric" }),
        from: `${day.slice(0, 8)}01`,
        to: day,
        approvedPct: exMonth.amount > 0 ? Math.round((exMonth.approved / exMonth.amount) * 100) : 0,
        cities: exMonthCities,
      },
    },
    health: {
      ...health,
      vehicleSync: syncAt(syncs[SETTING_KEYS.vehicleSheetLastSync]),
      ticketSync: syncAt(syncs[SETTING_KEYS.ticketSheetLastSync]),
      expenseSync: syncAt(syncs[SETTING_KEYS.expenseSheetLastSync]),
    },
    targets,
    fitness,
    snapshot: businessSnapshot(day, byModel, leaseClients, rentalCities, targets),
  };
}

type FleetLine = { total: number; running: number; repair: number };

// The "Daily Business Snapshot" at the top of the end-of-day email.
// Leasing revenue: running leased vehicles x monthly lease / 30 per day, and
// per day x days gone for the month to date. Rental revenue: logins x rent
// from the Daily Target sheet (NCR / Bangalore rates, half on Sundays).
function businessSnapshot(
  day: string,
  byModel: (FleetLine & { model: string | null })[],
  leaseClients: (FleetLine & { client: string })[],
  rentalCities: (FleetLine & { city: string; total2w: number; running2w: number; repair2w: number })[],
  targets: Awaited<ReturnType<typeof targetsSummaryFor>>,
) {
  const none: FleetLine = { total: 0, running: 0, repair: 0 };
  const leasing = byModel.find((r) => r.model === "leasing") ?? none;
  // Rental counts only the cities where rental runs.
  const skip = new Set(RENTAL_SNAPSHOT_EXCLUDED_CITIES.map((c) => c.toLowerCase()));
  const rentalRun = rentalCities.filter((c) => !skip.has(c.city.toLowerCase()));
  const add = (k: keyof FleetLine | "total2w" | "running2w" | "repair2w") => rentalRun.reduce((t, c) => t + c[k], 0);
  const rental: FleetLine = { total: add("total"), running: add("running"), repair: add("repair") };
  // 2W counted as such; everything else on rental is 3W.
  const w2: FleetLine = { total: add("total2w"), running: add("running2w"), repair: add("repair2w") };
  const w3: FleetLine = { total: rental.total - w2.total, running: rental.running - w2.running, repair: rental.repair - w2.repair };
  const leasePerDay = Math.round((leasing.running * LEASE_RENT_PER_MONTH) / LEASE_DAYS_PER_MONTH);
  const daysGone = Number(day.slice(8, 10));
  const lr = targets?.lastResult ?? null;
  const rentalMonth = targets ? targets.month.actualRevenue + targets.month.noTargetRevenue : null;
  // Rental rate for the projection: the rate card averaged over where rental
  // vehicles run today (NCR 550, Bangalore 600); NCR when nothing is running.
  const rated = rentalRun.filter((c) => c.running > 0 && rentPerDay(c.city));
  const ratedRunning = rated.reduce((t, c) => t + c.running, 0);
  const rentalRate = ratedRunning ? Math.round(rated.reduce((t, c) => t + c.running * rentPerDay(c.city)!, 0) / ratedRunning) : NCR_RENT;
  const leaseProjected = LEASING_TARGET_VEHICLES * LEASE_RENT_PER_MONTH;
  const rentalProjected = RENTAL_TARGET_VEHICLES * rentalRate * RENTAL_WORKING_DAYS;
  const leaseMtd = leasePerDay * daysGone;
  return {
    projection: {
      month: new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: TZ, month: "long", year: "numeric" }),
      leasing: { vehicles: LEASING_TARGET_VEHICLES, rate: LEASE_RENT_PER_MONTH, projected: leaseProjected, done: leaseMtd },
      rental: { vehicles: RENTAL_TARGET_VEHICLES, rate: rentalRate, days: RENTAL_WORKING_DAYS, projected: rentalProjected, done: rentalMonth },
      projected: leaseProjected + rentalProjected,
      done: leaseMtd + (rentalMonth ?? 0),
    },
    leasing: {
      ...leasing,
      ratePerMonth: LEASE_RENT_PER_MONTH,
      perDay: leasePerDay,
      monthToDate: leasePerDay * daysGone,
      perMonth: leasing.running * LEASE_RENT_PER_MONTH,
      clients: leaseClients.map((c) => ({ ...c, perMonth: c.running * LEASE_RENT_PER_MONTH })),
    },
    rental: {
      ...rental,
      w3,
      w2,
      // Latest day the sheet has logins for (usually yesterday); null without the sheet.
      revenueDay: lr ? lr.day : null,
      revenue: lr ? lr.actualRevenue : null,
      logins: lr ? lr.achieved : null,
      monthToDate: rentalMonth,
      cities: rentalRun.map((c) => ({ ...c, rentPerDay: rentPerDay(c.city) })),
    },
    total: leasing.total + rental.total,
    running: leasing.running + rental.running,
    repair: leasing.repair + rental.repair,
    revenueDay: leasePerDay + (lr?.actualRevenue ?? 0),
    revenueMonth: leasePerDay * daysGone + (rentalMonth ?? 0),
  };
}

// Day-by-day counts for the trend table on the Reports page (oldest first).
export async function dailyTrend(endDay: string, days = 14) {
  const series = sql`generate_series(${endDay}::date - ${days - 1}::int, ${endDay}::date, interval '1 day')`;
  const local = (col: AnyColumn) => sql`(${col} at time zone 'Asia/Kolkata')::date`;
  const rows = await db.execute<{
    day: string;
    tickets_raised: number;
    tickets_resolved: number;
    leasing_raised: number;
    leasing_resolved: number;
    movements: number;
    movements_done: number;
    expenses: number;
    expense_amount: string;
  }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day,
      (select count(*) from ${serviceTickets} where ${rentalTickets} and ${local(serviceTickets.submittedAt)} = d::date)::int as tickets_raised,
      (select count(*) from ${serviceTickets} where ${rentalTickets} and ${serviceTickets.resolvedAt} is not null and ${local(serviceTickets.resolvedAt)} = d::date)::int as tickets_resolved,
      (select count(*) from ${serviceTickets} where ${leasingTickets} and ${local(serviceTickets.submittedAt)} = d::date)::int as leasing_raised,
      (select count(*) from ${serviceTickets} where ${leasingTickets} and ${serviceTickets.resolvedAt} is not null and ${local(serviceTickets.resolvedAt)} = d::date)::int as leasing_resolved,
      (select count(*) from ${vehicleMovements} where ${local(vehicleMovements.createdAt)} = d::date)::int as movements,
      (select count(*) from ${vehicleMovements} where ${vehicleMovements.arrivedAt} is not null and ${local(vehicleMovements.arrivedAt)} = d::date)::int as movements_done,
      (select count(*) from ${expenses} where ${local(expenses.submittedAt)} = d::date)::int as expenses,
      (select coalesce(sum(${expenses.amount}), 0) from ${expenses} where ${local(expenses.submittedAt)} = d::date) as expense_amount
    from ${series} as d
    order by d
  `);
  return [...rows].map((r) => ({
    day: r.day,
    ticketsRaised: Number(r.tickets_raised),
    ticketsResolved: Number(r.tickets_resolved),
    leasingRaised: Number(r.leasing_raised),
    leasingResolved: Number(r.leasing_resolved),
    movements: Number(r.movements),
    movementsDone: Number(r.movements_done),
    expenses: Number(r.expenses),
    expenseAmount: Number(r.expense_amount),
  }));
}

