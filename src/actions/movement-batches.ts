"use server";

import ExcelJS from "exceljs";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, type DbOrTx } from "@/db";
import { cities, hubs, movementApprovals, movementBatches, users, vehicleAssignments, vehicleMovements, vehicleStatusHistory, vehicles } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit, getSettings } from "@/lib/audit";
import { authorize, authorizeMovementApprover } from "@/lib/auth";
import { MOVEMENT_TYPE_LABEL, REQUESTABLE_MOVEMENT_TYPES, SETTING_KEYS } from "@/lib/constants";
import { appUrl, enqueueEmail, flushOutbox } from "@/lib/email/outbox";
import { MAX_BULK, checkBulk, parseVehicleRefs } from "@/lib/movements/bulk";
import { batchNo, emptyToNull, formatDate, formatInr, movementNo } from "@/lib/utils";
import { lockSql } from "@/lib/vehicles/locks";

function revalidateAll(batchId?: string) {
  revalidatePath("/movements");
  revalidatePath("/approvals");
  revalidatePath("/dashboard");
  revalidatePath("/vehicles");
  if (batchId) revalidatePath(`/movements/batch/${batchId}`);
}

const planSchema = z.object({
  movementType: z.enum([...REQUESTABLE_MOVEMENT_TYPES], { errorMap: () => ({ message: "Select a movement type" }) }),
  toCityId: z.string().uuid("Select the destination city"),
  toHubId: z.string().uuid("Select the destination hub"),
});
const detailsSchema = planSchema.extend({
  proposedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the proposed movement date"),
  estimatedCost: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter the cost per vehicle in rupees, e.g. 1500 (0 if none)"),
  purpose: z.string().trim().min(1, "Purpose of movement is required").max(300),
  reason: z.string().trim().min(1, "Reason for movement is required").max(1000),
  remarks: z.string().trim().max(1000).default(""),
});

async function destination(tx: DbOrTx, toCityId: string, toHubId: string) {
  const [hub] = await tx
    .select({ id: hubs.id, name: hubs.name, hubType: hubs.hubType, cityName: cities.name })
    .from(hubs)
    .innerJoin(cities, eq(cities.id, hubs.cityId))
    .where(and(eq(hubs.id, toHubId), eq(hubs.cityId, toCityId)))
    .limit(1);
  if (!hub) throw new AppError("The destination hub does not belong to the destination city.");
  return hub;
}

function refsFrom(fd: FormData): string[] {
  const refs = parseVehicleRefs(String(fd.get("vehicles") ?? ""));
  if (!refs.length) throw new AppError("Add at least one chassis or registration number.");
  if (refs.length > MAX_BULK) throw new AppError(`Up to ${MAX_BULK} vehicles per bulk request. Split the list into smaller batches.`);
  return refs;
}

async function approverEmail(tx: DbOrTx): Promise<string | null> {
  const s = await getSettings(tx, [SETTING_KEYS.movementApproverEmail, SETTING_KEYS.movementApproverUserId]);
  if (s[SETTING_KEYS.movementApproverEmail]) return s[SETTING_KEYS.movementApproverEmail];
  if (!s[SETTING_KEYS.movementApproverUserId]) return null;
  const [a] = await tx.select({ email: users.email }).from(users).where(eq(users.id, s[SETTING_KEYS.movementApproverUserId]!)).limit(1);
  return a?.email ?? null;
}

// Excel / CSV upload -> the list of chassis or registration numbers in it.
// Uses the column headed "Chassis..." (or "Registration..."), else the first column.
export async function readVehicleListFile(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await authorize("movements", "create");
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new AppError("Choose an Excel (.xlsx) or CSV file.");
    if (file.size > 5 * 1024 * 1024) throw new AppError("The file is larger than 5 MB.");
    const name = file.name.toLowerCase();
    let table: string[][] = [];
    if (name.endsWith(".csv") || name.endsWith(".txt")) {
      table = (await file.text()).split(/\r?\n/).map((line) => line.split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, "").trim()));
    } else if (name.endsWith(".xlsx")) {
      const wb = new ExcelJS.Workbook();
      // exceljs types this parameter as its own Buffer type; an ArrayBuffer is what it reads.
      await wb.xlsx.load((await file.arrayBuffer()) as never);
      const ws = wb.worksheets[0];
      ws?.eachRow((row) => {
        const cells: string[] = [];
        row.eachCell({ includeEmpty: true }, (c) => cells.push(c.text?.trim() ?? ""));
        table.push(cells);
      });
    } else {
      throw new AppError("Use an .xlsx or .csv file.");
    }
    table = table.filter((r) => r.some(Boolean));
    if (!table.length) throw new AppError("The file is empty.");
    const head = table[0].map((h) => h.toLowerCase());
    let col = head.findIndex((h) => h.includes("chassis"));
    if (col < 0) col = head.findIndex((h) => h.includes("registration") || h === "reg" || h.includes("vehicle no"));
    const body = col >= 0 ? table.slice(1) : table;
    const values = body.map((r) => r[col >= 0 ? col : 0] ?? "").filter((v) => v.trim().length >= 4);
    if (!values.length) throw new AppError("No chassis or registration numbers found in the file.");
    return { ok: true, data: { text: values.join("\n"), count: values.length, column: col >= 0 ? table[0][col] : "first column" } };
  });
}

