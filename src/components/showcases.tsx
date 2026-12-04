// One 3D panel per module, shown at the end of each module page. Each loads
// its own figures inside <Suspense>, so the page's list never waits for it.
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { cities, drivers, expenses, serviceTickets, users, vehicleAssignments, vehicleMovements, vehicles } from "@/db/schema";
import { driverStats, ticketStats, vehicleStats } from "@/lib/stats";
import { DeckPanel } from "./viz3d/panel";
import { Pipeline3D } from "./viz3d/pipeline";
import { Ring3D } from "./viz3d/ring";
import { Skyline3D } from "./viz3d/skyline";
import { Slab3D } from "./viz3d/slab";

const n = (expr: SQL) => sql<number>`${expr}`.mapWith(Number);
const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

// ---------- Vehicles: the whole fleet as one 3D slab + registration ring ----------
export async function VehiclesShowcase() {
  const v = await vehicleStats();
  return (
    <DeckPanel eyebrow="Fleet status · live" title="The whole fleet at a glance" hint="Each block's length is its share of the fleet. Click a block to open those vehicles.">
      <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Slab3D
          parts={[
            { label: "Deployed · Renting", value: v.deployedRenting, tone: "sky", href: "/vehicles?deployment=deployed&model=renting" },
            { label: "Deployed · Leasing", value: v.deployedLeasing, tone: "violet", href: "/vehicles?deployment=deployed&model=leasing" },
            { label: "Deployed · no model", value: v.deployedUnmapped, tone: "slate", href: "/vehicles?deployment=deployed" },
            { label: "Idle · Fit", value: v.idleFit, tone: "emerald", href: "/vehicles?deployment=idle&condition=fit" },
            { label: "Idle · Unfit", value: v.idleUnfit, tone: "red", href: "/vehicles?deployment=idle&condition=unfit" },
          ]}
        />
        <Ring3D small tone="sky" percent={v.total ? (v.registered / v.total) * 100 : 0} label="Registered" sub={`${num(v.registered)} of ${num(v.total)}`} />
      </div>
    </DeckPanel>
  );
}

// ---------- Drivers: city skyline (active / inactive) + "on a vehicle" ring ----------
export async function DriversShowcase() {
  const [d, byCity, [{ onVehicle }]] = await Promise.all([
    driverStats(),
    db
      .select({
        cityId: cities.id,
        city: sql<string>`coalesce(${cities.name}, 'No city')`,
        active: n(sql`count(*) filter (where ${drivers.status} = 'active')`),
        inactive: n(sql`count(*) filter (where ${drivers.status} = 'inactive')`),
      })
      .from(drivers)
      .leftJoin(cities, eq(cities.id, drivers.cityId))
      .groupBy(cities.id, cities.name)
      .orderBy(desc(sql`count(*)`))
      .limit(10),
    db.select({ onVehicle: n(sql`count(*)`) }).from(vehicleAssignments).where(isNull(vehicleAssignments.unassignedAt)),
  ]);
  return (
    <DeckPanel eyebrow="Driver pool · live" title="Where the drivers are">
      {d.active + d.inactive === 0 ? (
        <p className="py-6 text-sm text-slate-400">No drivers added yet. Once drivers are added, each city shows here as a 3D tower of active and inactive drivers.</p>
      ) : (
        <div className="grid grid-cols-1 items-center gap-6 xl:grid-cols-[auto_minmax(0,1fr)]">
          <Ring3D tone="teal" percent={d.active ? (onVehicle / d.active) * 100 : 0} label="On a vehicle" sub={`${num(onVehicle)} of ${num(d.active)} active drivers`} />
          <Skyline3D
            compactView
            items={byCity.map((c) => ({ key: c.cityId ?? c.city, label: c.city, href: c.cityId ? `/drivers?city=${c.cityId}` : "/drivers", values: [c.active, c.inactive] }))}
            series={[
              { label: "Active", tone: "teal" },
              { label: "Inactive", tone: "amber" },
            ]}
          />
        </div>
      )}
    </DeckPanel>
  );
}

