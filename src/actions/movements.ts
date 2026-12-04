"use server";

import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  cities,
  drivers,
  hubs,
  movementApprovals,
  users,
  vehicleAssignments,
  vehicleMovements,
  vehicleStatusHistory,
  vehicles,
} from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit, getSettings } from "@/lib/audit";
import { authorize, authorizeMovementApprover } from "@/lib/auth";
import { CATEGORY_LABEL, MOVEMENT_TYPE_LABEL, SETTING_KEYS } from "@/lib/constants";
import { appUrl, enqueueEmail, flushOutbox } from "@/lib/email/outbox";
import { checkMovement } from "@/lib/rules";
import { emptyToNull, formatDate, formatInr, movementNo } from "@/lib/utils";
import { lockSql } from "@/lib/vehicles/locks";
import { movementDecisionSchema, movementSchema } from "@/lib/validation";

export type VehicleLookup = {
  id: string;
  chassisNo: string;
  registrationNo: string | null;
  category: string | null;
  variant: string | null;
  businessModel: string | null;
  deploymentStatus: string;
  condition: string;
  cityName: string | null;
  hubName: string | null;
  hubType: string | null;
  driver: string | null;
  openMovement: boolean;
};

// The movement form starts from the chassis number; everything about the
// vehicle's current position is read from the database, never typed in.
export async function lookupVehicleByChassis(chassisNo: string): Promise<ActionResult> {
  return run(async () => {
    await authorize("movements", "create");
    const ref = chassisNo.toUpperCase().replace(/\s+/g, "");
    if (!ref) throw new AppError("Enter a chassis number.");
    const [v] = await db
      .select({
        id: vehicles.id,
        chassisNo: vehicles.chassisNo,
        registrationNo: vehicles.registrationNo,
        category: vehicles.category,
        variant: vehicles.variant,
        businessModel: vehicles.businessModel,
        deploymentStatus: vehicles.deploymentStatus,
        condition: vehicles.condition,
        cityName: cities.name,
        hubName: hubs.name,
        hubType: hubs.hubType,
      })
      .from(vehicles)
      .leftJoin(cities, eq(cities.id, vehicles.cityId))
      .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
      .where(eq(vehicles.chassisNo, ref))
      .limit(1);
    if (!v) throw new AppError(`No vehicle found with chassis number "${ref}".`);

    const [assigned] = await db
      .select({ name: drivers.name, code: drivers.driverCode })
      .from(vehicleAssignments)
      .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId))
      .where(and(eq(vehicleAssignments.vehicleId, v.id), isNull(vehicleAssignments.unassignedAt)))
      .limit(1);
    const open = await db
      .select({ status: vehicleMovements.status })
      .from(vehicleMovements)
      .where(eq(vehicleMovements.vehicleId, v.id));
    const data: VehicleLookup = {
      ...v,
      driver: assigned ? `${assigned.name} (${assigned.code})` : null,
      openMovement: open.some((m) => ["pending_approval", "approved", "in_transit"].includes(m.status)),
    };
    return { ok: true, data };
  });
}

