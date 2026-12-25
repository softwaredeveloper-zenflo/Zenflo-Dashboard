"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { vehicleStatusHistory, vehicles } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { BUSINESS_MODELS, CATEGORIES, CONDITIONS, DEPLOYMENT_STATUSES } from "@/lib/constants";
import { tableFrom } from "@/lib/import/table";
import { checkRows, MAX_BULK_VEHICLES, parseTable, type BulkDefaults, type RawBulkRow } from "@/lib/vehicles/bulk-add";

const defaultsSchema = z.object({
  cityId: z.union([z.string().uuid(), z.literal("")]),
  hubId: z.union([z.string().uuid(), z.literal("")]),
  category: z.union([z.enum([...CATEGORIES]), z.literal("")]),
  variant: z.string().trim().max(60),
  businessModel: z.union([z.enum([...BUSINESS_MODELS]), z.literal("")]),
  deploymentStatus: z.union([z.enum([...DEPLOYMENT_STATUSES]), z.literal("")]),
  condition: z.union([z.enum([...CONDITIONS]), z.literal("")]),
});

// Parsed rows travel back to the browser between "Check" and "Add", then are
// checked again on the server; the browser's copy is never trusted.
const rowsSchema = z.array(z.record(z.union([z.string(), z.number()]))).max(MAX_BULK_VEHICLES);

export async function previewBulkVehicles(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await authorize("vehicles", "create");
    const defaults = defaultsSchema.parse(formObject(fd)) as BulkDefaults;
    let parsed;
    try {
      parsed = parseTable(await tableFrom(fd, /vehicles/i));
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(e instanceof Error ? e.message : "Could not read the rows.");
    }
    if (!parsed.rows.length) throw new AppError("No vehicle rows found under the header row.");
    if (parsed.rows.length > MAX_BULK_VEHICLES) throw new AppError(`Up to ${MAX_BULK_VEHICLES} vehicles at a time; this has ${parsed.rows.length}. Split it into smaller files.`);
    const checks = await checkRows(db, parsed.rows, defaults);
    return {
      ok: true,
      data: {
        rows: parsed.rows,
        checks: checks.map(({ values, ...c }) => c),
        ignored: parsed.ignored,
        matched: parsed.matched,
      },
    };
  });
}

export async function createBulkVehicles(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("vehicles", "create");
    const defaults = defaultsSchema.parse(formObject(fd)) as BulkDefaults;
    const rows = rowsSchema.parse(JSON.parse(String(fd.get("rows") ?? "[]"))) as unknown as RawBulkRow[];
    if (!rows.length) throw new AppError("Nothing to add.");

    const result = await db.transaction(async (tx) => {
      const checks = await checkRows(tx, rows, defaults);
      const good = checks.filter((c) => c.ok && c.values);
      if (!good.length) throw new AppError("None of the rows can be added. Check them again and fix the errors shown.");
      const inserted: { id: string; chassisNo: string; deploymentStatus: string; condition: string }[] = [];
      for (let i = 0; i < good.length; i += 500) {
        const part = good.slice(i, i + 500).map((c) => c.values!);
        inserted.push(
          ...(await tx
            .insert(vehicles)
            .values(part)
            .onConflictDoNothing({ target: vehicles.chassisNo })
            .returning({ id: vehicles.id, chassisNo: vehicles.chassisNo, deploymentStatus: vehicles.deploymentStatus, condition: vehicles.condition })),
        );
      }
      const history = inserted.flatMap((v) => [
        { vehicleId: v.id, field: "deployment_status", oldValue: null, newValue: v.deploymentStatus, reason: "Vehicle created (bulk add)", changedBy: user.id },
        { vehicleId: v.id, field: "condition", oldValue: null, newValue: v.condition, reason: "Vehicle created (bulk add)", changedBy: user.id },
      ]);
      for (let i = 0; i < history.length; i += 1000) await tx.insert(vehicleStatusHistory).values(history.slice(i, i + 1000));
      await audit(tx, user.id, "vehicle.bulk_create", "vehicle", null, {
        added: inserted.length,
        skipped: checks.length - inserted.length,
        chassisNos: inserted.map((v) => v.chassisNo).slice(0, 2000),
      });
      return { added: inserted.length, skipped: checks.length - inserted.length };
    });
    revalidatePath("/vehicles");
    revalidatePath("/dashboard");
    return { ok: true, data: result, message: `${result.added} vehicle(s) added${result.skipped ? `, ${result.skipped} row(s) skipped` : ""}.` };
  });
}
