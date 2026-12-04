import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
import { parseDate, parseTable } from "@/lib/vehicles/bulk-add";

describe("bulk add vehicles: parseTable", () => {
  it("matches headers by name and alias, ignores unknown columns and blank rows", () => {
    const { rows, ignored } = parseTable([
      ["", "", ""],
      ["Chassis Number", "Reg No", "Vehicle Type", "Hub Name", "Colour"],
      ["MD9ABC123456", "KA01AB1234", "3W", "Arekere", "Red"],
      ["", "", "", "", ""],
      ["MD9ABC999999", "", "", "", ""],
    ]);
    expect(ignored).toEqual(["Colour"]);
    expect(rows).toEqual([
      { row: 3, chassisNo: "MD9ABC123456", registrationNo: "KA01AB1234", category: "3W", hub: "Arekere" },
      { row: 5, chassisNo: "MD9ABC999999" },
    ]);
  });

  it("refuses a sheet without a chassis column", () => {
    expect(() => parseTable([["Registration", "City"], ["KA01AB1234", "Noida"]])).toThrow(/Chassis/);
  });
});

describe("bulk add vehicles: parseDate", () => {
  it.each([
    ["2026-03-31", "2026-03-31"],
    ["31/03/2026", "2026-03-31"],
    ["31-03-26", "2026-03-31"],
    ["31-Mar-2026", "2026-03-31"],
    ["5 March 2026", "2026-03-05"],
    ["46112", "2026-03-31"],
    ["", null],
    ["NA", null],
    ["31/02/2026", "invalid"],
    ["Pending", "invalid"],
  ])("%s -> %s", (input, out) => {
    expect(parseDate(input)).toBe(out);
  });
});
