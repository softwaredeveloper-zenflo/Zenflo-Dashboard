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

describe("bulk add vehicles: 2W Master Tracker (Rental Pro) layout", () => {
  it("reads the tracker headers, including the two Contact columns by position", () => {
    const { rows, ignored } = parseTable([
      ["Owner", "Chassis No.", "Vehicle No.", "Variant", "Deployment Status", "Billing Module", "Client", "City", "Parking / Hub", "Fit / Unfit", "Area Manager", "Contact", "TL Name", "Contact", "Dispatch Date", "IOT Make", "IOT Number", "Driver Name", "Mobile Number", "Remark"],
      ["Zen Flo", "MD9PXSKM26A624019", "Not Registered", "PIXI POD", "Deployed", "Rental", "Blinkit", "Gurgaon", "Sector -5", "Fit", "Anay", "9451782738", "Ranjeet", "7398559863", "29/10/2026", "IRASUS", "862774080063024", "", "", ""],
    ]);
    expect(ignored).toEqual([]);
    expect(rows[0]).toMatchObject({
      owner: "Zen Flo",
      chassisNo: "MD9PXSKM26A624019",
      registrationNo: "Not Registered",
      businessModel: "Rental",
      hub: "Sector -5",
      condition: "Fit",
      areaManagerContact: "9451782738",
      tlName: "Ranjeet",
      tlContact: "7398559863",
      iotNumber: "862774080063024",
    });
  });
});

describe("rules: client and category for 2W rental", () => {
  it("keeps the client of a Rental 2W and forces Porter for a Rental 3W", async () => {
    const { clientForModel, variantCategory } = await import("@/lib/rules");
    expect(clientForModel("renting", "Blinkit", "2w")).toBe("Blinkit");
    expect(clientForModel("renting", "Blinkit", "3w")).toBe("Porter");
    expect(clientForModel("leasing", "Delhivery", "3w")).toBe("Delhivery");
    expect(variantCategory("PIXI POD")).toBe("2w");
    expect(variantCategory("Loader")).toBe("3w");
  });
});
