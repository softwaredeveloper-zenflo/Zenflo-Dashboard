// Reads a bulk-add table from a posted form: an uploaded .xlsx / .csv, or rows
// pasted from Excel. Used by Bulk add vehicles and Bulk add drivers.
import ExcelJS from "exceljs";
import { AppError } from "@/lib/action";
import { parseCsv } from "@/lib/targets/parse";

// One cell as plain text. Dates become YYYY-MM-DD; formulas use their result.
function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("error" in o) return "";
    if ("result" in o) return cellText(o.result as ExcelJS.CellValue);
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if (typeof o.text === "string") return o.text;
    return "";
  }
  return String(v);
}

function splitPasted(text: string): string[][] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const tab = lines.some((l) => l.includes("\t"));
  return lines.map((l) => (tab ? l.split("\t") : l.split(",")).map((c) => c.replace(/^"|"$/g, "").trim()));
}

// `sheet` picks the worksheet by name in an .xlsx (else the first visible one).
export async function tableFrom(fd: FormData, sheet: RegExp): Promise<string[][]> {
  const file = fd.get("file");
  if (file instanceof File && file.size) {
    if (file.size > 10 * 1024 * 1024) throw new AppError("The file is larger than 10 MB.");
    const name = file.name.toLowerCase();
    if (name.endsWith(".csv")) return parseCsv((await file.text()).replace(/^\uFEFF/, ""));
    if (name.endsWith(".txt")) return splitPasted(await file.text());
    if (!name.endsWith(".xlsx")) throw new AppError("Use the .xlsx template or a .csv file.");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await file.arrayBuffer()) as never);
    const ws = wb.worksheets.find((w) => sheet.test(w.name) && w.state === "visible") ?? wb.worksheets.find((w) => w.state === "visible") ?? wb.worksheets[0];
    if (!ws) throw new AppError("The workbook has no sheets.");
    const table: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      const cells: string[] = [];
      for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c).value).trim());
      table[n - 1] = cells;
    });
    return Array.from(table, (r) => r ?? []);
  }
  const pasted = String(fd.get("pasted") ?? "");
  if (pasted.trim()) return splitPasted(pasted);
  throw new AppError("Upload the filled template, or paste the rows (with the header row) from Excel.");
}
