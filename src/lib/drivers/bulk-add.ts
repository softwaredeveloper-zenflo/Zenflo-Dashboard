// Bulk add drivers in the driver sheet's own layout (the "Rental Pro" tab: one
// row per vehicle, the driver's details on the right). Rows copied from the
// sheet, or the template filled in, upload as they are. Each row adds the
// driver and assigns the row's vehicle (by Chassis No.) to them. Every row is
// checked first, and again on the server right before adding.
import { and, inArray, isNull, sql } from "drizzle-orm";
import type { db as Db } from "@/db";
import { cities, drivers, hubs, vehicleAssignments, vehicles } from "@/db/schema";
import type { BusinessModel, Category } from "@/lib/constants";
import { checkAssignment, variantCategory } from "@/lib/rules";
import { parseDriverRows, type SheetDriver } from "./sheet-sync";

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0] | typeof Db;

export const MAX_BULK_DRIVERS = 2000;

// The sheet's columns, in its order. `use` marks what bulk add reads; the
// vehicle columns are there so a copy of the sheet fits, and are left as they are.
export const DRIVER_COLUMNS: { header: string; note: string; use?: boolean; vehicle?: boolean }[] = [
  { header: "Owner", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Chassis No.", note: "The vehicle given to the driver. Must be in the platform; it is assigned to this driver.", use: true },
  { header: "Driver ID", note: "Required. Unique, e.g. D100001. Driver IDs already in the platform are skipped.", use: true },
  { header: "Battery id", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Vehicle No.", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Variant", note: "Used for the 2W / 3W category when the chassis is not in the platform.", use: true },
  { header: "Deployment Status", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Billing Module", note: "Rental or Leasing: the driver's business model.", use: true },
  { header: "Client", note: "Vehicle column (not read here).", vehicle: true },
  { header: "City", note: "Vehicle column (not read here). The driver gets the vehicle's city and hub.", vehicle: true },
  { header: "Parking / Hub", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Fit / Unfit", note: "Vehicle column (not read here). An Unfit vehicle is not assigned.", vehicle: true },
  { header: "Area Manager", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Contact", note: "Vehicle column (not read here).", vehicle: true },
  { header: "TL Name", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Contact", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Dispatch Date", note: "Vehicle column (not read here).", vehicle: true },
  { header: "IOT Make", note: "Vehicle column (not read here).", vehicle: true },
  { header: "IOT Number", note: "Vehicle column (not read here).", vehicle: true },
  { header: "Driver Name", note: "Required. Rows without a name are skipped.", use: true },
  { header: "Mobile Number", note: "Required. 8-15 digits.", use: true },
  { header: "Father Name", note: "Optional.", use: true },
  { header: "Married status", note: "Optional, e.g. Married / Unmarried.", use: true },
  { header: "Child", note: "Optional.", use: true },
  { header: "Aadhar card", note: "Optional. Shown masked (last 4 digits only).", use: true },
  { header: "Pan card", note: "Optional. Shown masked (last 4 characters only).", use: true },
  { header: "City", note: "The driver's own city. Optional.", use: true },
  { header: "Refrence", note: "Optional.", use: true },
  { header: "Loan", note: "Optional.", use: true },
  { header: "DOJ Date", note: "Date of joining, e.g. 25/12/2026. Optional.", use: true },
  { header: "Documents", note: "Optional. Link to the documents folder.", use: true },
];

export type RawDriverRow = SheetDriver;

export const parseDriverTable = (table: string[][]): { rows: RawDriverRow[]; ignored: string[] } => parseDriverRows(table);

export type DriverCheck = {
  row: number;
  driverCode: string;
  name: string;
  phone: string;
  vehicle: string;
  summary: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
  values?: typeof drivers.$inferInsert;
  vehicleId?: string | null;
};

const MODEL: Record<string, BusinessModel> = { rental: "renting", renting: "renting", rent: "renting", leasing: "leasing", lease: "leasing" };
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export async function checkDriverRows(tx: Tx, raw: RawDriverRow[]): Promise<DriverCheck[]> {
  const codes = raw.map((r) => r.driverCode).filter(Boolean);
  const chassis = raw.map((r) => r.chassisNo).filter((c): c is string => !!c);
  const phones = raw.map((r) => r.phone).filter((p): p is string => !!p);

  const existingCode = new Set<string>();
  const existingPhone = new Map<string, string>();
  for (let i = 0; i < codes.length; i += 1000) {
    for (const r of await tx.select({ c: drivers.driverCode }).from(drivers).where(inArray(sql`upper(${drivers.driverCode})`, codes.slice(i, i + 1000)))) existingCode.add(r.c.toUpperCase());
  }
  for (let i = 0; i < phones.length; i += 1000) {
    for (const r of await tx.select({ p: drivers.phone, n: drivers.name }).from(drivers).where(inArray(drivers.phone, phones.slice(i, i + 1000)))) existingPhone.set(r.p, r.n);
  }
  const vehicleList = chassis.length
    ? await tx
        .select({ id: vehicles.id, chassisNo: vehicles.chassisNo, registrationNo: vehicles.registrationNo, category: vehicles.category, condition: vehicles.condition, businessModel: vehicles.businessModel, cityId: vehicles.cityId, hubId: vehicles.hubId, city: cities.name, hub: hubs.name })
        .from(vehicles)
        .leftJoin(cities, sql`${cities.id} = ${vehicles.cityId}`)
        .leftJoin(hubs, sql`${hubs.id} = ${vehicles.hubId}`)
        .where(inArray(vehicles.chassisNo, chassis))
    : [];
  const vehicleBy = new Map(vehicleList.map((v) => [v.chassisNo.toUpperCase(), v]));
  const busy = vehicleList.length
    ? await tx
        .select({ vehicleId: vehicleAssignments.vehicleId, driver: drivers.driverCode })
        .from(vehicleAssignments)
        .innerJoin(drivers, sql`${drivers.id} = ${vehicleAssignments.driverId}`)
        .where(and(isNull(vehicleAssignments.unassignedAt), inArray(vehicleAssignments.vehicleId, vehicleList.map((v) => v.id))))
    : [];
  const busyBy = new Map(busy.map((b) => [b.vehicleId, b.driver]));
  const seenCode = new Map<string, number>();
  const seenChassis = new Map<string, number>();

  return raw.map((r) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const driverCode = (r.driverCode ?? "").trim().toUpperCase();
    const name = (r.name ?? "").trim();
    const phone = (r.phone ?? "").trim();

    if (!driverCode) errors.push("Driver ID is missing");
    else if (driverCode.length > 40) errors.push("Driver ID is longer than 40 characters");
    else if (existingCode.has(driverCode)) errors.push("Already in the platform (Driver ID exists)");
    else if (seenCode.has(driverCode)) errors.push(`Same Driver ID as row ${seenCode.get(driverCode)}`);
    if (driverCode) seenCode.set(driverCode, seenCode.get(driverCode) ?? r.row);

    if (!name) errors.push("No driver name yet");
    else if (name.length > 120) errors.push("Driver name is longer than 120 characters");
    if (name) {
      if (!phone) errors.push("Mobile number is missing");
      else if (!/^[0-9+\- ]{8,15}$/.test(phone)) errors.push(`Mobile number "${phone}" is not valid`);
      else if (existingPhone.has(phone)) warnings.push(`Mobile number is already used by ${existingPhone.get(phone)}`);
    }

    // The vehicle: assigned to this driver; its city and hub become the driver's.
    const v = r.chassisNo ? vehicleBy.get(r.chassisNo) : undefined;
    let vehicleId: string | null = null;
    if (!r.chassisNo) warnings.push("No chassis number: the driver is added without a vehicle");
    else if (!v) warnings.push(`Chassis ${r.chassisNo} is not in the platform: added without a vehicle`);
    else if (seenChassis.has(r.chassisNo)) errors.push(`Same chassis as row ${seenChassis.get(r.chassisNo)}`);
    else if (busyBy.has(v.id)) errors.push(`${v.registrationNo ?? v.chassisNo} is already assigned to ${busyBy.get(v.id)}`);
    if (r.chassisNo) seenChassis.set(r.chassisNo, seenChassis.get(r.chassisNo) ?? r.row);

    const category: Category | null = v?.category ?? variantCategory(r.variant);
    if (!category) errors.push(`Category unknown: the chassis is not in the platform and variant "${r.variant ?? ""}" is not known`);
    if (v && category && !busyBy.has(v.id)) {
      const problem = checkAssignment({ category: v.category, condition: v.condition, hasActiveAssignment: false }, { category, status: "active", hasActiveAssignment: false });
      if (problem) warnings.push(`Vehicle not assigned: ${problem}`);
      else vehicleId = v.id;
    }
    const businessModel = (r.billing ? MODEL[squash(r.billing)] : undefined) ?? v?.businessModel ?? null;

    const ok = errors.length === 0;
    return {
      row: r.row,
      driverCode,
      name,
      phone,
      vehicle: v ? (v.registrationNo ?? v.chassisNo) : (r.chassisNo ?? ""),
      summary: [category?.toUpperCase(), businessModel ? (businessModel === "renting" ? "Renting" : "Leasing") : null, v?.city ? (v.hub ? `${v.city} / ${v.hub}` : v.city) : null, r.joinedOn ? `Joined ${r.joinedOn}` : null]
        .filter(Boolean)
        .join(" · "),
      ok,
      errors,
      warnings,
      vehicleId: ok ? vehicleId : null,
      values: ok
        ? {
            driverCode,
            name,
            phone,
            category: category!,
            cityId: v?.cityId ?? null,
            hubId: v?.hubId ?? null,
            businessModel,
            status: "active",
            fatherName: r.fatherName,
            maritalStatus: r.maritalStatus,
            children: r.children,
            aadhaarNo: r.aadhaarNo,
            panNo: r.panNo,
            homeCity: r.homeCity,
            reference: r.reference,
            loan: r.loan,
            joinedOn: r.joinedOn,
            documentsUrl: r.documentsUrl,
          }
        : undefined,
    };
  });
}
