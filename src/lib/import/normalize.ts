// Turns raw rows of the "Zenflo Vehicle Master" sheet into clean vehicle
// records plus a list of issues. Pure: no database, no file access.
// Nothing is invented: unknown or missing values become null and are flagged.
import type { BusinessModel, Category, Condition, DeploymentStatus, HubType, RegistrationStatus } from "../constants";
import { clientForModel } from "../rules";

export type RawRow = Record<string, unknown>;

export type ImportIssue = {
  rowNumber: number | null;
  chassisNo: string | null;
  severity: "error" | "warning";
  message: string;
};

export type NormalizedVehicle = {
  rowNumber: number | null;
  chassisNo: string;
  registrationNo: string | null;
  registrationStatus: RegistrationStatus;
  category: Category | null;
  variant: string | null;
  owner: string | null;
  client: string | null;
  businessModel: BusinessModel | null;
  deploymentStatus: DeploymentStatus;
  condition: Condition;
  city: string | null;
  hub: string | null;
  hubType: HubType;
  lat: number | null;
  lng: number | null;
  tlName: string | null;
  tlMobile: string | null;
  areaManager: string | null;
  areaManagerContact: string | null;
  statusNote: string | null;
  insuranceExpiry: string | null;
  insuranceNote: string | null;
  fleetAge: string | null;
  dispatchDate: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  iotMake: string | null;
  otherRemark: string | null;
  remark: string | null;
  sourceData: RawRow;
};

const EMPTY = new Set(["", "-", "#REF!", "#VALUE!", "#N/A", "#NAME?", "#DIV/0!", "NA", "N/A"]);

export function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = (typeof value === "number" ? String(Math.trunc(value) === value ? Math.trunc(value) : value) : String(value)).trim();
  return EMPTY.has(s) ? null : s;
}

