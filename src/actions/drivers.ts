"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { driverStatusHistory, drivers, hubs, vehicleAssignments } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import type { DbOrTx } from "@/db";
import { emptyToNull } from "@/lib/utils";
import { driverSchema, driverStatusSchema } from "@/lib/validation";

async function checkHub(tx: DbOrTx, cityId: string | null, hubId: string | null) {
  if (!hubId) return;
  if (!cityId) throw new AppError("Select a city for the chosen hub.");
  const [hub] = await tx.select().from(hubs).where(and(eq(hubs.id, hubId), eq(hubs.cityId, cityId))).limit(1);
  if (!hub) throw new AppError("The selected hub does not belong to the selected city.");
}

export async function createDriver(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("drivers", "create");
    const v = driverSchema.parse(formObject(fd));
    const cityId = emptyToNull(v.cityId);
    const hubId = emptyToNull(v.hubId);
    const id = await db.transaction(async (tx) => {
      await checkHub(tx, cityId, hubId);
      const [row] = await tx
        .insert(drivers)
        .values({
          driverCode: v.driverCode.toUpperCase(),
          name: v.name,
          phone: v.phone,
          category: v.category,
          cityId,
          hubId,
          licenceNo: emptyToNull(v.licenceNo),
          licenceExpiry: emptyToNull(v.licenceExpiry),
          businessModel: v.businessModel === "" ? null : v.businessModel,
          status: v.status,
          notes: emptyToNull(v.notes),
        })
        .returning({ id: drivers.id });
      await tx.insert(driverStatusHistory).values({ driverId: row.id, oldStatus: null, newStatus: v.status, reason: "Driver created", changedBy: user.id });
      await audit(tx, user.id, "driver.create", "driver", row.id, { driverCode: v.driverCode.toUpperCase(), name: v.name });
      return row.id;
    });
    revalidatePath("/drivers");
    revalidatePath("/dashboard");
    return { ok: true, redirectTo: `/drivers/${id}` };
  });
}

// Status is not editable here; it changes only through changeDriverStatus.
export async function updateDriver(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("drivers", "edit");
    const id = String(fd.get("id") ?? "");
    const v = driverSchema.parse(formObject(fd));
    const cityId = emptyToNull(v.cityId);
    const hubId = emptyToNull(v.hubId);
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(drivers).where(eq(drivers.id, id)).limit(1);
      if (!before) throw new AppError("Driver not found.");
      await checkHub(tx, cityId, hubId);
      if (before.category !== v.category) {
        const [active] = await tx
          .select({ id: vehicleAssignments.id })
          .from(vehicleAssignments)
          .where(and(eq(vehicleAssignments.driverId, id), isNull(vehicleAssignments.unassignedAt)))
          .limit(1);
        if (active) throw new AppError("This driver has an active assignment. End it before changing the vehicle category eligibility.");
      }
      const next = {
        driverCode: v.driverCode.toUpperCase(),
        name: v.name,
        phone: v.phone,
        category: v.category,
        cityId,
        hubId,
        licenceNo: emptyToNull(v.licenceNo),
        licenceExpiry: emptyToNull(v.licenceExpiry),
        businessModel: v.businessModel === "" ? null : v.businessModel,
        notes: emptyToNull(v.notes),
      };
      await tx.update(drivers).set({ ...next, updatedAt: new Date() }).where(eq(drivers.id, id));
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [key, value] of Object.entries(next)) {
        const old = (before as Record<string, unknown>)[key];
        if ((old ?? null) !== (value ?? null)) changes[key] = { from: old ?? null, to: value ?? null };
      }
      await audit(tx, user.id, "driver.update", "driver", id, { changes });
    });
    revalidatePath("/drivers");
    revalidatePath("/dashboard");
    return { ok: true, redirectTo: `/drivers/${id}` };
  });
}

export async function changeDriverStatus(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("drivers", "edit");
    const v = driverStatusSchema.parse(formObject(fd));
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(drivers).where(eq(drivers.id, v.driverId)).limit(1).for("update");
      if (!before) throw new AppError("Driver not found.");
      if (before.status === v.status) throw new AppError("Nothing was changed.");

      const [active] = await tx
        .select()
        .from(vehicleAssignments)
        .where(and(eq(vehicleAssignments.driverId, v.driverId), isNull(vehicleAssignments.unassignedAt)))
        .limit(1);
      if (active && v.status === "inactive") {
        if (!v.assignmentDecision) {
          throw new AppError("This driver has an active vehicle assignment. Choose whether to keep or end the assignment, then save again.");
        }
        if (v.assignmentDecision === "end") {
          await tx
            .update(vehicleAssignments)
            .set({ unassignedAt: new Date(), unassignedBy: user.id, unassignReason: `Driver deactivated: ${v.reason}` })
            .where(eq(vehicleAssignments.id, active.id));
          await audit(tx, user.id, "assignment.end", "vehicle_assignment", active.id, { via: "driver deactivation", reason: v.reason });
        }
      }
      await tx.update(drivers).set({ status: v.status, updatedAt: new Date() }).where(eq(drivers.id, v.driverId));
      await tx.insert(driverStatusHistory).values({ driverId: v.driverId, oldStatus: before.status, newStatus: v.status, reason: v.reason, changedBy: user.id });
      await audit(tx, user.id, v.status === "active" ? "driver.activate" : "driver.deactivate", "driver", v.driverId, { reason: v.reason });
    });
    revalidatePath(`/drivers/${v.driverId}`);
    revalidatePath("/drivers");
    revalidatePath("/dashboard");
    return { ok: true, message: "Driver status updated." };
  });
}
