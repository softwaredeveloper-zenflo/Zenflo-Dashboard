import { inArray, sql } from "drizzle-orm";
import type { db as Db } from "@/db";
import { cities, hubs, vehicles } from "@/db/schema";
import type { BusinessModel, Category, Condition, DeploymentStatus } from "@/lib/constants";
import { RENTING_CLIENT } from "@/lib/rules";

// Bulk add vehicles: one row per vehicle from the template (or any sheet whose
// headers match), with defaults for blank cells. checkRows() says per row
// what will be added or why not; the same check runs again when saving.

export const MAX_BULK_VEHICLES = 2000;

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0] | typeof Db;

export type BulkField =
  | "chassisNo"
  | "registrationNo"
  | "category"
  | "variant"
  | "make"
  | "model"
  | "owner"
  | "client"
  | "businessModel"
  | "deploymentStatus"
  | "condition"
  | "city"
  | "hub"
  | "areaManager"
  | "areaManagerContact"
  | "insuranceExpiry"
  | "invoiceNumber"
  | "invoiceDate"
  | "dispatchDate"
  | "iotMake"
  | "remark";

// Template columns, in order. `aliases` are other header spellings accepted
// (compared lower-case with spaces and punctuation removed).
export const TEMPLATE_COLUMNS: { field: BulkField; header: string; note: string; aliases?: string[] }[] = [
  { field: "chassisNo", header: "Chassis No.", note: "Required. 6-25 letters and digits.", aliases: ["chassis", "chassisnumber", "vin"] },
  { field: "registrationNo", header: "Registration No.", note: "Blank if not registered yet.", aliases: ["registration", "regno", "registrationnumber", "vehicleno", "vehiclenumber"] },
  { field: "category", header: "Category", note: "2W or 3W. Box / Loader variants are 3W.", aliases: ["vehiclecategory", "type", "vehicletype"] },
  { field: "variant", header: "Variant", note: "e.g. Box, Loader" },
  { field: "make", header: "Make", note: "" },
  { field: "model", header: "Model", note: "" },
  { field: "owner", header: "Owner", note: "" },
  { field: "client", header: "Client", note: "Leasing client. Renting vehicles always show Porter.", aliases: ["clientname"] },
  { field: "businessModel", header: "Business model", note: "Renting or Leasing. Needed when Deployed.", aliases: ["model2", "businessmodel", "renting/leasing"] },
  { field: "deploymentStatus", header: "Deployment", note: "Deployed or Idle.", aliases: ["deploymentstatus", "status"] },
  { field: "condition", header: "Condition", note: "Fit or Unfit.", aliases: ["vehiclecondition", "fitunfit"] },
  { field: "city", header: "City", note: "Name of a city already in the platform." },
  { field: "hub", header: "Hub", note: "Name of a hub in that city.", aliases: ["hubname", "location"] },
  { field: "areaManager", header: "Area manager", note: "", aliases: ["am", "areamanagername"] },
  { field: "areaManagerContact", header: "Area manager contact", note: "", aliases: ["amcontact", "areamanagernumber", "areamanagermobile"] },
  { field: "insuranceExpiry", header: "Insurance expiry", note: "Date, e.g. 2026-03-31 or 31/03/2026.", aliases: ["insurance", "insuranceexpirydate"] },
  { field: "invoiceNumber", header: "Invoice number", note: "", aliases: ["invoiceno", "invoice"] },
  { field: "invoiceDate", header: "Invoice date", note: "Date." },
  { field: "dispatchDate", header: "Dispatch date", note: "Date." },
  { field: "iotMake", header: "IoT make", note: "", aliases: ["iot"] },
  { field: "remark", header: "Remark", note: "", aliases: ["remarks", "note", "notes"] },
];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9/]+/g, "");
const HEADER_MAP = new Map<string, BulkField>();
for (const c of TEMPLATE_COLUMNS) {
  HEADER_MAP.set(squash(c.header), c.field);
  for (const a of c.aliases ?? []) HEADER_MAP.set(squash(a), c.field);
}

export type RawBulkRow = { row: number } & Partial<Record<BulkField, string>>;

// Header row + data rows (as text) -> rows keyed by field. Unknown columns are
// ignored and reported so the user can see what was not read.
export function parseTable(table: string[][]): { rows: RawBulkRow[]; ignored: string[]; matched: string[] } {
  const clean = table.map((r) => r.map((c) => (c ?? "").trim()));
  const headIdx = clean.findIndex((r) => r.some((c) => HEADER_MAP.get(squash(c)) === "chassisNo"));
  if (headIdx < 0) throw new Error('No "Chassis No." column found. Use the template, or make sure the first row has the column names.');
  const head = clean[headIdx].map((h) => HEADER_MAP.get(squash(h)) ?? null);
  const ignored = clean[headIdx].filter((h, i) => h && !head[i]);
  const matched = clean[headIdx].filter((h, i) => h && head[i]);
  const rows: RawBulkRow[] = [];
  clean.slice(headIdx + 1).forEach((r, i) => {
    if (!r.some(Boolean)) return;
    const out: RawBulkRow = { row: headIdx + i + 2 };
    head.forEach((f, c) => {
      if (f && r[c] && !out[f]) out[f] = r[c];
    });
    rows.push(out);
  });
  return { rows, ignored, matched };
}

