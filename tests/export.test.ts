import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/db", () => ({ db: {} }));
import { xlsxResponse, type Col } from "@/lib/export/xlsx";

const user = { id: "u1", email: "a@zenflo.test", fullName: "Test User", role: "admin", isActive: true, permissions: [], isMovementApprover: false, isExpenseApprover: false } as never;

describe("xlsxResponse", () => {
  it("writes typed cells, a header and an About sheet", async () => {
    type R = { no: string; amount: string | null; day: string; at: Date };
    const cols: Col<R>[] = [
      { header: "No.", value: (r) => r.no },
      { header: "Amount", value: (r) => r.amount, type: "money" },
      { header: "Day", value: (r) => r.day, type: "date" },
      { header: "At", value: (r) => r.at, type: "datetime" },
    ];
    const rows: R[] = [
      { no: "A1", amount: "1234.50", day: "2026-12-03", at: new Date("2026-12-03T06:30:00Z") },
      { no: "A2", amount: null, day: "", at: new Date("2026-12-03T00:00:00Z") },
    ];
    const res = await xlsxResponse({ filename: "t", title: "Test", user, filters: { city: "Noida", q: "" }, sheets: [{ name: "Data", cols, rows }] });
    expect(res.headers.get("Content-Disposition")).toMatch(/attachment; filename="t-\d{4}-\d{2}-\d{2}\.xlsx"/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    const ws = wb.getWorksheet("Data")!;
    expect(ws.getRow(1).values).toEqual([undefined, "No.", "Amount", "Day", "At"]);
    expect(ws.getCell("B2").value).toBe(1234.5);
    expect(ws.getCell("B3").value).toBeNull();
    expect((ws.getCell("C2").value as Date).toISOString()).toBe("2026-12-03T00:00:00.000Z");
    // 06:30 UTC shown as 12:00 IST.
    expect((ws.getCell("D2").value as Date).toISOString()).toBe("2026-12-03T12:00:00.000Z");
    const about = wb.getWorksheet("About")!;
    const text = about.getSheetValues().flat().join(" ");
    expect(text).toContain("Test User");
    expect(text).toContain("city: Noida");
    expect(text).not.toContain("q:");
  });
});
