import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { serviceTickets, vehicles } from "@/db/schema";
import { CATEGORY_LABEL, TICKET_STATUS_LABEL } from "@/lib/constants";
import {
  EXPORT_MAX_ROWS,
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { ticketFilters } from "@/lib/filters/tickets";

export const dynamic = "force-dynamic";

// GET /tickets/export?<same filters as the list> -> Excel file.
export async function GET(req: Request) {
  const user = await exportUser("tickets");
  if (user instanceof Response) return user;
  const { f, where } = ticketFilters(paramsOf(req));

  const rows = await db
    .select({
      t: serviceTickets,
      category: vehicles.category,
      chassisNo: vehicles.chassisNo,
      registrationNo: vehicles.registrationNo,
    })
    .from(serviceTickets)
    .leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
    .where(where)
    .orderBy(desc(serviceTickets.submittedAt))
    .limit(EXPORT_MAX_ROWS + 1);
  const truncated = rows.length > EXPORT_MAX_ROWS;

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { header: "Ticket no.", value: (r) => r.t.ticketNo, width: 14 },
    { header: "Status", value: (r) => TICKET_STATUS_LABEL[r.t.status] },
    {
      header: "Submitted at",
      value: (r) => r.t.submittedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Raise date", value: (r) => r.t.raiseDate, type: "date" },
    { header: "City", value: (r) => r.t.cityText },
    { header: "Hub", value: (r) => r.t.hubText, width: 22 },
    { header: "TL name", value: (r) => r.t.tlName, width: 18 },
    {
      header: "Submitted by (email)",
      value: (r) => r.t.submitterEmail,
      width: 26,
    },
    {
      header: "Chassis no. (as entered)",
      value: (r) => r.t.chassisText,
      width: 22,
    },
    {
      header: "Registration no. (as entered)",
      value: (r) => r.t.registrationText,
      width: 18,
    },
    { header: "Vehicle in master", value: (r) => (r.chassisNo ? "Yes" : "No") },
    { header: "Master chassis no.", value: (r) => r.chassisNo, width: 22 },
    {
      header: "Master registration no.",
      value: (r) => r.registrationNo,
      width: 18,
    },
    {
      header: "Vehicle category",
      value: (r) => (r.category ? CATEGORY_LABEL[r.category] : ""),
    },
    {
      header: "Vehicle running status",
      value: (r) => r.t.vehicleRunningStatus,
      width: 20,
    },
    { header: "Issue types", value: (r) => r.t.issueTypes, width: 30 },
    {
      header: "Issue description",
      value: (r) => r.t.issueDescription,
      width: 40,
    },
    { header: "Driver name", value: (r) => r.t.driverName, width: 18 },
    { header: "Driver contact", value: (r) => r.t.driverContact },
    { header: "Technician", value: (r) => r.t.technicianName, width: 18 },
    {
      header: "Resolution notes",
      value: (r) => r.t.resolutionNotes,
      width: 40,
    },
    {
      header: "Resolved at",
      value: (r) => r.t.resolvedAt,
      type: "datetime",
      width: 18,
    },
  ];

  return xlsxResponse({
    filename: "zenflo-service-tickets",
    title: "Service Tickets",
    user,
    filters: f,
    truncated,
    sheets: [
      { name: "Service tickets", cols, rows: rows.slice(0, EXPORT_MAX_ROWS) },
    ],
  });
}
