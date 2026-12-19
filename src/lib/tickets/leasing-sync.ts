// Brings leasing service tickets in from the leasing service form's response
// Google Sheet (LEASING_TICKETS_SHEET_ID, tab "Form Responses 1"). Runs with
// the daily cron and from the "Sync now" button on the leasing ticket list.
//
// The leasing form differs from the rental "Service Request Form-Zenflo":
// - every row already has a "Ticket No." (INC...), which identifies it;
// - "Status" is Open / Closed / Pause and "Closed Date" the closing day;
// - dates are partly real dates and partly typed text (29-08-2026, 16/10/26).
//
// New rows are added as tickets with service = "leasing" (no email, unlike a
// new rental ticket: the leasing team works from its own sheet). Existing
// tickets follow later edits to Status / Closed Date / technician / remarks,
// unless someone changed the ticket's status in the app (the app wins).
//
// Leasing tickets get negative ticket_seq numbers so they never move the
// rental numbering (Zf-0001, ...), which counts up from the highest number.
// STRICT SEPARATION: ticket rows only, never vehicle state.
import ExcelJS from "exceljs";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { serviceTicketHistory, serviceTickets, vehicles } from "@/db/schema";
import { audit, getSetting, setSetting } from "../audit";
import { SETTING_KEYS, type TicketStatus } from "../constants";
import type { SheetSyncResult } from "../import/sheet-sync";

const RESPONSE_SHEET = /form responses/i;

export function leasingSheetId(): string | null {
  return process.env.LEASING_TICKETS_SHEET_ID?.trim() || null;
}

type Leasing = {
  row: number;
  ticketNo: string;
  submittedAt: Date;
  email: string | null;
  city: string | null;
  hub: string | null;
  poc: string | null;
  pocContact: string | null;
  chassis: string | null;
  registration: string | null;
  serviceType: string | null;
  work: string | null;
  issue: string | null;
  status: TicketStatus;
  statusText: string | null;
  closedAt: Date | null;
  technician: string | null;
  remarks: string | null;
  raw: Record<string, unknown>;
};

const EMPTY = new Set(["", "-", "na", "n/a", "#ref!", "#value!", "#n/a"]);

function plain(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("error" in v) return null;
    if ("result" in v) return plain(v.result);
    if (Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((r) => r.text).join("");
    if (typeof v.text === "string") return v.text;
    return null;
  }
  return value;
}

function text(value: unknown): string | null {
  const v = plain(value);
  if (v === null || v instanceof Date) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return EMPTY.has(s.toLowerCase()) ? null : s;
}

// Excel keeps local (India) wall-clock time, which exceljs exposes as UTC.
const fromWallClock = (d: Date) => new Date(`${new Date(Math.round(d.getTime())).toISOString().slice(0, 23)}+05:30`);

// Real date cells, or typed text: d-m-y / d/m/y (2- or 4-digit year, India
// order), m/d/y when the day can only be second (11/30/2026), or y-m-d.
// An optional time follows. Returns null when it can't be read.
export function leasingDate(value: unknown): Date | null {
  const v = plain(value);
  if (v instanceof Date) return fromWallClock(v);
  if (typeof v === "number" && v > 20000 && v < 80000) return fromWallClock(new Date(Math.round((v - 25569) * 86400000)));
  const s = text(v);
  if (!s) return null;
  let y: number, mo: number, d: number;
  let time = "00:00:00";
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?/);
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[ T,]+(\d{1,2}:\d{2}(?::\d{2})?))?/);
  if (iso) {
    [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (iso[4]) time = iso[4];
  } else if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    y = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    [d, mo] = a > 12 || b <= 12 ? [a, b] : [b, a];
    if (dmy[4]) time = dmy[4];
  } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  const [hh, mm, ss = "0"] = time.split(":");
  const p = (n: number | string) => String(n).padStart(2, "0");
  const out = new Date(`${y}-${p(mo)}-${p(d)}T${p(hh)}:${p(mm)}:${p(ss)}+05:30`);
  if (Number.isNaN(out.getTime())) return null;
  // Rejects 31-02 and the like, which Date would roll over into March.
  return new Date(out.getTime() + 5.5 * 3600000).getUTCDate() === d ? out : null;
}

// City names typed differently in the form, mapped to one spelling.
const CITY_SPELLING: Record<string, string> = { banglore: "Bangalore", bengaluru: "Bangalore", gujrat: "Gujarat", pune: "Pune", up: "UP" };
const cityName = (v: string | null) => (v ? (CITY_SPELLING[v.toLowerCase()] ?? v) : null);

