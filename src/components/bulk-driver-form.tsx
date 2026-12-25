"use client";

import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { createBulkDrivers, previewBulkDrivers } from "@/actions/driver-bulk";
import type { DriverCheck, RawDriverRow } from "@/lib/drivers/bulk-add";
import { Button, buttonVariants } from "./ui/button";
import { Table, Td, Th } from "./ui/card";
import { Field, Textarea } from "./ui/form";

type Preview = { rows: RawDriverRow[]; checks: Omit<DriverCheck, "values">[]; ignored: string[] };

// Bulk add drivers in the driver sheet's layout: upload the template or a copy
// of the sheet (or paste rows), "Check rows" to see each row's result, then add
// only the rows that are ready, each with its vehicle assigned. The server
// checks every row again on Add.
export function BulkDriverForm() {
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [pasted, setPasted] = React.useState("");
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [checkedKey, setCheckedKey] = React.useState("");
  const [busy, setBusy] = React.useState<"check" | "add" | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [show, setShow] = React.useState<"all" | "bad">("all");

  const key = `${file ? `${file.name}:${file.size}:${file.lastModified}` : ""}|${pasted}`;
  const fresh = preview !== null && checkedKey === key;
  const good = fresh ? preview!.checks.filter((c) => c.ok) : [];
  const bad = fresh ? preview!.checks.filter((c) => !c.ok) : [];
  const warned = fresh ? preview!.checks.filter((c) => c.ok && c.warnings.length) : [];
  const formData = () => new FormData();

  async function check() {
    setBusy("check");
    setMessage(null);
    const fd = formData();
    if (file) fd.set("file", file);
    else fd.set("pasted", pasted);
    const r = await previewBulkDrivers(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    setPreview(r.data as Preview);
    setCheckedKey(key);
    setShow("all");
  }

  async function add() {
    if (!fresh || !good.length) return;
    if (!window.confirm(`Add ${good.length} driver(s)${bad.length ? ` and skip ${bad.length} row(s) with errors` : ""}?`)) return;
    setBusy("add");
    setMessage(null);
    const fd = formData();
    const okRows = new Set(good.map((c) => c.row));
    fd.set("rows", JSON.stringify(preview!.rows.filter((r) => okRows.has(r.row))));
    const r = await createBulkDrivers(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    setMessage({ ok: true, text: r.message ?? "Drivers added." });
    setPreview(null);
    setFile(null);
    setPasted("");
    router.refresh();
  }

  const listed = fresh ? (show === "bad" ? bad : preview!.checks) : [];

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">1. Get the drivers in</h2>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/drivers/bulk/template" download className={buttonVariants({ variant: "outline" })}>
            <Download className="mr-1.5 h-4 w-4" aria-hidden />
            Download template
          </a>
          <label className={buttonVariants({ variant: "outline" }) + " cursor-pointer"}>
            <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden />
            {file ? "Choose another file" : "Upload the template or the driver sheet (.xlsx / .csv)"}
            <input
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </label>
          {file ? (
            <span className="flex items-center gap-2 rounded-md bg-teal-50 px-2.5 py-1.5 text-sm text-teal-900 ring-1 ring-teal-200">
              {file.name}
              <button type="button" className="text-teal-700 underline" onClick={() => setFile(null)}>
                Remove
              </button>
            </span>
          ) : null}
        </div>
        {!file ? (
          <Field label="...or paste rows from the driver sheet" hint='Copy the header row too, in the "Rental Pro" layout: Owner, Chassis No., Driver ID, ... Driver Name, Mobile Number, Father Name, Married status, Child, Aadhar card, Pan card, City, Refrence, Loan, DOJ Date, Documents. Rows without a driver name are skipped.'>
            <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={5} className="font-mono text-xs" placeholder={"Owner\tChassis No.\tDriver ID\t...\tDriver Name\tMobile Number\t...\nZen Flo\tMD9XXXXXXXXX00001\tD100001\t...\tRamesh Kumar\t9876543210\t..."} />
          </Field>
        ) : null}
      </section>

      <section className="space-y-3 border-t border-border pt-5">
        <h2 className="text-sm font-semibold">2. Check, then add</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={fresh ? "outline" : "default"} onClick={check} disabled={busy !== null || (!file && !pasted.trim())}>
            {busy === "check" ? "Checking..." : fresh ? "Check again" : "Check rows"}
          </Button>
          <Button type="button" onClick={add} disabled={busy !== null || !fresh || !good.length}>
            {busy === "add" ? "Adding..." : `Add ${fresh ? good.length : ""} driver(s)`}
          </Button>
          {preview && !fresh ? <span className="text-sm text-amber-700">Something changed since the last check. Check again before adding.</span> : null}
        </div>
        {message ? (
          <div className={`rounded-md border px-3 py-2 text-sm ${message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
            {message.text}
            {message.ok ? (
              <Link href="/drivers" className="ml-2 font-medium underline">
                Open Driver Management
              </Link>
            ) : null}
          </div>
        ) : null}
      </section>

      {fresh ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> {good.length} ready
            </span>
            <span className="flex items-center gap-1.5 font-medium text-red-700">
              <XCircle className="h-4 w-4" aria-hidden /> {bad.length} will be skipped
            </span>
            {warned.length ? (
              <span className="flex items-center gap-1.5 font-medium text-amber-700">
                <AlertTriangle className="h-4 w-4" aria-hidden /> {warned.length} with a note
              </span>
            ) : null}
            {bad.length ? (
              <span className="ml-auto flex gap-1">
                <Button type="button" size="sm" variant={show === "all" ? "default" : "outline"} onClick={() => setShow("all")}>
                  All rows
                </Button>
                <Button type="button" size="sm" variant={show === "bad" ? "default" : "outline"} onClick={() => setShow("bad")}>
                  Only problems
                </Button>
              </span>
            ) : null}
          </div>
          {preview!.ignored.length ? (
            <p className="text-xs text-muted-foreground">
              Columns not read: {preview!.ignored.join(", ")}. Rename them to the template names if they should be imported.
            </p>
          ) : null}
          <div className="max-h-[32rem] overflow-auto rounded-lg border border-border">
            <Table>
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  <Th className="w-16">Row</Th>
                  <Th>Driver ID</Th>
                  <Th>Name</Th>
                  <Th>Mobile</Th>
                  <Th>Vehicle</Th>
                  <Th>Will be added as</Th>
                  <Th>Result</Th>
                </tr>
              </thead>
              <tbody>
                {listed.map((c) => (
                  <tr key={c.row} className={c.ok ? "" : "bg-red-50/50"}>
                    <Td className="tabular-nums text-muted-foreground">{c.row}</Td>
                    <Td className="font-mono text-xs">{c.driverCode || "-"}</Td>
                    <Td className="text-sm">{c.name || "-"}</Td>
                    <Td className="text-sm tabular-nums">{c.phone || "-"}</Td>
                    <Td className="font-mono text-xs">{c.vehicle || "-"}</Td>
                    <Td className="text-sm">{c.summary || "-"}</Td>
                    <Td className="text-sm">
                      {c.ok ? (
                        <span className="flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Ready
                        </span>
                      ) : (
                        <span className="flex items-start gap-1.5 text-red-700">
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {c.errors.join("; ")}
                        </span>
                      )}
                      {c.warnings.length ? <span className="mt-0.5 block text-xs text-amber-700">{c.warnings.join("; ")}</span> : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
