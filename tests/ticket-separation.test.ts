// Guard for the "strict separation" rule: no ticket code path may write to
// vehicles, assignments or vehicle status history. This is a static check of
// the only files that create or change tickets. For a full end-to-end proof,
// run the flow against a test database as described in the README.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const FILES = ["src/lib/tickets/ingest.ts", "src/lib/tickets/normalize.ts", "src/lib/tickets/sheet-sync.ts", "src/lib/tickets/sheet-updates.ts", "src/actions/tickets.ts", "src/app/api/integrations/service-form/route.ts"];
const code = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8").replace(/\/\/.*$/gm, "");

describe("service tickets never change vehicle state", () => {
  for (const file of FILES) {
    it(`${file} does not write to vehicle tables`, () => {
      const src = code(file);
      expect(src).not.toMatch(/\.(update|insert|delete)\(\s*(vehicles|vehicleAssignments|vehicleStatusHistory|drivers)\b/);
      expect(src).not.toMatch(/\b(vehicleAssignments|vehicleStatusHistory|changeVehicleStatus|unassignVehicle)\b/);
    });
  }
});
