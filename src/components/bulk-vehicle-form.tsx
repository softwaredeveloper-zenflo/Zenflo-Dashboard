"use client";

import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { createBulkVehicles, previewBulkVehicles } from "@/actions/vehicle-bulk";
import { BUSINESS_MODELS, BUSINESS_MODEL_LABEL, CATEGORIES, CATEGORY_LABEL, CONDITIONS, CONDITION_LABEL, DEPLOYMENT_LABEL, DEPLOYMENT_STATUSES } from "@/lib/constants";
import type { BulkCheck, RawBulkRow } from "@/lib/vehicles/bulk-add";
import { Button, buttonVariants } from "./ui/button";
import { Table, Td, Th } from "./ui/card";
import { Field, Select, Textarea } from "./ui/form";

type Preview = { rows: RawBulkRow[]; checks: Omit<BulkCheck, "values">[]; ignored: string[]; matched: string[] };
const EMPTY_DEFAULTS = { cityId: "", hubId: "", category: "", variant: "", businessModel: "", deploymentStatus: "", condition: "" };

// Bulk add vehicles: upload the template (or paste rows from Excel), pick
// defaults for blank cells, "Check rows" to see each row's result, then add
// only the rows that are ready. The server checks every row again on Add.
export function BulkVehicleForm({ cities, hubs }: { cities: { id: string; name: string }[]; hubs: { id: string; cityId: string; name: string }[] }) {
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [pasted, setPasted] = React.useState("");
  const [d, setD] = React.useState(EMPTY_DEFAULTS);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [checkedKey, setCheckedKey] = React.useState("");
  const [busy, setBusy] = React.useState<"check" | "add" | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [show, setShow] = React.useState<"all" | "bad">("all");

  const key = `${file ? `${file.name}:${file.size}:${file.lastModified}` : ""}|${pasted}|${JSON.stringify(d)}`;
  const fresh = preview !== null && checkedKey === key;
  const good = fresh ? preview!.checks.filter((c) => c.ok) : [];
  const bad = fresh ? preview!.checks.filter((c) => !c.ok) : [];
  const warned = fresh ? preview!.checks.filter((c) => c.ok && c.warnings.length) : [];
  const set = (k: keyof typeof EMPTY_DEFAULTS) => (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) =>
    setD((cur) => ({ ...cur, [k]: e.target.value, ...(k === "cityId" ? { hubId: "" } : {}) }));

  function formData() {
    const fd = new FormData();
    for (const [k, v] of Object.entries(d)) fd.set(k, v);
    return fd;
  }

  async function check() {
    setBusy("check");
    setMessage(null);
    const fd = formData();
    if (file) fd.set("file", file);
    else fd.set("pasted", pasted);
    const r = await previewBulkVehicles(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    setPreview(r.data as Preview);
    setCheckedKey(key);
    setShow("all");
  }

  async function add() {
    if (!fresh || !good.length) return;
    if (!window.confirm(`Add ${good.length} vehicle(s)${bad.length ? ` and skip ${bad.length} row(s) with errors` : ""}?`)) return;
    setBusy("add");
    setMessage(null);
    const fd = formData();
    const okRows = new Set(good.map((c) => c.row));
    fd.set("rows", JSON.stringify(preview!.rows.filter((r) => okRows.has(r.row))));
    const r = await createBulkVehicles(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    setMessage({ ok: true, text: r.message ?? "Vehicles added." });
    setPreview(null);
    setFile(null);
    setPasted("");
    router.refresh();
  }

  const cityHubs = hubs.filter((h) => h.cityId === d.cityId);
  const listed = fresh ? (show === "bad" ? bad : preview!.checks) : [];

  return (
    <div className="space-y-6">
      {/* Step 1 */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">1. Get the vehicles in</h2>
        <div className="flex flex-wrap items-center gap-2">
          <a href="/vehicles/bulk/template" download className={buttonVariants({ variant: "outline" })}>
            <Download className="mr-1.5 h-4 w-4" aria-hidden />
            Download template
          </a>
          <label className={buttonVariants({ variant: "outline" }) + " cursor-pointer"}>
            <FileSpreadsheet className="mr-1.5 h-4 w-4" aria-hidden />
            {file ? "Choose another file" : "Upload filled template (.xlsx / .csv)"}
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
          <Field label="...or paste rows from Excel" hint="Copy the header row too. Columns are matched by name, so the Master Tracker (2W Rental Pro or 3W) works as it is: Chassis No., Vehicle No., Variant, Deployment Status, Billing Module, City, Parking / Hub, Fit / Unfit, ...">
            <Textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={5} className="font-mono text-xs" placeholder={"Chassis No.\tRegistration No.\tVariant\tCity\tHub\nMD9ZNSYV24L000001\t\tBox\tNoida\tSector 63"} />
          </Field>
        ) : null}
      </section>

      {/* Step 2 */}
      <section className="space-y-3 border-t border-border pt-5">
        <div>
          <h2 className="text-sm font-semibold">2. Defaults for blank cells</h2>
          <p className="text-sm text-muted-foreground">Used only where a row leaves that column empty. A value in the row always wins.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="City">
            <Select value={d.cityId} onChange={set("cityId")}>
              <option value="">No default</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Hub">
            <Select value={d.hubId} onChange={set("hubId")} disabled={!d.cityId}>
              <option value="">{d.cityId ? "No default" : "Pick a city first"}</option>
              {cityHubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Category">
            <Select value={d.category} onChange={set("category")}>
              <option value="">No default</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Variant">
            <Select value={d.variant} onChange={set("variant")}>
              <option value="">No default</option>
              <option value="Box">Box</option>
              <option value="Loader">Loader</option>
            </Select>
          </Field>
          <Field label="Business model">
            <Select value={d.businessModel} onChange={set("businessModel")}>
              <option value="">No default</option>
              {BUSINESS_MODELS.map((b) => (
                <option key={b} value={b}>
                  {BUSINESS_MODEL_LABEL[b]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Deployment">
            <Select value={d.deploymentStatus} onChange={set("deploymentStatus")}>
              <option value="">No default</option>
              {DEPLOYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {DEPLOYMENT_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Condition">
            <Select value={d.condition} onChange={set("condition")}>
              <option value="">No default</option>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>

      {/* Step 3 */}
      <section className="space-y-3 border-t border-border pt-5">
        <h2 className="text-sm font-semibold">3. Check, then add</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={fresh ? "outline" : "default"} onClick={check} disabled={busy !== null || (!file && !pasted.trim())}>
            {busy === "check" ? "Checking..." : fresh ? "Check again" : "Check rows"}
          </Button>
          <Button type="button" onClick={add} disabled={busy !== null || !fresh || !good.length}>
            {busy === "add" ? "Adding..." : `Add ${fresh ? good.length : ""} vehicle(s)`}
          </Button>
          {preview && !fresh ? <span className="text-sm text-amber-700">Something changed since the last check. Check again before adding.</span> : null}
        </div>
        {message ? (
          <div className={`rounded-md border px-3 py-2 text-sm ${message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
            {message.text}
            {message.ok ? (
              <Link href="/vehicles" className="ml-2 font-medium underline">
                Open Vehicle Management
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
                  <Th>Chassis no.</Th>
                  <Th>Registration</Th>
                  <Th>Will be added as</Th>
                  <Th>Result</Th>
                </tr>
              </thead>
              <tbody>
                {listed.map((c) => (
                  <tr key={c.row} className={c.ok ? "" : "bg-red-50/50"}>
                    <Td className="tabular-nums text-muted-foreground">{c.row}</Td>
                    <Td className="font-mono text-xs">{c.chassisNo || "-"}</Td>
                    <Td className="text-sm">{c.registrationNo ?? <span className="text-muted-foreground">Not registered</span>}</Td>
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