// Accepts 2026-03-31, 31-03-2026, 31/03/2026, 31-Mar-2026, 31 Mar 2026 and
// Excel serial numbers. Returns YYYY-MM-DD or null (blank) or "invalid".
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function parseDate(s: string | undefined): string | null | "invalid" {
  const v = (s ?? "").trim();
  if (!v || /^(-|na|n\/a)$/i.test(v)) return null;
  const ok = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y > 1990 && y < 2100 ? dt.toISOString().slice(0, 10) : "invalid";
  };
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = v.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})$/);
  if (m && MONTHS.includes(m[2].toLowerCase())) return ok(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  if (/^\d{5}$/.test(v)) return new Date(Date.UTC(1899, 11, 30) + +v * 86400000).toISOString().slice(0, 10);
  return "invalid";
}

const pickOne = <T extends string>(v: string | undefined, map: Record<string, T>): T | null | "invalid" => {
  const k = (v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "");
  if (!k) return null;
  return map[k] ?? "invalid";
};
const CATEGORY: Record<string, Category> = { "2w": "2w", "2wheeler": "2w", twowheeler: "2w", "3w": "3w", "3wheeler": "3w", threewheeler: "3w" };
const MODEL: Record<string, BusinessModel> = { renting: "renting", rent: "renting", rental: "renting", leasing: "leasing", lease: "leasing" };
const DEPLOY: Record<string, DeploymentStatus> = { deployed: "deployed", deploy: "deployed", active: "deployed", idle: "idle" };
const COND: Record<string, Condition> = { fit: "fit", unfit: "unfit", notfit: "unfit" };
const VARIANT_CATEGORY: Record<string, Category> = { box: "3w", loader: "3w" };

export type BulkDefaults = {
  cityId: string;
  hubId: string;
  category: Category | "";
  variant: string;
  businessModel: BusinessModel | "";
  deploymentStatus: DeploymentStatus | "";
  condition: Condition | "";
};

export type BulkCheck = {
  row: number;
  chassisNo: string;
  registrationNo: string | null;
  summary: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
  values?: typeof vehicles.$inferInsert;
};

