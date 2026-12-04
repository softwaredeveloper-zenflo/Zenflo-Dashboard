import { inArray } from "drizzle-orm";
import ExcelJS from "exceljs";
import { db } from "@/db";
import { cities, hubs, users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import type { Module } from "@/lib/constants";
import { can } from "@/lib/permissions";
import type { SessionUser } from "@/lib/auth";

// Shared Excel download used by every module's /<module>/export route.
// One sheet of data (bold frozen header, auto-filter, sensible widths) and an
// "About" sheet saying who exported it, when, and with which filters.

export const EXPORT_MAX_ROWS = 100_000;

type Cell = string | number | Date | null | undefined;
export type Col<T> = {
  header: string;
  value: (row: T) => Cell;
  // money: ₹ with thousands separators; date: dd-mmm-yyyy; datetime adds time.
  type?: "text" | "number" | "money" | "date" | "datetime";
  width?: number;
};
export type SheetSpec<T> = { name: string; cols: Col<T>[]; rows: T[] };

const FORMAT: Record<string, string | undefined> = {
  number: "#,##0",
  money: '"₹"#,##,##0',
  date: "dd-mmm-yyyy",
  datetime: "dd-mmm-yyyy hh:mm",
};

// Dates in the DB come back as "YYYY-MM-DD" strings (date columns) or Date
// objects (timestamps). Excel needs real Dates to sort and filter properly.
function toDate(v: Cell): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return v;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00Z`);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Timestamps are shown in India time; Excel has no time zones, so shift.
const IST_MS = 330 * 60 * 1000;

function addSheet<T>(wb: ExcelJS.Workbook, spec: SheetSpec<T>) {
  const ws = wb.addWorksheet(spec.name.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = spec.cols.map((c) => ({
    header: c.header,
    width: c.width ?? Math.min(40, Math.max(12, c.header.length + 4)),
    style: FORMAT[c.type ?? ""] ? { numFmt: FORMAT[c.type ?? ""] } : {},
  }));
  for (const r of spec.rows) {
    ws.addRow(
      spec.cols.map((c) => {
        const v = c.value(r);
        if (c.type === "date") return toDate(v);
        if (c.type === "datetime") {
          const d = toDate(v);
          return d ? new Date(d.getTime() + IST_MS) : null;
        }
        if (c.type === "number" || c.type === "money") {
          if (v == null || v === "") return null;
          const n = Number(v);
          return Number.isFinite(n) ? n : String(v);
        }
        return v == null ? "" : v instanceof Date ? v : String(v);
      }),
    );
  }
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  head.alignment = { vertical: "middle" };
  head.height = 20;
  if (spec.cols.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: spec.cols.length } };
}

export async function xlsxResponse(opts: {
  filename: string;
  sheets: SheetSpec<any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  user: SessionUser;
  title: string;
  filters?: Record<string, string>;
  truncated?: boolean;
}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Zenflo";
  wb.created = new Date();
  for (const s of opts.sheets) addSheet(wb, s);

  const about = wb.addWorksheet("About");
  about.columns = [{ width: 22 }, { width: 60 }];
  const now = new Date(Date.now() + IST_MS).toISOString().slice(0, 16).replace("T", " ");
  const lines: [string, string][] = [
    ["Report", opts.title],
    ["Exported by", `${opts.user.fullName} (${opts.user.email})`],
    ["Exported at (IST)", now],
    ...opts.sheets.map((s): [string, string] => [`Rows in "${s.name}"`, s.rows.length.toLocaleString("en-IN")]),
  ];
  const active = await readableFilters(opts.filters ?? {});
  lines.push(["Filters", active.length ? active.map(([k, v]) => `${k}: ${v}`).join("; ") : "None (all records)"]);
  if (opts.truncated) lines.push(["Note", `Only the first ${EXPORT_MAX_ROWS.toLocaleString("en-IN")} rows were exported. Narrow the filters to get the rest.`]);
  for (const l of lines) about.addRow(l);
  about.getColumn(1).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  const day = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
  const name = `${opts.filename}-${day}.xlsx`;
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

// Filter values as people read them: ids of cities, hubs and users become
// their names; empty filters are dropped.
async function readableFilters(filters: Record<string, string>): Promise<[string, string][]> {
  const active = Object.entries(filters).filter(([, v]) => v);
  const ids = active.map(([, v]) => v).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
  if (!ids.length) return active;
  const [c, h, u] = await Promise.all([
    db.select({ id: cities.id, name: cities.name }).from(cities).where(inArray(cities.id, ids)),
    db.select({ id: hubs.id, name: hubs.name }).from(hubs).where(inArray(hubs.id, ids)),
    db.select({ id: users.id, name: users.fullName }).from(users).where(inArray(users.id, ids)),
  ]);
  const names = new Map([...c, ...h, ...u].map((x) => [x.id, x.name]));
  return active.map(([k, v]) => [k, names.get(v) ?? v]);
}

// Signed-in user with Export permission on the module (Admins always), or a
// plain-text error response to return instead.
export async function exportUser(module: Module | "admin"): Promise<SessionUser | Response> {
  const user = await getSessionUser();
  if (!user) return new Response("Your session has expired. Please sign in again.", { status: 401 });
  const ok = module === "admin" ? user.role === "admin" : can(user, module, "export");
  if (!ok) return new Response("You do not have permission to download this data. Ask an Admin to give you Export access.", { status: 403 });
  return user;
}

// URLSearchParams -> the plain record the pages' filter helpers take.
export function paramsOf(req: Request): Record<string, string | string[] | undefined> {
  const out: Record<string, string> = {};
  new URL(req.url).searchParams.forEach((v, k) => (out[k] = v));
  return out;
}
