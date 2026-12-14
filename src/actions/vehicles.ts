"use server";

import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { cities, hubs, vehicleAssignments, vehicleMovements, vehicleStatusHistory, vehicles } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { readVehicleSheet } from "@/lib/import/excel";
import { commitVehicles } from "@/lib/import/commit";
import { normalizeVehicles, summarize } from "@/lib/import/normalize";
import { syncVehiclesFromSheet } from "@/lib/import/sheet-sync";
import { clientForModel, RENTING_CLIENT } from "@/lib/rules";
import { emptyToNull } from "@/lib/utils";
import { vehicleEditSchema, vehicleLocationSchema, vehicleSchema, vehicleStatusSchema } from "@/lib/validation";
import { LOCKABLE_LABEL, lockSql, unlockSql } from "@/lib/vehicles/locks";

// The optional detail fields shared by create and edit, as stored values.
function detailFields(v: {
  insuranceNote: string;
  fleetAge: string;
  dispatchDate: string;
  invoiceNumber: string;
  invoiceDate: string;
  iotMake: string;
  iotNumber: string;
  statusNote: string;
  otherRemark: string;
}) {
  return {
    insuranceNote: emptyToNull(v.insuranceNote),
    fleetAge: emptyToNull(v.fleetAge),
    dispatchDate: emptyToNull(v.dispatchDate),
    invoiceNumber: emptyToNull(v.invoiceNumber),
    invoiceDate: emptyToNull(v.invoiceDate),
    iotMake: emptyToNull(v.iotMake),
    iotNumber: emptyToNull(v.iotNumber),
    statusNote: emptyToNull(v.statusNote),
    otherRemark: emptyToNull(v.otherRemark),
  };
}

function cleanRegistration(value: string) {
  const reg = value.toUpperCase().replace(/[\s-]+/g, "");
  return reg === "" ? null : reg;
}

export async function createVehicle(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "create");
    const v = vehicleSchema.parse(formObject(fd));
    const businessModel = v.businessModel === "" ? null : v.businessModel;
    if (v.deploymentStatus === "deployed" && !businessModel) {
      throw new AppError("A Deployed vehicle needs a Business Model (Renting or Leasing).");
    }

    const id = await db.transaction(async (tx) => {
      const [hub] = await tx.select().from(hubs).where(and(eq(hubs.id, v.hubId), eq(hubs.cityId, v.cityId))).limit(1);
      if (!hub) throw new AppError("The selected hub does not belong to the selected city.");
      const registrationNo = cleanRegistration(v.registrationNo);
      const [row] = await tx
        .insert(vehicles)
        .values({
          chassisNo: v.chassisNo.toUpperCase(),
          registrationNo,
          registrationStatus: registrationNo ? "registered" : "not_registered",
          category: v.category,
          variant: emptyToNull(v.variant),
          make: emptyToNull(v.make),
          model: emptyToNull(v.model),
          owner: emptyToNull(v.owner),
          client: clientForModel(businessModel, emptyToNull(v.client), v.category),
          businessModel,
          deploymentStatus: v.deploymentStatus,
          condition: v.condition,
          cityId: v.cityId,
          hubId: v.hubId,
          areaManager: emptyToNull(v.areaManager),
          areaManagerContact: emptyToNull(v.areaManagerContact),
          insuranceExpiry: emptyToNull(v.insuranceExpiry),
          ...detailFields(v),
          remark: emptyToNull(v.remark),
        })
        .returning({ id: vehicles.id });
      await tx.insert(vehicleStatusHistory).values([
        { vehicleId: row.id, field: "deployment_status", oldValue: null, newValue: v.deploymentStatus, reason: "Vehicle created", changedBy: user.id },
        { vehicleId: row.id, field: "condition", oldValue: null, newValue: v.condition, reason: "Vehicle created", changedBy: user.id },
      ]);
      await audit(tx, user.id, "vehicle.create", "vehicle", row.id, { chassisNo: v.chassisNo.toUpperCase(), registrationNo });
      return row.id;
    });
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return { ok: true, redirectTo: `/vehicles/${id}` };
  });
}

