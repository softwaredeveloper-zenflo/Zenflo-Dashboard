// Loads the vehicle master. With no argument it uses the JSON extracted from
// "Zenflo_Vehicles_NOV_2026_1.xlsx" (sheet "Zenflo Vehicle Master-NOV");
// pass a path to an .xlsx to read a newer file instead:
//   npm run seed:vehicles
//   npm run seed:vehicles -- ./path/to/file.xlsx
import { readFileSync } from "node:fs";
import path from "node:path";
import { closeDb } from "@/db";
import { commitVehicles } from "@/lib/import/commit";
import { normalizeVehicles, summarize, type RawRow } from "@/lib/import/normalize";

async function main() {
  const arg = process.argv[2];
  let rows: RawRow[];
  let source: string;
  if (arg) {
    const { readVehicleSheet } = await import("@/lib/import/excel");
    const buf = readFileSync(arg);
    const parsed = await readVehicleSheet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    rows = parsed.rows;
    source = `${path.basename(arg)} [${parsed.sheetName}]`;
  } else {
    source = "data/zenflo-vehicles-nov-2026.json";
    rows = JSON.parse(readFileSync(path.join(process.cwd(), source), "utf8"));
  }

  const { vehicles, issues } = normalizeVehicles(rows);
  console.log("Read from", source);
  console.table(summarize(vehicles));
  const result = await commitVehicles(vehicles, issues, null, source);
  console.log(`Inserted ${result.inserted}, already existed ${result.skippedExisting}, issues ${result.issues.length}`);
  for (const i of result.issues.slice(0, 20)) console.log(`  [${i.severity}] row ${i.rowNumber ?? "-"} ${i.chassisNo ?? ""}: ${i.message}`);
  if (result.issues.length > 20) console.log(`  ... ${result.issues.length - 20} more (see Vehicle Management > Import Excel)`);
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
