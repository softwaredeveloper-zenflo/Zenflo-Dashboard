import { and, asc, eq, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { cities, drivers, hubs, vehicleAssignments, vehicles } from "@/db/schema";
import { syncDriverSheetNow } from "@/actions/driver-bulk";
import { SheetSync } from "@/components/sheet-sync";
import { driverSheetLink, syncDriversIfStale } from "@/lib/drivers/sheet-sync";
import { LiveRefresh } from "@/components/live-refresh";
import { requirePage } from "@/lib/auth";
import { BUSINESS_MODELS, BUSINESS_MODEL_LABEL, CATEGORIES, CATEGORY_LABEL, DRIVER_STATUSES, DRIVER_STATUS_LABEL } from "@/lib/constants";
import { driverFilters } from "@/lib/filters/drivers";
import { DownloadButton } from "@/components/download-button";
import { getCities, getHubs } from "@/lib/masters";
import { can } from "@/lib/permissions";
import { driverStats } from "@/lib/stats";
import { pageNumber, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

export default async function DriversPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("drivers");
  const sp = await searchParams;
  // Auto sync from the driver sheet (at most once a minute) before reading.
  const lastSync = await syncDriversIfStale();
  const { f, where } = driverFilters(sp);
  const page = pageNumber(sp.page);

  const [[{ total }], rows, cityList, hubList, stats] = await Promise.all([
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(drivers).where(where),
    db
      .select({ d: drivers, cityName: cities.name, hubName: hubs.name, vehicleId: vehicles.id, chassisNo: vehicles.chassisNo, registrationNo: vehicles.registrationNo })
      .from(drivers)
      .leftJoin(cities, eq(cities.id, drivers.cityId))
      .leftJoin(hubs, eq(hubs.id, drivers.hubId))
      // The vehicle the driver has now (one active assignment at most).
      .leftJoin(vehicleAssignments, and(eq(vehicleAssignments.driverId, drivers.id), isNull(vehicleAssignments.unassignedAt)))
      .leftJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
      .where(where)
      .orderBy(asc(drivers.name))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    getCities(),
    getHubs(),
    driverStats(),
  ]);
  const hubOptions = (f.city ? hubList.filter((h) => h.cityId === f.city) : hubList).map((h) => ({
    value: h.id,
    label: f.city ? h.name : `${h.cityName} / ${h.name}`,
  }));

  return (
    <div>
      <PageHeader title="Driver Management" description={`${stats.onRenting} on Renting, ${stats.active} active (${stats.active2w} 2W / ${stats.active3w} 3W), ${stats.inactive} inactive (${stats.inactive2w} 2W / ${stats.inactive3w} 3W)`}>
        <LiveRefresh seconds={60} />
        {can(user, "drivers", "export") ? <DownloadButton href="/drivers/export" params={f} /> : null}
        {can(user, "drivers", "create") ? (
          <>
            <Link href="/drivers/bulk" className={buttonVariants({ variant: "outline" })}>
              Bulk add drivers
            </Link>
            <Link href="/drivers/new" className={buttonVariants()}>
              Add driver
            </Link>
          </>
        ) : null}
      </PageHeader>

      {can(user, "drivers", "create") ? (
        <Card className="mb-5">
          <div className="space-y-2 px-6 py-3">
            <SheetSync last={lastSync} sheetUrl={driverSheetLink()} action={syncDriverSheetNow} noun="driver" issueHint="see the list below" />
            <p className="text-xs text-muted-foreground">Auto sync: the driver sheet is read every minute while this page is open, and every day on its own.</p>
            {lastSync?.ok ? (
              <p className="text-sm text-muted-foreground">
                From the driver sheet: {lastSync.assigned ?? 0} vehicle assignment(s) made in the last sync
                {lastSync.waiting ? ` · ${lastSync.waiting} vehicle(s) have a Driver ID but no driver name yet (added once the name is filled in)` : ""}.
              </p>
            ) : null}
            {lastSync?.problems?.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-amber-700">{lastSync.problems.length} row(s) need review</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                  {lastSync.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Card>
        <FilterBar basePath="/drivers">
          <SearchInput value={f.q} placeholder="Name, contact or Driver ID" />
          <FilterSelect name="city" label="City" value={f.city} options={cityList.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect name="hub" label="Hub" value={f.hub} options={hubOptions} />
          <FilterSelect name="category" label="Vehicle category" value={f.category} options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
          <FilterSelect name="status" label="Status" value={f.status} options={DRIVER_STATUSES.map((s) => ({ value: s, label: DRIVER_STATUS_LABEL[s] }))} />
          <FilterSelect name="model" label="Business model" value={f.model} options={BUSINESS_MODELS.map((b) => ({ value: b, label: BUSINESS_MODEL_LABEL[b] }))} />
        </FilterBar>
        {rows.length === 0 ? (
          <EmptyState
            title={where ? "No drivers match these filters" : "No drivers yet"}
            hint={where ? "Clear the filters to see all drivers." : "The vehicle Excel had no driver details, so drivers are added here."}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Driver ID</Th>
                <Th>Name</Th>
                <Th>Contact</Th>
                <Th>Category</Th>
                <Th>City</Th>
                <Th>Hub</Th>
                <Th>Business model</Th>
                <Th>Assigned vehicle</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ d, cityName, hubName, vehicleId, chassisNo, registrationNo }) => (
                <tr key={d.id} className="hover:bg-muted/40">
                  <Td className="font-mono text-xs">
                    <Link href={`/drivers/${d.id}`} className="font-medium text-primary hover:underline">
                      {d.driverCode}
                    </Link>
                  </Td>
                  <Td>{d.name}</Td>
                  <Td>{d.phone}</Td>
                  <Td>{CATEGORY_LABEL[d.category]}</Td>
                  <Td>{cityName ?? "-"}</Td>
                  <Td>{hubName ?? "-"}</Td>
                  <Td>
                    <StatusBadge value={d.businessModel} label={d.businessModel ? BUSINESS_MODEL_LABEL[d.businessModel] : undefined} />
                  </Td>
                  <Td className="font-mono text-xs">
                    {vehicleId ? (
                      <Link href={`/vehicles/${vehicleId}`} className="text-primary hover:underline">
                        {registrationNo ?? chassisNo}
                      </Link>
                    ) : (
                      <span className="font-sans text-muted-foreground">None</span>
                    )}
                  </Td>
                  <Td>
                    <StatusBadge value={d.status} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination basePath="/drivers" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>

    </div>
  );
}
