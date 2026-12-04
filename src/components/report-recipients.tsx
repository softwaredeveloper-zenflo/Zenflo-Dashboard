"use client";

import { Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { saveDailyReportSettings } from "@/actions/reports";
import { REPORT_ROLES, type ReportRole } from "@/lib/constants";
import { ActionForm, SubmitButton } from "./action-form";
import { Button } from "./ui/button";
import { Field, Input, Select } from "./ui/form";

type Row = { key: number; name: string; role: ReportRole; email: string };

// Settings > Daily report: who gets the end-of-day email, and when.
export function ReportRecipients({
  initial,
  time,
  enabled,
}: {
  initial: { name: string; role: ReportRole; email: string }[];
  time: string;
  enabled: boolean;
}) {
  const [rows, setRows] = React.useState<Row[]>(() =>
    initial.length ? initial.map((r, i) => ({ ...r, key: i })) : REPORT_ROLES.filter((role) => role !== "Other").map((role, i) => ({ key: i, name: "", role, email: "" })),
  );
  // Start after the highest key already used, so a new row never repeats one.
  const nextKey = React.useRef(rows.reduce((m, r) => Math.max(m, r.key), -1) + 1);
  const add = () => setRows((r) => [...r, { key: nextKey.current++, name: "", role: "Other", email: "" }]);
  const remove = (key: number) => setRows((r) => r.filter((x) => x.key !== key));

  return (
    <ActionForm action={saveDailyReportSettings} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Send every day at (India time)" required>
          <Input type="time" name="time" defaultValue={time} required />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={enabled} className="h-4 w-4 accent-teal-600" />
          Send the report automatically
        </label>
      </div>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-3 py-2 font-medium">Email</th>
              <th className="w-10 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="px-2 py-1.5">
                  <Input name="name" defaultValue={r.name} placeholder="e.g. Ankit Chauhan" aria-label="Name" className="h-8" />
                </td>
                <td className="px-2 py-1.5">
                  <Select name="role" defaultValue={r.role} aria-label="Role" className="h-8 py-0">
                    {REPORT_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="px-2 py-1.5">
                  <Input name="email" type="email" defaultValue={r.email} placeholder="name@zenflosolutions.com" aria-label="Email" className="h-8 min-w-[14rem]" />
                </td>
                <td className="px-2 py-1.5 text-right">
                  <Button type="button" variant="ghost" size="icon" onClick={() => remove(r.key)} aria-label="Remove this person" title="Remove">
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={add}>
          <Plus className="h-4 w-4" /> Add person
        </Button>
        <SubmitButton>Save daily report settings</SubmitButton>
      </div>
      <p className="text-xs text-muted-foreground">Rows left without an email are ignored. Each person gets their own copy, addressed by name.</p>
    </ActionForm>
  );
}
