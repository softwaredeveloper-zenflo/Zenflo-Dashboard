// Brings "Zenflo Expense" Google Form responses into the platform by reading
// the response sheet (every tab that has the form's columns: the live "Form
// Responses 1" tab and the older responses moved to "Sheet1"). Runs every 15
// minutes (cron route / local dev script) and from "Sync now".
//
// New responses are added once each. A decision already written in the sheet's
// "Approval" column is carried over; everything else waits for the expense
// approver, who is emailed about each new pending expense.
import ExcelJS from "exceljs";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { expenses, users } from "@/db/schema";
import { audit, getSetting, getSettings, setSetting } from "../audit";
import { SETTING_KEYS } from "../constants";
import { appUrl, enqueueEmail, flushOutbox } from "../email/outbox";
import type { SheetSyncResult } from "../import/sheet-sync";
import { formatDate } from "../utils";
import { normalizeExpense, type NormalizedExpense, type RawExpenseRow } from "./normalize";

function sheetExportUrl(): string | null {
  const id = process.env.EXPENSES_SHEET_ID?.trim();
  return id ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx` : null;
}

// Timestamp as India wall-clock "yyyy-MM-ddTHH:mm:ss.SSS" (Excel stores
// wall-clock time, which exceljs exposes as a UTC Date); other dates as
// "yyyy-MM-dd"; file-upload cells as their link.
function cellValue(value: unknown, header: string): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return header.trim() === "Timestamp" ? value.toISOString().slice(0, 23) : value.toISOString().slice(0, 10);
  }
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("error" in v) return null;
    if ("result" in v) return cellValue(v.result, header);
    if (typeof v.hyperlink === "string") return v.hyperlink;
    if (Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((r) => r.text).join("");
    if (typeof v.text === "string") return v.text;
    return null;
  }
  return value;
}

async function readResponses(data: ArrayBuffer): Promise<{ tab: string; row: RawExpenseRow }[]> {
  const workbook = new ExcelJS.Workbook();
  await (workbook.xlsx as unknown as { load(input: ArrayBuffer): Promise<unknown> }).load(data);
  const out: { tab: string; row: RawExpenseRow }[] = [];
  for (const sheet of workbook.worksheets) {
    const headers: { col: number; key: string }[] = [];
    sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
      const key = String(cellValue(cell.value, "") ?? "").trim();
      if (key) headers.push({ col, key });
    });
    // Only tabs with the form's own columns (skips pivots and rough work).
    if (!headers.some((h) => h.key === "Timestamp") || !headers.some((h) => /^amount in rs/i.test(h.key))) continue;
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const r: RawExpenseRow = {};
      for (const h of headers) {
        const v = cellValue(row.getCell(h.col).value, h.key);
        if (v !== null && !(typeof v === "string" && v.trim() === "")) r[h.key] = v;
      }
      if (r.Timestamp) out.push({ tab: sheet.name, row: r });
    });
  }
  if (!out.length) throw new Error("No tab in the sheet has the expense form's columns (Timestamp, Amount In Rs).");
  return out;
}

async function approverEmail(): Promise<string | null> {
  const s = await getSettings(db, [SETTING_KEYS.expenseApproverEmail, SETTING_KEYS.expenseApproverUserId]);
  if (s[SETTING_KEYS.expenseApproverEmail]) return s[SETTING_KEYS.expenseApproverEmail];
  const id = s[SETTING_KEYS.expenseApproverUserId];
  if (!id) return null;
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id)).limit(1);
  return u?.email ?? null;
}

const inr = (n: number | null) => (n === null ? "-" : `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

function emailRows(e: NormalizedExpense): [string, string][] {
  return [
    ["Amount", e.amount !== null ? inr(e.amount) : `${e.amountText ?? "-"} (check the amount)`],
    ["Category", [e.category, e.subCategory].filter(Boolean).join(" / ") || "-"],
    ["City / Hub", [e.city, e.hubName].filter(Boolean).join(" / ") || "-"],
    ["Date of expense", e.expenseDate ? formatDate(e.expenseDate) : "-"],
    ["Submitted by", e.submitterEmail ?? "-"],
    ["Area manager", e.amName ?? "-"],
    ["Approval reference", e.approvalSubject ?? "-"],
    ["Notes", e.notes ?? "-"],
  ];
}

let running: Promise<SheetSyncResult> | null = null;

// One expense sync at a time in this server; a second call shares the result.
export function syncExpensesFromSheet(opts: { trigger: "auto" | "manual" }): Promise<SheetSyncResult> {
  running ??= runExpenseSync(opts).finally(() => {
    running = null;
  });
  return running;
}

async function runExpenseSync(opts: { trigger: "auto" | "manual" }): Promise<SheetSyncResult> {
  const base = { at: new Date().toISOString(), trigger: opts.trigger, inserted: 0, updated: 0, unchanged: 0, issues: 0 };
  let result: SheetSyncResult;
  try {
    const url = sheetExportUrl();
    if (!url) throw new Error("EXPENSES_SHEET_ID is not set in the environment.");
    const res = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(60_000) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("spreadsheetml")) {
      throw new Error(
        res.status === 404
          ? "The expense response sheet was not found. Check EXPENSES_SHEET_ID."
          : "Could not download the expense response sheet. Share it as 'Anyone with the link can view'.",
      );
    }
    const responses = await readResponses(await res.arrayBuffer());

    const parsed: { tab: string; row: RawExpenseRow; e: NormalizedExpense }[] = [];
    let unreadable = 0;
    for (const r of responses) {
      const n = normalizeExpense(r.row);
      if ("error" in n) unreadable++;
      else parsed.push({ ...r, e: n.expense });
    }
    // The same response copied into two tabs counts once.
    const byRef = new Map(parsed.map((p) => [p.e.sourceRef, p]));

    const existing = new Map<string, { id: string; status: string }>();
    const refs = [...byRef.keys()];
    for (let i = 0; i < refs.length; i += 1000) {
      const part = refs.slice(i, i + 1000);
      for (const r of await db.select({ ref: expenses.sourceRef, id: expenses.id, status: expenses.status }).from(expenses).where(inArray(expenses.sourceRef, part))) {
        existing.set(r.ref, { id: r.id, status: r.status });
      }
    }
    // First import of the history: no email for each old response.
    const firstImport = existing.size === 0 && (await db.select({ id: expenses.id }).from(expenses).limit(1)).length === 0;

    const fresh = [...byRef.values()].filter((p) => !existing.has(p.e.sourceRef));
    const toNotify: { id: string; e: NormalizedExpense }[] = [];
    let inserted = 0;
    for (let i = 0; i < fresh.length; i += 200) {
      const part = fresh.slice(i, i + 200);
      const now = new Date();
      const rows = await db
        .insert(expenses)
        .values(
          part.map(({ tab, row, e }) => ({
            sourceRef: e.sourceRef,
            submittedAt: e.submittedAt,
            submitterEmail: e.submitterEmail,
            city: e.city,
            hubName: e.hubName,
            category: e.category,
            subCategory: e.subCategory,
            expenseDate: e.expenseDate,
            amount: e.amount === null ? null : String(e.amount),
            amountText: e.amountText,
            amountNeedsReview: e.amountNeedsReview,
            invoiceUrl: e.invoiceUrl,
            amName: e.amName,
            approvalSubject: e.approvalSubject,
            approvalImageUrl: e.approvalImageUrl,
            notes: e.notes,
            status: e.sheetDecision ?? ("pending" as const),
            decidedAt: e.sheetDecision ? now : null,
            decisionSource: e.sheetDecision ? "sheet" : null,
            decisionNote: e.sheetDecision ? "Marked in the Google Sheet's Approval column" : null,
            sheetTab: tab,
            sourceData: row,
          })),
        )
        .onConflictDoNothing({ target: expenses.sourceRef })
        .returning({ id: expenses.id, ref: expenses.sourceRef, status: expenses.status });
      inserted += rows.length;
      for (const r of rows) if (r.status === "pending") toNotify.push({ id: r.id, e: byRef.get(r.ref)!.e });
    }

    // A decision written later in the sheet for an expense still pending here.
    let updated = 0;
    for (const p of byRef.values()) {
      const ex = existing.get(p.e.sourceRef);
      if (!ex || ex.status !== "pending" || !p.e.sheetDecision) continue;
      const done = await db
        .update(expenses)
        .set({ status: p.e.sheetDecision, decidedAt: new Date(), decisionSource: "sheet", decisionNote: "Marked in the Google Sheet's Approval column" })
        .where(and(eq(expenses.id, ex.id), eq(expenses.status, "pending")))
        .returning({ id: expenses.id });
      if (done.length) {
        updated++;
        await audit(db, null, `expense.${p.e.sheetDecision === "approved" ? "approve" : "reject"}`, "expense", ex.id, { source: "Google Sheet" });
      }
    }

    if (inserted) await audit(db, null, "expenses.sheet_sync", "expense", null, { inserted, updated, firstImport });

    if (!firstImport && toNotify.length) {
      const to = await approverEmail();
      if (to) {
        for (const { id, e } of toNotify) {
          await enqueueEmail(db, {
            eventKey: `expense-submitted:${id}`,
            to,
            subject: `Expense for approval: ${e.amount !== null ? inr(e.amount) : e.amountText ?? "amount to check"} - ${[e.city, e.category].filter(Boolean).join(", ")}`,
            payload: {
              title: "New expense waiting for your approval",
              intro: "An expense was submitted through the Zenflo Expense form.",
              rows: emailRows(e),
              linkUrl: appUrl(`/expenses/${id}`),
              linkLabel: "Review expense",
            },
          });
        }
        await flushOutbox();
      }
    }

    result = { ...base, ok: true, inserted, updated, unchanged: byRef.size - fresh.length - updated, issues: unreadable };
  } catch (e) {
    result = { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await setSetting(db, SETTING_KEYS.expenseSheetLastSync, JSON.stringify(result)).catch(() => {});
  return result;
}

export async function lastExpenseSheetSync(): Promise<SheetSyncResult | null> {
  const raw = await getSetting(db, SETTING_KEYS.expenseSheetLastSync);
  try {
    return raw ? (JSON.parse(raw) as SheetSyncResult) : null;
  } catch {
    return null;
  }
}
