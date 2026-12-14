import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { cities, hubs, vehicles } from "@/db/schema";
import { BUSINESS_MODEL_LABEL, CATEGORY_LABEL, CONDITION_LABEL, DEPLOYMENT_LABEL, REGISTRATION_LABEL } from "@/lib/constants";
import { EXPORT_MAX_ROWS, exportUser, paramsOf, xlsxResponse, type Col } from "@/lib/export/xlsx";
import { vehicleFilters } from "@/lib/filters/vehicles";

export const dynamic = "force-dynamic";

// GET /vehicles/export?<same filters as the list> -> Excel file.
export async function GET(req: Request) {
  const user = await exportUser("vehicles");
  if (user instanceof Response) return user;
  const { f, where } = vehicleFilters(paramsOf(req));

  const rows = await db
    .select({ v: vehicles, cityName: cities.name, hubName: hubs.name })
    .from(vehicles)
    .leftJoin(cities, eq(cities.id, vehicles.cityId))
    .leftJoin(hubs, eq(hubs.id, vehicles.hubId))
    .where(where)
    .orderBy(asc(vehicles.chassisNo))
    .limit(EXPORT_MAX_ROWS + 1);
  const truncated = rows.length > EXPORT_MAX_ROWS;

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { header: "Chassis no.", value: (r) => r.v.chassisNo, width: 22 },
    { header: "Registration no.", value: (r) => r.v.registrationNo, width: 16 },
    { header: "Registration status", value: (r) => REGISTRATION_LABEL[r.v.registrationStatus] },
    { header: "Category", value: (r) => (r.v.category ? CATEGORY_LABEL[r.v.category] : "") },
    { header: "Variant", value: (r) => r.v.variant },
    { header: "Make", value: (r) => r.v.make },
    { header: "Model", value: (r) => r.v.model },
    { header: "City", value: (r) => r.cityName },
    { header: "Hub", value: (r) => r.hubName, width: 22 },
    { header: "Business model", value: (r) => (r.v.businessModel ? BUSINESS_MODEL_LABEL[r.v.businessModel] : "NA") },
    { header: "Deployment", value: (r) => DEPLOYMENT_LABEL[r.v.deploymentStatus] },
    { header: "Condition", value: (r) => CONDITION_LABEL[r.v.condition] },
    { header: "Client", value: (r) => r.v.client, width: 20 },
    { header: "Owner", value: (r) => r.v.owner },
    { header: "Area manager", value: (r) => r.v.areaManager, width: 18 },
    { header: "Area manager contact", value: (r) => r.v.areaManagerContact },
    { header: "Insurance expiry", value: (r) => r.v.insuranceExpiry, type: "date" },
    { header: "Insurance note", value: (r) => r.v.insuranceNote, width: 24 },
    { header: "Fleet age", value: (r) => r.v.fleetAge },
    { header: "Dispatch date", value: (r) => r.v.dispatchDate, type: "date" },
    { header: "Invoice number", value: (r) => r.v.invoiceNumber },
    { header: "Invoice date", value: (r) => r.v.invoiceDate, type: "date" },
    { header: "IoT make", value: (r) => r.v.iotMake },
    { header: "IoT number", value: (r) => r.v.iotNumber, width: 18 },
    { header: "Status note", value: (r) => r.v.statusNote, width: 30 },
    { header: "Remark", value: (r) => r.v.remark, width: 30 },
    { header: "Other remark", value: (r) => r.v.otherRemark, width: 30 },
    { header: "Last updated", value: (r) => r.v.updatedAt, type: "datetime", width: 18 },
  ];

  return xlsxResponse({
    filename: "zenflo-vehicles",
    title: "Vehicle Management",
    user,
    filters: f,
    truncated,
    sheets: [{ name: "Vehicles", cols, rows: rows.slice(0, EXPORT_MAX_ROWS) }],
  });
}