// ---------- Assignments: who is driving what ----------
export async function AssignmentsShowcase() {
  const [[r]] = await Promise.all([
    db
      .select({
        deployed: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed')`),
        deployedWithDriver: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'deployed' and ${vehicleAssignments.id} is not null)`),
        idleFit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'fit')`),
        idleUnfit: n(sql`count(*) filter (where ${vehicles.deploymentStatus} = 'idle' and ${vehicles.condition} = 'unfit')`),
      })
      .from(vehicles)
      .leftJoin(vehicleAssignments, and(eq(vehicleAssignments.vehicleId, vehicles.id), isNull(vehicleAssignments.unassignedAt))),
  ]);
  return (
    <DeckPanel eyebrow="Assignments · live" title="Which vehicles have a driver" hint="Idle and fit vehicles are ready for a new driver.">
      <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Slab3D
          parts={[
            { label: "Deployed · with driver", value: r.deployedWithDriver, tone: "teal" },
            { label: "Deployed · no driver", value: r.deployed - r.deployedWithDriver, tone: "amber", href: "/vehicles?deployment=deployed" },
            { label: "Idle · ready (fit)", value: r.idleFit, tone: "sky", href: "/vehicles?deployment=idle&condition=fit" },
            { label: "Idle · unfit", value: r.idleUnfit, tone: "red", href: "/vehicles?deployment=idle&condition=unfit" },
          ]}
        />
        <Ring3D small tone="teal" percent={r.deployed ? (r.deployedWithDriver / r.deployed) * 100 : 0} label="Deployed with a driver" sub={`${num(r.deployedWithDriver)} of ${num(r.deployed)}`} />
      </div>
    </DeckPanel>
  );
}

// ---------- Movements (and Approvals): the request pipeline ----------
export async function MovementsShowcase() {
  const [m] = await db
    .select({
      pending: n(sql`count(*) filter (where ${vehicleMovements.status} = 'pending_approval')`),
      approved: n(sql`count(*) filter (where ${vehicleMovements.status} = 'approved')`),
      inTransit: n(sql`count(*) filter (where ${vehicleMovements.status} = 'in_transit')`),
      completed: n(sql`count(*) filter (where ${vehicleMovements.status} = 'completed')`),
      rejected: n(sql`count(*) filter (where ${vehicleMovements.status} = 'rejected')`),
    })
    .from(vehicleMovements);
  return (
    <DeckPanel eyebrow="Movement pipeline · live" title="Every request, stage by stage" hint="Platform height = how many are at that stage. Click a platform to open them.">
      <Pipeline3D
        label="Vehicle movements by stage"
        stages={[
          { label: "Awaiting approval", value: m.pending, tone: "amber", href: "/movements?status=pending_approval" },
          { label: "Approved", value: m.approved, tone: "indigo", href: "/movements?status=approved" },
          { label: "In transit", value: m.inTransit, tone: "sky", href: "/movements?status=in_transit" },
          { label: "Completed", value: m.completed, tone: "teal", href: "/movements?status=completed" },
          { label: "Rejected", value: m.rejected, tone: "red", href: "/movements?status=rejected", flow: false },
        ]}
      />
    </DeckPanel>
  );
}

// ---------- Service tickets: pipeline + city skyline ----------
export async function TicketsShowcase() {
  const [t, byCity] = await Promise.all([
    ticketStats(),
    db
      .select({
        city: sql<string>`coalesce(nullif(trim(${serviceTickets.cityText}), ''), 'Not given')`,
        open: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
        resolved: n(sql`count(*) filter (where ${serviceTickets.status} = 'resolved')`),
      })
      .from(serviceTickets)
      .groupBy(sql`1`)
      .orderBy(desc(sql`count(*)`))
      .limit(10),
  ]);
  const rate = t.issued ? Math.round((t.resolved / t.issued) * 100) : 0;
  return (
    <DeckPanel eyebrow="Service desk · live" title="Tickets flowing to resolution" hint={`${rate}% of all tickets resolved`}>
      <Pipeline3D
        label="Service tickets by status"
        stages={[
          { label: "Open", value: t.open, tone: "amber", href: "/tickets?status=open" },
          { label: "In progress", value: t.inProgress, tone: "sky", href: "/tickets?status=in_progress" },
          { label: "Resolved", value: t.resolved, tone: "teal", href: "/tickets?status=resolved" },
        ]}
      />
      {byCity.length ? (
        <div className="mt-2 border-t border-white/10 pt-4">
          <p className="mb-1 text-sm font-medium text-slate-200">Tickets by city</p>
          <Skyline3D
            compactView
            items={byCity.map((c) => ({ key: c.city, label: c.city, href: c.city === "Not given" ? "/tickets" : `/tickets?city=${encodeURIComponent(c.city)}`, values: [c.resolved, c.open] }))}
            series={[
              { label: "Resolved", tone: "teal" },
              { label: "Still open", tone: "amber" },
            ]}
          />
        </div>
      ) : null}
    </DeckPanel>
  );
}