// "Check vehicles": what would happen for each line, without saving anything.
export async function previewBulkMovement(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await authorize("movements", "create");
    const plan = planSchema.parse(formObject(fd));
    const refs = refsFrom(fd);
    const to = await destination(db, plan.toCityId, plan.toHubId);
    const rows = await checkBulk(db, refs, { type: plan.movementType, toHubId: to.id, toHubType: to.hubType });
    return { ok: true, data: { rows } };
  });
}

// Raise one movement per valid vehicle, all in one batch. Lines that fail a
// check are skipped (and listed), never half-saved.
export async function createBulkMovement(fd: FormData): Promise<ActionResult> {
  let batchId: string | null = null;
  const result = await run(async () => {
    const user = await authorize("movements", "create");
    const v = detailsSchema.parse(formObject(fd));
    const refs = refsFrom(fd);

    const out = await db.transaction(async (tx) => {
      const to = await destination(tx, v.toCityId, v.toHubId);
      const rows = await checkBulk(tx, refs, { type: v.movementType, toHubId: to.id, toHubType: to.hubType }, true);
      const good = rows.filter((r) => r.ok);
      const skipped = rows.filter((r) => !r.ok && r.problem !== "Listed twice; counted once.");
      if (!good.length) throw new AppError("None of the vehicles can be moved with these details. Use Check vehicles to see why.");

      const [batch] = await tx
        .insert(movementBatches)
        .values({
          movementType: v.movementType,
          toCityId: v.toCityId,
          toHubId: v.toHubId,
          proposedDate: v.proposedDate,
          estimatedCostEach: v.estimatedCost,
          purpose: v.purpose,
          reason: v.reason,
          remarks: emptyToNull(v.remarks),
          requestedBy: user.id,
        })
        .returning({ id: movementBatches.id, seq: movementBatches.seq });

      const assignments = await tx
        .select({ vehicleId: vehicleAssignments.vehicleId, driverId: vehicleAssignments.driverId })
        .from(vehicleAssignments)
        .where(and(inArray(vehicleAssignments.vehicleId, good.map((g) => g.vehicleId!)), isNull(vehicleAssignments.unassignedAt)));
      const driverOf = new Map(assignments.map((a) => [a.vehicleId, a.driverId]));

      const created = await tx
        .insert(vehicleMovements)
        .values(
          good.map((g) => ({
            vehicleId: g.vehicleId!,
            movementType: v.movementType,
            purpose: v.purpose,
            estimatedCost: v.estimatedCost,
            fromCityId: g.fromCityId,
            fromHubId: g.fromHubId,
            toCityId: v.toCityId,
            toHubId: v.toHubId,
            driverId: driverOf.get(g.vehicleId!) ?? null,
            proposedDate: v.proposedDate,
            reason: v.reason,
            remarks: emptyToNull(v.remarks),
            requestedBy: user.id,
            batchId: batch.id,
          })),
        )
        .returning({ id: vehicleMovements.id, seq: vehicleMovements.seq, vehicleId: vehicleMovements.vehicleId });

      const number = batchNo(batch.seq);
      const total = Number(v.estimatedCost) * good.length;
      const seqOf = new Map(created.map((c) => [c.vehicleId, c.seq]));
      const rowsForEmail: [string, string][] = [
        ["Bulk request", number],
        ["Movement type", MOVEMENT_TYPE_LABEL[v.movementType]],
        ["Vehicles", String(good.length)],
        ["To", `${to.cityName} / ${to.name}`],
        ["Proposed date", formatDate(v.proposedDate)],
        ["Cost per vehicle", formatInr(v.estimatedCost)],
        ["Total estimated cost", formatInr(total)],
        ["Purpose", v.purpose],
        ["Reason", v.reason],
        ["Remarks", v.remarks || "-"],
        ["Requested by", `${user.fullName} (${user.email})`],
      ];
      const vehicleTable = {
        title: `Vehicles in ${number}`,
        table: {
          head: ["Request", "Chassis", "Registration", "From"],
          rows: good.map((g) => [movementNo(seqOf.get(g.vehicleId!) ?? 0), g.chassisNo ?? "", g.registrationNo ?? "Not registered", [g.fromCity, g.fromHub].filter(Boolean).join(" / ") || "Not recorded"]),
        },
      };
      const link = appUrl(`/movements/batch/${batch.id}`);
      const approver = await approverEmail(tx);
      if (approver) {
        await enqueueEmail(tx, {
          eventKey: `batch-requested:${batch.id}`,
          to: approver,
          subject: `Approval needed: ${number} - ${good.length} vehicle(s), ${MOVEMENT_TYPE_LABEL[v.movementType]}`,
          payload: {
            title: `Bulk movement ${number} needs your approval`,
            intro: `${good.length} vehicle(s) are waiting for your decision. You can approve or reject them all at once, or vehicle by vehicle.`,
            rows: rowsForEmail,
            sections: [vehicleTable],
            wide: true,
            linkUrl: link,
            linkLabel: "Review bulk request",
          },
        });
      }
      await enqueueEmail(tx, {
        eventKey: `batch-ack:${batch.id}`,
        to: user.email,
        subject: `Bulk request received: ${number} (${good.length} vehicles)`,
        payload: {
          title: `Bulk movement ${number} submitted`,
          intro: `${good.length} vehicle(s) were sent for approval.${skipped.length ? ` ${skipped.length} line(s) were left out because they failed a check.` : ""}`,
          rows: rowsForEmail,
          sections: [vehicleTable],
          wide: true,
          linkUrl: link,
          linkLabel: "View bulk request",
        },
      });
      await audit(tx, user.id, "movement.bulk_request", "movement_batch", batch.id, {
        number,
        vehicles: good.length,
        skipped: skipped.map((s) => ({ ref: s.ref, problem: s.problem })),
        type: v.movementType,
        approverEmailQueued: !!approver,
      });
      return { id: batch.id, number, count: good.length, skipped: skipped.length };
    });
    batchId = out.id;
    return {
      ok: true,
      message: `${out.number}: ${out.count} movement request(s) sent for approval.${out.skipped ? ` ${out.skipped} line(s) skipped.` : ""}`,
      redirectTo: `/movements/batch/${out.id}`,
    };
  });
  if (result.ok) {
    await flushOutbox();
    revalidateAll(batchId ?? undefined);
  }
  return result;
}

