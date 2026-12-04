// Checks for a bulk movement request. Pure-ish helpers shared by the preview
// (before submitting) and the submit itself (re-checked inside the
// transaction), so what the preview says is exactly what will happen.
import { eq, inArray, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { cities, hubs, vehicleMovements, vehicles } from "@/db/schema";
import type { BusinessModel, HubType, MovementType } from "@/lib/constants";
import { checkMovement } from "@/lib/rules";

export const MAX_BULK = 300;

// "MD9 ZNS-YV25A 624025, dl4ec3052" -> ["MD9ZNSYV25A624025", "DL4EC3052"]
export function parseVehicleRefs(text: string): string[] {
  return text
    .split(/[\n,;\t]+/)
    .map((s) => s.toUpperCase().replace(/[\s-]+/g, ""))
    .filter((s) => s.length >= 4);
}

export type BulkCheckRow = {
  ref: string; // as typed (cleaned)
  ok: boolean;
  problem: string | null;
  vehicleId: string | null;
  chassisNo: string | null;
  registrationNo: string | null;
  businessModel: string | null;
  fromCity: string | null;
  fromHub: string | null;
  fromHubId: string | null;
  fromCityId: string | null;
};

// Look up every typed chassis / registration number and say, for each one,
// whether this movement can be raised for it.
export async function checkBulk(
  tx: DbOrTx,
  refs: string[],
  plan: { type: MovementType; toHubId: string; toHubType: HubType },
  lock = false,
): Promise<BulkCheckRow[]> {
  const clean = refs.map((r) => r.toUpperCase().replace(/[\s-]+/g, ""));
  const norm = (col: typeof vehicles.chassisNo | typeof vehicles.registrationNo) => sql`upper(regexp_replace(coalesce(${col}, ''), '[\\s-]+', '', 'g'))`;
  const unique = [...new Set(clean)];
  const list = sql.join(
    unique.map((u) => sql`${u}`),
    sql`, `,
  );

  let q = tx
    .select({
      id: vehicles.id,
      chassisNo: vehicles.chassisNo,
      registrationNo: vehicles.registrationNo,
      businessModel: vehicles.businessModel,
      cityId: vehicles.cityId,
      hubId: vehicles.hubId,
      cityName: cities.name,
      hubName: hubs.name,
      hubType: hubs.hubType,
      chassisKey: sql<string>`${norm(vehicles.chassisNo)}`,
      regKey: sql<string>`${norm(vehicles.registrationNo)}`,
    })
    .from(vehicles)
    .leftJoin(cities, eq(cities.id, vehicles.cityId))
    .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
    .where(sql`${norm(vehicles.chassisNo)} in (${list}) or ${norm(vehicles.registrationNo)} in (${list})`)
    .$dynamic();
  if (lock) q = q.for("update", { of: vehicles });
  const found = unique.length ? await q : [];

  const open = found.length
    ? await tx
        .select({ vehicleId: vehicleMovements.vehicleId, seq: vehicleMovements.seq })
        .from(vehicleMovements)
        .where(
          sql`${inArray(
            vehicleMovements.vehicleId,
            found.map((f) => f.id),
          )} and ${vehicleMovements.status} in ('pending_approval', 'approved', 'in_transit')`,
        )
    : [];
  const openFor = new Map(open.map((o) => [o.vehicleId, o.seq]));

  const seenVehicle = new Set<string>();
  const seenRef = new Set<string>();
  return clean.map((ref) => {
    const base = { ref, vehicleId: null, chassisNo: null, registrationNo: null, businessModel: null, fromCity: null, fromHub: null, fromHubId: null, fromCityId: null };
    if (seenRef.has(ref)) return { ...base, ok: false, problem: "Listed twice; counted once." };
    seenRef.add(ref);
    const v = found.find((f) => f.chassisKey === ref) ?? found.find((f) => f.regKey === ref);
    if (!v) return { ...base, ok: false, problem: "No vehicle with this chassis or registration number." };
    const row = {
      ref,
      vehicleId: v.id,
      chassisNo: v.chassisNo,
      registrationNo: v.registrationNo,
      businessModel: v.businessModel,
      fromCity: v.cityName,
      fromHub: v.hubName,
      fromHubId: v.hubId,
      fromCityId: v.cityId,
    };
    if (seenVehicle.has(v.id)) return { ...row, ok: false, problem: "Same vehicle as another line (chassis and registration both listed)." };
    seenVehicle.add(v.id);
    if (openFor.has(v.id)) return { ...row, ok: false, problem: `Already has an open movement (MOV-${String(openFor.get(v.id)).padStart(5, "0")}).` };
    const problem = checkMovement({
      type: plan.type,
      fromHubId: v.hubId,
      toHubId: plan.toHubId,
      fromHubType: v.hubType ?? null,
      toHubType: plan.toHubType,
      businessModel: (v.businessModel as BusinessModel | null) ?? null,
    });
    return { ...row, ok: !problem, problem };
  });
}
