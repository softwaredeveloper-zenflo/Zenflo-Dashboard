import { and, asc, desc, eq, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import Link from "next/link";
import { assignVehicle, unassignVehicle } from "@/actions/assignments";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { db } from "@/db";
import { drivers, vehicleAssignments, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { formatDateTime } from "@/lib/utils";
import { Suspense } from "react";
import { AssignmentsShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { DownloadButton } from "@/components/download-button";

export const dynamic = "force-dynamic";

export default async function AssignmentsPage() {
  const user = await requirePage("assignments");
  const canCreate = can(user, "assignments", "create");
  const canEdit = can(user, "assignments", "edit");

  const busyDrivers = db
    .select({ id: vehicleAssignments.driverId })
    .from(vehicleAssignments)
    .where(isNull(vehicleAssignments.unassignedAt));

  const base = () =>
    db
      .select({
        a: vehicleAssignments,
        vehicleId: vehicles.id,
        chassisNo: vehicles.chassisNo,
        registrationNo: vehicles.registrationNo,
        category: vehicles.category,
        driverId: drivers.id,
        driverName: drivers.name,
        driverCode: drivers.driverCode,
      })
      .from(vehicleAssignments)
      .innerJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
      .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId));

  const [active, past, eligible, [{ activeCount }]] = await Promise.all([
    base().where(isNull(vehicleAssignments.unassignedAt)).orderBy(desc(vehicleAssignments.assignedAt)).limit(200),
    base().where(isNotNull(vehicleAssignments.unassignedAt)).orderBy(desc(vehicleAssignments.unassignedAt)).limit(50),
    db
      .select({ id: drivers.id, name: drivers.name, code: drivers.driverCode, category: drivers.category })
      .from(drivers)
      .where(and(eq(drivers.status, "active"), notInArray(drivers.id, busyDrivers)))
      .orderBy(asc(drivers.name))
      .limit(canCreate ? 1000 : 0),
    db.select({ activeCount: sql<number>`count(*)`.mapWith(Number) }).from(vehicleAssignments).where(isNull(vehicleAssignments.unassignedAt)),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader title="Vehicle Assignment" description={`${activeCount} active assignment(s)`}>
        {can(user, "assignments", "export") ? <DownloadButton href="/assignments/export" label="Download Excel (all assignments)" /> : null}
      </PageHeader>

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>New assignment</CardTitle>
            <p className="text-sm text-muted-foreground">
              The vehicle must be Fit and unassigned; the driver must be Active, unassigned, and eligible for the vehicle&apos;s category.
            </p>
          </CardHeader>
          <CardContent>
            <ActionForm action={assignVehicle} confirm="Confirm this assignment?" resetOnSuccess className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Vehicle" required hint="Chassis number or registration number">
                  <Input name="vehicleRef" required autoCapitalize="characters" placeholder="e.g. KA05AQ2783" />
                </Field>
                <Field label="Driver" required hint={eligible.length === 0 ? "No active, unassigned drivers. Add drivers in Driver Management." : "Active drivers without a vehicle"}>
                  <Select name="driverId" required defaultValue="">
                    <option value="">Select</option>
                    {eligible.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.code}) - {CATEGORY_LABEL[d.category]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <SubmitButton>Assign vehicle</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Active assignments</CardTitle>
        </CardHeader>
        {active.length === 0 ? (
          <EmptyState title="No active assignments" hint="Assign a vehicle to a driver to see it here." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Vehicle</Th>
                <Th>Category</Th>
                <Th>Driver</Th>
                <Th>Assigned</Th>
                {canEdit ? <Th>End assignment</Th> : null}
              </tr>
            </thead>
            <tbody>
              {active.map((r) => (
                <tr key={r.a.id}>
                  <Td>
                    <Link href={`/vehicles/${r.vehicleId}`} className="font-medium text-primary hover:underline">
                      {r.registrationNo ?? r.chassisNo}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{r.chassisNo}</span>
                  </Td>
                  <Td>{r.category ? CATEGORY_LABEL[r.category] : "-"}</Td>
                  <Td>
                    <Link href={`/drivers/${r.driverId}`} className="text-primary hover:underline">
                      {r.driverName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{r.driverCode}</span>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.a.assignedAt)}</Td>
                  {canEdit ? (
                    <Td>
                      <ActionForm action={unassignVehicle} confirm={`End the assignment of ${r.registrationNo ?? r.chassisNo} to ${r.driverName}?`} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="assignmentId" value={r.a.id} />
                        <Input name="reason" required placeholder="Reason" className="h-8 w-44" />
                        <SubmitButton size="sm" variant="outline">
                          Unassign
                        </SubmitButton>
                      </ActionForm>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assignment history (latest 50 ended)</CardTitle>
        </CardHeader>
        {past.length === 0 ? (
          <EmptyState title="No ended assignments yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Vehicle</Th>
                <Th>Driver</Th>
                <Th>Assigned</Th>
                <Th>Ended</Th>
                <Th>Reason</Th>
              </tr>
            </thead>
            <tbody>
              {past.map((r) => (
                <tr key={r.a.id}>
                  <Td>{r.registrationNo ?? r.chassisNo}</Td>
                  <Td>
                    {r.driverName} ({r.driverCode})
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.a.assignedAt)}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(r.a.unassignedAt)}</Td>
                  <Td>{r.a.unassignReason ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <AssignmentsShowcase />
      </Suspense>
    </div>
  );
}
