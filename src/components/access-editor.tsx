"use client";

import { ShieldCheck, UserRound } from "lucide-react";
import * as React from "react";
import { ACTIONS, MODULES, MODULE_LABEL, type Action, type Module } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Table, Td, Th } from "./ui/card";

const ACTION_LABEL: Record<Action, string> = { view: "View", create: "Create", edit: "Edit / update", export: "Export" };

type Grid = Record<Module, Record<Action, boolean>>;

const PRESETS: { label: string; hint: string; grant: Action[] }[] = [
  { label: "No access", hint: "Can sign in but sees nothing", grant: [] },
  { label: "View only", hint: "Read every module", grant: ["view"] },
  { label: "View & create", hint: "Read and add records", grant: ["view", "create"] },
  { label: "Full access", hint: "Everything except Admin pages", grant: ["view", "create", "edit", "export"] },
];

// Account type + permission grid. Field names (role, perm:<module>:<action>)
// are what updateUser reads. Keeps the rule visible: any right needs View.
export function AccessEditor({ initialRole, initial }: { initialRole: "admin" | "user"; initial: Grid }) {
  const [role, setRole] = React.useState(initialRole);
  const [grid, setGrid] = React.useState<Grid>(initial);
  const disabled = role === "admin";

  function set(module: Module, action: Action, on: boolean) {
    setGrid((g) => {
      const row = { ...g[module], [action]: on };
      if (action === "view" && !on) for (const a of ACTIONS) row[a] = false; // no View = no access
      if (action !== "view" && on) row.view = true; // any right needs View
      return { ...g, [module]: row };
    });
  }

  function setRow(module: Module, on: boolean) {
    setGrid((g) => ({ ...g, [module]: Object.fromEntries(ACTIONS.map((a) => [a, on])) as Record<Action, boolean> }));
  }

  function applyPreset(grant: Action[]) {
    setGrid(Object.fromEntries(MODULES.map((m) => [m, Object.fromEntries(ACTIONS.map((a) => [a, grant.includes(a)]))])) as Grid);
  }

  const granted = MODULES.filter((m) => grid[m].view).length;

  const roles = [
    { key: "user" as const, label: "Normal User", hint: "Only the modules ticked below", Icon: UserRound },
    { key: "admin" as const, label: "Admin", hint: "Full access, users and settings", Icon: ShieldCheck },
  ];

  return (
    <div>
      <input type="hidden" name="role" value={role} />
      <div role="radiogroup" aria-label="Account type" className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-2">
        {roles.map(({ key, label, hint, Icon }) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={role === key}
            onClick={() => setRole(key)}
            className={cn(
              "flex items-center gap-3 rounded-lg border p-3 text-left transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px",
              role === key ? "border-teal-500 bg-teal-50/60 shadow-glow" : "border-slate-200 bg-white shadow-elev-1 hover:border-slate-300",
            )}
          >
            <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg", role === key ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-500")}>
              <Icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </button>
        ))}
      </div>
      {disabled ? (
        <p className="mx-5 mb-4 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-800">
          Admins have full access to every module, User Management and Settings. The grid below does not apply.
        </p>
      ) : null}
    <div className={cn(disabled && "pointer-events-none opacity-40")} aria-disabled={disabled}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 pb-4">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Quick set</span>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            title={p.hint}
            onClick={() => applyPreset(p.grant)}
            className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium shadow-elev-1 transition-[transform,box-shadow,border-color] hover:-translate-y-px hover:border-teal-300 hover:shadow-elev-2"
          >
            {p.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">
          Access to {granted} of {MODULES.length} modules
        </span>
      </div>
      <Table>
        <thead>
          <tr>
            <Th>Module</Th>
            <Th className="text-center">All</Th>
            {ACTIONS.map((a) => (
              <Th key={a} className="text-center">
                {ACTION_LABEL[a]}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MODULES.map((m) => {
            const all = ACTIONS.every((a) => grid[m][a]);
            return (
              <tr key={m}>
                <Td className="font-medium">{MODULE_LABEL[m]}</Td>
                <Td className="text-center">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={(e) => setRow(m, e.target.checked)}
                    aria-label={`${MODULE_LABEL[m]}: all rights`}
                    className="h-4 w-4 accent-teal-600"
                  />
                </Td>
                {ACTIONS.map((a) => (
                  <Td key={a} className="text-center">
                    <input
                      type="checkbox"
                      name={`perm:${m}:${a}`}
                      checked={grid[m][a]}
                      onChange={(e) => set(m, a, e.target.checked)}
                      aria-label={`${MODULE_LABEL[m]}: ${ACTION_LABEL[a]}`}
                      className="h-4 w-4 accent-teal-600"
                    />
                  </Td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </Table>
    </div>
    </div>
  );
}
