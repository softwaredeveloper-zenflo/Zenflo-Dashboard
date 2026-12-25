// Keeps drivers and their vehicles in step with the driver sheet ("Rental Pro"
// tab: one row per vehicle, with the Driver ID and, once onboarded, the
// driver's details). The sheet is the master for the drivers it lists:
//   - a row with a Driver ID and a Driver Name adds the driver, or updates the
//     details that changed;
//   - the row's chassis becomes that driver's assigned vehicle (an earlier
//     assignment of the driver or the vehicle is ended first);
//   - a row with a Driver ID but no name yet is counted as "waiting for driver
//     details" and changes nothing.
// Status (active / inactive) stays as set in the platform. Runs daily from the
// cron route, every 15 minutes locally, and from "Sync now" on Driver Management.
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { driverStatusHistory, drivers, vehicleAssignments, vehicles } from "@/db/schema";
import { audit, getSetting, setSetting } from "../audit";
import { SETTING_KEYS, type BusinessModel, type Category } from "../constants";
import type { SheetSyncResult } from "../import/sheet-sync";
import { checkAssignment, variantCategory } from "../rules";
import { parseCsv } from "../targets/parse";
import { parseDate } from "../vehicles/bulk-add";

// The "Rental Pro" tab unless DRIVER_SHEET_GID says otherwise.
const DEFAULT_GID = "1579557977";
const SYNC_REASON = "Google Sheet sync";

export type DriverSyncResult = SheetSyncResult & {
  // Rows with a Driver ID but no driver name yet.
  waiting?: number;
  assigned?: number;
  problems?: string[];
};

export function driverSheetLink(): string | null {
  const id = process.env.DRIVER_SHEET_ID?.trim();
  if (!id) return null;
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit#gid=${process.env.DRIVER_SHEET_GID?.trim() || DEFAULT_GID}`;
}

export type SheetDriver = {
  row: number;
  driverCode: string;
  name: string | null;
  phone: string | null;
  chassisNo: string | null;
  variant: string | null;
  billing: string | null;
  fatherName: string | null;
  maritalStatus: string | null;
  children: string | null;
  aadhaarNo: string | null;
  panNo: string | null;
  homeCity: string | null;
  reference: string | null;
  loan: string | null;
  joinedOn: string | null;
  documentsUrl: string | null;
};

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const clean = (s: string | undefined) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t && !/^(-|na|n\/a|nil)$/i.test(t) ? t : null;
};

// Columns are found by header. The tab has two "City" columns (the vehicle's
// city, then the driver's own city after PAN card) and two "Contact" columns.
export function parseDriverSheet(csv: string): SheetDriver[] {
  return parseDriverRows(parseCsv(csv.replace(/^\uFEFF/, ""))).rows;
}

// The same columns from any table (the sheet, or an uploaded / pasted copy).
// Rows without a Driver ID are left out; `ignored` lists unread headers.
export function parseDriverRows(table: string[][]): { rows: SheetDriver[]; ignored: string[] } {
  const headIdx = table.findIndex((r) => r.some((c) => squash(c) === "driverid"));
  if (headIdx < 0) throw new Error('The driver sheet has no "Driver ID" column.');
  const head = table[headIdx].map(squash);
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const at = {
    code: col("driverid"),
    name: col("drivername"),
    phone: col("mobilenumber", "mobileno", "drivermobile", "mobile"),
    chassis: col("chassisno", "chassisnumber"),
    variant: col("variant"),
    billing: col("billingmodule", "businessmodel"),
    father: col("fathername", "fathersname"),
    married: col("marriedstatus", "maritalstatus"),
    child: col("child", "children"),
    aadhaar: col("aadharcard", "aadhaarcard", "aadhar", "aadhaar", "aadharno", "aadhaarno"),
    pan: col("pancard", "pan", "panno"),
    // The driver's city is the "City" column after the PAN card.
    homeCity: head.findIndex((h, i) => h === "city" && i > col("pancard", "pan", "panno") && col("pancard", "pan", "panno") >= 0),
    reference: col("refrence", "reference"),
    loan: col("loan"),
    doj: col("dojdate", "doj", "dateofjoining"),
    docs: col("documents", "document", "documentslink"),
  };
  const used = new Set(Object.values(at).filter((i) => i >= 0));
  const ignored = table[headIdx].filter((h, i) => h.trim() && !used.has(i) && !SHEET_ONLY.has(head[i])).map((h) => h.trim());
  const get = (r: string[], i: number) => (i >= 0 ? clean(r[i]) : null);
  const seen = new Set<string>();
  const out: SheetDriver[] = [];
  table.slice(headIdx + 1).forEach((r, i) => {
    const driverCode = (get(r, at.code) ?? "").toUpperCase();
    if (!driverCode || seen.has(driverCode)) return;
    seen.add(driverCode);
    const doj = parseDate(get(r, at.doj) ?? undefined);
    out.push({
      row: headIdx + i + 2,
      driverCode,
      name: get(r, at.name),
      phone: get(r, at.phone)?.replace(/\.0$/, "") ?? null,
      chassisNo: get(r, at.chassis)?.toUpperCase().replace(/[\s-]+/g, "") ?? null,
      variant: get(r, at.variant),
      billing: get(r, at.billing),
      fatherName: get(r, at.father),
      maritalStatus: get(r, at.married),
      children: get(r, at.child),
      aadhaarNo: get(r, at.aadhaar)?.replace(/\s+/g, "") ?? null,
      panNo: get(r, at.pan)?.toUpperCase() ?? null,
      homeCity: get(r, at.homeCity),
      reference: get(r, at.reference),
      loan: get(r, at.loan),
      joinedOn: doj && doj !== "invalid" ? doj : null,
      documentsUrl: get(r, at.docs),
    });
  });
  return { rows: out, ignored };
}