export async function checkRows(tx: Tx, raw: RawBulkRow[], d: BulkDefaults): Promise<BulkCheck[]> {
  const [cityList, hubList] = await Promise.all([
    tx.select({ id: cities.id, name: cities.name }).from(cities),
    tx.select({ id: hubs.id, name: hubs.name, cityId: hubs.cityId }).from(hubs),
  ]);
  const cityById = new Map(cityList.map((c) => [c.id, c]));
  const cityByName = new Map(cityList.map((c) => [c.name.trim().toLowerCase(), c]));
  const hubById = new Map(hubList.map((h) => [h.id, h]));

  const chassisList = raw.map((r) => (r.chassisNo ?? "").toUpperCase().replace(/[\s-]+/g, "")).filter(Boolean);
  const regList = raw.map((r) => (r.registrationNo ?? "").toUpperCase().replace(/[\s-]+/g, "")).filter(Boolean);
  const existingChassis = new Set<string>();
  const existingReg = new Map<string, string>();
  for (let i = 0; i < chassisList.length; i += 1000) {
    const part = chassisList.slice(i, i + 1000);
    for (const r of await tx.select({ c: vehicles.chassisNo }).from(vehicles).where(inArray(sql`upper(${vehicles.chassisNo})`, part))) existingChassis.add(r.c.toUpperCase());
  }
  for (let i = 0; i < regList.length; i += 1000) {
    const part = regList.slice(i, i + 1000);
    for (const r of await tx.select({ r: vehicles.registrationNo, c: vehicles.chassisNo }).from(vehicles).where(inArray(vehicles.registrationNo, part))) existingReg.set(r.r!, r.c);
  }
  const seenChassis = new Map<string, number>();
  const seenReg = new Map<string, number>();

  return raw.map((r) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const chassisNo = (r.chassisNo ?? "").toUpperCase().replace(/[\s-]+/g, "");
    const registrationNo = (r.registrationNo ?? "").toUpperCase().replace(/[\s-]+/g, "") || null;

    if (!chassisNo) errors.push("Chassis number is missing");
    else if (!/^[A-Z0-9]{6,25}$/.test(chassisNo)) errors.push("Chassis number must be 6-25 letters and digits");
    else if (existingChassis.has(chassisNo)) errors.push("Already in the platform (chassis number exists)");
    else if (seenChassis.has(chassisNo)) errors.push(`Same chassis number as row ${seenChassis.get(chassisNo)}`);
    if (chassisNo) seenChassis.set(chassisNo, seenChassis.get(chassisNo) ?? r.row);

    if (registrationNo) {
      if (!/^[A-Z0-9]{5,15}$/.test(registrationNo)) errors.push("Registration number is not valid");
      else if (existingReg.has(registrationNo)) errors.push(`Registration number already belongs to ${existingReg.get(registrationNo)}`);
      else if (seenReg.has(registrationNo)) errors.push(`Same registration number as row ${seenReg.get(registrationNo)}`);
      seenReg.set(registrationNo, seenReg.get(registrationNo) ?? r.row);
    }

    const variant = (r.variant ?? "").trim() || d.variant.trim() || null;
    let category = pickOne(r.category, CATEGORY);
    if (category === "invalid") errors.push(`Category "${r.category}" is not 2W or 3W`);
    if (!category) category = d.category || (variant ? VARIANT_CATEGORY[variant.toLowerCase()] ?? null : null);
    if (!category) errors.push("Category is missing (2W or 3W), and no default is set");

    let businessModel = pickOne(r.businessModel, MODEL);
    if (businessModel === "invalid") errors.push(`Business model "${r.businessModel}" is not Renting or Leasing`);
    if (!businessModel) businessModel = d.businessModel || null;
    let deploymentStatus = pickOne(r.deploymentStatus, DEPLOY);
    if (deploymentStatus === "invalid") errors.push(`Deployment "${r.deploymentStatus}" is not Deployed or Idle`);
    if (!deploymentStatus) deploymentStatus = d.deploymentStatus || null;
    if (!deploymentStatus) errors.push("Deployment is missing (Deployed or Idle), and no default is set");
    let condition = pickOne(r.condition, COND);
    if (condition === "invalid") errors.push(`Condition "${r.condition}" is not Fit or Unfit`);
    if (!condition) condition = d.condition || null;
    if (!condition) errors.push("Condition is missing (Fit or Unfit), and no default is set");
    if (deploymentStatus === "deployed" && !businessModel) errors.push("A Deployed vehicle needs a business model (Renting or Leasing)");

    // City / hub: from the row by name, otherwise the defaults.
    let city = r.city ? cityByName.get(r.city.trim().toLowerCase()) : d.cityId ? cityById.get(d.cityId) : undefined;
    if (r.city && !city) errors.push(`City "${r.city}" is not in the platform`);
    let hub = undefined as (typeof hubList)[number] | undefined;
    if (r.hub) {
      const name = r.hub.trim().toLowerCase();
      const matches = hubList.filter((h) => h.name.trim().toLowerCase() === name && (!city || h.cityId === city.id));
      hub = matches[0];
      if (!hub) errors.push(`Hub "${r.hub}" is not in ${city ? city.name : "the platform"}`);
      else if (!city) city = cityById.get(hub.cityId);
    } else if (d.hubId && (!city || hubById.get(d.hubId)?.cityId === city.id)) {
      hub = hubById.get(d.hubId);
      if (!city && hub) city = cityById.get(hub.cityId);
    }
    if (!city && !errors.some((e) => e.startsWith("City"))) errors.push("City is missing, and no default is set");
    else if (city && !hub && !errors.some((e) => e.startsWith("Hub"))) errors.push(`Hub is missing for ${city.name}, and the default hub is in another city`);

    const date = (label: string, v: string | undefined) => {
      const p = parseDate(v);
      if (p === "invalid") {
        warnings.push(`${label} "${v}" is not a date; left blank`);
        return null;
      }
      return p;
    };
    // Insurance text such as "Pending" is kept as the insurance note, as the sheet sync does.
    const insRaw = parseDate(r.insuranceExpiry);
    const insuranceExpiry = insRaw === "invalid" ? null : insRaw;
    const insuranceNote = insRaw === "invalid" ? (r.insuranceExpiry ?? "").trim() : null;
    const invoiceDate = date("Invoice date", r.invoiceDate);
    const dispatchDate = date("Dispatch date", r.dispatchDate);
    const t = (v: string | undefined) => (v ?? "").trim() || null;

    const ok = errors.length === 0;
    const summary = [
      category ? category.toUpperCase() : null,
      variant,
      deploymentStatus ? (deploymentStatus === "deployed" ? "Deployed" : "Idle") : null,
      condition ? (condition === "fit" ? "Fit" : "Unfit") : null,
      businessModel ? (businessModel === "renting" ? "Renting" : "Leasing") : null,
      city && hub ? `${city.name} / ${hub.name}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      row: r.row,
      chassisNo,
      registrationNo,
      summary,
      ok,
      errors,
      warnings,
      values: ok
        ? {
            chassisNo,
            registrationNo,
            registrationStatus: registrationNo ? "registered" : "not_registered",
            category: category as Category,
            variant,
            make: t(r.make),
            model: t(r.model),
            owner: t(r.owner),
            client: businessModel === "renting" ? RENTING_CLIENT : t(r.client),
            businessModel: businessModel as BusinessModel | null,
            deploymentStatus: deploymentStatus as DeploymentStatus,
            condition: condition as Condition,
            cityId: city!.id,
            hubId: hub!.id,
            areaManager: t(r.areaManager),
            areaManagerContact: t(r.areaManagerContact),
            insuranceExpiry,
            insuranceNote,
            invoiceNumber: t(r.invoiceNumber),
            invoiceDate,
            dispatchDate,
            iotMake: t(r.iotMake),
            remark: t(r.remark),
          }
        : undefined,
    };
  });
}