export async function updateVehicle(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "edit");
    const id = String(fd.get("id") ?? "");
    const v = vehicleEditSchema.parse(formObject(fd));
    const note = String(fd.get("changeNote") ?? "").trim().slice(0, 500) || null;
    const changed = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(vehicles).where(eq(vehicles.id, id)).limit(1).for("update");
      if (!before) throw new AppError("Vehicle not found.");
      const chassisNo = v.chassisNo.toUpperCase().replace(/\s+/g, "");
      const registrationNo = cleanRegistration(v.registrationNo);
      // Unique numbers: say which vehicle already has it instead of a database error.
      const clash = await tx
        .select({ id: vehicles.id, chassisNo: vehicles.chassisNo, registrationNo: vehicles.registrationNo })
        .from(vehicles)
        .where(and(ne(vehicles.id, id), or(eq(vehicles.chassisNo, chassisNo), registrationNo ? eq(vehicles.registrationNo, registrationNo) : sql`false`)))
        .limit(1);
      if (clash[0]?.chassisNo === chassisNo) throw new AppError(`Chassis number ${chassisNo} already belongs to another vehicle.`);
      if (clash[0]) throw new AppError(`Registration number ${registrationNo} already belongs to vehicle ${clash[0].chassisNo}.`);

      const next = {
        chassisNo,
        registrationNo,
        registrationStatus: registrationNo ? ("registered" as const) : before.registrationStatus === "needs_review" && !before.registrationNo ? ("needs_review" as const) : ("not_registered" as const),
        category: v.category,
        variant: emptyToNull(v.variant),
        make: emptyToNull(v.make),
        model: emptyToNull(v.model),
        owner: emptyToNull(v.owner),
        client: clientForModel(before.businessModel, emptyToNull(v.client), v.category),
        areaManager: emptyToNull(v.areaManager),
        areaManagerContact: emptyToNull(v.areaManagerContact),
        insuranceExpiry: emptyToNull(v.insuranceExpiry),
        ...detailFields(v),
        remark: emptyToNull(v.remark),
      };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [key, value] of Object.entries(next)) {
        const old = (before as Record<string, unknown>)[key];
        if ((old ?? null) !== (value ?? null)) changes[key] = { from: old ?? null, to: value ?? null };
      }
      const keys = Object.keys(changes);
      if (!keys.length) throw new AppError("Nothing was changed.");
      await tx
        .update(vehicles)
        .set({ ...next, appLocked: lockSql(keys, user), updatedAt: new Date() })
        .where(eq(vehicles.id, id));
      await audit(tx, user.id, "vehicle.update", "vehicle", id, { changes, note });
      return keys;
    });
    revalidatePath(`/vehicles/${id}`);
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: `Saved: ${changed.map((k) => LOCKABLE_LABEL[k] ?? k).join(", ")}.`,
      redirectTo: `/vehicles/${id}`,
    };
  });
}

