import { asc, eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { db } from "@/db";
import { cities, hubs } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { MAX_BULK_VEHICLES, TEMPLATE_COLUMNS } from "@/lib/vehicles/bulk-add";

export const dynamic = "force-dynamic";

// GET /vehicles/bulk/template -> the Excel template for Bulk add vehicles:
// a "Vehicles" sheet with dropdowns, an "Instructions" sheet and a
// "Cities and hubs" sheet listing the exact names the platform knows.
export async function GET() {
  const user = await getSessionUser();
  if (!user || !can(user, "vehicles", "create")) return new Response("You do not have permission to add vehicles.", { status: 403 });

  const places = await db
    .select({ city: cities.name, hub: hubs.name })
    .from(hubs)
    .innerJoin(cities, eq(cities.id, hubs.cityId))
    .orderBy(asc(cities.name), asc(hubs.name));
  const cityNames = [...new Set(places.map((p) => p.city))];

  const wb = new ExcelJS.Workbook();
  wb.creator = "Zenflo";
  const ws = wb.addWorksheet("Vehicles", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = TEMPLATE_COLUMNS.map((c) => ({ header: c.header, key: c.field, width: Math.max(14, c.header.length + 4) }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  head.height = 22;
  TEMPLATE_COLUMNS.forEach((c, i) => {
    if (c.note) ws.getCell(1, i + 1).note = c.note;
  });

  // Lists for the dropdowns live on a hidden sheet.
  const lists = wb.addWorksheet("Lists", { state: "veryHidden" });
  const listCols: [string, string[]][] = [
    ["category", ["2W", "3W"]],
    ["businessModel", ["Rental", "Leasing"]],
    ["deploymentStatus", ["Deployed", "Idle"]],
    ["condition", ["Fit", "Unfit"]],
    ["city", cityNames.length ? cityNames : [""]],
  ];
  listCols.forEach(([key, values], i) => {
    values.forEach((v, r) => (lists.getCell(r + 1, i + 1).value = v));
    const col = TEMPLATE_COLUMNS.findIndex((c) => c.field === key) + 1;
    const letter = String.fromCharCode(65 + i);
    for (let r = 2; r <= MAX_BULK_VEHICLES + 1; r++) {
      ws.getCell(r, col).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Lists!$${letter}$1:$${letter}$${values.length}`],
        showErrorMessage: key !== "city",
        errorTitle: "Not in the list",
        error: `Choose one of: ${values.slice(0, 6).join(", ")}`,
      };
    }
  });
  for (const key of ["insuranceExpiry", "invoiceDate", "dispatchDate"]) ws.getColumn(TEMPLATE_COLUMNS.findIndex((c) => c.field === key) + 1).numFmt = "yyyy-mm-dd";
  for (const key of ["chassisNo", "registrationNo", "areaManagerContact", "tlContact", "iotNumber", "driverMobile", "invoiceNumber"]) ws.getColumn(TEMPLATE_COLUMNS.findIndex((c) => c.field === key) + 1).numFmt = "@";

  const help = wb.addWorksheet("Instructions");
  help.columns = [{ width: 26 }, { width: 90 }];
  help.addRow(["Bulk add vehicles", ""]).font = { bold: true, size: 14 };
  help.addRow(["", `Fill one row per vehicle on the "Vehicles" sheet (up to ${MAX_BULK_VEHICLES}). Only Chassis No. is always required.`]);
  help.addRow(["", "The columns follow the Master Tracker (2W Rental Pro and 3W), so a tracker export can be uploaded as it is, as .xlsx or .csv."]);
  help.addRow(["", "Blank Category, Variant, Business model, Deployment, Condition, City or Hub cells use the defaults you pick on the upload screen."]);
  help.addRow(["", "Upload the file on Vehicle Management > Bulk add vehicles, press Check, review each row, then Add."]);
  help.addRow(["", "Chassis numbers already in the platform are skipped, never overwritten."]);
  help.addRow([]);
  help.addRow(["Column", "What to enter"]).font = { bold: true };
  for (const c of TEMPLATE_COLUMNS) help.addRow([c.field === "areaManagerContact" ? "Contact (after Area Manager)" : c.field === "tlContact" ? "Contact (after TL Name)" : c.header, c.note || "Optional."]);

  const ref = wb.addWorksheet("Cities and hubs", { views: [{ state: "frozen", ySplit: 1 }] });
  ref.columns = [
    { header: "City", width: 22 },
    { header: "Hub", width: 32 },
  ];
  ref.getRow(1).font = { bold: true };
  for (const p of places) ref.addRow([p.city, p.hub]);

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="zenflo-bulk-add-vehicles-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
