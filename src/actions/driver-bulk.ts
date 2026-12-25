"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { driverStatusHistory, drivers, vehicleAssignments } from "@/db/schema";
import { AppError, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { checkDriverRows, MAX_BULK_DRIVERS, parseDriverTable, type RawDriverRow } from "@/lib/drivers/bulk-add";
import { syncDriversFromSheet } from "@/lib/drivers/sheet-sync";
import { tableFrom } from "@/lib/import/table";

// Rows travel back to the browser between "Check" and "Add", then are checked
// again here; the browser's copy is never trusted.
const rowsSchema = z.array(z.record(z.union([z.string(), z.number(), z.null()]))).max(MAX_BULK_DRIVERS);

export async function previewBulkDrivers(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await authorize("drivers", "create");
    let parsed;
    try {
      parsed = parseDriverTable(await tableFrom(fd, /rental pro|drivers/i));
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(e instanceof Error ? e.message : "Could not read the rows.");
    }
    if (!parsed.rows.length) throw new AppError("No rows with a Driver ID found under the header row.");
    if (parsed.rows.length > MAX_BULK_DRIVERS) throw new AppError(`Up to ${MAX_BULK_DRIVERS} rows at a time; this has ${parsed.rows.length}. Split it into smaller files.`);
    const checks = await checkDriverRows(db, parsed.rows);
    return { ok: true, data: { rows: parsed.rows, checks: checks.map(({ values, vehicleId, ...c }) => c), ignored: parsed.ignored } };
  });
}

export async function createBulkDrivers(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("drivers", "create");
    const rows = rowsSchema.parse(JSON.parse(String(fd.get("rows") ?? "[]"))) as unknown as RawDriverRow[];
    if (!rows.length) throw new AppError("Nothing to add.");

    const result = await db.transaction(async (tx) => {
      const checks = await checkDriverRows(tx, rows);
      const good = checks.filter((c) => c.ok && c.values);
      if (!good.length) throw new AppError("None of the rows can be added. Check them again and fix the errors shown.");
      let added = 0;
      let assigned = 0;
      for (const c of good) {
        const [d] = await tx.insert(drivers).values(c.values!).onConflictDoNothing({ target: drivers.driverCode }).returning({ id: drivers.id });
        if (!d) continue;
        added++;
        await tx.insert(driverStatusHistory).values({ driverId: d.id, oldStatus: null, newStatus: "active", reason: "Driver created (bulk add)", changedBy: user.id });
        if (c.vehicleId) {
          await tx.insert(vehicleAssignments).values({ vehicleId: c.vehicleId, driverId: d.id, assignedBy: user.id });
          assigned++;
        }
      }
      await audit(tx, user.id, "driver.bulk_create", "driver", null, {
        added,
        assigned,
        skipped: checks.length - added,
        driverCodes: good.map((c) => c.driverCode).slice(0, 2000),
      });
      return { added, assigned, skipped: checks.length - added };
    });
    revalidatePath("/drivers");
    revalidatePath("/assignments");
    revalidatePath("/dashboard");
    return {
      ok: true,
      data: result,
      message: `${result.added} driver(s) added, ${result.assigned} with their vehicle assigned${result.skipped ? `; ${result.skipped} row(s) skipped` : ""}.`,
    };
  });
}

// "Sync now" on Driver Management: drivers and their vehicles from the driver sheet.
export async function syncDriverSheetNow(): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("drivers", "create");
    const result = await syncDriversFromSheet({ userId: user.id, trigger: "manual" });
    revalidatePath("/drivers");
    revalidatePath("/assignments");
    revalidatePath("/dashboard");
    return { ok: true, data: result };
  });
}
