import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  cities,
  drivers,
  hubs,
  users,
  vehicleAssignments,
  vehicles,
} from "@/db/schema";
import { CATEGORY_LABEL } from "@/lib/constants";
import {
  EXPORT_MAX_ROWS,
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { assignmentFilters } from "@/lib/filters/assignments";

export const dynamic = "force-dynamic";

const assigner = alias(users, "assigner");
const ender = alias(users, "ender");

// GET /assignments/export[?status=active|ended] -> Excel file (all assignments
// by default: active first, then ended, newest first).
export async function GET(req: Request) {
  const user = await exportUser("assignments");
  if (user instanceof Response) return user;
  const { f, where } = assignmentFilters(paramsOf(req));

  const rows = await db
    .select({
      a: vehicleAssignments,
      chassisNo: vehicles.chassisNo,
      registrationNo: vehicles.registrationNo,
      category: vehicles.category,
      variant: vehicles.variant,
      cityName: cities.name,
      hubName: hubs.name,
      driverName: drivers.name,
      driverCode: drivers.driverCode,
      driverPhone: drivers.phone,
      assignedByName: assigner.fullName,
      endedByName: ender.fullName,
    })
    .from(vehicleAssignments)
    .innerJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
    .innerJoin(drivers, eq(drivers.id, vehicleAssignments.driverId))
    .leftJoin(cities, eq(cities.id, vehicles.cityId))
    .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
    .leftJoin(assigner, eq(assigner.id, vehicleAssignments.assignedBy))
    .leftJoin(ender, eq(ender.id, vehicleAssignments.unassignedBy))
    .where(where)
    .orderBy(desc(vehicleAssignments.assignedAt))
    .limit(EXPORT_MAX_ROWS + 1);
  const truncated = rows.length > EXPORT_MAX_ROWS;
  const list = rows
    .slice(0, EXPORT_MAX_ROWS)
    .sort(
      (x, y) =>
        Number(x.a.unassignedAt !== null) - Number(y.a.unassignedAt !== null),
    );

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { header: "Status", value: (r) => (r.a.unassignedAt ? "Ended" : "Active") },
    { header: "Registration no.", value: (r) => r.registrationNo, width: 16 },
    { header: "Chassis no.", value: (r) => r.chassisNo, width: 22 },
    {
      header: "Category",
      value: (r) => (r.category ? CATEGORY_LABEL[r.category] : ""),
    },
    { header: "Variant", value: (r) => r.variant },
    { header: "Vehicle city", value: (r) => r.cityName },
    { header: "Vehicle hub", value: (r) => r.hubName, width: 22 },
    { header: "Driver ID", value: (r) => r.driverCode, width: 14 },
    { header: "Driver name", value: (r) => r.driverName, width: 24 },
    { header: "Driver contact", value: (r) => r.driverPhone, width: 16 },
    {
      header: "Assigned at",
      value: (r) => r.a.assignedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Assigned by", value: (r) => r.assignedByName, width: 20 },
    {
      header: "Ended at",
      value: (r) => r.a.unassignedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Ended by", value: (r) => r.endedByName, width: 20 },
    { header: "End reason", value: (r) => r.a.unassignReason, width: 30 },
  ];

  return xlsxResponse({
    filename: "zenflo-assignments",
    title: "Vehicle Assignment",
    user,
    filters: f,
    truncated,
    sheets: [{ name: "Assignments", cols, rows: list }],
  });
}
