"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { importVehicles, type ImportPreview } from "@/actions/vehicles";
import { Button } from "./ui/button";
import { Badge, Table, Td, Th } from "./ui/card";
import { Input } from "./ui/form";

export function ImportForm() {
  const router = useRouter();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState<null | "preview" | "commit">(null);
  const [error, setError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<ImportPreview | null>(null);

  async function runImport(mode: "preview" | "commit") {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Choose an Excel (.xlsx) file first.");
      return;
    }
    if (mode === "commit" && !window.confirm("Import these vehicles into the platform? Chassis numbers that already exist are skipped, not overwritten.")) return;
    setBusy(mode);
    setError(null);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("mode", mode);
    const r = await importVehicles(fd);
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setPreview(r.data as ImportPreview);
    if (mode === "commit") router.refresh();
  }

  const s = preview?.summary;
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input ref={fileRef} type="file" accept=".xlsx" className="h-auto py-1.5 sm:max-w-md" onChange={() => setPreview(null)} />
        <Button type="button" variant="outline" onClick={() => runImport("preview")} disabled={busy !== null}>
          {busy === "preview" ? "Checking..." : "1. Check file"}
        </Button>
        <Button type="button" onClick={() => runImport("commit")} disabled={busy !== null || !preview || !!preview.committed}>
          {busy === "commit" ? "Importing..." : "2. Import"}
        </Button>
      </div>
      {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

      {preview && s ? (
        <div className="space-y-4">
          {preview.committed ? (
            <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              Imported {preview.committed.inserted} vehicles. {preview.committed.skippedExisting} already existed and were skipped.
            </p>
          ) : (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">Nothing has been saved yet. Review the figures and issues below, then press Import.</p>
          )}
          <p className="text-sm text-muted-foreground">Sheet read: {preview.sheetName}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["Vehicles in file", s.total],
                ["Registered", s.registered],
                ["Not registered", s.notRegistered],
                ["Number needs review", s.needsReview],
                ["Deployed", s.deployed],
                ["Deployed - Renting", s.deployedRenting],
                ["Deployed - Leasing", s.deployedLeasing],
                ["Idle", s.idle],
                ["Idle - Fit", s.idleFit],
                ["Idle - Unfit", s.idleUnfit],
              ] as [string, number][]
            ).map(([label, value]) => (
              <div key={label} className="rounded-md border border-border p-3">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-xl font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold">Issues ({preview.issues.length})</p>
            {preview.issues.length === 0 ? (
              <p className="text-sm text-muted-foreground">No issues found.</p>
            ) : (
              <div className="rounded-md border border-border">
                <Table>
                  <thead>
                    <tr>
                      <Th>Excel row</Th>
                      <Th>Chassis no.</Th>
                      <Th>Type</Th>
                      <Th>What to correct</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.issues.map((i, n) => (
                      <tr key={n}>
                        <Td>{i.rowNumber ?? "-"}</Td>
                        <Td className="font-mono text-xs">{i.chassisNo ?? "-"}</Td>
                        <Td>
                          <Badge tone={i.severity === "error" ? "red" : "amber"}>{i.severity === "error" ? "Skipped" : "Review"}</Badge>
                        </Td>
                        <Td>{i.message}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
