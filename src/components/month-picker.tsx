"use client";

import { CalendarDays } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { cn } from "@/lib/utils";

const label = (m: string, short = false) =>
  new Date(`${m}-01T00:00:00+05:30`).toLocaleDateString("en-IN", { month: short ? "short" : "long", year: short ? "2-digit" : "numeric", timeZone: "Asia/Kolkata" });

// Month selector for summary cards: "All time", the latest months as pills and
// a custom month input for any other month. It sets ?month=YYYY-MM and keeps
// the page's other filters.
export function MonthPicker({
  basePath,
  params,
  value,
  months,
  recent = 6,
}: {
  basePath: string;
  params: Record<string, string>;
  value: string;
  months: string[]; // YYYY-MM, newest first, months that have data
  recent?: number;
}) {
  const router = useRouter();
  const href = (month: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...params, month, page: "" })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const pills = months.slice(0, recent);
  const custom = !!value && !pills.includes(value);

  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
      active ? "border-slate-900 bg-slate-900 text-white shadow-elev-1" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        <CalendarDays className="h-4 w-4" aria-hidden /> Month
      </span>
      <Link href={href("")} className={pill(!value)} aria-current={!value ? "true" : undefined}>
        All time
      </Link>
      {pills.map((m) => (
        <Link key={m} href={href(m)} className={pill(value === m)} aria-current={value === m ? "true" : undefined}>
          {label(m, true)}
        </Link>
      ))}
      <label className={cn(pill(custom), "flex cursor-pointer items-center gap-2 py-1")}>
        <span>{custom ? label(value) : "Custom"}</span>
        <input
          type="month"
          aria-label="Pick any month"
          value={value}
          min={months[months.length - 1]}
          max={months[0]}
          onChange={(e) => e.target.value && router.push(href(e.target.value))}
          className={cn("h-7 rounded-md border px-1.5 text-xs", custom ? "border-white/30 bg-slate-800 text-white [color-scheme:dark]" : "border-slate-200 bg-white text-slate-700")}
        />
      </label>
    </div>
  );
}
