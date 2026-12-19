import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { updateTicket } from "@/actions/tickets";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardHeader, CardTitle, DetailList, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { db } from "@/db";
import { serviceTicketHistory, serviceTickets, users, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL, TICKET_STATUSES, TICKET_STATUS_LABEL } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("tickets");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [row] = await db
    .select({ t: serviceTickets, category: vehicles.category, vehicleChassis: vehicles.chassisNo })
    .from(serviceTickets)
    .leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
    .where(eq(serviceTickets.id, id))
    .limit(1);
  if (!row) notFound();
  const t = row.t;
  const leasing = t.service === "leasing";

  const history = await db
    .select({ h: serviceTicketHistory, by: users.fullName })
    .from(serviceTicketHistory)
    .leftJoin(users, eq(users.id, serviceTicketHistory.changedBy))
    .where(eq(serviceTicketHistory.ticketId, id))
    .orderBy(desc(serviceTicketHistory.changedAt));

  return (
    <div className="space-y-5">
      <PageHeader title={`Ticket ${t.ticketNo}`} description={`Raised ${formatDateTime(t.submittedAt)}`}>
        <StatusBadge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Reported issue</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              ["Vehicle registration number", t.registrationText],
              [
                "Chassis number",
                t.vehicleId && can(user, "vehicles", "view") ? (
                  <Link key="v" href={`/vehicles/${t.vehicleId}`} className="font-mono text-primary hover:underline">
                    {t.chassisText ?? row.vehicleChassis}
                  </Link>
                ) : (
                  t.chassisText
                ),
              ],
              ["Vehicle category", row.category ? CATEGORY_LABEL[row.category] : t.vehicleId ? "Not set" : "Vehicle not found in master"],
              ["City", t.cityText],
              ["Hub", t.hubText],
              ["Ticket raise date", t.raiseDate ? formatDate(t.raiseDate) : null],
              ["Service", t.service === "leasing" ? "Leasing" : "Rental"],
              [leasing ? "Service type" : "Vehicle status (as reported)", t.vehicleRunningStatus],
              [leasing ? "Type of work" : "Vehicle unfit issue", t.issueTypes],
              ["Issue description", t.issueDescription],
              [leasing ? "Raised by (POC)" : "Raised by (TL)", t.tlName],
              ["Submitter email", t.submitterEmail],
              ["Driver partner", t.driverName],
              [leasing ? "POC contact" : "Driver contact", t.driverContact],
              ["Assigned technician", t.technicianName],
              [leasing ? "Remarks" : "Resolution notes", t.resolutionNotes],
              ["Resolved", t.resolvedAt ? formatDateTime(t.resolvedAt) : null],
              ["Form response reference", <span key="r" className="break-all font-mono text-xs">{t.sourceRef}</span>],
            ]}
          />
        </CardContent>
      </Card>

      {can(user, "tickets", "edit") ? (
        <Card>
          <CardHeader>
            <CardTitle>Update ticket</CardTitle>
            <p className="text-sm text-muted-foreground">
              This updates the ticket only. If the vehicle&apos;s condition or deployment status should change, do that separately in Vehicle Management.
            </p>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateTicket} className="space-y-4">
              <input type="hidden" name="ticketId" value={t.id} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Ticket status" required>
                  <Select name="status" defaultValue={t.status}>
                    {TICKET_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {TICKET_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Assigned technician">
                  <Input name="technicianName" defaultValue={t.technicianName ?? ""} />
                </Field>
              </div>
              <Field label="Resolution notes" hint="Required when the status is Resolved">
                <Textarea name="resolutionNotes" defaultValue={t.resolutionNotes ?? ""} />
              </Field>
              <Field label="Note for the history (optional)">
                <Input name="note" />
              </Field>
              <SubmitButton>Save ticket</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Ticket history</CardTitle>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>From</Th>
              <Th>To</Th>
              <Th>Note</Th>
              <Th>By</Th>
            </tr>
          </thead>
          <tbody>
            {history.map(({ h, by }) => (
              <tr key={h.id}>
                <Td className="whitespace-nowrap">{formatDateTime(h.changedAt)}</Td>
                <Td>
                  <StatusBadge value={h.fromStatus} label={h.fromStatus ? TICKET_STATUS_LABEL[h.fromStatus] : undefined} />
                </Td>
                <Td>
                  <StatusBadge value={h.toStatus} label={TICKET_STATUS_LABEL[h.toStatus]} />
                </Td>
                <Td>{h.note ?? "-"}</Td>
                <Td>{by ?? "Google Form sync"}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