function idsFrom(fd: FormData): string[] {
  const ids = [...new Set(fd.getAll("movementId").map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!ids.length) throw new AppError("Select at least one vehicle.");
  return ids;
}

// Approver: approve or reject several requests at once. Each requester gets
// one email listing their vehicles, not one email per vehicle.
export async function decideMovementsBulk(fd: FormData): Promise<ActionResult> {
  const result = await run(async () => {
    const user = await authorizeMovementApprover();
    const ids = idsFrom(fd);
    const decision = fd.get("decision") === "rejected" ? "rejected" : "approved";
    const reason = String(fd.get("reason") ?? "").trim();
    if (decision === "rejected" && !reason) throw new AppError("Write a reason for rejecting.");

    const n = await db.transaction(async (tx) => {
      const done = await tx
        .update(vehicleMovements)
        .set({ status: decision })
        .where(and(inArray(vehicleMovements.id, ids), eq(vehicleMovements.status, "pending_approval")))
        .returning();
      if (!done.length) throw new AppError("These requests have already been decided.");
      await tx.insert(movementApprovals).values(done.map((m) => ({ movementId: m.id, approverId: user.id, decision, reason: reason || null })));

      const info = await tx
        .select({ id: vehicleMovements.id, chassisNo: vehicles.chassisNo, requesterEmail: users.email })
        .from(vehicleMovements)
        .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
        .innerJoin(users, eq(users.id, vehicleMovements.requestedBy))
        .where(inArray(vehicleMovements.id, done.map((m) => m.id)));
      const byRequester = new Map<string, typeof done>();
      for (const m of done) {
        const email = info.find((i) => i.id === m.id)?.requesterEmail;
        if (email) byRequester.set(email, [...(byRequester.get(email) ?? []), m]);
      }
      const approved = decision === "approved";
      const stamp = Date.now();
      for (const [email, list] of byRequester) {
        await enqueueEmail(tx, {
          eventKey: `movement-bulk-decision:${list[0].id}:${stamp}`,
          to: email,
          subject: `${list.length} movement request(s) ${approved ? "approved" : "rejected"}`,
          payload: {
            title: `${list.length} movement request(s) ${approved ? "approved" : "rejected"}`,
            intro: approved ? "Record the dispatch in the platform when the vehicles leave." : "These requests were rejected.",
            rows: [
              ["Decision by", user.fullName],
              ...((reason ? [[approved ? "Approver note" : "Rejection reason", reason]] : []) as [string, string][]),
            ],
            sections: [
              {
                title: "Vehicles",
                table: {
                  head: ["Request", "Chassis", "Type"],
                  rows: list.map((m) => [movementNo(m.seq), info.find((i) => i.id === m.id)?.chassisNo ?? "", MOVEMENT_TYPE_LABEL[m.movementType]]),
                },
              },
            ],
            linkUrl: appUrl(list[0].batchId ? `/movements/batch/${list[0].batchId}` : `/movements/${list[0].id}`),
            linkLabel: "Open requests",
          },
        });
      }
      for (const m of done) {
        await audit(tx, user.id, approved ? "movement.approve" : "movement.reject", "vehicle_movement", m.id, { number: movementNo(m.seq), reason: reason || null, bulk: true });
      }
      return done.length;
    });
    const skipped = ids.length - n;
    return { ok: true, message: `${n} request(s) ${decision}.${skipped ? ` ${skipped} were already decided and left as they were.` : ""}` };
  });
  if (result.ok) {
    await flushOutbox();
    revalidateAll(String(fd.get("batchId") ?? "") || undefined);
  }
  return result;
}

// Record that several approved vehicles have left.
export async function dispatchMovementsBulk(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("movements", "edit");
    const ids = idsFrom(fd);
    const done = await db.transaction(async (tx) => {
      const rows = await tx
        .update(vehicleMovements)
        .set({ status: "in_transit", dispatchedAt: new Date(), dispatchedBy: user.id })
        .where(and(inArray(vehicleMovements.id, ids), eq(vehicleMovements.status, "approved")))
        .returning({ id: vehicleMovements.id, seq: vehicleMovements.seq });
      for (const m of rows) await audit(tx, user.id, "movement.dispatch", "vehicle_movement", m.id, { number: movementNo(m.seq), bulk: true });
      return rows.length;
    });
    if (!done) throw new AppError("Only approved requests can be dispatched.");
    revalidateAll(String(fd.get("batchId") ?? "") || undefined);
    const skipped = ids.length - done;
    return { ok: true, message: `${done} vehicle(s) dispatched and now In Transit.${skipped ? ` ${skipped} were not approved and were left as they were.` : ""}` };
  });
}

