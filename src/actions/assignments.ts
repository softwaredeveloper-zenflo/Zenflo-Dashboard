"use server";

import { and, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { drivers, vehicleAssignments, vehicles } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { checkAssignment } from "@/lib/rules";
import { assignSchema, unassignSchema } from "@/lib/validation";

export async function assignVehicle(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("assignments", "create");
    const v = assignSchema.parse(formObject(fd));
    const ref = v.vehicleRef.toUpperCase().replace(/[\s-]+/g, "");

    await db.transaction(async (tx) => {
      const [vehicle] = await tx
        .select()
        .from(vehicles)
        .where(or(eq(vehicles.chassisNo, ref), eq(vehicles.registrationNo, ref)))
        .for("update")
        .limit(1);
      if (!vehicle) throw new AppError(`No vehicle found with chassis or registration number "${ref}".`);
      const [driver] = await tx.select().from(drivers).where(eq(drivers.id, v.driverId)).limit(1).for("update");
      if (!driver) throw new AppError("Driver not found.");

      const [vehicleBusy] = await tx
        .select({ id: vehicleAssignments.id })
        .from(vehicleAssignments)
        .where(and(eq(vehicleAssignments.vehicleId, vehicle.id), isNull(vehicleAssignments.unassignedAt)))
        .limit(1);
      const [driverBusy] = await tx
        .select({ id: vehicleAssignments.id })
        .from(vehicleAssignments)
        .where(and(eq(vehicleAssignments.driverId, driver.id), isNull(vehicleAssignments.unassignedAt)))
        .limit(1);

      const problem = checkAssignment(
        { category: vehicle.category, condition: vehicle.condition, hasActiveAssignment: !!vehicleBusy },
        { category: driver.category, status: driver.status, hasActiveAssignment: !!driverBusy },
      );
      if (problem) throw new AppError(problem);

      // The partial unique indexes are the final guard if two users click at once.
      const [row] = await tx
        .insert(vehicleAssignments)
        .values({ vehicleId: vehicle.id, driverId: driver.id, assignedBy: user.id })
        .returning({ id: vehicleAssignments.id });
      await audit(tx, user.id, "assignment.create", "vehicle_assignment", row.id, {
        vehicleId: vehicle.id,
        chassisNo: vehicle.chassisNo,
        driverId: driver.id,
        driverCode: driver.driverCode,
      });
    });
    revalidatePath("/assignments");
    revalidatePath("/dashboard");
    return { ok: true, message: "Vehicle assigned." };
  });
}

export async function unassignVehicle(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("assignments", "edit");
    const v = unassignSchema.parse(formObject(fd));
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(vehicleAssignments)
        .set({ unassignedAt: new Date(), unassignedBy: user.id, unassignReason: v.reason })
        .where(and(eq(vehicleAssignments.id, v.assignmentId), isNull(vehicleAssignments.unassignedAt)))
        .returning({ id: vehicleAssignments.id });
      if (!row) throw new AppError("This assignment has already been ended.");
      await audit(tx, user.id, "assignment.end", "vehicle_assignment", row.id, { reason: v.reason });
    });
    revalidatePath("/assignments");
    revalidatePath("/dashboard");
    return { ok: true, message: "Assignment ended." };
  });
}
