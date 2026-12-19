"use server";

// STRICT SEPARATION: ticket actions change ticket rows only. Nothing here may
// write to vehicles, assignments or status history (see tests/ticket-separation.test.ts).
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { serviceFormSync, serviceTicketHistory, serviceTickets } from "@/db/schema";
import { AppError, formObject, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorize, authorizeAdmin } from "@/lib/auth";
import { syncFormResponse } from "@/lib/tickets/ingest";
import { syncTicketsFromSheet } from "@/lib/tickets/sheet-sync";
import { syncLeasingTicketsFromSheet } from "@/lib/tickets/leasing-sync";
import type { RawTicketRow } from "@/lib/tickets/normalize";
import { emptyToNull } from "@/lib/utils";
import { ticketUpdateSchema } from "@/lib/validation";

export async function updateTicket(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorize("tickets", "edit");
    const v = ticketUpdateSchema.parse(formObject(fd));
    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(serviceTickets).where(eq(serviceTickets.id, v.ticketId)).limit(1).for("update");
      if (!before) throw new AppError("Ticket not found.");

      const technicianName = emptyToNull(v.technicianName);
      const resolutionNotes = emptyToNull(v.resolutionNotes);
      const statusChanged = before.status !== v.status;
      const changed = statusChanged || before.technicianName !== technicianName || before.resolutionNotes !== resolutionNotes;
      if (!changed && !v.note) throw new AppError("Nothing was changed.");

      await tx
        .update(serviceTickets)
        .set({
          status: v.status,
          technicianName,
          resolutionNotes,
          // Completion time is stamped when the ticket becomes Resolved and cleared if it is reopened.
          resolvedAt: v.status === "resolved" ? (before.status === "resolved" ? before.resolvedAt : new Date()) : null,
        })
        .where(eq(serviceTickets.id, v.ticketId));
      if (statusChanged || v.note) {
        await tx.insert(serviceTicketHistory).values({
          ticketId: v.ticketId,
          fromStatus: before.status,
          toStatus: v.status,
          note: emptyToNull(v.note) ?? (v.status === "resolved" ? resolutionNotes : null),
          changedBy: user.id,
        });
      }
      await audit(tx, user.id, statusChanged ? "ticket.status_change" : "ticket.update", "service_ticket", v.ticketId, {
        ticketNo: before.ticketNo,
        from: before.status,
        to: v.status,
        technicianName,
      });
    });
    revalidatePath(`/tickets/${v.ticketId}`);
    revalidatePath("/tickets");
    revalidatePath("/dashboard");
    return { ok: true, message: "Ticket updated." };
  });
}

export async function retryTicketSync(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    await authorizeAdmin();
    const id = String(fd.get("syncId") ?? "");
    const [row] = await db.select().from(serviceFormSync).where(eq(serviceFormSync.id, id)).limit(1);
    if (!row) throw new AppError("Sync record not found.");
    if (row.status !== "failed") throw new AppError("Only failed synchronizations can be retried.");
    const outcome = await syncFormResponse(row.payload as RawTicketRow, row.id);
    revalidatePath("/tickets/sync");
    revalidatePath("/tickets");
    if (!outcome.ok) throw new AppError(`Retry failed: ${outcome.error}`);
    return { ok: true, message: `Ticket ${outcome.result.ticketNo} ${outcome.result.status === "created" ? "created" : "already existed"}.` };
  });
}

// "Sync now" for the leasing service form sheet (leasing ticket list).
export async function syncLeasingSheetNow(): Promise<ActionResult> {
  return run(async () => {
    await authorize("tickets", "view");
    const result = await syncLeasingTicketsFromSheet({ trigger: "manual" });
    revalidatePath("/tickets");
    return { ok: true, data: result };
  });
}

// "Sync now" for Service Request Form responses (Tickets page).
export async function syncTicketSheetNow(): Promise<ActionResult> {
  return run(async () => {
    await authorize("tickets", "view");
    const result = await syncTicketsFromSheet({ trigger: "manual" });
    if (result.inserted || result.updated) {
      revalidatePath("/dashboard");
      revalidatePath("/reports");
    }
    revalidatePath("/tickets");
    revalidatePath("/tickets/sync");
    return { ok: true, data: result };
  });
}
