import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { changeDriverStatus } from "@/actions/drivers";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, DetailList, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { db } from "@/db";
import { cities, driverStatusHistory, drivers, hubs, users, vehicleAssignments, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { BUSINESS_MODEL_LABEL, CATEGORY_LABEL } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DriverDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("drivers");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [row] = await db
    .select({ d: drivers, cityName: cities.name, hubName: hubs.name })
    .from(drivers)
    .leftJoin(cities, eq(cities.id, drivers.cityId))
    .leftJoin(hubs, eq(hubs.id, drivers.hubId))
    .where(eq(drivers.id, id))
    .limit(1);
  if (!row) notFound();
  const d = row.d;

  const [history, assignments] = await Promise.all([
    db
      .select({ h: driverStatusHistory, by: users.fullName })
      .from(driverStatusHistory)
      .leftJoin(users, eq(users.id, driverStatusHistory.changedBy))
      .where(eq(driverStatusHistory.driverId, id))
      .orderBy(desc(driverStatusHistory.changedAt))
      .limit(50),
    db
      .select({ a: vehicleAssignments, chassisNo: vehicles.chassisNo, registrationNo: vehicles.registrationNo, vehicleId: vehicles.id })
      .from(vehicleAssignments)
      .innerJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
      .where(eq(vehicleAssignments.driverId, id))
      .orderBy(desc(vehicleAssignments.assignedAt))
      .limit(25),
  ]);
  const active = assignments.find((x) => !x.a.unassignedAt);
  const canEdit = can(user, "drivers", "edit");
  const target = d.status === "active" ? "inactive" : "active";

  return (
    <div className="space-y-5">
      <PageHeader title={d.name} description={`Driver ID ${d.driverCode}`}>
        {canEdit ? (
          <Link href={`/drivers/${d.id}/edit`} className={buttonVariants()}>
            Edit details
          </Link>
        ) : null}
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Driver details</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              ["Status", <StatusBadge key="s" value={d.status} />],
              ["Contact number", d.phone],
              ["Vehicle category eligibility", CATEGORY_LABEL[d.category]],
              ["City", row.cityName],
              ["Hub", row.hubName],
              ["Business model", d.businessModel ? BUSINESS_MODEL_LABEL[d.businessModel] : null],
              ["Driving licence", d.licenceNo],
              ["Licence expiry", d.licenceExpiry ? formatDate(d.licenceExpiry) : null],
              [
                "Assigned vehicle",
                active ? (
                  <Link key="v" href={`/vehicles/${active.vehicleId}`} className="text-primary hover:underline">
                    {active.registrationNo ?? active.chassisNo}
                  </Link>
                ) : (
                  "None"
                ),
              ],
              ["Notes", d.notes],
              ["Date of joining", d.joinedOn ? formatDate(d.joinedOn) : null],
              ["Father's name", d.fatherName],
              ["Marital status", d.maritalStatus],
              ["Children", d.children],
              ["Home city", d.homeCity],
              // Only the last 4 characters of ID numbers are shown.
              ["Aadhaar", masked(d.aadhaarNo)],
              ["PAN", masked(d.panNo)],
              ["Reference", d.reference],
              ["Loan", d.loan],
              [
                "Documents",
                d.documentsUrl && /^https:\/\//.test(d.documentsUrl) ? (
                  <a key="doc" href={d.documentsUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    Open documents folder
                  </a>
                ) : (
                  d.documentsUrl
                ),
              ],
              ["Source", d.fromSheet ? "Driver sheet (kept in step by the sync)" : "Added in the platform"],
            ]}
          />
        </CardContent>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>{target === "inactive" ? "Deactivate driver" : "Activate driver"}</CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm action={changeDriverStatus} confirm={`Mark ${d.name} as ${target}?`} className="space-y-4">
              <input type="hidden" name="driverId" value={d.id} />
              <input type="hidden" name="status" value={target} />
              {active && target === "inactive" ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-medium text-amber-900">
                    This driver is assigned to vehicle {active.registrationNo ?? active.chassisNo}. Decide what happens to the assignment.
                  </p>
                  <Select name="assignmentDecision" defaultValue="" className="mt-2 max-w-sm bg-white">
                    <option value="">Choose...</option>
                    <option value="keep">Keep the assignment</option>
                    <option value="end">End the assignment</option>
                  </Select>
                </div>
              ) : null}
              <Field label="Reason" required>
                <Input name="reason" required />
              </Field>
              <SubmitButton variant={target === "inactive" ? "destructive" : "default"}>{target === "inactive" ? "Mark Inactive" : "Mark Active"}</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Status history</CardTitle>
        </CardHeader>
        {history.length === 0 ? (
          <EmptyState title="No status changes recorded" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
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
                  <Td>
                    <StatusBadge value={h.oldStatus} />
                  </Td>
                  <Td>
                    <StatusBadge value={h.newStatus} />
                  </Td>
                  <Td>{h.reason ?? "-"}</Td>
                  <Td>{by ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assignment history</CardTitle>
        </CardHeader>
        {assignments.length === 0 ? (
          <EmptyState title="This driver has never been assigned a vehicle" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Vehicle</Th>
                <Th>Assigned</Th>
                <Th>Ended</Th>
                <Th>Reason</Th>
              </tr>
            </thead>
            <tbody>
              {assignments.map(({ a, chassisNo, registrationNo, vehicleId }) => (
                <tr key={a.id}>
                  <Td>
                    <Link href={`/vehicles/${vehicleId}`} className="font-medium text-primary hover:underline">
                      {registrationNo ?? chassisNo}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(a.assignedAt)}</Td>
                  <Td className="whitespace-nowrap">{a.unassignedAt ? formatDateTime(a.unassignedAt) : <StatusBadge value="active" />}</Td>
                  <Td>{a.unassignReason ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

// "123412341234" -> "XXXX XXXX 1234".
function masked(v: string | null): string | null {
  if (!v) return null;
  const t = v.replace(/\s+/g, "");
  return t.length <= 4 ? t : `${"X".repeat(t.length - 4).replace(/(.{4})/g, "$1 ").trim()} ${t.slice(-4)}`;
}
