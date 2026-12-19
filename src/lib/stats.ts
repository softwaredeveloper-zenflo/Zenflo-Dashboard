// Every dashboard number is recalculated from the records on each request.
// There are no stored counters anywhere in the schema.
import { and, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { RENTAL_2W_DRIVERS_DEFAULT, RENTAL_3W_DRIVERS_DEFAULT } from "@/lib/constants";
import { cities, drivers, expenses, serviceTickets, vehicleAssignments, vehicleMovements, vehicles } from "@/db/schema";

const n = (expr: SQL) => sql<number>`${expr}`.mapWith(Number);

export async function vehicleStats() {
  const [r] = await db
    .select({
      total: n(sql`count(*)`),
      deployed: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
      renting: n(sql`count(*) filter (where ${vehicles.businessModel} = 'renting')`),
      leasing: n(sql`count(*) filter (where ${vehicles.businessModel} = 'leasing')`),
      deployedRenting: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.businessModel} = 'renting')`),
      deployedLeasing: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.businessModel} = 'leasing')`),
      deployedUnmapped: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.businessModel} is null)`),
      idle: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle')`),
      idleFit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'fit')`),
      idleUnfit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'unfit')`),
      registered: n(sql`count(*) filter (where ${vehicles.registrationStatus} = 'registered')`),
      notRegistered: n(sql`count(*) filter (where ${vehicles.registrationStatus} = 'not_registered')`),
      needsReview: n(sql`count(*) filter (where ${vehicles.registrationStatus} = 'needs_review' or ${vehicles.category} is null)`),
      fit: n(sql`count(*) filter (where ${vehicles.condition} = 'fit')`),
      unfit: n(sql`count(*) filter (where ${vehicles.condition} = 'unfit')`),
      deployedUnfit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicles.condition} = 'unfit')`),
      cat2w: n(sql`count(*) filter (where ${vehicles.category} = '2w')`),
      cat3w: n(sql`count(*) filter (where ${vehicles.category} = '3w')`),
    })
    .from(vehicles);
  return r;
}

export async function driverStats() {
  // The two counts are independent: run them together (one round trip, not two).
  const [[r], [renting]] = await Promise.all([driverCounts(), driversOnRenting()]);
  // No 3W / 2W driver data yet: count the default rental drivers instead
  // (300 3W, 10 2W). Real data replaces each default as soon as it exists.
  const add3w = r.active3w === 0 ? RENTAL_3W_DRIVERS_DEFAULT : 0;
  const add2w = r.active2w === 0 ? RENTAL_2W_DRIVERS_DEFAULT : 0;
  const k = add3w + add2w;
  return {
    ...r,
    total: r.total + k,
    active: r.active + k,
    active3w: r.active3w + add3w,
    active2w: r.active2w + add2w,
    onRenting: renting.total + k,
    provisional: k > 0,
  };
}

function driverCounts() {
  return db
    .select({
      total: n(sql`count(*)`),
      active: n(sql`count(*) filter (where ${drivers.status} = 'active')`),
      active2w: n(sql`count(*) filter (where ${drivers.status} = 'active' and ${drivers.category} = '2w')`),
      active3w: n(sql`count(*) filter (where ${drivers.status} = 'active' and ${drivers.category} = '3w')`),
      inactive: n(sql`count(*) filter (where ${drivers.status} = 'inactive')`),
      inactive2w: n(sql`count(*) filter (where ${drivers.status} = 'inactive' and ${drivers.category} = '2w')`),
      inactive3w: n(sql`count(*) filter (where ${drivers.status} = 'inactive' and ${drivers.category} = '3w')`),
    })
    .from(drivers);
}

// "On Renting" = the driver's own record says Renting, OR the driver is
// currently assigned to a Renting vehicle. Each driver is counted once.
function driversOnRenting() {
  return db
    .select({ total: n(sql`count(distinct ${drivers.id})`) })
    .from(drivers)
    .leftJoin(vehicleAssignments, and(eq(vehicleAssignments.driverId, drivers.id), isNull(vehicleAssignments.unassignedAt)))
    .leftJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
    .where(or(eq(drivers.businessModel, "renting"), eq(vehicles.businessModel, "renting")));
}

export async function movementStats() {
  const [r] = await db
    .select({
      pending: n(sql`count(*) filter (where ${vehicleMovements.status} = 'pending_approval')`),
      approved: n(sql`count(*) filter (where ${vehicleMovements.status} = 'approved')`),
      inTransit: n(sql`count(*) filter (where ${vehicleMovements.status} = 'in_transit')`),
    })
    .from(vehicleMovements);
  return r;
}

// Ticket counts for one service: rental (default) or leasing.
export async function ticketStats(service: "rental" | "leasing" = "rental", where?: SQL) {
  const [r] = await db
    .select({
      issued: n(sql`count(*)`),
      resolved: n(sql`count(*) filter (where ${serviceTickets.status} = 'resolved')`),
      open: n(sql`count(*) filter (where ${serviceTickets.status} = 'open')`),
      inProgress: n(sql`count(*) filter (where ${serviceTickets.status} = 'in_progress')`),
    })
    .from(serviceTickets)
    .where(and(eq(serviceTickets.service, service), where));
  return r;
}

// Vehicle count per category (2W / 3W) and variant (Box, Loader, ...),
// biggest first, for the dashboard's Fleet overview.
export async function vehiclesByVariant() {
  return db
    .select({
      category: vehicles.category,
      variant: sql<string | null>`nullif(trim(${vehicles.variant}), '')`,
      total: n(sql`count(*)`),
      fit: n(sql`count(*) filter (where ${vehicles.condition} = 'fit')`),
      unfit: n(sql`count(*) filter (where ${vehicles.condition} = 'unfit')`),
    })
    .from(vehicles)
    .groupBy(vehicles.category, sql`2`)
    .orderBy(sql`3 desc`);
}

export async function vehiclesByCity(limit = 10) {
  const total = n(sql`count(*)`);
  return db
    .select({
      cityId: cities.id,
      city: sql<string>`coalesce(${cities.name}, 'No city')`,
      deployed: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
      idle: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle')`),
      total,
    })
    .from(vehicles)
    .leftJoin(cities, eq(cities.id, vehicles.cityId))
    .groupBy(cities.id, cities.name)
    .orderBy(desc(sql`count(*)`))
    .limit(limit);
}

