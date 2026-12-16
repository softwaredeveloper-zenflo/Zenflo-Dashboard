"use client";

import { CheckCircle2, FileSpreadsheet, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { createBulkMovement, previewBulkMovement, readVehicleListFile } from "@/actions/movement-batches";
import { MOVEMENT_TYPE_LABEL, REQUESTABLE_MOVEMENT_TYPES, type HubType } from "@/lib/constants";
import type { BulkCheckRow } from "@/lib/movements/bulk";
import { destinationAllowed } from "@/lib/rules";
import { Button, buttonVariants } from "./ui/button";
import { Table, Td, Th } from "./ui/card";
import { Field, Input, Select, Textarea } from "./ui/form";

type Type = (typeof REQUESTABLE_MOVEMENT_TYPES)[number];

const HINT: Record<Type, string> = {
  hub_to_hub: "From any hub to a Zenflo hub or Mega hub. Vehicles at the Plant are skipped.",
  plant_to_operation: "Every vehicle must be at the Plant; goes to a Zenflo hub or Mega hub.",
  plant_to_leasing: "Every vehicle must be at the Plant; goes to a client hub. Renting vehicles are skipped.",
  operation_to_megahub: "Vehicles in operations go to a Mega hub.",
  megahub_to_operation: "Every vehicle must be at a Mega hub; goes back to a Zenflo hub for operations.",
  client_to_zenflo_hub: "Every vehicle must be at a client hub; comes back to a Zenflo hub or Mega hub.",
};

// Bulk movement: many vehicles, one set of details. "Check vehicles" shows,
// line by line, which can move and why not; only the valid ones are submitted.
export function BulkMovementForm({ cities, hubs }: { cities: { id: string; name: string }[]; hubs: { id: string; cityId: string; name: string; hubType: HubType }[] }) {
  const router = useRouter();
  const [list, setList] = React.useState("");
  const [type, setType] = React.useState<Type | "">("");
  const [toCityId, setToCityId] = React.useState("");
  const [toHubId, setToHubId] = React.useState("");
  const [rows, setRows] = React.useState<BulkCheckRow[] | null>(null);
  const [checkedKey, setCheckedKey] = React.useState("");
  const [busy, setBusy] = React.useState<"file" | "check" | "submit" | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const fits = (h: { hubType: HubType }) => !type || destinationAllowed(type, h.hubType);
  const destCities = cities.filter((c) => hubs.some((h) => h.cityId === c.id && fits(h)));
  const destHubs = hubs.filter((h) => h.cityId === toCityId && fits(h));
  const count = list.split(/[\n,;\t]+/).filter((s) => s.replace(/[\s-]+/g, "").length >= 4).length;
  // The preview is only valid for exactly what was checked.
  const key = `${list}|${type}|${toCityId}|${toHubId}`;
  const fresh = rows !== null && checkedKey === key;
  const good = fresh ? rows!.filter((r) => r.ok) : [];
  const bad = fresh ? rows!.filter((r) => !r.ok) : [];

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("file");
    setMessage(null);
    const fd = new FormData();
    fd.set("file", file);
    const r = await readVehicleListFile(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    const d = r.data as { text: string; count: number; column: string };
    setList((cur) => (cur.trim() ? `${cur.trim()}\n${d.text}` : d.text));
    setMessage({ ok: true, text: `${d.count} number(s) added from "${file.name}" (${d.column}).` });
  }

  async function check() {
    setBusy("check");
    setMessage(null);
    const fd = new FormData(formRef.current!);
    const r = await previewBulkMovement(fd);
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    setRows((r.data as { rows: BulkCheckRow[] }).rows);
    setCheckedKey(key);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!fresh) return check();
    if (!good.length) return;
    if (!window.confirm(`Send ${good.length} movement request(s) for approval?${bad.length ? ` ${bad.length} line(s) will be left out.` : ""}`)) return;
    setBusy("submit");
    setMessage(null);
    const r = await createBulkMovement(new FormData(e.currentTarget));
    setBusy(null);
    if (!r.ok) return setMessage({ ok: false, text: r.error });
    if (r.redirectTo) router.push(r.redirectTo);
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-6">
      <div className="rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">1. Vehicles</p>
          <label className={buttonVariants({ variant: "outline", size: "sm" }) + " cursor-pointer"}>
            <FileSpreadsheet className="h-4 w-4" />
            {busy === "file" ? "Reading..." : "Upload Excel / CSV"}
            <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" onChange={onFile} disabled={busy !== null} />
          </label>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Paste chassis or registration numbers, one per line (or separated by commas). An uploaded file uses its &quot;Chassis&quot; or &quot;Registration&quot; column.
        </p>
        <Textarea
          name="vehicles"
          value={list}
          onChange={(e) => setList(e.target.value)}
          rows={7}
          placeholder={"MD9ZNSYV25A624025\nMD9ZNSYV25A624026\nDL4EC3052"}
          className="mt-3 font-mono text-sm"
        />
        <p className="mt-1 text-xs text-muted-foreground">{count} line(s) · up to 300 per bulk request</p>
      </div>

      <div className="space-y-4 rounded-lg border border-border p-4">
        <p className="text-sm font-semibold">2. Movement details (same for every vehicle)</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Movement type" required hint={type ? HINT[type] : undefined}>
            <Select
              name="movementType"
              value={type}
              onChange={(e) => {
                setType(e.target.value as Type);
                setToCityId("");
                setToHubId("");
              }}
              required
            >
              <option value="">Select</option>
              {REQUESTABLE_MOVEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Destination city" required>
            <Select
              name="toCityId"
              value={toCityId}
              onChange={(e) => {
                setToCityId(e.target.value);
                setToHubId("");
              }}
              required
            >
              <option value="">Select</option>
              {destCities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Destination hub" required>
            <Select name="toHubId" value={toHubId} onChange={(e) => setToHubId(e.target.value)} disabled={!toCityId} required>
              <option value="">{toCityId ? "Select" : "Select a city first"}</option>
              {destHubs.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Proposed movement date" required>
            <Input type="date" name="proposedDate" required />
          </Field>
          <Field label="Cost per vehicle (₹)" required hint="Enter 0 if there is no cost">
            <Input name="estimatedCost" inputMode="decimal" placeholder="0" required pattern="\d{1,9}(\.\d{1,2})?" />
          </Field>
          <Field label="Purpose of movement" required>
            <Input name="purpose" required maxLength={300} placeholder="e.g. Client deployment" />
          </Field>
        </div>
        <Field label="Reason for movement" required>
          <Textarea name="reason" required maxLength={1000} />
        </Field>
        <Field label="Additional remarks">
          <Textarea name="remarks" maxLength={1000} />
        </Field>
      </div>

      {fresh ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="flex flex-wrap items-center gap-4 border-b border-border bg-muted/40 px-4 py-3 text-sm">
            <span className="font-semibold">3. Check result</span>
            <span className="flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> {good.length} can move
            </span>
            {bad.length ? (
              <span className="flex items-center gap-1.5 text-red-700">
                <XCircle className="h-4 w-4" /> {bad.length} will be left out
              </span>
            ) : null}
          </div>
          <div className="max-h-[28rem] overflow-y-auto">
            <Table>
              <thead className="sticky top-0 z-[1]">
                <tr>
                  <Th>#</Th>
                  <Th>Typed</Th>
                  <Th>Vehicle</Th>
                  <Th>Now at</Th>
                  <Th>Result</Th>
                </tr>
              </thead>
              <tbody>
                {[...bad, ...good].map((r, i) => (
                  <tr key={`${r.ref}-${i}`} className={r.ok ? undefined : "bg-red-50/60"}>
                    <Td className="text-muted-foreground">{i + 1}</Td>
                    <Td className="font-mono text-xs">{r.ref}</Td>
                    <Td>
                      {r.chassisNo ? (
                        <>
                          <span className="font-mono text-xs">{r.chassisNo}</span>
                          <span className="block text-xs text-muted-foreground">{r.registrationNo ?? "Not registered"}</span>
                        </>
                      ) : (
                        "-"
                      )}
                    </Td>
                    <Td className="text-sm">{[r.fromCity, r.fromHub].filter(Boolean).join(" / ") || "-"}</Td>
                    <Td className="text-sm">
                      {r.ok ? <span className="font-medium text-emerald-700">Ready</span> : <span className="text-red-700">{r.problem}</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      ) : rows ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">The list or destination changed since the last check. Check the vehicles again.</p>
      ) : null}

      {message ? (
        <p className={`rounded-md border px-3 py-2 text-sm ${message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={check} disabled={busy !== null || !count || !type || !toHubId}>
          {busy === "check" ? "Checking..." : "Check vehicles"}
        </Button>
        <Button type="submit" disabled={busy !== null || !fresh || !good.length}>
          {busy === "submit" ? "Submitting..." : fresh ? `Submit ${good.length} vehicle(s) for approval` : "Submit for approval"}
        </Button>
        <Link href="/movements" className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
