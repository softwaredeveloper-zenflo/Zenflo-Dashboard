import { isNotNull, isNull, type SQL } from "drizzle-orm";
import { vehicleAssignments } from "@/db/schema";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;

// Vehicle Assignment filters, shared by the page and its Excel download.
// status: "active" (not ended), "ended", or empty for every assignment.
export function assignmentFilters(sp: Params) {
  const f = { status: first(sp.status) };
  let where: SQL | undefined;
  if (f.status === "active") where = isNull(vehicleAssignments.unassignedAt);
  else if (f.status === "ended")
    where = isNotNull(vehicleAssignments.unassignedAt);
  return { f, where };
}
