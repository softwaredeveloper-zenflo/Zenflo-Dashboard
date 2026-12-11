import { ArrowUpRight, Target } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, Table, Td, Th } from "@/components/ui/card";
import type { TargetsSummary } from "@/lib/targets/summary";
import { cn } from "@/lib/utils";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const shortDay = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const tone = (p: number | null) => (p === null ? "text-slate-400" : p >= 95 ? "text-teal-700" : p >= 80 ? "text-amber-600" : "text-red-600");

// "Daily targets" block of the Reports page (the email carries the same figures).
export function TargetsReport({ tg }: { tg: TargetsSummary }) {
  const lr = tg.lastResult;
  const figures = [
    { label: `Login target · ${shortDay(tg.day)}`, value: num(tg.plan.target), note: `of ${num(tg.plan.deployed)} deployed · ${num(tg.plan.active)} active`, cls: "text-indigo-700" },
    lr
      ? { label: `Achieved · ${shortDay(lr.day)}`, value: `${num(lr.achieved)} / ${num(lr.target)}`, note: `${lr.pct}% of target · gap ${lr.gap > 0 ? "+" : ""}${num(lr.gap)}`, cls: tone(lr.pct) }
      : { label: "Achieved", value: "Pending", note: "Known once the next day's sheet is filled", cls: "text-slate-400" },
    { label: "Revenue", value: rupees(tg.plan.revenue), note: tg.plan.onboarding ? `${num(tg.plan.onboarding)} new onboarding` : "No new onboarding", cls: "text-violet-700" },
    {
      label: "Month to date",
      value: tg.month.pct === null ? "-" : `${tg.month.pct}%`,
      note: `${num(tg.month.achieved)} of ${num(tg.month.target)} logins · ${rupees(tg.month.revenue)}`,
      cls: tone(tg.month.pct),
    },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2">
          <Target className="h-4 w-4 text-teal-600" aria-hidden /> Daily targets · Rental operations
        </CardTitle>
        <Link href={`/targets?day=${tg.day}`} className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline">
          Full view <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent className="space-y-5">
        {!tg.exactDay ? <p className="text-xs text-amber-700">The sheet has no block for this day yet; showing {shortDay(tg.day)}.</p> : null}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {figures.map((f) => (
            <div key={f.label} className="rounded-xl border border-slate-200/70 bg-white/70 px-3 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{f.label}</p>
              <p className={cn("mt-0.5 text-2xl font-semibold tabular-nums", f.cls)}>{f.value}</p>
              <p className="text-xs text-muted-foreground">{f.note}</p>
            </div>
          ))}
        </div>
        <Table>
          <thead>
            <tr>
              <Th>City</Th>
              <Th>Area manager</Th>
              <Th className="text-right">Deployed</Th>
              <Th className="text-right">Active</Th>
              <Th className="text-right">Target {shortDay(tg.day)}</Th>
              {lr ? (
                <>
                  <Th className="text-right">Achieved {shortDay(lr.day)}</Th>
                  <Th className="text-right">Gap</Th>
                  <Th className="text-right">%</Th>
                </>
              ) : null}
              <Th className="text-right">Revenue</Th>
            </tr>
          </thead>
          <tbody>
            {tg.cities.map((c) => {
              const last = lr?.cities.find((x) => x.city === c.city);
              return (
                <tr key={c.city}>
                  <Td className="font-medium">{c.city}</Td>
                  <Td className="text-muted-foreground">{c.am ?? "-"}</Td>
                  <Td className="text-right tabular-nums">{num(c.deployed)}</Td>
                  <Td className="text-right tabular-nums">{num(c.active)}</Td>
                  <Td className="text-right font-semibold tabular-nums">{num(c.target)}</Td>
                  {lr ? (
                    <>
                      <Td className="text-right tabular-nums">{last?.achieved == null ? "-" : `${num(last.achieved)} / ${num(last.target)}`}</Td>
                      <Td className={cn("text-right tabular-nums", (last?.gap ?? 0) < 0 ? "text-red-600" : "text-teal-700")}>{last?.gap == null ? "-" : `${last.gap > 0 ? "+" : ""}${num(last.gap)}`}</Td>
                      <Td className={cn("text-right tabular-nums", tone(last?.pct ?? null))}>{last?.pct == null ? "-" : `${last.pct}%`}</Td>
                    </>
                  ) : null}
                  <Td className="text-right tabular-nums">{rupees(c.revenue)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
        <p className="text-xs text-muted-foreground">From the Daily Target sheet. A day&apos;s achieved logins are known once the next day&apos;s sheet is filled; the emailed report includes this section.</p>
      </CardContent>
    </Card>
  );
}
