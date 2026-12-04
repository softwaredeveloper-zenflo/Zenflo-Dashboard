import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  movementApprovals,
  users,
  vehicleMovements,
  vehicles,
} from "@/db/schema";
import {
  CATEGORY_LABEL,
  MOVEMENT_STATUS_LABEL,
  MOVEMENT_TYPE_LABEL,
} from "@/lib/constants";
import {
  EXPORT_MAX_ROWS,
  exportUser,
  paramsOf,
  xlsxResponse,
  type Col,
} from "@/lib/export/xlsx";
import { movementFilters } from "@/lib/filters/movements";
import { movementRows } from "@/lib/movement-queries";
import { batchNo, movementNo } from "@/lib/utils";

export const dynamic = "force-dynamic";

// GET /movements/export?<same filters as the list, or batch=<id>> -> Excel file.
export async function GET(req: Request) {
  const user = await exportUser("movements");
  if (user instanceof Response) return user;
  const { f, where } = movementFilters(paramsOf(req));

  const [rows, decisions, people] = await Promise.all([
    movementRows(where, EXPORT_MAX_ROWS + 1),
    // Approval decisions for the same movements (same filters, same joins).
    db
      .select({
        movementId: movementApprovals.movementId,
        approverId: movementApprovals.approverId,
        decision: movementApprovals.decision,
        reason: movementApprovals.reason,
        decidedAt: movementApprovals.decidedAt,
      })
      .from(movementApprovals)
      .innerJoin(
        vehicleMovements,
        eq(vehicleMovements.id, movementApprovals.movementId),
      )
      .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
      .where(where),
    db.select({ id: users.id, name: users.fullName }).from(users),
  ]);
  const truncated = rows.length > EXPORT_MAX_ROWS;
  const decisionOf = new Map(decisions.map((d) => [d.movementId, d]));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const who = (id: string | null | undefined) =>
    id ? (nameOf.get(id) ?? "") : "";

  type R = (typeof rows)[number];
  const cols: Col<R>[] = [
    { header: "Request no.", value: (r) => movementNo(r.m.seq), width: 14 },
    {
      header: "Bulk request no.",
      value: (r) => (r.batchSeq ? batchNo(r.batchSeq) : ""),
    },
    {
      header: "Status",
      value: (r) => MOVEMENT_STATUS_LABEL[r.m.status],
      width: 18,
    },
    { header: "Chassis no.", value: (r) => r.chassisNo, width: 22 },
    { header: "Registration no.", value: (r) => r.registrationNo, width: 16 },
    {
      header: "Category",
      value: (r) => (r.category ? CATEGORY_LABEL[r.category] : ""),
    },
    {
      header: "Movement type",
      value: (r) => MOVEMENT_TYPE_LABEL[r.m.movementType],
      width: 24,
    },
    { header: "From city", value: (r) => r.fromCity },
    { header: "From hub", value: (r) => r.fromHub, width: 22 },
    { header: "To city", value: (r) => r.toCity },
    { header: "To hub", value: (r) => r.toHub, width: 22 },
    { header: "Proposed date", value: (r) => r.m.proposedDate, type: "date" },
    {
      header: "Estimated cost",
      value: (r) => r.m.estimatedCost,
      type: "money",
    },
    { header: "Purpose", value: (r) => r.m.purpose, width: 30 },
    { header: "Reason", value: (r) => r.m.reason, width: 30 },
    { header: "Remarks", value: (r) => r.m.remarks, width: 30 },
    {
      header: "Driver",
      value: (r) => (r.driverName ? `${r.driverName} (${r.driverCode})` : ""),
      width: 22,
    },
    { header: "Requested by", value: (r) => r.requesterName, width: 18 },
    { header: "Requester email", value: (r) => r.requesterEmail, width: 26 },
    {
      header: "Requested at",
      value: (r) => r.m.createdAt,
      type: "datetime",
      width: 18,
    },
    {
      header: "Decision",
      value: (r) => {
        const d = decisionOf.get(r.m.id);
        return d ? (d.decision === "approved" ? "Approved" : "Rejected") : "";
      },
    },
    {
      header: "Decided by",
      value: (r) => who(decisionOf.get(r.m.id)?.approverId),
      width: 18,
    },
    {
      header: "Decided at",
      value: (r) => decisionOf.get(r.m.id)?.decidedAt,
      type: "datetime",
      width: 18,
    },
    {
      header: "Decision reason",
      value: (r) => decisionOf.get(r.m.id)?.reason,
      width: 30,
    },
    {
      header: "Dispatched at",
      value: (r) => r.m.dispatchedAt,
      type: "datetime",
      width: 18,
    },
    { header: "Dispatched by", value: (r) => who(r.m.dispatchedBy), width: 18 },
    {
      header: "Arrived at",
      value: (r) => r.m.arrivedAt,
      type: "datetime",
      width: 18,
    },
    {
      header: "Arrival confirmed by",
      value: (r) => who(r.m.arrivedBy),
      width: 18,
    },
  ];

  const batchRow = f.batch ? rows.find((r) => r.batchSeq) : undefined;
  return xlsxResponse({
    filename: batchRow
      ? `zenflo-${batchNo(batchRow.batchSeq!)}`
      : "zenflo-vehicle-movements",
    title: batchRow
      ? `Bulk movement ${batchNo(batchRow.batchSeq!)}`
      : "Vehicle Movement",
    user,
    filters: batchRow ? { ...f, batch: batchNo(batchRow.batchSeq!) } : f,
    truncated,
    sheets: [{ name: "Movements", cols, rows: rows.slice(0, EXPORT_MAX_ROWS) }],
  });
}
