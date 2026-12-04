"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { expenses } from "@/db/schema";
import { AppError, run, type ActionResult } from "@/lib/action";
import { audit } from "@/lib/audit";
import { authorizeExpenseApprover, authorizeExpensesView } from "@/lib/auth";
import { syncExpensesFromSheet } from "@/lib/expenses/sheet-sync";

function revalidate(id?: string) {
  revalidatePath("/expenses");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/expenses/${id}`);
}

// Approve or reject expenses that are still pending. Only the expense approver
// chosen in Settings may decide; a reason is required to reject.
async function decide(ids: string[], decision: "approved" | "rejected", note: string, approverId: string) {
  const clean = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (!clean.length) throw new AppError("Select at least one expense.");
  if (decision === "rejected" && !note) throw new AppError("Write a reason for rejecting.");
  return db.transaction(async (tx) => {
    const done = await tx
      .update(expenses)
      .set({ status: decision, decidedBy: approverId, decidedAt: new Date(), decisionNote: note || null, decisionSource: "app" })
      .where(and(inArray(expenses.id, clean), eq(expenses.status, "pending")))
      .returning({ id: expenses.id, amount: expenses.amount });
    for (const e of done) {
      await audit(tx, approverId, decision === "approved" ? "expense.approve" : "expense.reject", "expense", e.id, { amount: e.amount, note: note || null });
    }
    return done.length;
  });
}

export async function decideExpense(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorizeExpenseApprover();
    const id = String(fd.get("expenseId") ?? "");
    const decision = fd.get("decision") === "rejected" ? "rejected" : "approved";
    const note = String(fd.get("note") ?? "").trim();
    const n = await decide([id], decision, note, user.id);
    if (!n) throw new AppError("This expense was already decided.");
    revalidate(id);
    return { ok: true, message: decision === "approved" ? "Expense approved." : "Expense rejected." };
  });
}

// Several at once from the list (checkboxes).
export async function decideExpenses(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const user = await authorizeExpenseApprover();
    const ids = fd.getAll("expenseId").map(String);
    const decision = fd.get("decision") === "rejected" ? "rejected" : "approved";
    const note = String(fd.get("note") ?? "").trim();
    const n = await decide(ids, decision, note, user.id);
    revalidate();
    const skipped = new Set(ids).size - n;
    return {
      ok: true,
      message: `${n} expense(s) ${decision === "approved" ? "approved" : "rejected"}.${skipped ? ` ${skipped} were already decided and left as they were.` : ""}`,
    };
  });
}

export async function syncExpenseSheetNow(): Promise<ActionResult> {
  return run(async () => {
    await authorizeExpensesView();
    const result = await syncExpensesFromSheet({ trigger: "manual" });
    revalidate();
    return { ok: true, data: result };
  });
}
