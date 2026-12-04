import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { MovementTable } from "@/components/movement-table";
import { buttonVariants } from "@/components/ui/button";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { db } from "@/db";
import { vehicleMovements, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { MOVEMENT_STATUSES, MOVEMENT_STATUS_LABEL, MOVEMENT_TYPES, MOVEMENT_TYPE_LABEL } from "@/lib/constants";
import { movementRows } from "@/lib/movement-queries";
import { can } from "@/lib/permissions";
import { pageNumber, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { MovementsShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { DownloadButton } from "@/components/download-button";
import { movementFilters } from "@/lib/filters/movements";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

export default async function MovementsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("movements");
  const sp = await searchParams;
  const { f, where, filtered } = movementFilters(sp);
  const page = pageNumber(sp.page);

  const [[{ total }], rows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(vehicleMovements)
      .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
      .where(where),
    movementRows(where, PAGE_SIZE, (page - 1) * PAGE_SIZE),
  ]);

  return (
    <div>
      <PageHeader title="Vehicle Movement" description="Requests are raised by chassis number and approved by the designated approver before dispatch.">
        {can(user, "movements", "export") ? <DownloadButton href="/movements/export" params={f} /> : null}
        {can(user, "movements", "create") ? (
          <>
            <Link href="/movements/bulk" className={buttonVariants({ variant: "outline" })}>
              Bulk movement
            </Link>
            <Link href="/movements/new" className={buttonVariants()}>
              New movement request
            </Link>
          </>
        ) : null}
      </PageHeader>
      <Card>
        <FilterBar basePath="/movements">
          <SearchInput value={f.q} placeholder="Chassis or registration no." />
          <FilterSelect name="status" label="Status" value={f.status} options={MOVEMENT_STATUSES.map((s) => ({ value: s, label: MOVEMENT_STATUS_LABEL[s] }))} />
          <FilterSelect name="type" label="Movement type" value={f.type} options={MOVEMENT_TYPES.map((t) => ({ value: t, label: MOVEMENT_TYPE_LABEL[t] }))} />
        </FilterBar>
        {rows.length === 0 ? (
          <EmptyState title={filtered ? "No movement requests match these filters" : "No movement requests yet"} hint="Raise a request with the vehicle's chassis number." />
        ) : (
          <MovementTable rows={rows} />
        )}
        <Pagination basePath="/movements" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <MovementsShowcase />
      </Suspense>
    </div>
  );
}
