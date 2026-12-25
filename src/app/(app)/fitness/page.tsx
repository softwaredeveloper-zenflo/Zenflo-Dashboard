import { ArrowRight, CalendarRange, ExternalLink, MapPin, Wrench } from "lucide-react";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { BrandMark } from "@/components/brand-logo";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { fitnessSheetLink, getFitnessPlan } from "@/lib/fitness/plan";
import { cn, first, formatDateTime, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const tone = (p: number) => (p >= 90 ? "text-teal-700" : p >= 50 ? "text-amber-600" : "text-red-600");

// Unfit → Fit plan of the service team (under Service Tickets): the target of
// 450 vehicles, and the batch planned for each week in the Phase column of the
// sheet's "Unfit to Fit" tab. Summary only; the vehicles are on /fitness/vehicles.
export default async function FitnessPlanPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePage("tickets");
  // ?refresh=1 reads the sheet now instead of the 30-second copy.
  const { plan, error } = await getFitnessPlan(first((await searchParams).refresh) === "1");
  const link = fitnessSheetLink();

  return (
    <div className="space-y-3">
      <PageHeader title="Unfit → Fit" description="Service team plan to make unfit vehicles fit: vehicles planned for each week, and how many are fixed.">
        {/* Re-reads the page from the server every 30 seconds while the tab is open. */}
        <LiveRefresh seconds={30} />
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
            Open sheet <ExternalLink className="h-4 w-4" />
          </a>
        ) : null}
        {plan?.assigned ? (
          <Link href="/fitness/vehicles" className={buttonVariants()}>
            Vehicles in plan <ArrowRight className="h-4 w-4" />
          </Link>
        ) : null}
      </PageHeader>

      {!plan ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <Wrench className="h-8 w-8 text-teal-600" aria-hidden />
            <p className="text-base font-semibold">The Unfit → Fit plan could not be loaded</p>
            <p className="max-w-md text-sm text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <BrandMark className="h-5" label="" /> Unfit → Fit plan · Zenflo
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                  From the &quot;Unfit to Fit&quot; tab · read {formatDateTime(plan.readAt)} · updates every 30 seconds
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
                <Box k="Target" n={num(plan.target)} sub={`${num(plan.unfitInSheet)} unfit in the sheet`} />
                <Box k="Planned" n={num(plan.assigned)} sub={plan.plannedLabel} tone="text-slate-800" />
                <Box k="Fixed" n={num(plan.fixed)} sub="Now fit" tone="text-teal-700" />
                <Box k="Pending" n={num(plan.pending)} sub="Still unfit" tone="text-red-600" />
                <Box
                  k="Progress"
                  n={`${pctOf(plan.fixed, plan.target)}%`}
                  sub={`${num(plan.fixed)} of ${num(plan.target)} fixed`}
                  tone={tone(pctOf(plan.fixed, plan.target))}
                  className="col-span-2 lg:col-span-1"
                />
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 xl:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarRange className="h-4 w-4 text-teal-600" /> Week-wise
                </CardTitle>
              </CardHeader>
              <Table>
                <thead>
                  <tr>
                    <Th>Week</Th>
                    <Th className="text-right">Planned</Th>
                    <Th className="text-right">Fixed</Th>
                    <Th className="text-right">Pending</Th>
                    <Th className="text-right">Done</Th>
                    <Th className="text-right">Est. cost</Th>
                  </tr>
                </thead>
                <tbody>
                  {plan.weeks.map((w) => (
                    <tr key={w.name}>
                      <Td className="font-medium">
                        {w.name}
                        {w.dates ? <span className="ml-1.5 font-normal text-muted-foreground">({w.dates})</span> : null}
                      </Td>
                      <Td className="text-right tabular-nums">{num(w.assigned)}</Td>
                      <Td className="text-right tabular-nums text-teal-700">{num(w.fixed)}</Td>
                      <Td className="text-right tabular-nums text-red-600">{num(w.pending)}</Td>
                      <Td className={cn("text-right font-semibold tabular-nums", tone(pctOf(w.fixed, w.assigned)))}>{pctOf(w.fixed, w.assigned)}%</Td>
                      <Td className="text-right tabular-nums">{w.cost ? rupees(w.cost) : "-"}</Td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40 font-semibold">
                    <Td>Total</Td>
                    <Td className="text-right tabular-nums">{num(plan.assigned)}</Td>
                    <Td className="text-right tabular-nums text-teal-700">{num(plan.fixed)}</Td>
                    <Td className="text-right tabular-nums text-red-600">{num(plan.pending)}</Td>
                    <Td className={cn("text-right tabular-nums", tone(pctOf(plan.fixed, plan.assigned)))}>{pctOf(plan.fixed, plan.assigned)}%</Td>
                    <Td className="text-right tabular-nums">{plan.cost ? rupees(plan.cost) : "-"}</Td>
                  </tr>
                </tbody>
              </Table>
              <p className="px-6 py-3 text-xs text-muted-foreground">Planned = vehicles with that week in the Phase column. Fixed = marked Fit in the sheet.</p>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <MapPin className="h-4 w-4 text-teal-600" /> By city and hub
                </CardTitle>
              </CardHeader>
              <Table>
                <thead>
                  <tr>
                    <Th>City · Hub</Th>
                    <Th className="text-right">Planned</Th>
                    <Th className="text-right">Fixed</Th>
                    <Th className="text-right">Pending</Th>
                    <Th className="text-right">Done</Th>
                  </tr>
                </thead>
                <tbody>
                  {plan.places.map((p) => (
                    <tr key={p.name}>
                      <Td className="font-medium">{p.name}</Td>
                      <Td className="text-right tabular-nums">{num(p.assigned)}</Td>
                      <Td className="text-right tabular-nums text-teal-700">{num(p.fixed)}</Td>
                      <Td className="text-right tabular-nums text-red-600">{num(p.pending)}</Td>
                      <Td className={cn("text-right font-semibold tabular-nums", tone(pctOf(p.fixed, p.assigned)))}>{pctOf(p.fixed, p.assigned)}%</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>

        </>
      )}
    </div>
  );
}

function Box({ k, n, sub, tone: t, className }: { k: string; n: string; sub: string; tone?: string; className?: string }) {
  return (
    <div className={cn("rounded-xl border border-slate-200/70 bg-white/70 px-4 py-2.5", className)}>
      <span className="block text-sm text-muted-foreground">{k}</span>
      <span className={cn("block text-3xl font-semibold tabular-nums", t)}>{n}</span>
      <span className="block truncate text-xs text-muted-foreground">{sub}</span>
    </div>
  );
}
