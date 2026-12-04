// Turns one row of the "Zenflo Expense" form response sheet into a clean
// expense. Pure (no database, no network) so it can be unit-tested.
// Nothing is guessed: an amount that is not clearly one number is kept as
// typed and flagged for review.

export type RawExpenseRow = Record<string, unknown>;

export type NormalizedExpense = {
  sourceRef: string;
  submittedAt: Date;
  submitterEmail: string | null;
  city: string | null;
  hubName: string | null;
  category: string | null;
  subCategory: string | null;
  expenseDate: string | null;
  amount: number | null;
  amountText: string | null;
  amountNeedsReview: boolean;
  invoiceUrl: string | null;
  amName: string | null;
  approvalSubject: string | null;
  approvalImageUrl: string | null;
  notes: string | null;
  // The sheet's own "Approval" column, if someone already filled it in.
  sheetDecision: "approved" | "rejected" | null;
};

const EMPTY = new Set(["", "-", "no", "na", "n/a", "nil", "none"]);

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).replace(/\s+/g, " ").trim();
  return EMPTY.has(s.toLowerCase()) ? null : s;
}

// Headers vary slightly ("Approval" vs "Approval ", trailing "*"): match loosely.
function get(row: RawExpenseRow, ...names: string[]): unknown {
  const norm = (s: string) => s.toLowerCase().replace(/[*]/g, "").replace(/\s+/g, " ").trim();
  const keys = Object.keys(row);
  for (const name of names) {
    const want = norm(name);
    // Exact header first, so "...Subject Approval" never picks "...Subject Approval Image".
    const exact = keys.find((k) => norm(k) === want);
    if (exact !== undefined) return row[exact];
    const prefix = keys.find((k) => norm(k).startsWith(want));
    if (prefix !== undefined) return row[prefix];
  }
  return undefined;
}

// "Rs 118" -> 118, "450/" -> 450, "1,250" -> 1250. Two different numbers
// ("200 online 50 cash") or none at all -> null + needs review.
export function parseAmount(value: unknown): { amount: number | null; text: string | null; needsReview: boolean } {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? { amount: value, text: null, needsReview: false } : { amount: null, text: String(value), needsReview: true };
  const raw = value === null || value === undefined ? "" : String(value).trim();
  if (!raw) return { amount: null, text: null, needsReview: true };
  const numbers = (raw.replace(/(\d),(?=\d{2,3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (numbers.length === 1) return { amount: numbers[0], text: raw, needsReview: false };
  return { amount: null, text: raw, needsReview: true };
}

// Sheet timestamps are India wall-clock time without a zone.
export function parseLocalTimestamp(value: unknown): Date | null {
  const s = value === null || value === undefined ? "" : String(value).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?))?$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2] ?? "00:00:00"}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isoDate(value: unknown): string | null {
  const s = value === null || value === undefined ? "" : String(value).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function link(value: unknown): string | null {
  const s = text(value);
  return s && /^https?:\/\//i.test(s) ? s.split(/[\s,]+/)[0] : null;
}

export function normalizeExpense(row: RawExpenseRow): { expense: NormalizedExpense } | { error: string } {
  const stamp = text(get(row, "Timestamp"));
  const submittedAt = parseLocalTimestamp(stamp);
  if (!stamp || !submittedAt) return { error: "The response has no valid Timestamp." };
  const email = (text(get(row, "Email Address")) ?? "").toLowerCase();

  const amount = parseAmount(get(row, "Amount In Rs"));
  const subParts = [get(row, "Settlement Base"), get(row, "Legal Base"), get(row, "Service Base")].map(text).filter((v): v is string => !!v);
  const approval = (text(get(row, "Approval")) ?? "").toLowerCase();

  return {
    expense: {
      sourceRef: `${stamp.slice(0, 23)}|${email}`,
      submittedAt,
      submitterEmail: email || null,
      city: text(get(row, "City Of Expense")),
      hubName: text(get(row, "Hub Name")),
      // "Hub Base" is the main type; when it was answered "No", the type is in
      // Settlement / Legal / Service Base instead.
      category: text(get(row, "Hub Base")) ?? subParts[0] ?? null,
      subCategory: text(get(row, "Hub Base")) ? (subParts.length ? subParts.join(" / ") : null) : subParts.slice(1).join(" / ") || null,
      expenseDate: isoDate(get(row, "Date of Expense")),
      amount: amount.amount,
      amountText: amount.text,
      amountNeedsReview: amount.needsReview,
      invoiceUrl: link(get(row, "Upload Invoice")),
      amName: text(get(row, "AM Name")),
      approvalSubject: text(get(row, "Mail/Whatsapp Subject Approval")),
      approvalImageUrl: link(get(row, "Mail/Whatsapp Subject Approval Image")),
      notes: text(get(row, "Others")),
      sheetDecision: approval === "approved" ? "approved" : approval === "not approved" || approval === "rejected" ? "rejected" : null,
    },
  };
}