// Vehicle columns of the sheet: read by the vehicle sync, not needed for drivers.
const SHEET_ONLY = new Set(["owner", "batteryid", "vehicleno", "deploymentstatus", "client", "city", "parkinghub", "fitunfit", "areamanager", "contact", "tlname", "dispatchdate", "iotmake", "iotnumber"]);

async function readSheet(): Promise<SheetDriver[]> {
  const id = process.env.DRIVER_SHEET_ID?.trim();
  if (!id) throw new Error("DRIVER_SHEET_ID is not set in the environment.");
  const gid = process.env.DRIVER_SHEET_GID?.trim() || DEFAULT_GID;
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv&gid=${encodeURIComponent(gid)}`, {
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/csv")) {
    throw new Error("Could not read the driver sheet. It must be shared as 'Anyone with the link can view'.");
  }
  return parseDriverSheet(await res.text());
}

const MODEL: Record<string, BusinessModel> = { rental: "renting", renting: "renting", rent: "renting", leasing: "leasing", lease: "leasing" };

export async function syncDriversFromSheet(opts: { userId: string | null; trigger: "auto" | "manual" }): Promise<DriverSyncResult> {
  const base = { at: new Date().toISOString(), trigger: opts.trigger, inserted: 0, updated: 0, unchanged: 0, issues: 0 };
  let result: DriverSyncResult;
  try {
    const all = await readSheet();
    const named = all.filter((d) => d.name);
    const waiting = all.length - named.length;
    const problems: string[] = [];

    const r = await db.transaction(async (tx) => {
      const codes = named.map((d) => d.driverCode);
      const chassis = named.map((d) => d.chassisNo).filter((c): c is string => !!c);
      const existing = codes.length ? await tx.select().from(drivers).where(inArray(sql`upper(${drivers.driverCode})`, codes)) : [];
      const byCode = new Map(existing.map((d) => [d.driverCode.toUpperCase(), d]));
      const vehicleList = chassis.length
        ? await tx.select({ id: vehicles.id, chassisNo: vehicles.chassisNo, category: vehicles.category, condition: vehicles.condition, cityId: vehicles.cityId, hubId: vehicles.hubId, businessModel: vehicles.businessModel }).from(vehicles).where(inArray(vehicles.chassisNo, chassis))
        : [];
      const vehicleBy = new Map(vehicleList.map((v) => [v.chassisNo.toUpperCase(), v]));

      let inserted = 0;
      let updated = 0;
      let unchanged = 0;
      let assigned = 0;
      for (const s of named) {
        const vehicle = s.chassisNo ? vehicleBy.get(s.chassisNo) : undefined;
        if (!s.phone || !/^[0-9+\- ]{8,15}$/.test(s.phone)) {
          problems.push(`Row ${s.row} (${s.driverCode}, ${s.name}): no valid mobile number; not added`);
          continue;
        }
        const category: Category | null = vehicle?.category ?? variantCategory(s.variant);
        if (!category) {
          problems.push(`Row ${s.row} (${s.driverCode}): vehicle category unknown (chassis not in the platform and variant "${s.variant ?? ""}" not known)`);
          continue;
        }
        const fields = {
          name: s.name!,
          phone: s.phone,
          category,
          cityId: vehicle?.cityId ?? null,
          hubId: vehicle?.hubId ?? null,
          businessModel: (s.billing ? MODEL[squash(s.billing)] : undefined) ?? vehicle?.businessModel ?? null,
          fatherName: s.fatherName,
          maritalStatus: s.maritalStatus,
          children: s.children,
          aadhaarNo: s.aadhaarNo,
          panNo: s.panNo,
          homeCity: s.homeCity,
          reference: s.reference,
          loan: s.loan,
          joinedOn: s.joinedOn,
          documentsUrl: s.documentsUrl,
        };

        let driver = byCode.get(s.driverCode);
        if (!driver) {
          [driver] = await tx
            .insert(drivers)
            .values({ driverCode: s.driverCode, status: "active", fromSheet: true, ...fields })
            .onConflictDoNothing({ target: drivers.driverCode })
            .returning();
          if (!driver) {
            unchanged++;
            continue;
          }
          await tx.insert(driverStatusHistory).values({ driverId: driver.id, oldStatus: null, newStatus: "active", reason: `Driver created (${SYNC_REASON})`, changedBy: opts.userId });
          await audit(tx, opts.userId, "driver.create", "driver", driver.id, { driverCode: s.driverCode, name: s.name, source: SYNC_REASON });
          inserted++;
        } else {
          const changes: Record<string, { from: unknown; to: unknown }> = {};
          for (const [k, v] of Object.entries(fields)) {
            const old = (driver as Record<string, unknown>)[k] ?? null;
            if (String(old ?? "") !== String(v ?? "")) changes[k] = { from: old, to: v };
          }
          if (Object.keys(changes).length || !driver.fromSheet) {
            await tx.update(drivers).set({ ...fields, fromSheet: true, updatedAt: new Date() }).where(eq(drivers.id, driver.id));
            if (Object.keys(changes).length) await audit(tx, opts.userId, "driver.update", "driver", driver.id, { changes, source: SYNC_REASON });
            driver = { ...driver, ...fields, fromSheet: true };
            updated++;
          } else unchanged++;
        }

        // The row's vehicle becomes the driver's assigned vehicle.
        if (!s.chassisNo) continue;
        if (!vehicle) {
          problems.push(`Row ${s.row} (${s.driverCode}): chassis ${s.chassisNo} is not in the platform; no vehicle assigned`);
          continue;
        }
        const current = await tx
          .select({ id: vehicleAssignments.id, vehicleId: vehicleAssignments.vehicleId, driverId: vehicleAssignments.driverId })
          .from(vehicleAssignments)
          .where(and(isNull(vehicleAssignments.unassignedAt), or(eq(vehicleAssignments.driverId, driver.id), eq(vehicleAssignments.vehicleId, vehicle.id))));
        if (current.some((a) => a.driverId === driver!.id && a.vehicleId === vehicle.id)) continue;
        const problem = checkAssignment(
          { category: vehicle.category, condition: vehicle.condition, hasActiveAssignment: false },
          { category: driver.category, status: driver.status, hasActiveAssignment: false },
        );
        if (problem) {
          problems.push(`Row ${s.row} (${s.driverCode}): ${s.chassisNo} not assigned: ${problem}`);
          continue;
        }
        if (current.length) {
          await tx
            .update(vehicleAssignments)
            .set({ unassignedAt: new Date(), unassignedBy: opts.userId, unassignReason: `${SYNC_REASON}: the sheet shows ${s.chassisNo} with ${s.driverCode}` })
            .where(inArray(vehicleAssignments.id, current.map((a) => a.id)));
        }
        const [row] = await tx.insert(vehicleAssignments).values({ vehicleId: vehicle.id, driverId: driver.id, assignedBy: opts.userId }).returning({ id: vehicleAssignments.id });
        await audit(tx, opts.userId, "assignment.create", "vehicle_assignment", row.id, { vehicleId: vehicle.id, chassisNo: vehicle.chassisNo, driverId: driver.id, driverCode: driver.driverCode, source: SYNC_REASON });
        assigned++;
      }
      return { inserted, updated, unchanged, assigned };
    });
    result = { ...base, ok: true, ...r, issues: problems.length, problems: problems.slice(0, 50), waiting };
  } catch (e) {
    result = { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await setSetting(db, SETTING_KEYS.driverSheetLastSync, JSON.stringify(result)).catch(() => {});
  return result;
}

// Auto sync: Driver Management calls this on every load, so a change in the
// sheet shows within about a minute. One sync at a time per server; a recent
// result is reused instead of reading the sheet again.
const AUTO_EVERY_MS = 60_000;
let running: Promise<DriverSyncResult> | null = null;
export async function syncDriversIfStale(): Promise<DriverSyncResult | null> {
  if (!process.env.DRIVER_SHEET_ID?.trim()) return lastDriverSheetSync();
  if (running) return running;
  const last = await lastDriverSheetSync();
  if (last && Date.now() - Date.parse(last.at) < AUTO_EVERY_MS) return last;
  running = syncDriversFromSheet({ userId: null, trigger: "auto" }).finally(() => (running = null));
  return running;
}

export async function lastDriverSheetSync(): Promise<DriverSyncResult | null> {
  const raw = await getSetting(db, SETTING_KEYS.driverSheetLastSync);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DriverSyncResult;
  } catch {
    return null;
  }
}
