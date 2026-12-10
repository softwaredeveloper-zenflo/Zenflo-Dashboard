import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { confirmArrival, decideMovement, dispatchMovement } from "@/actions/movements";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, CardContent, CardHeader, CardTitle, DetailList, PageHeader, StatusBadge } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/form";
import { db } from "@/db";
import { movementApprovals, users, vehicleMovements } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { CATEGORY_LABEL, MOVEMENT_STATUS_LABEL, MOVEMENT_TYPE_LABEL } from "@/lib/constants";
import { movementRows, place } from "@/lib/movement-queries";
import { can } from "@/lib/permissions";
import { formatDate, formatDateTime, formatInr, batchNo, movementNo } from "@/lib/utils";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function MovementDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  // The approver can always open a request, even without the Movements module permission.
  if (!can(user, "movements", "view") && !user.isMovementApprover) redirect("/no-access");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const [r] = await movementRows(eq(vehicleMovements.id, id), 1);
  if (!r) notFound();
  const m = r.m;

  const dispatcher = alias(users, "dispatcher");
  const receiver = alias(users, "receiver");
  const [[approval], [people]] = await Promise.all([
    db
      .select({ a: movementApprovals, approver: users.fullName })
      .from(movementApprovals)
      .innerJoin(users, eq(users.id, movementApprovals.approverId))
      .where(eq(movementApprovals.movementId, id))
      .limit(1),
    db
      .select({ dispatchedBy: dispatcher.fullName, arrivedBy: receiver.fullName })
      .from(vehicleMovements)
      .leftJoin(dispatcher, eq(dispatcher.id, vehicleMovements.dispatchedBy))
      .leftJoin(receiver, eq(receiver.id, vehicleMovements.arrivedBy))
      .where(eq(vehicleMovements.id, id))
      .limit(1),
  ]);

  const canExecute = can(user, "movements", "edit");
  const steps: { label: string; done: boolean; detail: string }[] = [
    { label: "Requested", done: true, detail: `${r.requesterName ?? "-"}, ${formatDateTime(m.createdAt)}` },
    {
      label: m.status === "rejected" ? "Rejected" : "Approved",
      done: !!approval,
      detail: approval ? `${approval.approver}, ${formatDateTime(approval.a.decidedAt)}` : "Waiting for the approver",
    },
    { label: "Dispatched (In Transit)", done: !!m.dispatchedAt, detail: m.dispatchedAt ? `${people?.dispatchedBy ?? "-"}, ${formatDateTime(m.dispatchedAt)}` : "-" },
    { label: "Arrived (Completed)", done: !!m.arrivedAt, detail: m.arrivedAt ? `${people?.arrivedBy ?? "-"}, ${formatDateTime(m.arrivedAt)}` : "-" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title={`Movement ${movementNo(m.seq)}`} description={MOVEMENT_TYPE_LABEL[m.movementType]}>
        <StatusBadge value={m.status} label={MOVEMENT_STATUS_LABEL[m.status]} />
      </PageHeader>

      <Card>
        <CardHeader>
          <CardTitle>Request</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList
            items={[
              [
                "Chassis number",
                <Link key="c" href={`/vehicles/${m.vehicleId}`} className="font-mono text-primary hover:underline">
                  {r.chassisNo}
                </Link>,
              ],
              ["Vehicle registration number", r.registrationNo ?? "Not registered"],
              ["Vehicle category", r.category ? CATEGORY_LABEL[r.category] : null],
              ["Movement type", MOVEMENT_TYPE_LABEL[m.movementType]],
              [
                "Bulk request",
                m.batchId && r.batchSeq ? (
                  <Link key="b" href={`/movements/batch/${m.batchId}`} className="text-primary hover:underline">
                    {batchNo(r.batchSeq)} (open the whole batch)
                  </Link>
                ) : null,
              ],
              ["From (current city / hub)", place(r.fromCity, r.fromHub)],
              ["To (destination city / hub)", place(r.toCity, r.toHub)],
              ["Assigned driver", r.driverName ? `${r.driverName} (${r.driverCode})` : "None"],
              ["Proposed movement date", formatDate(m.proposedDate)],
              ["Cost needed for the movement", formatInr(m.estimatedCost)],
              ["Purpose of movement", m.purpose],
              ["Reason for movement", m.reason],
              ["Additional remarks", m.remarks],
              ["Requested by", r.requesterName ? `${r.requesterName} (${r.requesterEmail})` : null],
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Progress</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3">
                <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${s.done ? (s.label === "Rejected" ? "bg-red-500" : "bg-emerald-500") : "bg-slate-300"}`} />
                <div>
                  <p className="text-sm font-medium">{s.label}</p>
                  <p className="text-xs text-muted-foreground">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          {approval?.a.reason ? (
            <p className="mt-4 rounded-md bg-muted px-3 py-2 text-sm">
              <span className="font-medium">{approval.a.decision === "rejected" ? "Rejection reason: " : "Approver note: "}</span>
              {approval.a.reason}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {m.status === "pending_approval" ? (
        user.isMovementApprover ? (
          <Card>
            <CardHeader>
              <CardTitle>Your decision</CardTitle>
              <p className="text-sm text-muted-foreground">A rejection must include a reason. The requester is emailed either way.</p>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <ActionForm action={decideMovement} confirm={`Approve ${movementNo(m.seq)}?`} className="space-y-3 rounded-md border border-border p-4">
                <input type="hidden" name="movementId" value={m.id} />
                <input type="hidden" name="decision" value="approved" />
                <Field label="Note (optional)">
                  <Textarea name="reason" />
                </Field>
                <SubmitButton>Approve</SubmitButton>
              </ActionForm>
              <ActionForm action={decideMovement} confirm={`Reject ${movementNo(m.seq)}?`} className="space-y-3 rounded-md border border-border p-4">
                <input type="hidden" name="movementId" value={m.id} />
                <input type="hidden" name="decision" value="rejected" />
                <Field label="Rejection reason" required>
                  <Textarea name="reason" required />
                </Field>
                <SubmitButton variant="destructive">Reject</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
        ) : (
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">Waiting for the designated approver. Only that account can approve or reject.</p>
        )
      ) : null}

      {m.status === "approved" && canExecute ? (
        <Card>
          <CardHeader>
            <CardTitle>Record dispatch</CardTitle>
            <p className="text-sm text-muted-foreground">Do this when the vehicle leaves {place(r.fromCity, r.fromHub)}. The status becomes In Transit.</p>
          </CardHeader>
          <CardContent>
            <ActionForm action={dispatchMovement} confirm="Record that the vehicle has been dispatched?">
              <input type="hidden" name="movementId" value={m.id} />
              <SubmitButton>Record dispatch</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}

      {m.status === "in_transit" && canExecute ? (
        <Card>
          <CardHeader>
            <CardTitle>Confirm arrival</CardTitle>
            <p className="text-sm text-muted-foreground">
              Confirming arrival completes the movement. The vehicle&apos;s city and hub were set to {place(r.toCity, r.toHub)} when the request was approved.
            </p>
          </CardHeader>
          <CardContent>
            <ActionForm action={confirmArrival} confirm={`Confirm the vehicle has arrived at ${place(r.toCity, r.toHub)}?`}>
              <input type="hidden" name="movementId" value={m.id} />
              <SubmitButton>Confirm arrival</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
