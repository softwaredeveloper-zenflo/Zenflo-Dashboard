// Brings new "Service Request Form-Zenflo" responses into the platform by
// reading the form's response Google Sheet. Runs every 15 minutes (cron route
// / local dev script) and from the "Sync now" button. Works without a public
// URL, unlike the Apps Script webhook, which stays supported.
//
// Only responses that are not tickets yet go through the normal intake
// (syncFormResponse): that creates the ticket, logs it in the sync log and
// emails the service manager.
//
// Existing tickets follow the team's later edits in the sheet ("Ticket
// Status" Closed / Pending, "Ticket closing date", "Technician Name"), so a
// ticket closed days after it was raised is counted as resolved on the day it
// was closed. Rules in ./sheet-updates.ts; an app status change wins.
// STRICT SEPARATION: ticket rows only, never vehicle state.
import ExcelJS from "exceljs";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { serviceFormSync, serviceTicketHistory, serviceTickets } from "@/db/schema";
import { audit, getSetting, setSetting } from "../audit";
import { SETTING_KEYS } from "../constants";
import type { SheetSyncResult } from "../import/sheet-sync";
import { formatDate } from "../utils";
import { syncFormResponse } from "./ingest";
import { normalizeTicket, sheetProgress, type RawTicketRow } from "./normalize";
import { planSheetUpdate } from "./sheet-updates";

const RESPONSE_SHEET = /form responses/i;

