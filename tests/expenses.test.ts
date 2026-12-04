import { describe, expect, it } from "vitest";
import { normalizeExpense, parseAmount } from "@/lib/expenses/normalize";

describe("expense amount parsing", () => {
  it("keeps plain numbers", () => {
    expect(parseAmount(485)).toEqual({ amount: 485, text: null, needsReview: false });
  });
  it("reads one number out of typed text", () => {
    expect(parseAmount("Rs 118").amount).toBe(118);
    expect(parseAmount("450/").amount).toBe(450);
    expect(parseAmount("88 rupaye ").amount).toBe(88);
    expect(parseAmount("1,250").amount).toBe(1250);
    expect(parseAmount("354  Rider mobile recharge (saurab) ").amount).toBe(354);
  });
  it("flags anything ambiguous instead of guessing", () => {
    expect(parseAmount("200 online 50 cash")).toEqual({ amount: null, text: "200 online 50 cash", needsReview: true });
    expect(parseAmount("paid").needsReview).toBe(true);
    expect(parseAmount(null).needsReview).toBe(true);
  });
});

describe("expense row", () => {
  const row = {
    Timestamp: "2026-11-20T18:28:25.898",
    "Email Address": "Someone@Gmail.com",
    "City Of Expense*": "GGN",
    "Hub Name": "GGN Sec-18",
    "Hub Base": "Hub Repaire",
    "Settlement Base": "No",
    "Legal Base": "MCD Challan",
    "Date of Expense*": "2026-11-20",
    "Amount In Rs ( Please only put in numbers)*": 485,
    "Upload Invoice- Cash Memo/Bill ( Please ensure you upload valid invoice for accounting purpose) - Please submit the hard copy": "https://drive.google.com/open?id=abc",
    "AM Name": "Anay",
    "Approval ": "Approved",
  };
  it("maps the form fields and treats 'No' as blank", () => {
    const r = normalizeExpense(row);
    if ("error" in r) throw new Error(r.error);
    expect(r.expense).toMatchObject({
      sourceRef: "2026-11-20T18:28:25.898|someone@gmail.com",
      city: "GGN",
      category: "Hub Repaire",
      subCategory: "MCD Challan",
      expenseDate: "2026-11-20",
      amount: 485,
      invoiceUrl: "https://drive.google.com/open?id=abc",
      sheetDecision: "approved",
    });
    expect(r.expense.submittedAt.toISOString()).toBe("2026-11-20T12:58:25.898Z");
  });
  it("rejects a row without a timestamp", () => {
    expect("error" in normalizeExpense({ "Email Address": "x@y.z" })).toBe(true);
  });
});

describe("expense headers", () => {
  it("never mixes up the approval subject and its image", () => {
    const r = normalizeExpense({
      Timestamp: "2026-11-20T18:28:25.898",
      "Mail/Whatsapp Subject Approval Image": "https://drive.google.com/open?id=img",
      "Mail/Whatsapp Subject Approval": "Electric board repair",
    });
    if ("error" in r) throw new Error(r.error);
    expect(r.expense.approvalSubject).toBe("Electric board repair");
    expect(r.expense.approvalImageUrl).toBe("https://drive.google.com/open?id=img");
  });
});

describe("expense category", () => {
  it("uses Service / Settlement / Legal Base when Hub Base is 'No'", () => {
    const r = normalizeExpense({ Timestamp: "2026-12-01T10:00:00.000", "Hub Base": "No", "Settlement Base": "No", "Service Base": "Part repairing Expanse" });
    if ("error" in r) throw new Error(r.error);
    expect(r.expense.category).toBe("Part repairing Expanse");
    expect(r.expense.subCategory).toBeNull();
  });
});
