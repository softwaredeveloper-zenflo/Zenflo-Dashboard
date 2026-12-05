import { describe, expect, it } from "vitest";
import { sheetProgress } from "@/lib/tickets/normalize";
import { planSheetUpdate, type TicketNow } from "@/lib/tickets/sheet-updates";

const NOW = new Date("2026-12-05T10:30:00+05:30");
const open: TicketNow = { status: "open", resolvedAt: null, technicianName: null, manual: false };
const sheet = (status?: string, closing?: string, tech?: string) =>
  sheetProgress({ "Ticket Status": status, "Ticket closing date": closing, "Technician Name ": tech });

describe("ticket follows its Google Sheet row", () => {
  it("an older ticket closed in the sheet is resolved on its closing date", () => {
    const p = planSheetUpdate(open, sheet("Closed", "2026-12-03", "Ajit Singh"), NOW);
    expect(p).toEqual({ status: "resolved", resolvedAt: new Date("2026-12-03T00:00:00+05:30"), technicianName: "Ajit Singh", statusChanged: true });
  });

  it("closed today -> the moment the sync saw it (real time of day)", () => {
    expect(planSheetUpdate(open, sheet("Closed", "2026-12-05"), NOW)?.resolvedAt).toEqual(NOW);
  });

  it("closed without a date -> now; a future date -> now", () => {
    expect(planSheetUpdate(open, sheet("Closed"), NOW)?.resolvedAt).toEqual(NOW);
    expect(planSheetUpdate(open, sheet("Closed", "2027-01-10"), NOW)?.resolvedAt).toEqual(NOW);
  });

  it("re-running changes nothing", () => {
    const first = planSheetUpdate(open, sheet("Closed", "2026-12-05", "Gurunath"), NOW)!;
    const later = new Date(NOW.getTime() + 15 * 60000);
    expect(planSheetUpdate({ ...first, manual: false }, sheet("Closed", "2026-12-05", "Gurunath"), later)).toBeNull();
  });

  it("a corrected closing date moves the resolved day", () => {
    const resolved: TicketNow = { status: "resolved", resolvedAt: new Date("2026-12-01T00:00:00+05:30"), technicianName: "X", manual: false };
    expect(planSheetUpdate(resolved, sheet("Closed", "2026-12-02", "X"), NOW)).toMatchObject({ resolvedAt: new Date("2026-12-02T00:00:00+05:30"), statusChanged: false });
  });

  it("Pending again in the sheet reopens it", () => {
    const resolved: TicketNow = { status: "resolved", resolvedAt: new Date("2026-12-01T00:00:00+05:30"), technicianName: null, manual: false };
    expect(planSheetUpdate(resolved, sheet("Pending"), NOW)).toEqual({ status: "open", resolvedAt: null, technicianName: null, statusChanged: true });
  });

  it("a blank status changes nothing", () => {
    expect(planSheetUpdate(open, sheet(undefined, "2026-12-03"), NOW)).toBeNull();
  });

  it("an app status change wins; only a missing technician is filled", () => {
    const app: TicketNow = { status: "in_progress", resolvedAt: null, technicianName: null, manual: true };
    expect(planSheetUpdate(app, sheet("Closed", "2026-12-03", "Vikram Singh"), NOW)).toEqual({ status: "in_progress", resolvedAt: null, technicianName: "Vikram Singh", statusChanged: false });
    expect(planSheetUpdate({ ...app, technicianName: "Ravi" }, sheet("Closed", "2026-12-03", "Vikram Singh"), NOW)).toBeNull();
  });
});