export async function createMovement(fd: FormData): Promise<ActionResult> {
  const result = await run(async () => {
    const user = await authorize("movements", "create");
    const v = movementSchema.parse(formObject(fd));
    const chassisNo = v.chassisNo.toUpperCase().replace(/\s+/g, "");

    const id = await db.transaction(async (tx) => {
      const [vehicle] = await tx.select().from(vehicles).where(eq(vehicles.chassisNo, chassisNo)).limit(1).for("update");
      if (!vehicle) throw new AppError(`No vehicle found with chassis number "${chassisNo}".`);

      const [toHub] = await tx
        .select({ id: hubs.id, name: hubs.name, hubType: hubs.hubType, cityName: cities.name })
        .from(hubs)
        .innerJoin(cities, eq(cities.id, hubs.cityId))
        .where(and(eq(hubs.id, v.toHubId), eq(hubs.cityId, v.toCityId)))
        .limit(1);
      if (!toHub) throw new AppError("The destination hub does not belong to the destination city.");

      let from: { name: string; hubType: (typeof hubs.$inferSelect)["hubType"]; cityName: string } | undefined;
      if (vehicle.hubId) {
        [from] = await tx
          .select({ name: hubs.name, hubType: hubs.hubType, cityName: cities.name })
          .from(hubs)
          .innerJoin(cities, eq(cities.id, hubs.cityId))
          .where(eq(hubs.id, vehicle.hubId))
          .limit(1);
      }

      const problem = checkMovement({
        type: v.movementType,
        fromHubId: vehicle.hubId,
        toHubId: v.toHubId,
        fromHubType: from?.hubType ?? null,
        toHubType: toHub.hubType,
        businessModel: vehicle.businessModel,
      });
      if (problem) throw new AppError(problem);

      const existing = await tx
        .select({ seq: vehicleMovements.seq, status: vehicleMovements.status })
        .from(vehicleMovements)
        .where(eq(vehicleMovements.vehicleId, vehicle.id));
      const blocking = existing.find((m) => ["pending_approval", "approved", "in_transit"].includes(m.status));
      if (blocking) throw new AppError(`This vehicle already has an open movement request (${movementNo(blocking.seq)}).`);

      const [assignment] = await tx
        .select({ driverId: vehicleAssignments.driverId, name: drivers.name, code: drivers.driverCode })
        .from(vehicleAssignments)
        .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId))
        .where(and(eq(vehicleAssignments.vehicleId, vehicle.id), isNull(vehicleAssignments.unassignedAt)))
        .limit(1);

      const [row] = await tx
        .insert(vehicleMovements)
        .values({
          vehicleId: vehicle.id,
          movementType: v.movementType,
          purpose: v.purpose,
          estimatedCost: v.estimatedCost,
          fromCityId: vehicle.cityId,
          fromHubId: vehicle.hubId,
          toCityId: v.toCityId,
          toHubId: v.toHubId,
          driverId: assignment?.driverId ?? null,
          proposedDate: v.proposedDate,
          reason: v.reason,
          remarks: emptyToNull(v.remarks),
          requestedBy: user.id,
        })
        .returning({ id: vehicleMovements.id, seq: vehicleMovements.seq });

      const number = movementNo(row.seq);
      const rows: [string, string][] = [
        ["Request", number],
        ["Movement type", MOVEMENT_TYPE_LABEL[v.movementType]],
        ["Chassis number", vehicle.chassisNo],
        ["Vehicle registration number", vehicle.registrationNo ?? "Not registered"],
        ["Vehicle category", vehicle.category ? CATEGORY_LABEL[vehicle.category] : "-"],
        ["From", from ? `${from.cityName} / ${from.name}` : "Not recorded"],
        ["To", `${toHub.cityName} / ${toHub.name}`],
        ["Assigned driver", assignment ? `${assignment.name} (${assignment.code})` : "None"],
        ["Proposed date", formatDate(v.proposedDate)],
        ["Purpose", v.purpose],
        ["Estimated cost", formatInr(v.estimatedCost)],
        ["Reason", v.reason],
        ["Remarks", v.remarks || "-"],
        ["Requested by", `${user.fullName} (${user.email})`],
      ];
      const link = { linkUrl: appUrl(`/movements/${row.id}`), linkLabel: "Review request" };

      // Approver address: the configured email, else the approver account's own email.
      const settings = await getSettings(tx, [SETTING_KEYS.movementApproverEmail, SETTING_KEYS.movementApproverUserId]);
      let approverEmail = settings[SETTING_KEYS.movementApproverEmail];
      if (!approverEmail && settings[SETTING_KEYS.movementApproverUserId]) {
        const [approver] = await tx.select({ email: users.email }).from(users).where(eq(users.id, settings[SETTING_KEYS.movementApproverUserId]!)).limit(1);
        approverEmail = approver?.email ?? null;
      }
      if (approverEmail) {
        await enqueueEmail(tx, {
          eventKey: `movement-requested:${row.id}`,
          to: approverEmail,
          subject: `Approval needed: ${number} ${MOVEMENT_TYPE_LABEL[v.movementType]} - ${vehicle.chassisNo}`,
          payload: { title: `Vehicle movement ${number} needs your approval`, intro: "A new vehicle movement request is waiting for your decision.", rows, ...link },
        });
      }
      await enqueueEmail(tx, {
        eventKey: `movement-ack:${row.id}`,
        to: user.email,
        subject: `Request received: ${number}`,
        payload: { title: `Movement request ${number} submitted`, intro: "Your request has been saved and sent for approval.", rows, linkUrl: link.linkUrl, linkLabel: "View request" },
      });
      await audit(tx, user.id, "movement.request", "vehicle_movement", row.id, {
        number,
        chassisNo: vehicle.chassisNo,
        type: v.movementType,
        estimatedCost: v.estimatedCost,
        approverEmailQueued: !!approverEmail,
      });
      return row.id;
    });
    return { ok: true, redirectTo: `/movements/${id}` };
  });
  if (result.ok) {
    await flushOutbox(); // only after the transaction has committed
    revalidatePath("/movements");
    revalidatePath("/approvals");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function decideMovement(fd: FormData): Promise<ActionResult> {
  const result = await run(async () => {
    const user = await authorizeMovementApprover();
    const v = movementDecisionSchema.parse(formObject(fd));
    await db.transaction(async (tx) => {
      // Guarded update: only a still-pending request can be decided, so a
      // double click or a second tab cannot record two decisions.
      const [movement] = await tx
        .update(vehicleMovements)
        .set({ status: v.decision })
        .where(and(eq(vehicleMovements.id, v.movementId), eq(vehicleMovements.status, "pending_approval")))
        .returning();
      if (!movement) throw new AppError("This request has already been decided.");
      await tx.insert(movementApprovals).values({
        movementId: movement.id,
        approverId: user.id,
        decision: v.decision,
        reason: emptyToNull(v.reason),
      });
      const [requester] = await tx.select({ email: users.email }).from(users).where(eq(users.id, movement.requestedBy)).limit(1);
      const [vehicle] = await tx.select({ chassisNo: vehicles.chassisNo }).from(vehicles).where(eq(vehicles.id, movement.vehicleId)).limit(1);
      const number = movementNo(movement.seq);
      const approved = v.decision === "approved";
      if (requester) {
        await enqueueEmail(tx, {
          eventKey: `movement-decision:${movement.id}`,
          to: requester.email,
          subject: `${number} ${approved ? "approved" : "rejected"}`,
          payload: {
            title: `Movement request ${number} ${approved ? "approved" : "rejected"}`,
            intro: approved
              ? "Your request was approved. Record the dispatch in the platform when the vehicle leaves."
              : "Your request was rejected.",
            rows: [
              ["Request", number],
              ["Chassis number", vehicle?.chassisNo ?? "-"],
              ["Movement type", MOVEMENT_TYPE_LABEL[movement.movementType]],
              ["Decision by", user.fullName],
              ...(approved ? [] : ([["Rejection reason", v.reason]] as [string, string][])),
              ...(approved && v.reason ? ([["Approver note", v.reason]] as [string, string][]) : []),
            ],
            linkUrl: appUrl(`/movements/${movement.id}`),
            linkLabel: "Open request",
          },
        });
      }
      await audit(tx, user.id, approved ? "movement.approve" : "movement.reject", "vehicle_movement", movement.id, { number, reason: v.reason || null });
    });
    return { ok: true, message: `Request ${v.decision}.` };
  });
  if (result.ok) {
    await flushOutbox();
    revalidatePath("/movements");
    revalidatePath("/approvals");
    revalidatePath("/dashboard");
  }
  return result;
}

export async function dispatchMovement(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("movements", "edit");
    const id = String(fd.get("movementId") ?? "");
    await db.transaction(async (tx) => {
      const [movement] = await tx
        .update(vehicleMovements)
        .set({ status: "in_transit", dispatchedAt: new Date(), dispatchedBy: user.id })
        .where(and(eq(vehicleMovements.id, id), eq(vehicleMovements.status, "approved")))
        .returning({ id: vehicleMovements.id, seq: vehicleMovements.seq });
      if (!movement) throw new AppError("Only an approved request can be dispatched.");
      await audit(tx, user.id, "movement.dispatch", "vehicle_movement", movement.id, { number: movementNo(movement.seq) });
    });
    revalidatePath(`/movements/${id}`);
    revalidatePath("/movements");
    revalidatePath("/dashboard");
    return { ok: true, message: "Dispatch recorded. The vehicle is now In Transit." };
  });
}

