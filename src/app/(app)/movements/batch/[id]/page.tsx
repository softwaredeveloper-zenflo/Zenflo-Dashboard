import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadButton } from "@/components/download-button";
import { BatchMovementList } from "@/components/batch-movement-list";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, DetailList, PageHeader } from "@/components/ui/card";
import { db } from "@/db";
import { cities, hubs, movementBatches, users, vehicleMovements } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { MOVEMENT_STATUS_LABEL, MOVEMENT_TYPE_LABEL, type MovementStatus } from "@/lib/constants";
import { movementRows, place } from "@/lib/movement-queries";
import { can } from "@/lib/permissions";
import { batchNo, formatDate, formatDateTime, formatInr, movementNo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ORDER: MovementStatus[] = ["pending_approval", "approved", "in_transit", "completed", "rejected"];
const TONE: Record<MovementStatus, string> = {
  pending_approval: "border-t-amber-500",
  approved: "border-t-indigo-500",
  in_transit: "border-t-sky-500",
  completed: "border-t-emerald-600",
  rejected: "border-t-red-500",
};

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("movements");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [[b], rows] = await Promise.all([
    db
      .select({ b: movementBatches, cityName: cities.name, hubName: hubs.name, requester: users.fullName, requesterEmail: users.email })
      .from(movementBatches)
      .innerJoin(cities, eq(cities.id, movementBatches.toCityId))
      .innerJoin(hubs, eq(hubs.id, movementBatches.toHubId))
      .innerJoin(users, eq(users.id, movementBatches.requestedBy))
      .where(eq(movementBatches.id, id))
      .limit(1),
    movementRows(eq(vehicleMovements.batchId, id), 500),
  ]);
  if (!b) notFound();
  const sorted = [...rows].sort((x, y) => ORDER.indexOf(x.m.status) - ORDER.indexOf(y.m.status) || x.m.seq - y.m.seq);
  const counts = ORDER.map((s) => ({ s, n: rows.filter((r) => r.m.status === s).length }));
  const total = Number(b.b.estimatedCostEach) * rows.length;

  return (
    <div className="space-y-5">
      <PageHeader title={`Bulk movement ${batchNo(b.b.seq)}`} description={`${rows.length} vehicle(s) · ${MOVEMENT_TYPE_LABEL[b.b.movementType]} to ${b.cityName} / ${b.hubName}`}>
        {can(user, "movements", "export") ? <DownloadButton href="/movements/export" params={{ batch: b.b.id }} /> : null}
        <Link href="/movements" className={buttonVariants({ variant: "outline" })}>
          All movements
        </Link>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {counts.map(({ s, n }) => (
          <div key={s} className={`surface border-t-4 p-4 ${TONE[s]}`}>
            <p className="text-xs font-medium text-muted-foreground">{MOVEMENT_STATUS_LABEL[s]}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{n}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Request details (same for every vehicle)</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              ["Movement type", MOVEMENT_TYPE_LABEL[b.b.movementType]],
              ["Destination", place(b.cityName, b.hubName)],
              ["Proposed movement date", formatDate(b.b.proposedDate)],
              ["Cost per vehicle", formatInr(b.b.estimatedCostEach)],
              ["Total estimated cost", formatInr(total)],
              ["Purpose of movement", b.b.purpose],
              ["Reason for movement", b.b.reason],
              ["Additional remarks", b.b.remarks],
              ["Requested by", `${b.requester} (${b.requesterEmail})`],
              ["Requested at", formatDateTime(b.b.createdAt)],
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Vehicles</CardTitle>
          <p className="text-sm text-muted-foreground">
            {user.isMovementApprover
              ? "Tick vehicles (or select a whole stage) to approve or reject them together. You can also open any request on its own."
              : can(user, "movements", "edit")
                ? "Tick approved vehicles to record their dispatch together, and in-transit vehicles to confirm their arrival."
                : "Each vehicle moves through approval, dispatch and arrival."}
          </p>
        </CardHeader>
        <BatchMovementList
          batchId={b.b.id}
          canDecide={user.isMovementApprover}
          canEdit={can(user, "movements", "edit")}
          rows={sorted.map((r) => ({
            id: r.m.id,
            no: movementNo(r.m.seq),
            chassisNo: r.chassisNo,
            registrationNo: r.registrationNo,
            from: place(r.fromCity, r.fromHub),
            driver: r.driverName ? `${r.driverName} (${r.driverCode})` : null,
            status: r.m.status,
          }))}
        />
      </Card>
    </div>
  );
}

