import { and, eq, ilike, or, type SQL } from "drizzle-orm";
import { vehicleMovements, vehicles } from "@/db/schema";
import { MOVEMENT_STATUSES, MOVEMENT_TYPES, pick } from "@/lib/constants";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f-]{36}$/i;

// Vehicle movement filters, shared by the Vehicle Movement page and its Excel
// download. Queries using them must join vehicles (search filter).
// batch: one bulk request's vehicles (used by the batch page's download).
export function movementFilters(sp: Params) {
  const f = {
    q: first(sp.q),
    status: first(sp.status),
    type: first(sp.type),
    batch: first(sp.batch),
  };

  const conds: SQL[] = [];
  const status = pick(f.status, MOVEMENT_STATUSES);
  if (status) conds.push(eq(vehicleMovements.status, status));
  const type = pick(f.type, MOVEMENT_TYPES);
  if (type) conds.push(eq(vehicleMovements.movementType, type));
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    conds.push(
      or(
        ilike(vehicles.chassisNo, like),
        ilike(vehicles.registrationNo, like),
      )!,
    );
  }
  if (UUID.test(f.batch)) conds.push(eq(vehicleMovements.batchId, f.batch));

  return {
    f,
    where: conds.length ? and(...conds) : undefined,
    filtered: conds.length > 0,
  };
}
