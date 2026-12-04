import { desc, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { MovementTable } from "@/components/movement-table";
import { Card, CardHeader, CardTitle, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { cities, hubs, movementApprovals, movementBatches, users, vehicleMovements } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { movementRows } from "@/lib/movement-queries";
import { batchNo, formatDate, formatDateTime, movementNo } from "@/lib/utils";
import { MOVEMENT_TYPE_LABEL } from "@/lib/constants";
import Link from "next/link";
import { Suspense } from "react";
import { MovementsShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const user = await requireUser();
  if (!user.isMovementApprover && user.role !== "admin") redirect("/no-access");

  const [pending, decided, batches] = await Promise.all([
    movementRows(eq(vehicleMovements.status, "pending_approval"), 200),
    db
      .select({ a: movementApprovals, approver: users.fullName, seq: vehicleMovements.seq, movementId: vehicleMovements.id })
      .from(movementApprovals)
      .innerJoin(vehicleMovements, eq(vehicleMovements.id, movementApprovals.movementId))
      .innerJoin(users, eq(users.id, movementApprovals.approverId))
      .orderBy(desc(movementApprovals.decidedAt))
      .limit(50),
    db
      .select({
        id: movementBatches.id,
        seq: movementBatches.seq,
        type: movementBatches.movementType,
        date: movementBatches.proposedDate,
        city: cities.name,
        hub: hubs.name,
        requester: users.fullName,
        pending: sql<number>`count(*)`.mapWith(Number),
      })
      .from(movementBatches)
      .innerJoin(vehicleMovements, eq(vehicleMovements.batchId, movementBatches.id))
      .innerJoin(cities, eq(cities.id, movementBatches.toCityId))
      .innerJoin(hubs, eq(hubs.id, movementBatches.toHubId))
      .innerJoin(users, eq(users.id, movementBatches.requestedBy))
      .where(eq(vehicleMovements.status, "pending_approval"))
      .groupBy(movementBatches.id, cities.name, hubs.name, users.fullName)
      .orderBy(movementBatches.seq),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Movement Approval"
        description={
          user.isMovementApprover
            ? "Open a request to approve or reject it."
            : "View only. Only the designated approver account (set in Settings) can approve or reject."
        }
      />
      {batches.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Bulk requests waiting ({batches.length})</CardTitle>
            <p className="text-sm text-muted-foreground">Open a bulk request to approve or reject all its vehicles in one go.</p>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Bulk request</Th>
                <Th>Type</Th>
                <Th>Destination</Th>
                <Th>Proposed date</Th>
                <Th>Requested by</Th>
                <Th className="text-right">Waiting</Th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id} className="hover:bg-muted/40">
                  <Td>
                    <Link href={`/movements/batch/${b.id}`} className="font-medium text-primary hover:underline">
                      {batchNo(b.seq)}
                    </Link>
                  </Td>
                  <Td>{MOVEMENT_TYPE_LABEL[b.type]}</Td>
                  <Td>
                    {b.city} / {b.hub}
                  </Td>
                  <Td>{formatDate(b.date)}</Td>
                  <Td>{b.requester}</Td>
                  <Td className="text-right font-semibold tabular-nums">{b.pending} vehicle(s)</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Pending approval ({pending.length})</CardTitle>
        </CardHeader>
        {pending.length === 0 ? <EmptyState title="Nothing is waiting for approval" /> : <MovementTable rows={pending} />}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent decisions</CardTitle>
        </CardHeader>
        {decided.length === 0 ? (
          <EmptyState title="No decisions recorded yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Request</Th>
                <Th>Decision</Th>
                <Th>Reason / note</Th>
                <Th>Approver</Th>
                <Th>When</Th>
              </tr>
            </thead>
            <tbody>
              {decided.map((d) => (
                <tr key={d.a.id}>
                  <Td>
                    <Link href={`/movements/${d.movementId}`} className="font-medium text-primary hover:underline">
                      {movementNo(d.seq)}
                    </Link>
                  </Td>
                  <Td>
                    <StatusBadge value={d.a.decision} />
                  </Td>
                  <Td>{d.a.reason ?? "-"}</Td>
                  <Td>{d.approver}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(d.a.decidedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <MovementsShowcase />
      </Suspense>
    </div>
  );
}
