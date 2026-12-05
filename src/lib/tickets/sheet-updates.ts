// Decides how a ticket that already exists should follow its row in the
// Service Request Form sheet, where the service team marks tickets "Closed",
// fills the closing date and the technician. Pure: no database access.
//
// Rules (same idea as vehicles: an edit made in the app wins):
// - A blank "Ticket Status" in the sheet changes nothing.
// - If someone changed the ticket's status in the app, the sheet no longer
//   changes its status or technician (only fills a missing technician).
// - Resolved date = the sheet's closing date. If the sheet gives no date, or
//   the date is today, the moment the sync saw it closed is used instead
//   (a real time of day). A future closing date is treated as now.
// STRICT SEPARATION: ticket rows only, never vehicle state.
import type { TicketStatus } from "../constants";
import type { SheetProgress } from "./normalize";

export type TicketNow = {
  status: TicketStatus;
  resolvedAt: Date | null;
  technicianName: string | null;
  // True when the status was ever changed by a person in the app.
  manual: boolean;
};

export type TicketChange = {
  status: TicketStatus;
  resolvedAt: Date | null;
  technicianName: string | null;
  statusChanged: boolean;
};

const IST = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
const istDay = (d: Date) => IST.format(d);

export function planSheetUpdate(cur: TicketNow, sheet: SheetProgress, now = new Date()): TicketChange | null {
  let status = cur.status;
  let resolvedAt = cur.resolvedAt;
  let technicianName = cur.technicianName;

  if (sheet.technician && (!cur.manual || !cur.technicianName)) technicianName = sheet.technician;

  if (!cur.manual && sheet.status) {
    status = sheet.status;
    if (status === "resolved") {
      const closed = sheet.closedAt && sheet.closedAt.getTime() <= now.getTime() ? sheet.closedAt : null;
      const closedDay = sheet.closedAt ? istDay(closed ?? now) : null;
      if (closedDay) {
        // Only move the date when the day differs, so re-runs change nothing.
        if (!cur.resolvedAt || istDay(cur.resolvedAt) !== closedDay) {
          resolvedAt = closedDay === istDay(now) ? now : closed;
        }
      } else if (!cur.resolvedAt) {
        resolvedAt = now;
      }
    } else {
      resolvedAt = null; // reopened
    }
  }

  const statusChanged = status !== cur.status;
  const changed = statusChanged || technicianName !== cur.technicianName || (resolvedAt?.getTime() ?? null) !== (cur.resolvedAt?.getTime() ?? null);
  return changed ? { status, resolvedAt, technicianName, statusChanged } : null;
}
