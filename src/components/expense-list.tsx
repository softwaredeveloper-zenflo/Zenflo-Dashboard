"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { decideExpenses } from "@/actions/expenses";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { StatusBadge, Table, Td, Th } from "./ui/card";

export type ExpenseRow = {
  id: string;
  submittedAt: string;
  expenseDate: string | null;
  city: string | null;
  hubName: string | null;
  category: string | null;
  subCategory: string | null;
  amount: string | null;
  amountText: string | null;
  amountNeedsReview: boolean;
  amName: string | null;
  submitterEmail: string | null;
  status: "pending" | "approved" | "rejected";
  invoiceUrl: string | null;
};

const inr = (v: string | null) => (v === null ? null : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
const day = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-");

// Expense table. The expense approver can tick pending rows and approve or
// reject them together; everyone else sees a read-only list.
export function ExpenseList({ rows, canDecide }: { rows: ExpenseRow[]; canDecide: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const pending = rows.filter((r) => r.status === "pending");
  const allPicked = pending.length > 0 && pending.every((r) => selected.has(r.id));

  React.useEffect(() => setSelected(new Set()), [rows]);

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function run(decision: "approved" | "rejected") {
    let note = "";
    if (decision === "rejected") {
      note = window.prompt(`Reason for rejecting ${selected.size} expense(s):`)?.trim() ?? "";
      if (!note) return;
    } else if (!window.confirm(`Approve ${selected.size} expense(s)?`)) return;
    setBusy(true);
    setMessage(null);
    const fd = new FormData();
    for (const id of selected) fd.append("expenseId", id);
    fd.set("decision", decision);
    fd.set("note", note);
    const r = await decideExpenses(fd);
    setBusy(false);
    setMessage(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  }

  return (
    <div>
      {canDecide && selected.size > 0 ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-3 border-b border-teal-200 bg-teal-50/95 px-4 py-2.5 backdrop-blur">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <Button type="button" size="sm" onClick={() => run("approved")} disabled={busy}>
            Approve selected
          </Button>
          <Button type="button" size="sm" variant="destructive" onClick={() => run("rejected")} disabled={busy}>
            Reject selected
          </Button>
          <button type="button" onClick={() => setSelected(new Set())} className="text-sm text-muted-foreground hover:underline">
            Clear
          </button>
        </div>
      ) : null}
      {message ? (
        <p role="status" className={cn("mx-4 mt-3 rounded-md border px-3 py-2 text-sm", message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800")}>
          {message.text}
        </p>
      ) : null}
      <Table>
        <thead>
          <tr>
            {canDecide ? (
              <Th className="w-8">
                <input
                  type="checkbox"
                  aria-label="Select all pending expenses on this page"
                  checked={allPicked}
                  disabled={!pending.length}
                  onChange={(e) => setSelected(e.target.checked ? new Set(pending.map((r) => r.id)) : new Set())}
                  className="h-4 w-4 accent-teal-600"
                />
              </Th>
            ) : null}
            <Th>Expense date</Th>
            <Th>City / Hub</Th>
            <Th>Category</Th>
            <Th className="text-right">Amount</Th>
            <Th>Area manager</Th>
            <Th>Submitted by</Th>
            <Th>Status</Th>
            <Th>Invoice</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cn(selected.has(r.id) && "bg-teal-50/60")}>
              {canDecide ? (
                <Td>
                  <input
                    type="checkbox"
                    aria-label="Select expense"
                    checked={selected.has(r.id)}
                    disabled={r.status !== "pending"}
                    onChange={() => toggle(r.id)}
                    className="h-4 w-4 accent-teal-600 disabled:opacity-30"
                  />
                </Td>
              ) : null}
              <Td className="whitespace-nowrap">
                <Link href={`/expenses/${r.id}`} className="font-medium text-primary hover:underline">
                  {day(r.expenseDate ?? r.submittedAt)}
                </Link>
              </Td>
              <Td>
                <span className="block">{r.city ?? "-"}</span>
                <span className="block text-xs text-muted-foreground">{r.hubName ?? ""}</span>
              </Td>
              <Td>
                <span className="block">{r.category ?? "-"}</span>
                {r.subCategory ? <span className="block text-xs text-muted-foreground">{r.subCategory}</span> : null}
              </Td>
              <Td className="whitespace-nowrap text-right font-semibold tabular-nums">
                {inr(r.amount) ?? <span className="font-normal text-amber-700" title={r.amountText ?? ""}>Check: {r.amountText ?? "blank"}</span>}
              </Td>
              <Td>{r.amName ?? "-"}</Td>
              <Td className="max-w-[12rem] truncate text-xs" title={r.submitterEmail ?? ""}>
                {r.submitterEmail ?? "-"}
              </Td>
              <Td>
                <StatusBadge value={r.status} />
              </Td>
              <Td>
                {r.invoiceUrl ? (
                  <a href={r.invoiceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                    View <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="text-xs text-amber-700">Missing</span>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
