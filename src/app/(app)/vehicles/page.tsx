import { and, asc, eq, ilike, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { Pencil } from "lucide-react";
import Link from "next/link";
import { IotFilter } from "@/components/iot-filter";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { cities, hubs, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import {
  BUSINESS_MODELS,
  BUSINESS_MODEL_LABEL,
  CATEGORIES,
  CATEGORY_LABEL,
  CONDITIONS,
  CONDITION_LABEL,
  DEPLOYMENT_LABEL,
  DEPLOYMENT_STATUSES,
  REGISTRATION_LABEL,
  REGISTRATION_STATUSES,
  pick,
} from "@/lib/constants";
import { getCities, getHubs } from "@/lib/masters";
import { can } from "@/lib/permissions";
import { first, pageNumber, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { VehiclesShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { vehicleFilters } from "@/lib/filters/vehicles";
import { DownloadButton } from "@/components/download-button";
import { VehicleClassification, VehicleClassificationSkeleton } from "@/components/vehicle-classification";

export const dynamic = "force-dynamic";

// ?ticket=... views opened from the dashboard's "Needs attention" tile.
const TICKET_CHECK: Record<string, string> = {
  open: "vehicles with an open or in-progress service ticket.",
  open_on_fit: "vehicles with an open service ticket that are still marked Fit.",
  resolved_unfit: "vehicles whose service tickets are all resolved but are still marked Unfit.",
};
const PAGE_SIZE = 50;

export default async function VehiclesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("vehicles");
  const sp = await searchParams;
  const { f, where, baseWhere, category } = vehicleFilters(sp);
  const showIot = f.category === "2w" || Boolean(f.iot);
  const page = pageNumber(sp.page);
  const canEdit = can(user, "vehicles", "edit");
  // Link to this list with the current filters plus category / variant /
  // condition / deployment set by the classification table.
  const listLink = (o: { category: string; variant: string; condition?: string; deployment?: string }) => {
    const q = new URLSearchParams();
    const next = { ...f, category: o.category, variant: o.variant, condition: o.condition ?? "", deployment: o.deployment ?? f.deployment };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const str = q.toString();
    return str ? `/vehicles?${str}` : "/vehicles";
  };

  const [[{ total }], rows, cityList, hubList, leasingClients, variantList] = await Promise.all([
    db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(vehicles).where(where),
    db
      .select({
        id: vehicles.id,
        chassisNo: vehicles.chassisNo,
        registrationNo: vehicles.registrationNo,
        registrationStatus: vehicles.registrationStatus,
        category: vehicles.category,
        variant: vehicles.variant,
        iotNumber: vehicles.iotNumber,
        client: vehicles.client,
        businessModel: vehicles.businessModel,
        deploymentStatus: vehicles.deploymentStatus,
        condition: vehicles.condition,
        cityName: cities.name,
        hubName: hubs.name,
      })
      .from(vehicles)
      .leftJoin(cities, eq(cities.id, vehicles.cityId))
      .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
      .where(where)
      .orderBy(asc(vehicles.chassisNo))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    getCities(),
    getHubs(),
    db
      .selectDistinct({ client: vehicles.client })
      .from(vehicles)
      .where(and(eq(vehicles.businessModel, "leasing"), isNotNull(vehicles.client), sql`trim(${vehicles.client}) <> ''`))
      .orderBy(asc(vehicles.client)),
    db
      .selectDistinct({ variant: sql<string>`trim(${vehicles.variant})` })
      .from(vehicles)
      .where(and(isNotNull(vehicles.variant), sql`trim(${vehicles.variant}) <> ''`, category ? eq(vehicles.category, category) : undefined))
      .orderBy(sql`1`),
  ]);
  const hubOptions = (f.city ? hubList.filter((h) => h.cityId === f.city) : hubList).map((h) => ({
    value: h.id,
    label: f.city ? h.name : `${h.cityName} / ${h.name}`,
  }));

  return (
    <div>
      <PageHeader title="Vehicle Management" description="All Zenflo vehicles, registered and not registered.">
        {can(user, "vehicles", "export") ? <DownloadButton href="/vehicles/export" params={f} /> : null}
        {can(user, "vehicles", "create") ? (
          <>
            <Link href="/vehicles/import" className={buttonVariants({ variant: "outline" })}>
              Import Excel
            </Link>
            <Link href="/vehicles/bulk" className={buttonVariants({ variant: "outline" })}>
              Bulk add vehicles
            </Link>
            <Link href="/vehicles/new" className={buttonVariants()}>
              Add vehicle
            </Link>
          </>
        ) : null}
      </PageHeader>

      <Suspense fallback={<VehicleClassificationSkeleton />}>
        <VehicleClassification where={baseWhere} link={listLink} />
      </Suspense>

      {f.ticket && TICKET_CHECK[f.ticket] ? (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span>
            <span className="font-semibold">Ticket cross-check:</span> {TICKET_CHECK[f.ticket]} Update the vehicle&apos;s condition after checking it.
          </span>
          <Link href={`/vehicles?${new URLSearchParams(Object.entries({ ...f, ticket: "" }).filter(([, v]) => v)).toString()}`} className="ml-auto font-medium underline">
            Show all vehicles
          </Link>
        </div>
      ) : null}

      <Card>
        <FilterBar basePath="/vehicles">
          {f.ticket ? <input type="hidden" name="ticket" value={f.ticket} /> : null}
          <SearchInput value={f.q} placeholder="Registration or chassis no." />
          <FilterSelect name="category" label="Category" value={f.category} options={[...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] })), { value: "none", label: "Not set" }]} />
          <IotFilter value={f.iot} category={f.category} />
          <FilterSelect name="variant" label="Variant" value={f.variant} options={[...variantList.map((v) => ({ value: v.variant, label: v.variant })), { value: "none", label: "Not given" }]} />
          <FilterSelect name="city" label="City" value={f.city} options={cityList.map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect name="hub" label="Hub" value={f.hub} options={hubOptions} />
          <FilterSelect name="model" label="Business model" value={f.model} options={[...BUSINESS_MODELS.map((b) => ({ value: b, label: BUSINESS_MODEL_LABEL[b] })), { value: "none", label: "NA" }]} />
          <FilterSelect name="client" label="Leasing client" value={f.client} options={[...leasingClients.map((c) => ({ value: c.client!, label: c.client! })), { value: "none", label: "NA" }]} />
          <FilterSelect name="deployment" label="Deployment" value={f.deployment} options={DEPLOYMENT_STATUSES.map((d) => ({ value: d, label: DEPLOYMENT_LABEL[d] }))} />
          <FilterSelect name="condition" label="Condition" value={f.condition} options={CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABEL[c] }))} />
          <FilterSelect name="registration" label="Registration" value={f.registration} options={REGISTRATION_STATUSES.map((r) => ({ value: r, label: REGISTRATION_LABEL[r] }))} />
        </FilterBar>

        {rows.length === 0 ? (
          <EmptyState title="No vehicles match these filters" hint={total === 0 && !where ? "Import the vehicle Excel or add a vehicle to get started." : "Clear the filters to see all vehicles."} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Chassis no.</Th>
                <Th>Registration no.</Th>
                <Th>Category</Th>
                <Th>Variant</Th>
                {showIot ? <Th>IoT number</Th> : null}
                <Th>City</Th>
                <Th>Hub</Th>
                <Th>Business model</Th>
                <Th>Deployment</Th>
                <Th>Condition</Th>
                <Th>Client</Th>
                {canEdit ? <Th className="w-10"><span className="sr-only">Edit</span></Th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-muted/40">
                  <Td className="font-mono text-xs">
                    <Link href={`/vehicles/${r.id}`} className="font-medium text-primary hover:underline">
                      {r.chassisNo}
                    </Link>
                  </Td>
                  <Td>{r.registrationNo ?? <StatusBadge value={r.registrationStatus} label={REGISTRATION_LABEL[r.registrationStatus]} />}</Td>
                  <Td>{r.category ? CATEGORY_LABEL[r.category] : <StatusBadge value="needs_review" label="Not set" />}</Td>
                  <Td>{r.variant ?? "-"}</Td>
                  {showIot ? <Td className="font-mono text-xs">{r.iotNumber ?? "-"}</Td> : null}
                  <Td>{r.cityName ?? "-"}</Td>
                  <Td>{r.hubName ?? "-"}</Td>
                  <Td>
                    {r.businessModel ? <StatusBadge value={r.businessModel} label={BUSINESS_MODEL_LABEL[r.businessModel]} /> : <span className="text-muted-foreground">NA</span>}
                  </Td>
                  <Td>
                    <StatusBadge value={r.deploymentStatus} />
                  </Td>
                  <Td>
                    <StatusBadge value={r.condition} />
                  </Td>
                  <Td>{r.client ?? "-"}</Td>
                  {canEdit ? (
                    <Td>
                      <Link href={`/vehicles/${r.id}/edit`} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" title="Edit vehicle" aria-label={`Edit ${r.chassisNo}`}>
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination basePath="/vehicles" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <VehiclesShowcase />
      </Suspense>
    </div>
  );
}
