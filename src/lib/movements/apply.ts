import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { hubs, vehicleStatusHistory, vehicles } from "@/db/schema";
import { movementNo } from "@/lib/utils";
import { lockSql } from "@/lib/vehicles/locks";

type MovementRow = { seq: number; vehicleId: string; toCityId: string; toHubId: string };

// Moves the vehicle's official city and hub to the movement's destination.
// Called when a movement is approved; arrival calls it again, which is a
// no-op unless the vehicle is not yet at the destination (for example a
// request approved before this rule, or a sheet sync in between).
export async function applyMovementToVehicle(
  tx: DbOrTx,
  movement: MovementRow,
  user: { id: string; fullName: string },
  event: "approved" | "completed",
): Promise<boolean> {
  const [current] = await tx
    .select({ cityId: vehicles.cityId, hubId: vehicles.hubId, hubName: hubs.name })
    .from(vehicles)
    .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
    .where(eq(vehicles.id, movement.vehicleId))
    .limit(1);
  if (!current) return false;
  if (current.cityId === movement.toCityId && current.hubId === movement.toHubId) return false;

  const [toHub] = await tx.select({ name: hubs.name }).from(hubs).where(eq(hubs.id, movement.toHubId)).limit(1);
  await tx
    .update(vehicles)
    .set({ cityId: movement.toCityId, hubId: movement.toHubId, appLocked: lockSql(["cityId"], user), updatedAt: new Date() })
    .where(eq(vehicles.id, movement.vehicleId));
  await tx.insert(vehicleStatusHistory).values({
    vehicleId: movement.vehicleId,
    field: "location",
    oldValue: current.hubName ?? null,
    newValue: toHub?.name ?? null,
    reason: `Movement ${movementNo(movement.seq)} ${event}`,
    changedBy: user.id,
  });
  return true;
}
