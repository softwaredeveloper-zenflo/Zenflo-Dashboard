// The only code path that creates service tickets (Google Form webhook, the
// historical seed, and Admin retries all come through here).
//
// STRICT SEPARATION: this file must never update `vehicles`,
// `vehicle_assignments` or any status history. A ticket links to a vehicle; it
// does not change it. tests/ticket-separation.test.ts enforces this.
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { serviceFormSync, serviceTicketHistory, serviceTickets, vehicles } from "@/db/schema";
import { AppError } from "../action";
import { audit, getSetting } from "../audit";
import { CATEGORY_LABEL, SETTING_KEYS } from "../constants";
import { appUrl, enqueueEmail, flushOutbox } from "../email/outbox";
import { formatDateTime } from "../utils";
import { normalizeTicket, ticketNumber, type RawTicketRow } from "./normalize";

export type IngestResult = { status: "created" | "duplicate"; ticketId: string; ticketNo: string };

export async function ingestTicket(
  raw: RawTicketRow,
  opts: { notify: boolean; userId?: string | null },
): Promise<IngestResult> {
  const parsed = normalizeTicket(raw);
  if ("error" in parsed) throw new AppError(parsed.error);
  const t = parsed.ticket;

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: serviceTickets.id, ticketNo: serviceTickets.ticketNo })
      .from(serviceTickets)
      .where(eq(serviceTickets.sourceRef, t.sourceRef))
      .limit(1);
    if (existing) return { status: "duplicate" as const, ticketId: existing.id, ticketNo: existing.ticketNo };

    // Read-only lookup to link the ticket to a vehicle.
    let vehicle: { id: string; category: "2w" | "3w" | null } | undefined;
    if (t.chassisText) {
      [vehicle] = await tx
        .select({ id: vehicles.id, category: vehicles.category })
        .from(vehicles)
        .where(eq(vehicles.chassisNo, t.chassisText))
        .limit(1);
    }
    if (!vehicle && t.registrationText) {
      [vehicle] = await tx
        .select({ id: vehicles.id, category: vehicles.category })
        .from(vehicles)
        .where(eq(vehicles.registrationNo, t.registrationText))
        .limit(1);
    }

    let seq: number;
    if (t.ticketSeq !== null) {
      seq = t.ticketSeq;
    } else {
      const [row] = await tx
        .select({ next: sql<number>`coalesce(max(${serviceTickets.ticketSeq}), 0) + 1`.mapWith(Number) })
        .from(serviceTickets);
      seq = Number(row.next);
    }
    const ticketNo = t.ticketNo ?? ticketNumber(seq);

    const [created] = await tx
      .insert(serviceTickets)
      .values({
        ticketNo,
        ticketSeq: seq,
        sourceRef: t.sourceRef,
        submittedAt: t.submittedAt,
        submitterEmail: t.submitterEmail,
        tlName: t.tlName,
        cityText: t.cityText,
        hubText: t.hubText,
        raiseDate: t.raiseDate,
        vehicleRunningStatus: t.vehicleRunningStatus,
        issueTypes: t.issueTypes,
        issueDescription: t.issueDescription,
        chassisText: t.chassisText,
        registrationText: t.registrationText,
        driverName: t.driverName,
        driverContact: t.driverContact,
        vehicleId: vehicle?.id ?? null,
        status: t.status,
        technicianName: t.technicianName,
        resolvedAt: t.resolvedAt,
        sourceData: raw,
      })
      .returning({ id: serviceTickets.id });

    await tx.insert(serviceTicketHistory).values({
      ticketId: created.id,
      fromStatus: null,
      toStatus: t.status,
      note: "Created from Google Form response",
      changedBy: opts.userId ?? null,
    });
    await audit(tx, opts.userId ?? null, "ticket.create", "service_ticket", created.id, {
      ticketNo,
      sourceRef: t.sourceRef,
      linkedVehicle: vehicle?.id ?? null,
    });

    if (opts.notify) {
      const to = await getSetting(tx, SETTING_KEYS.serviceManagerEmail);
      if (to) {
        await enqueueEmail(tx, {
          eventKey: `ticket-created:${created.id}`,
          to,
          subject: `New service ticket ${ticketNo} - ${t.registrationText ?? t.chassisText ?? ""}`,
          payload: {
            title: `New service ticket ${ticketNo}`,
            intro: "A vehicle issue was reported through the Service Request Form.",
            rows: [
              ["Ticket ID", ticketNo],
              ["Vehicle registration number", t.registrationText ?? "-"],
              ["Chassis number", t.chassisText ?? "-"],
              ["Vehicle category", vehicle?.category ? CATEGORY_LABEL[vehicle.category] : "Vehicle not found in master"],
              ["City", t.cityText ?? "-"],
              ["Hub", t.hubText ?? "-"],
              ["Issue", t.issueTypes ?? "-"],
              ["Issue description", t.issueDescription ?? "-"],
              ["Submitted", formatDateTime(t.submittedAt)],
            ],
            linkUrl: appUrl(`/tickets/${created.id}`),
            linkLabel: "Open ticket",
          },
        });
      } else {
        await audit(tx, null, "ticket.notify_skipped", "service_ticket", created.id, {
          reason: "Service manager email is not configured in Settings",
        });
      }
    }
    return { status: "created" as const, ticketId: created.id, ticketNo };
  });
}

// Webhook / retry entry point: always leaves a sync-log row, whatever happens.
export async function syncFormResponse(
  payload: RawTicketRow,
  existingSyncId?: string,
): Promise<{ ok: true; result: IngestResult } | { ok: false; error: string }> {
  let outcome: { ok: true; result: IngestResult } | { ok: false; error: string };
  try {
    let result: IngestResult | null = null;
    // Two responses arriving together can race for the next ticket number; retry.
    for (let attempt = 0; attempt < 3 && !result; attempt++) {
      try {
        result = await ingestTicket(payload, { notify: true });
      } catch (e) {
        const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
        if (code !== "23505" || attempt === 2) throw e;
      }
    }
    outcome = { ok: true, result: result! };
  } catch (e) {
    outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  const log = outcome.ok
    ? { status: outcome.result.status, error: null, ticketId: outcome.result.ticketId }
    : { status: "failed", error: outcome.error, ticketId: null };
  try {
    if (existingSyncId) {
      await db
        .update(serviceFormSync)
        .set({ ...log, attempts: sql`${serviceFormSync.attempts} + 1`, updatedAt: new Date() })
        .where(eq(serviceFormSync.id, existingSyncId));
    } else {
      await db.insert(serviceFormSync).values({ ...log, payload });
    }
  } catch (e) {
    console.error("Could not write service_form_sync row", e);
  }
  if (outcome.ok && outcome.result.status === "created") await flushOutbox();
  return outcome;
}
