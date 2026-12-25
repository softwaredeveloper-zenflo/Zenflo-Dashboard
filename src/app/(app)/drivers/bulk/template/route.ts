import ExcelJS from "exceljs";
import { getSessionUser } from "@/lib/auth";
import { DRIVER_COLUMNS, MAX_BULK_DRIVERS } from "@/lib/drivers/bulk-add";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

// GET /drivers/bulk/template -> the Excel template for Bulk add drivers, in the
// driver sheet's own layout ("Rental Pro" tab), so rows can be copied across
// as they are. Vehicle columns are grey; the columns bulk add reads are teal.
export async function GET() {
  const user = await getSessionUser();
  if (!user || !can(user, "drivers", "create")) return new Response("You do not have permission to add drivers.", { status: 403 });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Zenflo";
  const ws = wb.addWorksheet("Rental Pro", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = DRIVER_COLUMNS.map((c) => ({ header: c.header, width: Math.max(14, c.header.length + 4) }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.height = 22;
  DRIVER_COLUMNS.forEach((c, i) => {
    const cell = ws.getCell(1, i + 1);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.use ? "FF0F766E" : "FF64748B" } };
    cell.note = c.note;
  });

  const col = (header: string, nth = 0) => DRIVER_COLUMNS.map((c, i) => (c.header === header ? i + 1 : 0)).filter(Boolean)[nth];
  const lists = wb.addWorksheet("Lists", { state: "veryHidden" });
  const dropdowns: [number, string[]][] = [
    [col("Billing Module"), ["Rental", "Leasing"]],
    [col("Married status"), ["Married", "Unmarried"]],
    [col("Fit / Unfit"), ["Fit", "Unfit"]],
  ];
  dropdowns.forEach(([c, values], i) => {
    values.forEach((v, r) => (lists.getCell(r + 1, i + 1).value = v));
    const letter = String.fromCharCode(65 + i);
    for (let r = 2; r <= MAX_BULK_DRIVERS + 1; r++) {
      ws.getCell(r, c).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$${letter}$1:$${letter}$${values.length}`] };
    }
  });
  // Numbers kept as text so long IDs do not turn into 8.6E+14.
  for (const h of ["Chassis No.", "Driver ID", "Battery id", "Mobile Number", "Aadhar card", "IOT Number"]) ws.getColumn(col(h)).numFmt = "@";
  ws.getColumn(col("Contact")).numFmt = "@";
  ws.getColumn(col("Contact", 1)).numFmt = "@";

  const help = wb.addWorksheet("Instructions");
  help.columns = [{ width: 22 }, { width: 90 }];
  help.addRow(["Bulk add drivers", ""]).font = { bold: true, size: 14 };
  help.addRow(["", 'Same columns as the driver sheet ("Rental Pro" tab): copy rows from the sheet as they are, or fill this in.']);
  help.addRow(["", "Teal columns are read. Grey columns belong to the vehicle and are left as they are."]);
  help.addRow(["", "Driver ID, Driver Name and Mobile Number are required. Rows without a driver name are skipped."]);
  help.addRow(["", "The vehicle in Chassis No. is assigned to the driver, and the driver gets that vehicle's city and hub."]);
  help.addRow(["", "Driver IDs already in the platform are skipped, never overwritten."]);
  help.addRow(["", `Up to ${MAX_BULK_DRIVERS} rows at a time. Upload on Driver Management > Bulk add drivers, press Check rows, then Add.`]);
  help.addRow([]);
  help.addRow(["Column", "What to enter"]).font = { bold: true };
  for (const c of DRIVER_COLUMNS.filter((c) => c.use)) help.addRow([c.header, c.note]);

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="zenflo-bulk-add-drivers-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