// Confirm several vehicles have arrived: each vehicle's city and hub change here.
export async function confirmArrivalsBulk(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("movements", "edit");
    const ids = idsFrom(fd);
    const fromHub = alias(hubs, "from_hub");
    const toHub = alias(hubs, "to_hub");
    const done = await db.transaction(async (tx) => {
      const rows = await tx
        .update(vehicleMovements)
        .set({ status: "completed", arrivedAt: new Date(), arrivedBy: user.id })
        .where(and(inArray(vehicleMovements.id, ids), eq(vehicleMovements.status, "in_transit")))
        .returning();
      if (!rows.length) return 0;
      const names = await tx
        .select({ id: vehicleMovements.id, fromName: fromHub.name, toName: toHub.name })
        .from(vehicleMovements)
        .leftJoin(fromHub, eq(fromHub.id, vehicleMovements.fromHubId))
        .leftJoin(toHub, eq(toHub.id, vehicleMovements.toHubId))
        .where(inArray(vehicleMovements.id, rows.map((r) => r.id)));
      for (const m of rows) {
        const nm = names.find((x) => x.id === m.id);
        await tx.update(vehicles).set({ cityId: m.toCityId, hubId: m.toHubId, appLocked: lockSql(["cityId"], user), updatedAt: new Date() }).where(eq(vehicles.id, m.vehicleId));
        await tx.insert(vehicleStatusHistory).values({
          vehicleId: m.vehicleId,
          field: "location",
          oldValue: nm?.fromName ?? null,
          newValue: nm?.toName ?? null,
          reason: `Movement ${movementNo(m.seq)} completed`,
          changedBy: user.id,
        });
        await audit(tx, user.id, "movement.complete", "vehicle_movement", m.id, { number: movementNo(m.seq), vehicleId: m.vehicleId, toCityId: m.toCityId, toHubId: m.toHubId, bulk: true });
      }
      return rows.length;
    });
    if (!done) throw new AppError("Only vehicles that are In Transit can be marked as arrived.");
    revalidateAll(String(fd.get("batchId") ?? "") || undefined);
    const skipped = ids.length - done;
    return { ok: true, message: `${done} arrival(s) confirmed; their city and hub are updated.${skipped ? ` ${skipped} were not In Transit and were left as they were.` : ""}` };
  });
}

