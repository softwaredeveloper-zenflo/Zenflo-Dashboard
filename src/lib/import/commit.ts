import { randomUUID } from "node:crypto";
import { and, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { cities, hubs, importIssues, vehicleAssignments, vehicleStatusHistory, vehicles } from "@/db/schema";
import { audit } from "../audit";
import type { ImportIssue, NormalizedVehicle } from "./normalize";

export type ImportResult = {
  batchId: string;
  inserted: number;
  updated: number;
  skippedExisting: number;
  issues: ImportIssue[];
};

export type CommitOptions = {
  // false (Excel upload): existing chassis numbers are skipped, never changed.
  // true (Google Sheet sync): the sheet is the master; changed fields are
  // written to the existing vehicle and logged in its status history.
  updateExisting?: boolean;
  // Shown in status history and the audit log, e.g. "Google Sheet sync".
  reason?: string;
  // Sync safety: refuse when more than this share of existing vehicles would
  // change at once (a renamed column would otherwise blank every vehicle).
  maxChangeShare?: number;
};

export class TooManyChangesError extends Error {}
export class SyncBusyError extends Error {}

// Fields the sheet owns. Anything else (assignments, movements, tickets) is
// only ever changed inside the platform.
const SHEET_FIELDS = [
  "registrationNo",
  "registrationStatus",
  "category",
  "variant",
  "owner",
  "client",
  "businessModel",
  "deploymentStatus",
  "condition",
  "cityId",
  "hubId",
  "areaManager",
  "areaManagerContact",
  "statusNote",
  "insuranceExpiry",
  "insuranceNote",
  "fleetAge",
  "dispatchDate",
  "invoiceNumber",
  "invoiceDate",
  "iotMake",
  "otherRemark",
  "remark",
] as const;
type SheetField = (typeof SHEET_FIELDS)[number];

// Status fields keep their own history rows (same as a change made in the app).
const HISTORY_FIELD: Partial<Record<SheetField, string>> = {
  deploymentStatus: "deployment_status",
  condition: "condition",
  businessModel: "business_model",
};

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const same = (a: unknown, b: unknown) => String(a ?? "") === String(b ?? "");

// Any fixed number: only one sync / import writes at a time.
const IMPORT_LOCK = 4207001;

// Writes normalized vehicles in one transaction.
export async function commitVehicles(
  list: NormalizedVehicle[],
  parseIssues: ImportIssue[],
  userId: string | null,
  sourceName: string,
  opts: CommitOptions = {},
): Promise<ImportResult> {
  const batchId = randomUUID();
  const issues: ImportIssue[] = [...parseIssues];
  const reason = opts.reason ?? "Excel import";

  const result = await db.transaction(async (tx) => {
    const [{ locked }] = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(${IMPORT_LOCK}) as locked`);
    if (!locked) throw new SyncBusyError("Another import or sync is running. Try again in a minute.");

    // Cities
    const cityNames = [...new Set(list.map((v) => v.city).filter((c): c is string => !!c))];
    if (cityNames.length) await tx.insert(cities).values(cityNames.map((name) => ({ name }))).onConflictDoNothing();
    const cityRows = await tx.select().from(cities);
    const cityIdByName = new Map(cityRows.map((c) => [c.name, c.id]));

    // Hubs (unique per city)
    const hubSeed = new Map<string, typeof hubs.$inferInsert>();
    for (const v of list) {
      if (!v.city || !v.hub) continue;
      const cityId = cityIdByName.get(v.city);
      if (!cityId) continue;
      const key = `${cityId}|${v.hub}`;
      const current = hubSeed.get(key);
      if (!current) {
        hubSeed.set(key, { cityId, name: v.hub, hubType: v.hubType, lat: v.lat, lng: v.lng, tlName: v.tlName, tlMobile: v.tlMobile });
      } else if (current.lat == null && v.lat != null) {
        hubSeed.set(key, { ...current, lat: v.lat, lng: v.lng });
      }
    }
    if (hubSeed.size) await tx.insert(hubs).values([...hubSeed.values()]).onConflictDoNothing();
    const hubRows = await tx.select().from(hubs);
    const hubIdByKey = new Map(hubRows.map((h) => [`${h.cityId}|${h.name}`, h.id]));
    const hubNameById = new Map(hubRows.map((h) => [h.id, h.name]));

    // Registration numbers already used by a different chassis in the database
    const regs = list.map((v) => v.registrationNo).filter((r): r is string => !!r);
    const taken = new Map<string, string>();
    for (const part of chunk(regs, 500)) {
      const rows = await tx
        .select({ reg: vehicles.registrationNo, chassis: vehicles.chassisNo })
        .from(vehicles)
        .where(inArray(vehicles.registrationNo, part));
      for (const r of rows) if (r.reg) taken.set(r.reg, r.chassis);
    }

    // The sheet's values for each row, in database shape.
    const prepared = list.map((v) => {
      let registrationNo = v.registrationNo;
      let registrationStatus = v.registrationStatus;
      const owner = registrationNo ? taken.get(registrationNo) : undefined;
      const regConflict = !!owner && owner !== v.chassisNo;
      if (regConflict) {
        issues.push({
          rowNumber: v.rowNumber,
          chassisNo: v.chassisNo,
          severity: "warning",
          message: `Vehicle number ${registrationNo} already belongs to chassis ${owner}. Imported without a number; correct it in Vehicle Management.`,
        });
        registrationNo = null;
        registrationStatus = "needs_review";
      }
      const cityId = v.city ? cityIdByName.get(v.city) ?? null : null;
      const values = {
        chassisNo: v.chassisNo,
        registrationNo,
        registrationStatus,
        category: v.category,
        variant: v.variant,
        owner: v.owner,
        client: v.client,
        businessModel: v.businessModel,
        deploymentStatus: v.deploymentStatus,
        condition: v.condition,
        cityId,
        hubId: cityId && v.hub ? hubIdByKey.get(`${cityId}|${v.hub}`) ?? null : null,
        areaManager: v.areaManager,
        areaManagerContact: v.areaManagerContact,
        statusNote: v.statusNote,
        insuranceExpiry: v.insuranceExpiry,
        insuranceNote: v.insuranceNote,
        fleetAge: v.fleetAge,
        dispatchDate: v.dispatchDate,
        invoiceNumber: v.invoiceNumber,
        invoiceDate: v.invoiceDate,
        iotMake: v.iotMake,
        otherRemark: v.otherRemark,
        remark: v.remark,
        sourceData: v.sourceData,
      } satisfies typeof vehicles.$inferInsert;
      return { v, values, regConflict };
    });

    // Which chassis numbers already exist: only the rest are sent as inserts
    // (re-sending ~2,000 rows every sync made it slow over the network).
    const known = new Set<string>();
    for (const part of chunk(prepared.map((p) => p.v.chassisNo), 1000)) {
      for (const r of await tx.select({ c: vehicles.chassisNo }).from(vehicles).where(inArray(vehicles.chassisNo, part))) known.add(r.c);
    }

    // New vehicles (on conflict still skipped, in case one was added meanwhile)
    let inserted = 0;
    const existing: typeof prepared = prepared.filter((p) => known.has(p.v.chassisNo));
    for (const part of chunk(prepared.filter((p) => !known.has(p.v.chassisNo)), 200)) {
      const done = await tx
        .insert(vehicles)
        .values(part.map((p) => p.values))
        .onConflictDoNothing({ target: vehicles.chassisNo })
        .returning({ chassisNo: vehicles.chassisNo });
      inserted += done.length;
      const doneSet = new Set(done.map((d) => d.chassisNo));
      for (const p of part) if (!doneSet.has(p.v.chassisNo)) existing.push(p);
    }

    // Existing vehicles
    let updated = 0;
    let skippedExisting = 0;
    if (!opts.updateExisting) {
      skippedExisting = existing.length;
      for (const p of existing) {
        issues.push({
          rowNumber: p.v.rowNumber,
          chassisNo: p.v.chassisNo,
          severity: "warning",
          message: "Chassis number already exists in the platform; existing record kept, row skipped.",
        });
      }
    } else if (existing.length) {
      // Only the compared columns: the stored sheet row (source_data) is large
      // and fetching it for every vehicle made each sync take ~20 seconds.
      const columns = { id: vehicles.id, chassisNo: vehicles.chassisNo, appLocked: vehicles.appLocked, ...Object.fromEntries(SHEET_FIELDS.map((f) => [f, vehicles[f]])) } as {
        id: typeof vehicles.id;
        chassisNo: typeof vehicles.chassisNo;
        appLocked: typeof vehicles.appLocked;
      } & { [K in SheetField]: (typeof vehicles)[K] };
      type Current = { id: string; chassisNo: string; appLocked: Record<string, unknown> | null } & Record<SheetField, unknown>;
      const current = new Map<string, Current>();
      for (const part of chunk(existing.map((p) => p.v.chassisNo), 1000)) {
        for (const row of await tx.select(columns).from(vehicles).where(inArray(vehicles.chassisNo, part))) current.set(row.chassisNo, row as Current);
      }

      const changes: { p: (typeof existing)[number]; cur: Current; diff: Partial<Record<SheetField, { from: unknown; to: unknown }>> }[] = [];
      for (const p of existing) {
        const cur = current.get(p.v.chassisNo);
        if (!cur) continue;
        const next: Record<SheetField, unknown> = { ...p.values };
        // A number the sheet gives to another chassis: keep this vehicle's own.
        if (p.regConflict) {
          next.registrationNo = cur.registrationNo;
          next.registrationStatus = cur.registrationStatus;
        }
        // An unrecognised variant gives no category; keep the one already set.
        if (next.category === null) next.category = cur.category;
        // Fields edited in the app win over the sheet (src/lib/vehicles/locks.ts).
        for (const f of Object.keys(cur.appLocked ?? {})) if (f in next) (next as Record<string, unknown>)[f] = cur[f as SheetField];
        const diff: Partial<Record<SheetField, { from: unknown; to: unknown }>> = {};
        for (const f of SHEET_FIELDS) if (!same(cur[f], next[f])) diff[f] = { from: cur[f] ?? null, to: next[f] ?? null };
        if (Object.keys(diff).length) changes.push({ p, cur, diff });
      }

      const share = changes.length / existing.length;
      if (opts.maxChangeShare !== undefined && changes.length > 20 && share > opts.maxChangeShare) {
        throw new TooManyChangesError(
          `${changes.length} of ${existing.length} vehicles (${Math.round(share * 100)}%) would change at once. ` +
            "That usually means a column in the sheet was renamed or moved, so nothing was changed. Check the sheet, then run the sync again and confirm.",
        );
      }

      // Vehicles the sheet now marks Idle or Unfit but that still have a driver:
      // the assignment is kept (never ended silently) and flagged for review.
      const ids = changes.map((c) => c.cur.id);
      const assigned = new Set<string>();
      for (const part of chunk(ids, 500)) {
        const rows = await tx
          .select({ vehicleId: vehicleAssignments.vehicleId })
          .from(vehicleAssignments)
          .where(and(inArray(vehicleAssignments.vehicleId, part), isNull(vehicleAssignments.unassignedAt)));
        for (const r of rows) assigned.add(r.vehicleId);
      }

      for (const { p, cur, diff } of changes) {
        const set: Record<string, unknown> = { sourceData: p.values.sourceData, updatedAt: new Date() };
        for (const f of Object.keys(diff) as SheetField[]) set[f] = diff[f]!.to;
        await tx.update(vehicles).set(set).where(sql`${vehicles.id} = ${cur.id}`);

        const history: (typeof vehicleStatusHistory.$inferInsert)[] = (Object.keys(diff) as SheetField[])
          .filter((f) => HISTORY_FIELD[f])
          .map((f) => ({ vehicleId: cur.id, field: HISTORY_FIELD[f]!, oldValue: (diff[f]!.from as string) ?? null, newValue: (diff[f]!.to as string) ?? null, reason, changedBy: userId }));
        if (diff.hubId) {
          history.push({
            vehicleId: cur.id,
            field: "location",
            oldValue: cur.hubId ? hubNameById.get(cur.hubId as string) ?? null : null,
            newValue: diff.hubId.to ? hubNameById.get(diff.hubId.to as string) ?? null : null,
            reason,
            changedBy: userId,
          });
        }
        if (history.length) await tx.insert(vehicleStatusHistory).values(history);
        await audit(tx, userId, "vehicle.sheet_update", "vehicle", cur.id, { chassisNo: cur.chassisNo, reason, changes: diff });

        const nowIdle = diff.deploymentStatus?.to === "idle";
        const nowUnfit = diff.condition?.to === "unfit";
        if (assigned.has(cur.id) && (nowIdle || nowUnfit)) {
          issues.push({
            rowNumber: p.v.rowNumber,
            chassisNo: cur.chassisNo,
            severity: "warning",
            message: `The sheet now marks this vehicle ${[nowIdle && "Idle", nowUnfit && "Unfit"].filter(Boolean).join(" and ")}, but it still has an active driver assignment. The assignment was kept; end it in Vehicle Assignment if needed.`,
          });
        }
        updated++;
      }
      skippedExisting = existing.length - updated;
    }

    // Record issues once: a sync re-reads the same sheet every few minutes, so
    // an identical issue already on file for that chassis is not added again.
    let toRecord = issues;
    if (opts.updateExisting && issues.length) {
      const known = new Set<string>();
      const chassis = [...new Set(issues.map((i) => i.chassisNo).filter((c): c is string => !!c))];
      for (const part of chunk(chassis, 500)) {
        const rows = await tx.select({ c: importIssues.chassisNo, m: importIssues.message }).from(importIssues).where(inArray(importIssues.chassisNo, part));
        for (const r of rows) known.add(`${r.c}|${r.m}`);
      }
      toRecord = issues.filter((i) => !known.has(`${i.chassisNo}|${i.message}`));
    }
    for (const part of chunk(toRecord, 500)) {
      await tx.insert(importIssues).values(part.map((i) => ({ batchId, ...i })));
    }

    // A sync that changed nothing leaves no audit row (it runs every 15 minutes);
    // its time and result are kept in Settings by the caller instead.
    if (!opts.updateExisting || inserted || updated) await audit(tx, userId, opts.updateExisting ? "vehicles.sheet_sync" : "vehicles.import", "import_batch", batchId, {
      source: sourceName,
      rowsRead: list.length,
      inserted,
      updated,
      unchanged: opts.updateExisting ? skippedExisting : undefined,
      skippedExisting: opts.updateExisting ? undefined : skippedExisting,
      newIssues: toRecord.length,
    });
    return { inserted, updated, skippedExisting };
  });

  return { batchId, ...result, issues };
}