function sheetExportUrl(): string | null {
  const id = process.env.TICKETS_SHEET_ID?.trim();
  return id ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx` : null;
}

// Same shape the Apps Script sends: Timestamp as local wall-clock
// "yyyy-MM-ddTHH:mm:ss.SSS", other dates "yyyy-MM-dd". Excel stores wall-clock
// time, which exceljs exposes as a UTC Date, so the ISO text is that time.
function cellValue(value: unknown, header: string): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Excel keeps fractions of a day, so milliseconds can come back as .999;
    // round to the nearest millisecond the form actually recorded.
    const d = new Date(Math.round(value.getTime()));
    return header === "Timestamp" ? d.toISOString().slice(0, 23) : d.toISOString().slice(0, 10);
  }
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("error" in v) return null;
    if ("result" in v) return cellValue(v.result, header);
    if (Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((r) => r.text).join("");
    if (typeof v.text === "string") return v.text;
    return null;
  }
  return value;
}

async function readResponses(data: ArrayBuffer): Promise<{ sheetName: string; rows: RawTicketRow[] }> {
  const workbook = new ExcelJS.Workbook();
  await (workbook.xlsx as unknown as { load(input: ArrayBuffer): Promise<unknown> }).load(data);
  const sheet = workbook.worksheets.find((w) => RESPONSE_SHEET.test(w.name)) ?? workbook.worksheets[0];
  if (!sheet) throw new Error("The response sheet has no tabs.");
  const headers: { col: number; key: string }[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const key = String(cellValue(cell.value, "") ?? "").replace(/\s+/g, " ").trim();
    if (key) headers.push({ col, key });
  });
  if (!headers.some((h) => h.key === "Timestamp")) throw new Error(`Tab "${sheet.name}" has no "Timestamp" column in row 1.`);

  const rows: RawTicketRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const out: RawTicketRow = { __row: rowNumber };
    for (const h of headers) {
      const v = cellValue(row.getCell(h.col).value, h.key);
      if (v === null || (typeof v === "string" && v.trim() === "")) continue;
      out[h.key] = v;
    }
    if (out.Timestamp) rows.push(out); // no Timestamp = not a response row
  });
  return { sheetName: sheet.name, rows };
}

// One ticket sync at a time in this server: a second call (button pressed
// while the 15-minute run is going) waits for and shares the running result.
let running: Promise<SheetSyncResult & { wouldCreate?: RawTicketRow[] }> | null = null;

type TicketSyncOptions = { trigger: "auto" | "manual"; dryRun?: boolean };

export function syncTicketsFromSheet(opts: TicketSyncOptions): Promise<SheetSyncResult & { wouldCreate?: RawTicketRow[] }> {
  running ??= runTicketSync(opts).finally(() => {
    running = null;
  });
  return running;
}

async function runTicketSync(opts: TicketSyncOptions): Promise<SheetSyncResult & { wouldCreate?: RawTicketRow[] }> {
  const base = { at: new Date().toISOString(), trigger: opts.trigger, inserted: 0, updated: 0, unchanged: 0, issues: 0 };
  let result: SheetSyncResult;
  try {
    const url = sheetExportUrl();
    if (!url) throw new Error("TICKETS_SHEET_ID is not set in the environment.");
    const res = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(60_000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("spreadsheetml")) {
      throw new Error(
        res.status === 404
          ? "The form response sheet was not found. Check TICKETS_SHEET_ID."
          : "Could not download the form response sheet. Share it as 'Anyone with the link can view'.",
      );
    }
    const { rows } = await readResponses(await res.arrayBuffer());

    // Work out which responses are already tickets: by response time + email
    // (how the form webhook identifies a response) or by the sheet's ticket number.
    const keyed = rows.map((row) => {
      const n = normalizeTicket(row);
      return { row, ref: "error" in n ? null : n.ticket.sourceRef, ticketNo: "error" in n ? null : n.ticket.ticketNo };
    });
    const refs = keyed.map((k) => k.ref).filter((r): r is string => !!r);
    const nos = keyed.map((k) => k.ticketNo).filter((n): n is string => !!n);
    const haveRef = new Set<string>();
    const haveNo = new Set<string>();
    for (let i = 0; i < Math.max(refs.length, nos.length); i += 500) {
      const r = refs.slice(i, i + 500);
      const n = nos.slice(i, i + 500);
      const conds = [r.length ? inArray(serviceTickets.sourceRef, r) : undefined, n.length ? inArray(serviceTickets.ticketNo, n) : undefined].filter(Boolean);
      if (!conds.length) continue;
      for (const t of await db.select({ ref: serviceTickets.sourceRef, no: serviceTickets.ticketNo }).from(serviceTickets).where(or(...conds))) {
        if (t.ref) haveRef.add(t.ref);
        haveNo.add(t.no);
      }
    }
    let fresh = keyed.filter((k) => !(k.ref && haveRef.has(k.ref)) && !(k.ticketNo && haveNo.has(k.ticketNo)));

    // A response that already failed (e.g. no chassis or vehicle number) is in
    // the sync log for an Admin to fix and retry; don't add it again each run.
    if (fresh.length) {
      const stamps = fresh.map((k) => String(k.row.Timestamp));
      const failed = await db
        .select({ ts: sql<string>`${serviceFormSync.payload}->>'Timestamp'` })
        .from(serviceFormSync)
        .where(and(eq(serviceFormSync.status, "failed"), inArray(sql`${serviceFormSync.payload}->>'Timestamp'`, stamps)));
      const seen = new Set(failed.map((f) => f.ts));
      fresh = fresh.filter((k) => !seen.has(String(k.row.Timestamp)));
    }

    const freshRows = new Set(fresh.map((k) => k.row));
    const existing = keyed.filter((k) => !freshRows.has(k.row) && (k.ref || k.ticketNo));

    // Dry run: report what would be created / updated, change nothing.
    if (opts.dryRun) {
      const updated = await applySheetProgress(existing, true);
      return { ...base, ok: true, updated, unchanged: rows.length - fresh.length - updated, wouldCreate: fresh.map((k) => k.row) };
    }

    let created = 0;
    let failedNow = 0;
    for (const k of fresh) {
      const { __row: _row, ...payload } = k.row; // same payload the webhook sends
      const outcome = await syncFormResponse(payload);
      if (outcome.ok && outcome.result.status === "created") created++;
      else if (!outcome.ok) failedNow++;
    }
    const updated = await applySheetProgress(existing, false);
    result = { ...base, ok: true, inserted: created, updated, unchanged: rows.length - fresh.length - updated, issues: failedNow };
  } catch (e) {
    result = { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await setSetting(db, SETTING_KEYS.ticketSheetLastSync, JSON.stringify(result)).catch(() => {});
  return result;
}

type Keyed = { row: RawTicketRow; ref: string | null; ticketNo: string | null };

// Applies status / closing date / technician from the sheet to tickets that
// already exist. Returns how many tickets changed (or would, on a dry run).
async function applySheetProgress(rows: Keyed[], dryRun: boolean): Promise<number> {
  const withInfo = rows
    .map((k) => ({ ...k, sheet: sheetProgress(k.row) }))
    .filter((k) => k.sheet.status || k.sheet.technician);
  if (!withInfo.length) return 0;

  const cols = {
    id: serviceTickets.id,
    ticketNo: serviceTickets.ticketNo,
    ref: serviceTickets.sourceRef,
    status: serviceTickets.status,
    resolvedAt: serviceTickets.resolvedAt,
    technicianName: serviceTickets.technicianName,
  };
  type Cur = { id: string; ticketNo: string; ref: string; status: (typeof serviceTickets.$inferSelect)["status"]; resolvedAt: Date | null; technicianName: string | null };
  const byNo = new Map<string, Cur>();
  const byRef = new Map<string, Cur>();
  for (let i = 0; i < withInfo.length; i += 500) {
    const part = withInfo.slice(i, i + 500);
    const nos = part.map((k) => k.ticketNo).filter((n): n is string => !!n);
    const refs = part.map((k) => k.ref).filter((r): r is string => !!r);
    const conds = [nos.length ? inArray(serviceTickets.ticketNo, nos) : undefined, refs.length ? inArray(serviceTickets.sourceRef, refs) : undefined].filter(Boolean);
    for (const t of await db.select(cols).from(serviceTickets).where(or(...conds))) {
      byNo.set(t.ticketNo, t);
      byRef.set(t.ref, t);
    }
  }
  // Tickets whose status a person changed in the app: the app wins for those.
  const ids = [...byNo.values()].map((t) => t.id);
  const manual = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const hist = await db
      .selectDistinct({ id: serviceTicketHistory.ticketId })
      .from(serviceTicketHistory)
      .where(and(inArray(serviceTicketHistory.ticketId, part), isNotNull(serviceTicketHistory.changedBy), isNotNull(serviceTicketHistory.fromStatus)));
    for (const h of hist) manual.add(h.id);
  }

  let changed = 0;
  const done = new Set<string>();
  for (const k of withInfo) {
    const cur = (k.ticketNo && byNo.get(k.ticketNo)) || (k.ref && byRef.get(k.ref)) || null;
    if (!cur || done.has(cur.id)) continue;
    done.add(cur.id);
    const plan = planSheetUpdate({ ...cur, manual: manual.has(cur.id) }, k.sheet);
    if (!plan) continue;
    changed++;
    if (dryRun) continue;
    await db.transaction(async (tx) => {
      // Re-read under a lock so an edit made in the app meanwhile is respected.
      const [now] = await tx.select(cols).from(serviceTickets).where(eq(serviceTickets.id, cur.id)).limit(1).for("update");
      const [hist] = await tx
        .select({ id: serviceTicketHistory.id })
        .from(serviceTicketHistory)
        .where(and(eq(serviceTicketHistory.ticketId, cur.id), isNotNull(serviceTicketHistory.changedBy), isNotNull(serviceTicketHistory.fromStatus)))
        .limit(1);
      const p = now ? planSheetUpdate({ ...now, manual: !!hist }, k.sheet) : null;
      if (!p) return;
      await tx.update(serviceTickets).set({ status: p.status, resolvedAt: p.resolvedAt, technicianName: p.technicianName }).where(eq(serviceTickets.id, cur.id));
      if (p.statusChanged) {
        const bits = [`Ticket Status "${k.sheet.statusText}"`];
        if (k.sheet.closedAt) bits.push(`closing date ${formatDate(k.sheet.closedAt)}`);
        if (k.sheet.technician) bits.push(`technician ${k.sheet.technician}`);
        await tx.insert(serviceTicketHistory).values({
          ticketId: cur.id,
          fromStatus: now.status,
          toStatus: p.status,
          note: `From the Google Sheet: ${bits.join(", ")}.`,
          changedBy: null,
        });
      }
      await audit(tx, null, "ticket.sheet_update", "service_ticket", cur.id, {
        ticketNo: now.ticketNo,
        from: now.status,
        to: p.status,
        resolvedAt: p.resolvedAt?.toISOString() ?? null,
        technicianName: p.technicianName,
      });
    });
  }
  return changed;
}

export async function lastTicketSheetSync(): Promise<SheetSyncResult | null> {
  const raw = await getSetting(db, SETTING_KEYS.ticketSheetLastSync);
  try {
    return raw ? (JSON.parse(raw) as SheetSyncResult) : null;
  } catch {
    return null;
  }
}