function mapStatus(v: string | null): TicketStatus {
  const s = (v ?? "").toLowerCase();
  return s === "closed" || s === "resolved" || s === "done" ? "resolved" : "open"; // Open, Pause, blank
}

export async function readLeasing(data: ArrayBuffer): Promise<{ rows: Leasing[]; unreadable: number }> {
  const wb = new ExcelJS.Workbook();
  await (wb.xlsx as unknown as { load(input: ArrayBuffer): Promise<unknown> }).load(data);
  const ws = wb.worksheets.find((w) => RESPONSE_SHEET.test(w.name)) ?? wb.worksheets[0];
  if (!ws) throw new Error("The leasing response sheet has no tabs.");

  // Headers by name. "Date" appears twice: the form date, then (column S) the
  // technician. The column after "Select Service Type" is the type of work,
  // whose header is blank in this sheet.
  const headers: { col: number; key: string }[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => headers.push({ col, key: (text(cell.value) ?? "").toLowerCase() }));
  const cols = (name: string) => headers.filter((h) => h.key === name).map((h) => h.col);
  const col = (...names: string[]) => names.map((n) => cols(n)[0]).find(Boolean);
  const dateCol = cols("date")[0];
  const ticketCol = col("ticket no.", "ticket no");
  if (!dateCol || !ticketCol) throw new Error(`Tab "${ws.name}" needs "Date" and "Ticket No." columns in row 1.`);
  const svcCol = col("select service type");
  const workCol = col("select type of work") ?? (svcCol && !headers.find((h) => h.col === svcCol + 1)?.key ? svcCol + 1 : undefined);
  const techCol = col("technician", "technician name", "date 2") ?? cols("date")[1];
  const c = {
    city: col("city"),
    poc: col("poc name"),
    pocContact: col("poc contact number"),
    chassis: col("chassis number"),
    reg: col("vehicle registration number"),
    issue: col("delhivery issues"),
    info: col("additional information (repair)"),
    hub: col("hub name"),
    email: col("email address", "email", "column 15"),
    status: col("status"),
    closed: col("closed date"),
    remarks: col("remarks"),
  };

  const rows: Leasing[] = [];
  let unreadable = 0;
  ws.eachRow({ includeEmpty: false }, (r, rowNumber) => {
    if (rowNumber === 1) return;
    const get = (n?: number) => (n ? r.getCell(n).value : null);
    const ticketNo = text(get(ticketCol));
    const rawDate = plain(get(dateCol));
    if (!ticketNo && rawDate === null) return; // blank row
    const submittedAt = leasingDate(rawDate);
    if (!ticketNo || !submittedAt) {
      unreadable++;
      return;
    }
    const raw: Record<string, unknown> = { __row: rowNumber };
    for (const h of headers) {
      const v = plain(get(h.col));
      if (v === null || v === "") continue;
      let key = h.key || `column ${h.col}`;
      if (key in raw) key = `${key} (column ${h.col})`; // the second "Date"
      raw[key] = v instanceof Date ? v.toISOString() : v;
    }
    const contact = plain(get(c.pocContact));
    const statusText = text(get(c.status));
    const status = mapStatus(statusText);
    const tech = plain(get(techCol));
    const issue = text(get(c.issue));
    const info = text(get(c.info));
    const upper = (v: string | null) => (v ? v.toUpperCase().replace(/\s+/g, "") : null);
    rows.push({
      row: rowNumber,
      ticketNo,
      submittedAt,
      email: text(get(c.email))?.toLowerCase() ?? null,
      city: cityName(text(get(c.city))),
      hub: text(get(c.hub)),
      poc: text(get(c.poc)),
      pocContact: typeof contact === "number" ? String(Math.trunc(contact)) : text(contact),
      chassis: upper(text(get(c.chassis))),
      registration: upper(text(get(c.reg))),
      serviceType: text(get(svcCol)),
      work: text(get(workCol)),
      issue: issue && info && info !== issue ? `${issue}\n${info}` : (issue ?? info),
      status,
      statusText,
      closedAt: status === "resolved" ? leasingDate(get(c.closed)) : null,
      // The technician column also holds stray dates; keep names only.
      technician: tech instanceof Date ? null : text(tech),
      remarks: text(get(c.remarks)),
      raw,
    });
  });
  return { rows, unreadable };
}

