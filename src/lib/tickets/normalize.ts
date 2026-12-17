// Maps one response row of the real "Service Request Form-Zenflo" sheet to a
// ticket. Pure. Column names are the sheet's own headers (trimmed).
import type { TicketStatus } from "../constants";

export type RawTicketRow = Record<string, unknown>;

export type NormalizedTicket = {
  sourceRef: string;
  submittedAt: Date;
  submitterEmail: string | null;
  tlName: string | null;
  cityText: string | null;
  hubText: string | null;
  raiseDate: string | null;
  vehicleRunningStatus: string | null;
  issueTypes: string | null;
  issueDescription: string | null;
  chassisText: string | null;
  registrationText: string | null;
  driverName: string | null;
  driverContact: string | null;
  // Present only on rows that were already numbered in the sheet.
  ticketNo: string | null;
  ticketSeq: number | null;
  status: TicketStatus;
  technicianName: string | null;
  resolvedAt: Date | null;
};

const EMPTY = new Set(["", "-", "#REF!", "#VALUE!", "#N/A"]);

// Hub names misspelt in the form, mapped to the correct spelling (lower-case key).
const HUB_SPELLING: Record<string, string> = { gaziabaad: "Ghaziabad", gaziabad: "Ghaziabad", ghaziabaad: "Ghaziabad" };
const hubName = (v: string | null) => (v ? (HUB_SPELLING[v.trim().toLowerCase()] ?? v) : v);

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return EMPTY.has(s) ? null : s;
}

// Headers in the sheet carry stray spaces and line breaks; match loosely.
function get(row: RawTicketRow, name: string): unknown {
  const want = name.toLowerCase().replace(/\s+/g, " ").trim();
  for (const key of Object.keys(row)) {
    if (key.toLowerCase().replace(/\s+/g, " ").trim() === want) return row[key];
  }
  return undefined;
}

// The sheet stores local (India) wall-clock time without a zone.
export function parseSheetTimestamp(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = text(value);
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?))?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2] ?? "00:00:00"}${m[3] ?? "+05:30"}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function localStamp(d: Date): string {
  // yyyy-MM-ddTHH:mm:ss.SSS in India time; identical to what the Apps Script sends.
  return new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 23);
}

function mapStatus(value: string | null): TicketStatus {
  const v = (value ?? "").toLowerCase();
  if (v === "closed" || v === "resolved" || v === "done") return "resolved";
  if (v === "in progress" || v === "in-progress" || v === "wip") return "in_progress";
  return "open"; // "Pending" and blank
}

export function normalizeTicket(row: RawTicketRow): { ticket: NormalizedTicket } | { error: string } {
  const submittedAt = parseSheetTimestamp(get(row, "Timestamp"));
  if (!submittedAt) return { error: "Timestamp is missing or unreadable." };

  const email = (text(get(row, "Email Address")) ?? text(get(row, "Email")) ?? "").toLowerCase();
  const chassis = text(get(row, "Vehicle Chessis no."));
  const reg = text(get(row, "Vehicle no."));
  if (!chassis && !reg) return { error: "Both the chassis number and the vehicle number are missing." };

  const ticketNo = text(get(row, "Ticket No."));
  const seqMatch = ticketNo?.match(/(\d+)\s*$/);
  const status = mapStatus(text(get(row, "Ticket Status")));
  const closing = parseSheetTimestamp(get(row, "Ticket closing date"));
  const contact = get(row, "Driver Contact no. as per pulse app");
  const raise = parseSheetTimestamp(get(row, "Ticket Raise Date"));

  return {
    ticket: {
      sourceRef: `${localStamp(submittedAt)}|${email}`,
      submittedAt,
      submitterEmail: email || null,
      tlName: text(get(row, "TL Name")),
      cityText: text(get(row, "City")),
      hubText: hubName(text(get(row, "Hub Name"))),
      raiseDate: raise ? localStamp(raise).slice(0, 10) : null,
      vehicleRunningStatus: text(get(row, "Vehicles Status")),
      issueTypes: text(get(row, "Vehicle Unfit Issue")),
      issueDescription: text(get(row, "Issue Description")),
      chassisText: chassis ? chassis.toUpperCase().replace(/\s+/g, "") : null,
      registrationText: reg ? reg.toUpperCase().replace(/\s+/g, "") : null,
      driverName: text(get(row, "Driver Partner Name")),
      driverContact: typeof contact === "number" ? String(Math.trunc(contact)) : text(contact),
      ticketNo: ticketNo && seqMatch ? ticketNo : null,
      ticketSeq: seqMatch ? Number.parseInt(seqMatch[1], 10) : null,
      status,
      technicianName: text(get(row, "Technician Name")),
      resolvedAt: status === "resolved" ? closing : null,
    },
  };
}

// The columns the service team keeps filling in after a response arrives.
// status is null when "Ticket Status" is blank (no information, change nothing).
export type SheetProgress = { status: TicketStatus | null; statusText: string | null; closedAt: Date | null; technician: string | null };

export function sheetProgress(row: RawTicketRow): SheetProgress {
  const statusText = text(get(row, "Ticket Status"));
  return {
    status: statusText ? mapStatus(statusText) : null,
    statusText,
    closedAt: parseSheetTimestamp(get(row, "Ticket closing date")),
    technician: text(get(row, "Technician Name")),
  };
}

export function ticketNumber(seq: number): string {
  return `Zf-${String(seq).padStart(4, "0")}`;
}