// Correct where a vehicle is without a movement (e.g. the record was wrong).
// Real moves still go through Vehicle Movement. Saved to the status history.
export async function correctVehicleLocation(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "edit");
    const v = vehicleLocationSchema.parse(formObject(fd));
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(vehicles).where(eq(vehicles.id, v.vehicleId)).limit(1).for("update");
      if (!before) throw new AppError("Vehicle not found.");
      if (before.hubId === v.hubId && before.cityId === v.cityId) throw new AppError("The vehicle is already at this city and hub.");
      const [hub] = await tx
        .select({ name: hubs.name, cityName: cities.name })
        .from(hubs)
        .innerJoin(cities, eq(cities.id, hubs.cityId))
        .where(and(eq(hubs.id, v.hubId), eq(hubs.cityId, v.cityId)))
        .limit(1);
      if (!hub) throw new AppError("The selected hub does not belong to the selected city.");
      const [open] = await tx
        .select({ id: vehicleMovements.id })
        .from(vehicleMovements)
        .where(and(eq(vehicleMovements.vehicleId, v.vehicleId), or(eq(vehicleMovements.status, "pending_approval"), eq(vehicleMovements.status, "approved"), eq(vehicleMovements.status, "in_transit"))))
        .limit(1);
      if (open) throw new AppError("This vehicle has an open movement request. Complete or reject it first, then correct the location.");
      const [old] = before.hubId
        ? await tx.select({ name: hubs.name, cityName: cities.name }).from(hubs).innerJoin(cities, eq(cities.id, hubs.cityId)).where(eq(hubs.id, before.hubId)).limit(1)
        : [];
      await tx
        .update(vehicles)
        .set({ cityId: v.cityId, hubId: v.hubId, appLocked: lockSql(["cityId"], user), updatedAt: new Date() })
        .where(eq(vehicles.id, v.vehicleId));
      await tx.insert(vehicleStatusHistory).values({
        vehicleId: v.vehicleId,
        field: "location",
        oldValue: old ? `${old.cityName} / ${old.name}` : null,
        newValue: `${hub.cityName} / ${hub.name}`,
        reason: `Location corrected: ${v.reason}`,
        changedBy: user.id,
      });
      await audit(tx, user.id, "vehicle.location_correct", "vehicle", v.vehicleId, { from: before.hubId, to: v.hubId, reason: v.reason });
    });
    revalidatePath(`/vehicles/${v.vehicleId}`);
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return { ok: true, message: "Location corrected." };
  });
}

// "Let the sheet control it again": drop the app lock on one field. The next
// sheet sync (within 15 minutes) sets it to the sheet's value.
export async function releaseVehicleField(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "edit");
    const id = String(fd.get("vehicleId") ?? "");
    const field = String(fd.get("field") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id) || !(field in LOCKABLE_LABEL)) throw new AppError("Unknown field.");
    await db.transaction(async (tx) => {
      await tx.update(vehicles).set({ appLocked: unlockSql(field) }).where(eq(vehicles.id, id));
      await audit(tx, user.id, "vehicle.unlock_field", "vehicle", id, { field });
    });
    revalidatePath(`/vehicles/${id}`);
    return { ok: true, message: `${LOCKABLE_LABEL[field]} will follow the Google Sheet again from the next sync.` };
  });
}

