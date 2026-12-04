import ExcelJS from "exceljs";
import JSZip from "jszip";
import type { RawRow } from "./normalize";

// A date cell whose value is not a real date (common in Google Sheets exports:
// a formula with no valid result) reads as blank instead of failing the import.
function isoDay(d: Date): string | null {
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function plain(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return isoDay(value);
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    if ("error" in v) return null; // #REF!, #VALUE! ...
    if ("result" in v) return plain(v.result); // formula cell: use its computed value
    if (Array.isArray(v.richText)) return (v.richText as { text: string }[]).map((r) => r.text).join("");
    if (typeof v.text === "string") return v.text; // hyperlink cell
    return null; // formula without a cached result
  }
  return value;
}

// Reads the vehicle master sheet into raw rows keyed by the header text.
// Date-headed columns (the daily deployment log) are kept under `daily`.
export async function readVehicleSheet(data: ArrayBuffer): Promise<{ rows: RawRow[]; sheetName: string }> {
  const workbook = new ExcelJS.Workbook();
  // exceljs types this parameter as its own Buffer type; an ArrayBuffer is what it reads.
  const reader = workbook.xlsx as unknown as { load(input: ArrayBuffer): Promise<unknown> };
  await reader.load(data);
  const sheet =
    workbook.worksheets.find((w) => /vehicle master/i.test(w.name)) ??
    workbook.worksheets.find((w) => w.state === "visible") ??
    workbook.worksheets[0];
  if (!sheet) throw new Error("The workbook has no worksheets.");

  const headers: { col: number; key: string; daily: boolean }[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const raw = cell.value;
    if (raw instanceof Date) {
      const key = isoDay(raw);
      if (key) headers.push({ col, key, daily: true });
    } else {
      const key = String(plain(raw) ?? "").trim();
      if (key) headers.push({ col, key, daily: false });
    }
  });
  if (!headers.some((h) => h.key === "Chassis No.")) {
    throw new Error(`Sheet "${sheet.name}" has no "Chassis No." column in row 1.`);
  }

  // exceljs turns a text formula result in a date-formatted column (e.g. an
  // insurance lookup that falls back to "Pending") into an invalid Date and
  // loses the text. Those cells are read again from the file itself.
  const lost: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    for (const h of headers) {
      const cell = row.getCell(h.col);
      if (isLostText(cell.value)) lost.push(cell.address);
    }
  });
  const recovered = lost.length ? await readCellText(data, sheet.name, new Set(lost)) : new Map<string, string>();

  const rows: RawRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const out: RawRow = { __row: rowNumber };
    const daily: Record<string, unknown> = {};
    let hasData = false;
    for (const h of headers) {
      const cell = row.getCell(h.col);
      const value = isLostText(cell.value) ? recovered.get(cell.address) ?? null : plain(cell.value);
      if (value === null || (typeof value === "string" && value.trim() === "")) continue;
      if (h.daily) daily[h.key] = value;
      else {
        out[h.key] = value;
        hasData = true;
      }
    }
    if (!hasData) return;
    if (Object.keys(daily).length) out.daily = daily;
    rows.push(out);
  });
  return { rows, sheetName: sheet.name };
}

function isInvalidDate(v: unknown): boolean {
  return v instanceof Date && Number.isNaN(v.getTime());
}

function isLostText(value: unknown): boolean {
  if (isInvalidDate(value)) return true;
  return typeof value === "object" && value !== null && "result" in value && isInvalidDate((value as { result: unknown }).result);
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
}

// Reads the stored text of the given cells (e.g. "R2") straight from the
// sheet's XML: one pass over the worksheet, only text-typed cells.
async function readCellText(data: ArrayBuffer, sheetName: string, addresses: Set<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const zip = await JSZip.loadAsync(data);
  const workbookXml = await zip.file("xl/workbook.xml")?.async("string");
  const relsXml = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbookXml || !relsXml) return out;

  let relId: string | null = null;
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[0])?.[1];
    if (name !== undefined && decodeXml(name) === sheetName) relId = /\br:id="([^"]*)"/.exec(m[0])?.[1] ?? null;
  }
  if (!relId) return out;
  let target: string | null = null;
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    if (/\bId="([^"]*)"/.exec(m[0])?.[1] === relId) target = /\bTarget="([^"]*)"/.exec(m[0])?.[1] ?? null;
  }
  if (!target) return out;
  const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
  const sheetXml = await zip.file(path)?.async("string");
  if (!sheetXml) return out;

  for (const m of sheetXml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const [, address, attrs, body] = m;
    if (!addresses.has(address) || !body) continue;
    const type = /\bt="([^"]*)"/.exec(attrs)?.[1];
    let text: string | undefined;
    if (type === "str") text = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    else if (type === "inlineStr") text = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("");
    if (text !== undefined) out.set(address, decodeXml(text));
  }
  return out;
}