// Expenses for the dashboard: everything, plus this calendar month (India time).
export async function expenseStats() {
  const monthStart = sql`date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date`;
  const amount = (filter: SQL) => sql<number>`coalesce(sum(${expenses.amount}) filter (where ${filter}), 0)`.mapWith(Number);
  const [r] = await db
    .select({
      pendingCount: n(sql`count(*) filter (where ${expenses.status} = 'pending')`),
      pendingAmount: amount(sql`${expenses.status} = 'pending'`),
      monthAmount: amount(sql`${expenses.expenseDate} >= ${monthStart}`),
      monthCount: n(sql`count(*) filter (where ${expenses.expenseDate} >= ${monthStart})`),
      approvedMonth: amount(sql`${expenses.status} = 'approved' and ${expenses.expenseDate} >= ${monthStart}`),
      total: amount(sql`true`),
    })
    .from(expenses);
  return r;
}

// Things someone should act on, for the dashboard's "Needs attention" tile.
// Ticket / vehicle mismatches: tickets never change a vehicle's condition, so
// these show where the two records disagree and need a manual update.
export async function attentionStats() {
  const [r] = await db
    .select({
      openOnFit: n(sql`count(distinct ${vehicles.id}) filter (where ${serviceTickets.status} in ('open','in_progress') and ${vehicles.condition} = 'fit')`),
      resolvedStillUnfit: n(sql`count(distinct ${vehicles.id}) filter (where ${serviceTickets.status} = 'resolved' and ${vehicles.condition} = 'unfit' and not exists (select 1 from ${serviceTickets} t2 where t2.vehicle_id = ${vehicles.id} and t2.status in ('open','in_progress')))`),
      staleTickets: n(sql`count(*) filter (where ${serviceTickets.status} in ('open','in_progress') and ${serviceTickets.submittedAt} < now() - interval '7 days')`),
    })
    .from(serviceTickets)
    .innerJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
    .where(eq(serviceTickets.service, "rental"));
  return r;
}