// The one authorised place where Business Model, Deployment Status and
// Vehicle Condition change. Each stays its own attribute with its own history row.
export async function changeVehicleStatus(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "edit");
    const v = vehicleStatusSchema.parse(formObject(fd));
    const businessModel = v.businessModel === "" ? null : v.businessModel;

    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(vehicles).where(eq(vehicles.id, v.vehicleId)).limit(1).for("update");
      if (!before) throw new AppError("Vehicle not found.");

      const diffs: { field: string; from: string | null; to: string | null }[] = [];
      if (before.businessModel !== businessModel) diffs.push({ field: "business_model", from: before.businessModel, to: businessModel });
      if (before.deploymentStatus !== v.deploymentStatus) diffs.push({ field: "deployment_status", from: before.deploymentStatus, to: v.deploymentStatus });
      if (before.condition !== v.condition) diffs.push({ field: "condition", from: before.condition, to: v.condition });
      if (diffs.length === 0) throw new AppError("Nothing was changed.");
      if (v.deploymentStatus === "deployed" && !businessModel) {
        throw new AppError("A Deployed vehicle needs a Business Model (Renting or Leasing).");
      }

      const [active] = await tx
        .select()
        .from(vehicleAssignments)
        .where(and(eq(vehicleAssignments.vehicleId, v.vehicleId), isNull(vehicleAssignments.unassignedAt)))
        .limit(1);
      const touchesOperation = diffs.some((d) => d.field !== "business_model");
      if (active && touchesOperation) {
        // Never removed silently: the user must make the operational decision.
        if (!v.assignmentDecision) {
          throw new AppError("This vehicle has an active driver assignment. Choose whether to keep or end the assignment, then save again.");
        }
        if (v.assignmentDecision === "end") {
          await tx
            .update(vehicleAssignments)
            .set({ unassignedAt: new Date(), unassignedBy: user.id, unassignReason: `Vehicle status change: ${v.reason}` })
            .where(eq(vehicleAssignments.id, active.id));
          await audit(tx, user.id, "assignment.end", "vehicle_assignment", active.id, { via: "vehicle status change", reason: v.reason });
        }
      }

      await tx
        .update(vehicles)
        .set({
          businessModel,
          deploymentStatus: v.deploymentStatus,
          condition: v.condition,
          ...(businessModel === "renting" && before.category !== "2w" ? { client: RENTING_CLIENT } : {}),
          appLocked: lockSql(diffs.map((d) => ({ business_model: "businessModel", deployment_status: "deploymentStatus", condition: "condition" })[d.field] ?? d.field), user),
          updatedAt: new Date(),
        })
        .where(eq(vehicles.id, v.vehicleId));
      await tx.insert(vehicleStatusHistory).values(
        diffs.map((d) => ({ vehicleId: v.vehicleId, field: d.field, oldValue: d.from, newValue: d.to, reason: v.reason, changedBy: user.id })),
      );
      await audit(tx, user.id, "vehicle.status_change", "vehicle", v.vehicleId, {
        changes: diffs,
        reason: v.reason,
        assignmentDecision: active && touchesOperation ? v.assignmentDecision : null,
      });
    });
    revalidatePath(`/vehicles/${v.vehicleId}`);
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return { ok: true, message: "Status updated." };
  });
}

export type ImportPreview = {
  sheetName: string;
  summary: ReturnType<typeof summarize>;
  issues: { rowNumber: number | null; chassisNo: string | null; severity: string; message: string }[];
  committed: null | { inserted: number; skippedExisting: number };
};

// mode=preview only reads and validates; mode=commit writes to the database.
export async function importVehicles(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "create");
    const file = fd.get("file");
    const mode = fd.get("mode") === "commit" ? "commit" : "preview";
    if (!(file instanceof File) || file.size === 0) throw new AppError("Choose an Excel (.xlsx) file.");
    if (!file.name.toLowerCase().endsWith(".xlsx")) throw new AppError("Only .xlsx files are supported.");

    let parsed;
    try {
      parsed = await readVehicleSheet(await file.arrayBuffer());
    } catch (e) {
      throw new AppError(`Could not read the workbook: ${e instanceof Error ? e.message : "unknown error"}`);
    }
    const { vehicles: list, issues } = normalizeVehicles(parsed.rows);
    const preview: ImportPreview = { sheetName: parsed.sheetName, summary: summarize(list), issues: issues.slice(0, 500), committed: null };

    if (mode === "commit") {
      const result = await commitVehicles(list, issues, user.id, file.name);
      preview.issues = result.issues.slice(0, 500);
      preview.committed = { inserted: result.inserted, skippedExisting: result.skippedExisting };
      revalidatePath("/vehicles");
      revalidatePath("/dashboard");
    }
    return { ok: true, data: preview };
  });
}

// "Sync now" on the Import page. confirm=1 lets a large change through after
// the user has seen the safety warning.
export async function syncVehicleSheetNow(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "create");
    const result = await syncVehiclesFromSheet({ userId: user.id, trigger: "manual", confirmLargeChange: fd.get("confirm") === "1" });
    if (result.inserted || result.updated) {
      revalidatePath("/vehicles");
      revalidatePath("/dashboard");
    }
    revalidatePath("/vehicles/import");
    return { ok: true, data: result };
  });
}