// ---------- Expenses: approval pipeline (amounts) + city skyline (rupees) ----------
export async function ExpensesShowcase() {
  const amount = (status: string) => n(sql`coalesce(sum(${expenses.amount}) filter (where ${expenses.status} = ${status}), 0)`);
  const count = (status: string) => n(sql`count(*) filter (where ${expenses.status} = ${status})`);
  const [[x], byCity] = await Promise.all([
    db
      .select({
        pending: count("pending"),
        approved: count("approved"),
        rejected: count("rejected"),
        pendingAmount: amount("pending"),
        approvedAmount: amount("approved"),
        rejectedAmount: amount("rejected"),
      })
      .from(expenses),
    db
      .select({
        city: sql<string>`coalesce(${expenses.city}, 'Not given')`,
        approved: amount("approved"),
        pending: amount("pending"),
      })
      .from(expenses)
      .groupBy(sql`1`)
      .orderBy(desc(sql`coalesce(sum(${expenses.amount}), 0)`))
      .limit(10),
  ]);
  return (
    <DeckPanel eyebrow="Expense approvals · live" title="Money waiting, approved and turned down" hint="Platform height = number of expenses; the amount is under each name.">
      <Pipeline3D
        label="Expenses by approval status"
        stages={[
          { label: "Pending approval", value: x.pending, note: rupees(x.pendingAmount), tone: "amber", href: "/expenses?status=pending" },
          { label: "Approved", value: x.approved, note: rupees(x.approvedAmount), tone: "teal", href: "/expenses?status=approved" },
          { label: "Rejected", value: x.rejected, note: rupees(x.rejectedAmount), tone: "red", href: "/expenses?status=rejected", flow: false },
        ]}
      />
      {byCity.length ? (
        <div className="mt-2 border-t border-white/10 pt-4">
          <p className="mb-1 text-sm font-medium text-slate-200">Amount by city</p>
          <Skyline3D
            compactView
            money
            items={byCity.map((c) => ({ key: c.city, label: c.city, href: c.city === "Not given" ? "/expenses" : `/expenses?city=${encodeURIComponent(c.city)}`, values: [c.approved, c.pending] }))}
            series={[
              { label: "Approved", tone: "teal" },
              { label: "Pending", tone: "amber" },
            ]}
          />
        </div>
      ) : null}
    </DeckPanel>
  );
}

// ---------- Users: who has which kind of account ----------
export async function UsersShowcase() {
  const [u] = await db
    .select({
      admins: n(sql`count(*) filter (where ${users.role} = 'admin' and ${users.isActive} and ${users.removedAt} is null)`),
      normal: n(sql`count(*) filter (where ${users.role} = 'user' and ${users.isActive} and ${users.removedAt} is null)`),
      inactive: n(sql`count(*) filter (where not ${users.isActive} and ${users.removedAt} is null)`),
      removed: n(sql`count(*) filter (where ${users.removedAt} is not null)`),
    })
    .from(users);
  const active = u.admins + u.normal;
  return (
    <DeckPanel eyebrow="Accounts · live" title="Who can sign in">
      <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Slab3D
          parts={[
            { label: "Admins", value: u.admins, tone: "violet" },
            { label: "Normal users", value: u.normal, tone: "sky" },
            { label: "Inactive", value: u.inactive, tone: "amber" },
            { label: "Removed", value: u.removed, tone: "slate" },
          ]}
        />
        <Ring3D small tone="violet" percent={active + u.inactive ? (active / (active + u.inactive)) * 100 : 0} label="Active accounts" sub={`${num(active)} can sign in`} />
      </div>
    </DeckPanel>
  );
}

// ---------- Reports: the last 14 days as a 3D activity skyline ----------
export function ReportsShowcase({ trend }: { trend: { day: string; ticketsRaised: number; movements: number; expenses: number }[] }) {
  const label = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return (
    <DeckPanel eyebrow="Activity · 14 days" title="Each day as a tower of activity" hint="Height = everything raised that day. Click a day to open its report.">
      <Skyline3D
        cols={7}
        maxHeight={150}
        scale={0.8}
        items={trend.map((d) => ({ key: d.day, label: label(d.day), href: `/reports?day=${d.day}`, values: [d.ticketsRaised, d.movements, d.expenses] }))}
        series={[
          { label: "Tickets raised", tone: "amber" },
          { label: "Movements", tone: "indigo" },
          { label: "Expenses", tone: "teal" },
        ]}
      />
    </DeckPanel>
  );
}

