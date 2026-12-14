import { and, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { VehicleStatusCard } from "@/components/vehicle-status-card";
import { VehicleLocks } from "@/components/vehicle-locks";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, DetailList, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { db } from "@/db";
import { cities, drivers, hubs, serviceTickets, users, vehicleAssignments, vehicleMovements, vehicleStatusHistory, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import {
  BUSINESS_MODELS,
  BUSINESS_MODEL_LABEL,
  CATEGORY_LABEL,
  CONDITIONS,
  CONDITION_LABEL,
  DEPLOYMENT_LABEL,
  DEPLOYMENT_STATUSES,
  HUB_TYPE_LABEL,
  MOVEMENT_STATUS_LABEL,
  MOVEMENT_TYPE_LABEL,
  REGISTRATION_LABEL,
  TICKET_STATUS_LABEL,
} from "@/lib/constants";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime, movementNo } from "@/lib/utils";

export const dynamic = "force-dynamic";

const FIELD_LABEL: Record<string, string> = {
  deployment_status: "Deployment status",
  condition: "Vehicle condition",
  business_model: "Business model",
  location: "City / hub",
};

export default async function VehicleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("vehicles");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [row] = await db
    .select({ v: vehicles, cityName: cities.name, hubName: hubs.name, hubType: hubs.hubType })
    .from(vehicles)
    .leftJoin(cities, eq(cities.id, vehicles.cityId))
    .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
    .where(eq(vehicles.id, id))
    .limit(1);
  if (!row) notFound();
  const v = row.v;

  const [history, assignment, movements, tickets] = await Promise.all([
    db
      .select({ h: vehicleStatusHistory, by: users.fullName })
      .from(vehicleStatusHistory)
      .leftJoin(users, eq(users.id, vehicleStatusHistory.changedBy))
      .where(eq(vehicleStatusHistory.vehicleId, id))
      .orderBy(desc(vehicleStatusHistory.changedAt))
      .limit(50),
    db
      .select({ a: vehicleAssignments, driverName: drivers.name, driverCode: drivers.driverCode, driverId: drivers.id })
      .from(vehicleAssignments)
      .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId))
      .where(and(eq(vehicleAssignments.vehicleId, id), isNull(vehicleAssignments.unassignedAt)))
      .limit(1),
    db.select().from(vehicleMovements).where(eq(vehicleMovements.vehicleId, id)).orderBy(desc(vehicleMovements.createdAt)).limit(10),
    db
      .select({ id: serviceTickets.id, ticketNo: serviceTickets.ticketNo, status: serviceTickets.status, issueTypes: serviceTickets.issueTypes, submittedAt: serviceTickets.submittedAt })
      .from(serviceTickets)
      .where(eq(serviceTickets.vehicleId, id))
      .orderBy(desc(serviceTickets.submittedAt))
      .limit(10),
  ]);
  // Related records are shown only to accounts that may view those modules.
  const showMovements = can(user, "movements", "view");
  const showTickets = can(user, "tickets", "view");
  const active = assignment[0];
  const canEdit = can(user, "vehicles", "edit");

  return (
    <div className="space-y-5">
      <PageHeader title={v.registrationNo ?? v.chassisNo} description={`Chassis ${v.chassisNo}`}>
        {can(user, "movements", "create") ? (
          <Link href={`/movements/new?chassis=${v.chassisNo}`} className={buttonVariants({ variant: "outline" })}>
            Request movement
          </Link>
        ) : null}
        {canEdit ? (
          <Link href={`/vehicles/${v.id}/edit`} className={buttonVariants()}>
            Edit vehicle
          </Link>
        ) : null}
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              ["Business model", v.businessModel ? <StatusBadge key="b" value={v.businessModel} label={BUSINESS_MODEL_LABEL[v.businessModel]} /> : "NA"],
              ["Deployment status", <StatusBadge key="d" value={v.deploymentStatus} />],
              ["Vehicle condition", <StatusBadge key="c" value={v.condition} />],
              ["City", row.cityName],
              ["Hub", row.hubName ? `${row.hubName}${row.hubType && row.hubType !== "hub" ? ` (${HUB_TYPE_LABEL[row.hubType]})` : ""}` : null],
              [
                "Assigned driver",
                active ? (
                  <Link key="a" href={`/drivers/${active.driverId}`} className="text-primary hover:underline">
                    {active.driverName} ({active.driverCode})
                  </Link>
                ) : (
                  "None"
                ),
              ],
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Vehicle details</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              ["Registration number", v.registrationNo ?? REGISTRATION_LABEL[v.registrationStatus]],
              ["Category", v.category ? CATEGORY_LABEL[v.category] : "Not set"],
              ["Variant", v.variant],
              ["Make / model", [v.make, v.model].filter(Boolean).join(" ") || null],
              ["Owner", v.owner],
              ["Client", v.client],
              ["Area manager", v.areaManager ? `${v.areaManager}${v.areaManagerContact ? ` (${v.areaManagerContact})` : ""}` : null],
              ["Insurance expiry", v.insuranceExpiry ? formatDate(v.insuranceExpiry) : v.insuranceNote],
              ["Old / New", v.fleetAge],
              ["Dispatch date", v.dispatchDate ? formatDate(v.dispatchDate) : null],
              ["Invoice", v.invoiceNumber ? `${v.invoiceNumber}${v.invoiceDate ? ` (${formatDate(v.invoiceDate)})` : ""}` : null],
              ["IOT make", v.iotMake],
              ["IOT number", v.iotNumber],
              ["Sheet description", v.statusNote],
              ["Other remark", v.otherRemark],
              ["Remark", v.remark],
            ]}
          />
        </CardContent>
      </Card>

      <VehicleLocks vehicleId={v.id} locks={v.appLocked} canEdit={canEdit} />

      {canEdit ? <VehicleStatusCard v={v} active={active} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>Status history</CardTitle>
        </CardHeader>
        {history.length === 0 ? (
          <EmptyState title="No status changes recorded yet" hint="Changes made in the platform will appear here." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Field</Th>
                <Th>From</Th>
                <Th>To</Th>
                <Th>Reason</Th>
                <Th>By</Th>
              </tr>
            </thead>
            <tbody>
              {history.map(({ h, by }) => (
                <tr key={h.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(h.changedAt)}</Td>
                  <Td>{FIELD_LABEL[h.field] ?? h.field}</Td>
                  <Td>{h.field === "location" ? h.oldValue ?? "-" : <StatusBadge value={h.oldValue} />}</Td>
                  <Td>{h.field === "location" ? h.newValue ?? "-" : <StatusBadge value={h.newValue} />}</Td>
                  <Td>{h.reason ?? "-"}</Td>
                  <Td>{by ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {showMovements && movements.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Movements</CardTitle>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Request</Th>
                <Th>Type</Th>
                <Th>Proposed date</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <Td>
                    <Link href={`/movements/${m.id}`} className="font-medium text-primary hover:underline">
                      {movementNo(m.seq)}
                    </Link>
                  </Td>
                  <Td>{MOVEMENT_TYPE_LABEL[m.movementType]}</Td>
                  <Td>{formatDate(m.proposedDate)}</Td>
                  <Td>
                    <StatusBadge value={m.status} label={MOVEMENT_STATUS_LABEL[m.status]} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      {showTickets && tickets.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Service tickets</CardTitle>
            <p className="text-sm text-muted-foreground">Tickets are shown for reference. They never change this vehicle&apos;s status.</p>
          </CardHeader>
          <Table>
            <thead>
              <tr>
                <Th>Ticket</Th>
                <Th>Raised</Th>
                <Th>Issue</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id}>
                  <Td>
                    <Link href={`/tickets/${t.id}`} className="font-medium text-primary hover:underline">
                      {t.ticketNo}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(t.submittedAt)}</Td>
                  <Td>{t.issueTypes ?? "-"}</Td>
                  <Td>
                    <StatusBadge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}
    </div>
  );
}
