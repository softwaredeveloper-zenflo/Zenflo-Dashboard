import { describe, expect, it } from "vitest";
import { parseVehicleRefs } from "@/lib/movements/bulk";

describe("bulk movement list parsing", () => {
  it("splits on lines, commas, semicolons and tabs; cleans spaces and dashes; uppercases", () => {
    expect(parseVehicleRefs("md9 zns-yv25a 624025\nDL4EC3052, UP16ST1218;\tMH12ZU1470")).toEqual(["MD9ZNSYV25A624025", "DL4EC3052", "UP16ST1218", "MH12ZU1470"]);
  });
  it("drops blank and too-short lines", () => {
    expect(parseVehicleRefs("\n\n ab \nDL4EC3052\n")).toEqual(["DL4EC3052"]);
  });
});