export function isoDate(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = text(value);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function num(value: unknown): number | null {
  const s = text(value);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function lower(value: unknown): string {
  return (text(value) ?? "").toLowerCase();
}

// Confirmed by the business: Box and Loader are both 3-Wheeler variants.
const VARIANT_CATEGORY: Record<string, Category> = { box: "3w", loader: "3w" };

const BUSINESS_MODEL: Record<string, BusinessModel> = {
  rental: "renting",
  renting: "renting",
  rent: "renting",
  lease: "leasing",
  leasing: "leasing",
};
// Values that mean "no business model yet" rather than a typo.
const NO_BUSINESS_MODEL = new Set(["", "no client"]);

export function hubTypeOf(name: string | null): HubType {
  const n = (name ?? "").toLowerCase();
  if (n === "plant") return "plant";
  if (n.includes("customer") && n.includes("parking")) return "customer_parking";
  if (n === "" || n === "parking not found") return "unknown";
  return "hub";
}

export function normalizeVehicles(rows: RawRow[]): { vehicles: NormalizedVehicle[]; issues: ImportIssue[] } {
  const vehicles: NormalizedVehicle[] = [];
  const issues: ImportIssue[] = [];
  const seenChassis = new Set<string>();
  const seenRegistration = new Map<string, string>();

  for (const row of rows) {
    const rowNumber = typeof row.__row === "number" ? row.__row : null;
    const chassisNo = (text(row["Chassis No."]) ?? "").toUpperCase().replace(/\s+/g, "");
    const issue = (severity: "error" | "warning", message: string) =>
      issues.push({ rowNumber, chassisNo: chassisNo || null, severity, message });

    if (!chassisNo) {
      issue("error", "Chassis number is missing; row skipped.");
      continue;
    }
    if (seenChassis.has(chassisNo)) {
      issue("error", "Duplicate chassis number in the file; only the first row was imported.");
      continue;
    }

    const deployment = lower(row["Deployment Status"]);
    const condition = lower(row["Fit / Unfit"]);
    if (deployment !== "deployed" && deployment !== "idle") {
      issue("error", `Deployment Status "${text(row["Deployment Status"]) ?? ""}" is not Deployed or Idle; row skipped.`);
      continue;
    }
    if (condition !== "fit" && condition !== "unfit") {
      issue("error", `Fit / Unfit "${text(row["Fit / Unfit"]) ?? ""}" is not Fit or Unfit; row skipped.`);
      continue;
    }
    seenChassis.add(chassisNo);

    // Registration number
    const rawReg = text(row["Vehicle No."]);
    let registrationNo: string | null = null;
    let registrationStatus: RegistrationStatus;
    if (!rawReg) {
      registrationStatus = "needs_review";
      issue("warning", "Vehicle number is blank; imported for review.");
    } else if (rawReg.toLowerCase().replace(/\s+/g, " ") === "not registered") {
      registrationStatus = "not_registered";
    } else {
      const reg = rawReg.toUpperCase().replace(/[\s-]+/g, "");
      const owner = seenRegistration.get(reg);
      if (owner) {
        registrationStatus = "needs_review";
        issue("warning", `Vehicle number ${reg} is also on chassis ${owner}. Imported without a number; correct it in Vehicle Management.`);
      } else {
        seenRegistration.set(reg, chassisNo);
        registrationNo = reg;
        registrationStatus = "registered";
      }
    }

    // Business model
    const rawModel = lower(row["Business Model"]);
    let businessModel: BusinessModel | null = BUSINESS_MODEL[rawModel] ?? null;
    if (!businessModel && !NO_BUSINESS_MODEL.has(rawModel)) {
      issue("warning", `Business Model "${text(row["Business Model"])}" is not recognised; left blank.`);
    }
    if (!businessModel && deployment === "deployed") {
      issue("warning", "Deployed vehicle has no Renting/Leasing business model; it will show as unmapped on the dashboard.");
    }
    if (rawModel === "") businessModel = null;

    // Category from variant
    const variant = text(row["Variant"]);
    const category = VARIANT_CATEGORY[(variant ?? "").toLowerCase()] ?? null;
    if (!category) issue("warning", `Variant "${variant ?? ""}" has no known category; set 2-Wheeler / 3-Wheeler manually.`);

    const client = text(row["Client"]);
    const hub = text(row["Parking / Hub"]);
    const insuranceRaw = text(row["Insurance Expiry Date"]);
    const insuranceExpiry = isoDate(row["Insurance Expiry Date"]);

    vehicles.push({
      rowNumber,
      chassisNo,
      registrationNo,
      registrationStatus,
      category,
      variant,
      owner: text(row["Owner"]),
      client: clientForModel(businessModel, client && client.toLowerCase() !== "no client" ? client : null),
      businessModel,
      deploymentStatus: deployment,
      condition,
      city: text(row["City"]),
      hub,
      hubType: hubTypeOf(hub),
      lat: num(row["Lat"]),
      lng: num(row["Long"]),
      tlName: text(row["TL Name"]),
      tlMobile: text(row["TL Mobile"]),
      areaManager: text(row["Area Manager"]),
      areaManagerContact: text(row["Contact"]),
      statusNote: text(row["Description"]),
      insuranceExpiry,
      insuranceNote: insuranceExpiry ? null : insuranceRaw,
      fleetAge: text(row["Old / New"]),
      dispatchDate: isoDate(row["Dispatch Date"]),
      invoiceNumber: text(row["Invoice Number"]),
      invoiceDate: isoDate(row["Invoice Date"]),
      iotMake: text(row["IOT Make"]),
      otherRemark: text(row["Other remark"]),
      remark: text(row["Remark"]),
      sourceData: row,
    });
  }
  return { vehicles, issues };
}

export function summarize(vehicles: NormalizedVehicle[]) {
  const count = (fn: (v: NormalizedVehicle) => boolean) => vehicles.filter(fn).length;
  return {
    total: vehicles.length,
    registered: count((v) => v.registrationStatus === "registered"),
    notRegistered: count((v) => v.registrationStatus === "not_registered"),
    needsReview: count((v) => v.registrationStatus === "needs_review"),
    deployed: count((v) => v.deploymentStatus === "deployed"),
    deployedRenting: count((v) => v.deploymentStatus === "deployed" && v.businessModel === "renting"),
    deployedLeasing: count((v) => v.deploymentStatus === "deployed" && v.businessModel === "leasing"),
    idle: count((v) => v.deploymentStatus === "idle"),
    idleFit: count((v) => v.deploymentStatus === "idle" && v.condition === "fit"),
    idleUnfit: count((v) => v.deploymentStatus === "idle" && v.condition === "unfit"),
  };
}
