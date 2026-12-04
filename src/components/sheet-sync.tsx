"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import type { ActionResult } from "@/lib/action";
import type { SheetSyncResult } from "@/lib/import/sheet-sync";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

function describe(r: SheetSyncResult, noun: string) {
  if (!r.ok) return r.error ?? "Sync failed.";
  if (!r.inserted && !r.updated) return `Up to date. ${r.unchanged.toLocaleString("en-IN")} ${noun}s checked, nothing new.`;
  return `${r.inserted} new ${noun}(s) added${r.updated ? `, ${r.updated} updated` : ""}, ${r.unchanged.toLocaleString("en-IN")} unchanged.`;
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

// Sync panel for a Google Sheet source. "action" is the server action that
// runs the sync (vehicles or service tickets).
export function SheetSync({
  last,
  sheetUrl,
  action,
  noun = "vehicle",
  issueHint = "see the list below",
}: {
  last: SheetSyncResult | null;
  sheetUrl: string | null;
  action: (fd: FormData) => Promise<ActionResult>;
  noun?: string;
  issueHint?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<SheetSyncResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const shown = result ?? last;

  async function sync(confirmLarge = false) {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    if (confirmLarge) fd.set("confirm", "1");
    const r = await action(fd);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const data = r.data as SheetSyncResult;
    setResult(data);
    router.refresh();
    if (data.needsConfirm && window.confirm(`${data.error}\n\nApply these changes anyway?`)) void sync(true);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => sync()} disabled={busy}>
          <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} />
          {busy ? "Syncing..." : "Sync now"}
        </Button>
        {sheetUrl ? (
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary hover:underline">
            Open the Google Sheet
          </a>
        ) : null}
        {shown ? (
          <span className="text-sm text-muted-foreground">
            Last sync {when(shown.at)} ({shown.trigger === "auto" ? "automatic" : "manual"})
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">Not synced yet.</span>
        )}
      </div>
      {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      {shown ? (
        <p
          role="status"
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            shown.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800",
          )}
        >
          {describe(shown, noun)}
          {shown.ok && shown.issues ? ` ${shown.issues} row(s) need review: ${issueHint}.` : ""}
        </p>
      ) : null}
    </div>
  );
}