// The vehicle's official city and hub change here and nowhere else.
export async function confirmArrival(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("movements", "edit");
    const id = String(fd.get("movementId") ?? "");
    const fromHub = alias(hubs, "from_hub");
    const toHub = alias(hubs, "to_hub");
    await db.transaction(async (tx) => {
      const [movement] = await tx
        .update(vehicleMovements)
        .set({ status: "completed", arrivedAt: new Date(), arrivedBy: user.id })
        .where(and(eq(vehicleMovements.id, id), eq(vehicleMovements.status, "in_transit")))
        .returning();
      if (!movement) throw new AppError("Only a movement that is In Transit can be marked as arrived.");

      const [names] = await tx
        .select({ fromName: fromHub.name, toName: toHub.name })
        .from(vehicleMovements)
        .leftJoin(fromHub, eq(fromHub.id, vehicleMovements.fromHubId))
        .leftJoin(toHub, eq(toHub.id, vehicleMovements.toHubId))
        .where(eq(vehicleMovements.id, id))
        .limit(1);

      await tx
        .update(vehicles)
        .set({ cityId: movement.toCityId, hubId: movement.toHubId, appLocked: lockSql(["cityId"], user), updatedAt: new Date() })
        .where(eq(vehicles.id, movement.vehicleId));
      await tx.insert(vehicleStatusHistory).values({
        vehicleId: movement.vehicleId,
        field: "location",
        oldValue: names?.fromName ?? null,
        newValue: names?.toName ?? null,
        reason: `Movement ${movementNo(movement.seq)} completed`,
        changedBy: user.id,
      });
      await audit(tx, user.id, "movement.complete", "vehicle_movement", movement.id, {
        number: movementNo(movement.seq),
        vehicleId: movement.vehicleId,
        toCityId: movement.toCityId,
        toHubId: movement.toHubId,
      });
    });
    revalidatePath(`/movements/${id}`);
    revalidatePath("/movements");
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return { ok: true, message: "Arrival confirmed. The vehicle's city and hub have been updated." };
  });
}
