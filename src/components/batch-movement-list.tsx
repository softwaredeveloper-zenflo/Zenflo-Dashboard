"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { confirmArrivalsBulk, decideMovementsBulk, dispatchMovementsBulk } from "@/actions/movement-batches";
import { MOVEMENT_STATUS_LABEL, type MovementStatus } from "@/lib/constants";
import { Button } from "./ui/button";
import { StatusBadge, Table, Td, Th } from "./ui/card";

export type BatchRow = {
  id: string;
  no: string;
  chassisNo: string;
  registrationNo: string | null;
  from: string;
  driver: string | null;
  status: MovementStatus;
};

type Action = "approve" | "reject" | "dispatch" | "arrive";
const NEEDS: Record<Action, MovementStatus> = { approve: "pending_approval", reject: "pending_approval", dispatch: "approved", arrive: "in_transit" };

// The vehicles in one bulk request. Tick rows (or use "select all at this
// stage") and act on them together. Each button only touches rows at the
// right stage; the server checks this again.
export function BatchMovementList({ batchId, rows, canDecide, canEdit }: { batchId: string; rows: BatchRow[]; canDecide: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  React.useEffect(() => setSelected(new Set()), [rows]);

  const actionable = (r: BatchRow) =>
    (canDecide && r.status === "pending_approval") || (canEdit && (r.status === "approved" || r.status === "in_transit"));
  const picked = rows.filter((r) => selected.has(r.id));
  const at = (s: MovementStatus) => picked.filter((r) => r.status === s);
  const count = (s: MovementStatus) => rows.filter((r) => r.status === s).length;

  function toggle(id: string) {
    setSelected((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function selectStage(s: MovementStatus) {
    setSelected(new Set(rows.filter((r) => r.status === s).map((r) => r.id)));
  }

  async function act(action: Action) {
    const targets = at(NEEDS[action]);
    if (!targets.length) return;
    const label = { approve: "Approve", reject: "Reject", dispatch: "Record dispatch for", arrive: "Confirm arrival of" }[action];
    let reason = "";
    if (action === "reject") {
      reason = window.prompt(`Reason for rejecting ${targets.length} request(s):`)?.trim() ?? "";
      if (!reason) return;
    } else if (!window.confirm(`${label} ${targets.length} vehicle(s)?`)) return;
    setBusy(true);
    setMessage(null);
    const fd = new FormData();
    for (const r of targets) fd.append("movementId", r.id);
    fd.set("batchId", batchId);
    let res;
    if (action === "approve" || action === "reject") {
      fd.set("decision", action === "approve" ? "approved" : "rejected");
      fd.set("reason", reason);
      res = await decideMovementsBulk(fd);
    } else if (action === "dispatch") res = await dispatchMovementsBulk(fd);
    else res = await confirmArrivalsBulk(fd);
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: res.message ?? "Done." } : { ok: false, text: res.error });
    if (res.ok) router.refresh();
  }

  const quick: { s: MovementStatus; show: boolean; text: string }[] = [
    { s: "pending_approval", show: canDecide, text: "Select all awaiting approval" },
    { s: "approved", show: canEdit, text: "Select all approved" },
    { s: "in_transit", show: canEdit, text: "Select all in transit" },
  ];

  return (
    <div>
      {canDecide || canEdit ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-card/95 px-4 py-2.5 backdrop-blur">
          {quick
            .filter((q) => q.show && count(q.s))
            .map((q) => (
              <Button key={q.s} type="button" size="sm" variant="outline" onClick={() => selectStage(q.s)} disabled={busy}>
                {q.text} ({count(q.s)})
              </Button>
            ))}
          {picked.length ? (
            <>
              <span className="ml-1 text-sm font-medium">{picked.length} selected</span>
              {canDecide && at("pending_approval").length ? (
                <>
                  <Button type="button" size="sm" onClick={() => act("approve")} disabled={busy}>
                    Approve {at("pending_approval").length}
                  </Button>
                  <Button type="button" size="sm" variant="destructive" onClick={() => act("reject")} disabled={busy}>
                    Reject {at("pending_approval").length}
                  </Button>
                </>
              ) : null}
              {canEdit && at("approved").length ? (
                <Button type="button" size="sm" onClick={() => act("dispatch")} disabled={busy}>
                  Dispatch {at("approved").length}
                </Button>
              ) : null}
              {canEdit && at("in_transit").length ? (
                <Button type="button" size="sm" onClick={() => act("arrive")} disabled={busy}>
                  Confirm arrival of {at("in_transit").length}
                </Button>
              ) : null}
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={busy}>
                Clear
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {message ? (
        <p className={`mx-4 mt-3 rounded-md border px-3 py-2 text-sm ${message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>{message.text}</p>
      ) : null}
      <Table>
        <thead>
          <tr>
            <Th className="w-10" />
            <Th>Request</Th>
            <Th>Vehicle</Th>
            <Th>From</Th>
            <Th>Driver</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={selected.has(r.id) ? "bg-teal-50/60" : "hover:bg-muted/40"}>
              <Td>
                {actionable(r) ? (
                  <input type="checkbox" className="h-4 w-4 accent-teal-600" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.no}`} />
                ) : null}
              </Td>
              <Td className="whitespace-nowrap">
                <Link href={`/movements/${r.id}`} className="font-medium text-primary hover:underline">
                  {r.no}
                </Link>
              </Td>
              <Td>
                <span className="font-mono text-xs">{r.chassisNo}</span>
                <span className="block text-xs text-muted-foreground">{r.registrationNo ?? "Not registered"}</span>
              </Td>
              <Td className="text-sm">{r.from}</Td>
              <Td className="text-sm">{r.driver ?? "None"}</Td>
              <Td>
                <StatusBadge value={r.status} label={MOVEMENT_STATUS_LABEL[r.status]} />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
