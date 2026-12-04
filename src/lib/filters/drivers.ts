import { and, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { drivers, vehicleAssignments, vehicles } from "@/db/schema";
import {
  BUSINESS_MODELS,
  CATEGORIES,
  DRIVER_STATUSES,
  pick,
} from "@/lib/constants";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;

// Driver list filters, shared by the Driver Management page and its Excel
// download so both always select exactly the same drivers.
export function driverFilters(sp: Params) {
  const f = {
    q: first(sp.q),
    city: first(sp.city),
    hub: first(sp.hub),
    category: first(sp.category),
    status: first(sp.status),
    model: first(sp.model),
  };

  const conds: SQL[] = [];
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    conds.push(
      or(
        ilike(drivers.name, like),
        ilike(drivers.phone, like),
        ilike(drivers.driverCode, like),
      )!,
    );
  }
  const category = pick(f.category, CATEGORIES);
  if (category) conds.push(eq(drivers.category, category));
  const status = pick(f.status, DRIVER_STATUSES);
  if (status) conds.push(eq(drivers.status, status));
  const model = pick(f.model, BUSINESS_MODELS);
  if (model === "renting") {
    // Same definition as the "Total Drivers - on Renting" card.
    conds.push(
      or(
        eq(drivers.businessModel, "renting"),
        sql`exists (select 1 from ${vehicleAssignments} a join ${vehicles} v on v.id = a.vehicle_id where a.driver_id = ${drivers.id} and a.unassigned_at is null and v.business_model = 'renting')`,
      )!,
    );
  } else if (model) conds.push(eq(drivers.businessModel, model));
  if (/^[0-9a-f-]{36}$/i.test(f.city)) conds.push(eq(drivers.cityId, f.city));
  if (/^[0-9a-f-]{36}$/i.test(f.hub)) conds.push(eq(drivers.hubId, f.hub));
  const where = conds.length ? and(...conds) : undefined;

  return { f, where };
}