// The closing date, if it is plausible (not before the ticket was raised and
// not in the future). Google Sheets often stored a typed 08/03/2026 as
// 3 August instead of 8 March, so the date with day and month swapped is
// tried next. Otherwise the ticket stays resolved without a date.
const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
export function closedOn(r: Leasing, now: Date): Date | null {
  if (!r.closedAt) return null;
  const ok = (d: Date) => istDay(d) >= istDay(r.submittedAt) && d.getTime() <= now.getTime();
  if (ok(r.closedAt)) return r.closedAt;
  const [y, m, d] = istDay(r.closedAt).split("-");
  if (Number(d) > 12) return null;
  const swapped = new Date(`${y}-${d}-${m}T${new Date(r.closedAt.getTime() + 5.5 * 3600000).toISOString().slice(11, 23)}+05:30`);
  return !Number.isNaN(swapped.getTime()) && ok(swapped) ? swapped : null;
}

let running: Promise<SheetSyncResult> | null = null;

export function syncLeasingTicketsFromSheet(opts: { trigger: "auto" | "manual" }): Promise<SheetSyncResult> {
  running ??= runLeasingSync(opts).finally(() => {
    running = null;
  });
  return running;
}

async function runLeasingSync(opts: { trigger: "auto" | "manual" }): Promise<SheetSyncResult> {
  const base = { at: new Date().toISOString(), trigger: opts.trigger, inserted: 0, updated: 0, unchanged: 0, issues: 0 };
  let result: SheetSyncResult;
  try {
    const id = leasingSheetId();
    if (!id) throw new Error("LEASING_TICKETS_SHEET_ID is not set in the environment.");
    const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx`, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("spreadsheetml")) {
      throw new Error(
        res.status === 404
          ? "The leasing response sheet was not found. Check LEASING_TICKETS_SHEET_ID."
          : "Could not download the leasing response sheet. Share it as 'Anyone with the link can view'.",
      );
    }
    const { rows: all, unreadable } = await readLeasing(await res.arrayBuffer());

    // A ticket number entered twice in the sheet: the first row counts.
    const seen = new Set<string>();
    const rows = all.filter((r) => (seen.has(r.ticketNo) ? false : (seen.add(r.ticketNo), true)));
    const now = new Date();

    // What already exists, by ticket number.
    type Cur = { id: string; ticketNo: string; service: string; status: TicketStatus; resolvedAt: Date | null; technicianName: string | null; resolutionNotes: string | null };
    const existing = new Map<string, Cur>();
    for (let i = 0; i < rows.length; i += 1000) {
      const nos = rows.slice(i, i + 1000).map((r) => r.ticketNo);
      const found = await db
        .select({
          id: serviceTickets.id,
          ticketNo: serviceTickets.ticketNo,
          service: serviceTickets.service,
          status: serviceTickets.status,
          resolvedAt: serviceTickets.resolvedAt,
          technicianName: serviceTickets.technicianName,
          resolutionNotes: serviceTickets.resolutionNotes,
        })
        .from(serviceTickets)
        .where(inArray(serviceTickets.ticketNo, nos));
      for (const t of found) existing.set(t.ticketNo, t);
    }
    const fresh = rows.filter((r) => !existing.has(r.ticketNo));

    // Read-only vehicle lookup to link tickets; the form's chassis column
    // sometimes holds the registration number, so match either way.
    const idents = [...new Set(fresh.flatMap((r) => [r.chassis, r.registration]).filter((v): v is string => !!v))];
    const byIdent = new Map<string, string>();
    for (let i = 0; i < idents.length; i += 1000) {
      const part = idents.slice(i, i + 1000);
      for (const v of await db
        .select({ id: vehicles.id, chassis: vehicles.chassisNo, reg: vehicles.registrationNo })
        .from(vehicles)
        .where(or(inArray(vehicles.chassisNo, part), inArray(vehicles.registrationNo, part)))) {
        if (v.chassis) byIdent.set(v.chassis, v.id);
        if (v.reg && !byIdent.has(v.reg)) byIdent.set(v.reg, v.id);
      }
    }

    let inserted = 0;
    for (let i = 0; i < fresh.length; i += 500) {
      const part = fresh.slice(i, i + 500);
      await db.transaction(async (tx) => {
        // One numbering run at a time; leasing numbers count down from -1.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext('leasing_ticket_seq'))`);
        const [{ low }] = await tx.select({ low: sql<number>`least(coalesce(min(${serviceTickets.ticketSeq}), 0), 0)`.mapWith(Number) }).from(serviceTickets);
        const made = await tx
          .insert(serviceTickets)
          .values(
            part.map((r, k) => ({
              service: "leasing",
              ticketNo: r.ticketNo,
              ticketSeq: low - 1 - k,
              sourceRef: `leasing|${r.ticketNo}`,
              submittedAt: r.submittedAt,
              submitterEmail: r.email,
              tlName: r.poc,
              cityText: r.city,
              hubText: r.hub,
              raiseDate: null,
              vehicleRunningStatus: r.serviceType,
              issueTypes: r.work ?? r.serviceType,
              issueDescription: r.issue,
              chassisText: r.chassis,
              registrationText: r.registration,
              driverName: null,
              driverContact: r.pocContact,
              vehicleId: (r.chassis && byIdent.get(r.chassis)) || (r.registration && byIdent.get(r.registration)) || null,
              status: r.status,
              technicianName: r.technician,
              resolutionNotes: r.remarks,
              resolvedAt: r.status === "resolved" ? closedOn(r, now) : null,
              sourceData: r.raw,
            })),
          )
          .onConflictDoNothing()
          .returning({ id: serviceTickets.id, status: serviceTickets.status });
        if (made.length) {
          await tx.insert(serviceTicketHistory).values(made.map((m) => ({ ticketId: m.id, fromStatus: null, toStatus: m.status, note: "Created from the leasing service form sheet", changedBy: null })));
        }
        inserted += made.length;
      });
    }

    // Existing leasing tickets follow the sheet, unless changed in the app.
    const mine = rows.map((r) => ({ r, cur: existing.get(r.ticketNo) })).filter((x): x is { r: Leasing; cur: Cur } => !!x.cur && x.cur.service === "leasing");
    const manual = new Set<string>();
    const ids = mine.map((x) => x.cur.id);
    for (let i = 0; i < ids.length; i += 1000) {
      for (const h of await db
        .selectDistinct({ id: serviceTicketHistory.ticketId })
        .from(serviceTicketHistory)
        .where(and(inArray(serviceTicketHistory.ticketId, ids.slice(i, i + 1000)), isNotNull(serviceTicketHistory.changedBy), isNotNull(serviceTicketHistory.fromStatus)))) {
        manual.add(h.id);
      }
    }
    let updated = 0;
    for (const { r, cur } of mine) {
      const isManual = manual.has(cur.id);
      const status = isManual ? cur.status : r.status;
      let resolvedAt = cur.resolvedAt;
      if (!isManual) {
        if (status !== "resolved") resolvedAt = null;
        else resolvedAt = closedOn(r, now) ?? (cur.status === "resolved" ? cur.resolvedAt : now); // closed just now, no date given
      }
      const technicianName = r.technician && (!isManual || !cur.technicianName) ? r.technician : cur.technicianName;
      const resolutionNotes = r.remarks ?? cur.resolutionNotes;
      const same =
        status === cur.status &&
        (resolvedAt?.getTime() ?? null) === (cur.resolvedAt?.getTime() ?? null) &&
        technicianName === cur.technicianName &&
        resolutionNotes === cur.resolutionNotes;
      if (same) continue;
      updated++;
      await db.transaction(async (tx) => {
        await tx.update(serviceTickets).set({ status, resolvedAt, technicianName, resolutionNotes }).where(eq(serviceTickets.id, cur.id));
        if (status !== cur.status) {
          await tx.insert(serviceTicketHistory).values({ ticketId: cur.id, fromStatus: cur.status, toStatus: status, note: `From the leasing sheet: Status "${r.statusText ?? ""}".`, changedBy: null });
        }
      });
    }

    const clash = rows.filter((r) => existing.get(r.ticketNo)?.service === "rental").length;
    await audit(db, null, "ticket.leasing_sync", "service_ticket", null, { inserted, updated, unreadable, duplicates: all.length - rows.length, clash });
    result = { ...base, ok: true, inserted, updated, unchanged: rows.length - inserted - updated, issues: unreadable + clash };
  } catch (e) {
    result = { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await setSetting(db, SETTING_KEYS.leasingTicketSheetLastSync, JSON.stringify(result)).catch(() => {});
  return result;
}

export async function lastLeasingSheetSync(): Promise<SheetSyncResult | null> {
  const raw = await getSetting(db, SETTING_KEYS.leasingTicketSheetLastSync);
  try {
    return raw ? (JSON.parse(raw) as SheetSyncResult) : null;
  } catch {
    return null;
  }
}
