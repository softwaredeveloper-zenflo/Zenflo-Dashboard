import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  cities,
  drivers,
  hubs,
  vehicleAssignments,
  vehicles,
} from "@/db/schema";
import {
  BUSINESS_MODEL_LABEL,
  CATEGORY_LABEL,
  DRIVER_STATUS_LABEL,
} from "@/lib/constants";
import {
  EXPORT_MAX_ROWS,
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { driverFilters } from "@/lib/filters/drivers";

export const dynamic = "force-dynamic";

// GET /drivers/export?<same filters as the list> -> Excel file.
export async function GET(req: Request) {
  const user = await exportUser("drivers");
  if (user instanceof Response) return user;
  const { f, where } = driverFilters(paramsOf(req));

  const rows = await db
    .select({
      d: drivers,
      cityName: cities.name,
      hubName: hubs.name,
      chassisNo: vehicles.chassisNo,
      registrationNo: vehicles.registrationNo,
      assignedAt: vehicleAssignments.assignedAt,
    })
    .from(drivers)
    .leftJoin(cities, eq(cities.id, drivers.cityId))
    .leftJoin(hubs, eq(hubs.id, drivers.hubId))
    // At most one active assignment per driver (unique index), so no duplicates.
    .leftJoin(
      vehicleAssignments,
      and(
        eq(vehicleAssignments.driverId, drivers.id),
        isNull(vehicleAssignments.unassignedAt),
      ),
    )
    .leftJoin(vehicles, eq(vehicles.id, vehicleAssignments.vehicleId))
    .where(where)
    .orderBy(asc(drivers.name))
    .limit(EXPORT_MAX_ROWS + 1);
  const truncated = rows.length > EXPORT_MAX_ROWS;

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { header: "Driver ID", value: (r) => r.d.driverCode, width: 14 },
    { header: "Name", value: (r) => r.d.name, width: 24 },
    { header: "Contact", value: (r) => r.d.phone, width: 16 },
    { header: "Vehicle category", value: (r) => CATEGORY_LABEL[r.d.category] },
    { header: "City", value: (r) => r.cityName },
    { header: "Hub", value: (r) => r.hubName, width: 22 },
    {
      header: "Business model",
      value: (r) =>
        r.d.businessModel ? BUSINESS_MODEL_LABEL[r.d.businessModel] : "NA",
    },
    { header: "Status", value: (r) => DRIVER_STATUS_LABEL[r.d.status] },
    { header: "Licence no.", value: (r) => r.d.licenceNo, width: 18 },
    { header: "Licence expiry", value: (r) => r.d.licenceExpiry, type: "date" },
    {
      header: "Assigned vehicle (registration)",
      value: (r) => r.registrationNo,
      width: 18,
    },
    {
      header: "Assigned vehicle (chassis)",
      value: (r) => r.chassisNo,
      width: 22,
    },
    {
      header: "Assigned since",
      value: (r) => r.assignedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Notes", value: (r) => r.d.notes, width: 30 },
    {
      header: "Added on",
      value: (r) => r.d.createdAt,
      type: "datetime",
      width: 18,
    },
    {
      header: "Last updated",
      value: (r) => r.d.updatedAt,
      type: "datetime",
      width: 18,
    },
  ];

  return xlsxResponse({
    filename: "zenflo-drivers",
    title: "Driver Management",
    user,
    filters: f,
    truncated,
    sheets: [{ name: "Drivers", cols, rows: rows.slice(0, EXPORT_MAX_ROWS) }],
  });
}
