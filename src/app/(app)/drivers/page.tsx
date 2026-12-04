import { asc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { cities, drivers, hubs } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { BUSINESS_MODELS, BUSINESS_MODEL_LABEL, CATEGORIES, CATEGORY_LABEL, DRIVER_STATUSES, DRIVER_STATUS_LABEL } from "@/lib/constants";
import { driverFilters } from "@/lib/filters/drivers";
import { DownloadButton } from "@/components/download-button";
import { getCities, getHubs } from "@/lib/masters";
import { can } from "@/lib/permissions";
import { driverStats } from "@/lib/stats";
import { pageNumber, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { DriversShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

export default async function DriversPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("drivers");
  const sp = await searchParams;
  const { f, where } = driverFilters(sp);
  const page = pageNumber(sp.page);

  const [[{ total }], rows, cityList, hubList, stats] = await Promise.all([
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(drivers).where(where),
    db
      .select({ d: drivers, cityName: cities.name, hubName: hubs.name })
      .from(drivers)
      .leftJoin(cities, eq(cities.id, drivers.cityId))
      .leftJoin(hubs, eq(hubs.id, drivers.hubId))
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
        {can(user, "drivers", "export") ? <DownloadButton href="/drivers/export" params={f} /> : null}
        {can(user, "drivers", "create") ? (
          <Link href="/drivers/new" className={buttonVariants()}>
            Add driver
          </Link>
        ) : null}
      </PageHeader>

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
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ d, cityName, hubName }) => (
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

      <Suspense fallback={<DeckPanelSkeleton />}>
        <DriversShowcase />
      </Suspense>
    </div>
  );
}
