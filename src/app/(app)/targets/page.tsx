import { ChevronLeft, ChevronRight, ExternalLink, Target } from "lucide-react";
import Link from "next/link";
import { TargetsChart } from "@/components/targets-chart";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { totals } from "@/lib/targets/parse";
import { tryGetTargets } from "@/lib/targets/source";
import { cn, first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const pct = (a: number | null, b: number) => (a === null || !b ? null : (a / b) * 100);
const dayLong = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// Achievement colour: on target, close, or behind.
const tone = (p: number | null) => (p === null ? "#94a3b8" : p >= 95 ? "#0d9488" : p >= 80 ? "#d97706" : "#ef4444");

function PctBar({ value }: { value: number | null }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, value ?? 0)}%`, background: tone(value) }} />
      </div>
      <span className="w-12 text-right tabular-nums">{value === null ? "-" : `${value.toFixed(0)}%`}</span>
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="surface p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums text-slate-900", accent)}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export default async function TargetsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePage("targets");
  const sp = await searchParams;
  const { data, error } = await tryGetTargets();
  const sheetId = process.env.TARGETS_SHEET_ID?.trim();
  const sheetLink = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : null;

  if (!data) {
    return (
      <div>
        <PageHeader title="Daily Targets" description="Rental operations targets from the Daily Target Google Sheet." />
        <Card>
          <EmptyState title="The Daily Target sheet could not be loaded" hint={error ?? undefined} />
        </Card>
      </div>
    );
  }

  const days = data.days;
  const wanted = first(sp.day);
  const found = wanted ? days.findIndex((d) => d.day === wanted) : -1;
  const i = found >= 0 ? found : days.length - 1; // unknown or missing day: latest
  const block = days[i];
  const hist = data.history[i];
  const t = totals(block);
  const prevHist = data.history[i - 1] ?? null;
  const trend = data.history.slice(Math.max(0, i - 29), i + 1);

  // The selected day's result is known once the next day's sheet exists.
  const achieved = hist.achieved;
  const yesterdayPct = prevHist ? pct(t.prevDayLogins, prevHist.target) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Targets" description={`Rental operations · ${dayLong(block.day)} · from the Daily Target sheet, refreshed every 5 minutes`}>
        <Link
          href={i > 0 ? `/targets?day=${days[i - 1].day}` : "#"}
          aria-disabled={i === 0}
          className={cn(buttonVariants({ variant: "outline", size: "icon" }), i === 0 && "pointer-events-none opacity-40")}
          aria-label="Previous day"
          title="Previous day"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <form action="/targets" className="flex items-center gap-2">
          <select name="day" defaultValue={block.day} aria-label="Day" className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm shadow-elev-1">
            {[...days].reverse().map((d) => (
              <option key={d.day} value={d.day}>
                {new Date(`${d.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </option>
            ))}
          </select>
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            Show
          </button>
        </form>
        <Link
          href={i < days.length - 1 ? `/targets?day=${days[i + 1].day}` : "#"}
          aria-disabled={i === days.length - 1}
          className={cn(buttonVariants({ variant: "outline", size: "icon" }), i === days.length - 1 && "pointer-events-none opacity-40")}
          aria-label="Next day"
          title="Next day"
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
        {sheetLink ? (
          <a href={sheetLink} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
            <ExternalLink className="h-4 w-4" /> Open sheet
          </a>
        ) : null}
      </PageHeader>

      {/* ---------- Headline figures ---------- */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Deployed vehicles" value={num(t.deployed)} sub={`${block.cities.length} cities`} />
        <Kpi label="Active vehicles" value={num(t.active)} sub={`${(pct(t.active, t.deployed) ?? 0).toFixed(0)}% of deployed`} />
        <Kpi label="Login target" value={num(t.target)} sub={`${(pct(t.target, t.deployed) ?? 0).toFixed(0)}% of deployed`} accent="text-indigo-700" />
        <Kpi
          label="Achieved"
          value={achieved === null ? "Pending" : num(achieved)}
          sub={achieved === null ? "Known when the next day's sheet is filled" : `${(pct(achieved, t.target) ?? 0).toFixed(1)}% of target`}
          accent={achieved === null ? "text-slate-400" : "text-teal-700"}
        />
        <Kpi
          label="Previous day logins"
          value={num(t.prevDayLogins)}
          sub={yesterdayPct === null ? undefined : `${yesterdayPct.toFixed(1)}% of that day's target (${num(prevHist!.target)})`}
        />
        <Kpi label="Revenue" value={rupees(t.revenue)} sub={t.onboarding ? `${num(t.onboarding)} new onboarding` : "No new onboarding"} accent="text-violet-700" />
      </div>

      {/* ---------- Cities ---------- */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-4 w-4 text-teal-600" aria-hidden /> City-wise target
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th>City</Th>
                <Th>Area manager</Th>
                <Th className="text-right">Deployed</Th>
                <Th className="text-right">Active</Th>
                <Th className="text-right">Target</Th>
                <Th className="text-right">Achieved</Th>
                <Th>Achievement</Th>
                <Th>Target ÷ deployed</Th>
                <Th>Active ÷ deployed</Th>
                <Th className="text-right">Prev. day logins</Th>
                <Th className="text-right">Onboarding</Th>
                <Th className="text-right">Revenue</Th>
              </tr>
            </thead>
            <tbody>
              {block.cities.map((c) => {
                const a = hist.cities[c.city]?.achieved ?? null;
                return (
                  <tr key={c.city}>
                    <Td className="font-medium">{c.city}</Td>
                    <Td className="text-muted-foreground">{c.am ?? "-"}</Td>
                    <Td className="text-right tabular-nums">{num(c.deployed)}</Td>
                    <Td className="text-right tabular-nums">{num(c.active)}</Td>
                    <Td className="text-right font-semibold tabular-nums">{num(c.target)}</Td>
                    <Td className="text-right tabular-nums">{a === null ? <span className="text-slate-400">Pending</span> : num(a)}</Td>
                    <Td>
                      <PctBar value={pct(a, c.target)} />
                    </Td>
                    <Td>
                      <PctBar value={pct(c.target, c.deployed)} />
                    </Td>
                    <Td>
                      <PctBar value={pct(c.active, c.deployed)} />
                    </Td>
                    <Td className="text-right tabular-nums">{c.prevDayLogins === null ? "-" : num(c.prevDayLogins)}</Td>
                    <Td className="text-right tabular-nums">{num(c.onboarding)}</Td>
                    <Td className="text-right tabular-nums">{rupees(c.revenue)}</Td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-semibold">
                <Td>Total</Td>
                <Td />
                <Td className="text-right tabular-nums">{num(t.deployed)}</Td>
                <Td className="text-right tabular-nums">{num(t.active)}</Td>
                <Td className="text-right tabular-nums">{num(t.target)}</Td>
                <Td className="text-right tabular-nums">{achieved === null ? <span className="text-slate-400">Pending</span> : num(achieved)}</Td>
                <Td>
                  <PctBar value={pct(achieved, t.target)} />
                </Td>
                <Td>
                  <PctBar value={pct(t.target, t.deployed)} />
                </Td>
                <Td>
                  <PctBar value={pct(t.active, t.deployed)} />
                </Td>
                <Td className="text-right tabular-nums">{num(t.prevDayLogins)}</Td>
                <Td className="text-right tabular-nums">{num(t.onboarding)}</Td>
                <Td className="text-right tabular-nums">{rupees(t.revenue)}</Td>
              </tr>
            </tbody>
          </Table>
        </CardContent>
      </Card>

      {/* ---------- Trend ---------- */}
      <Card>
        <CardHeader>
          <CardTitle>Last {trend.length} days</CardTitle>
        </CardHeader>
        <CardContent>
          <TargetsChart data={trend.map((h) => ({ day: h.day, target: h.target, achieved: h.achieved, revenue: h.revenue }))} />
        </CardContent>
      </Card>

      {/* ---------- Parking hubs ---------- */}
      {block.hubs.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Parking hubs</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <thead>
                <tr>
                  <Th>Area manager</Th>
                  <Th>Parking hub</Th>
                  <Th className="text-right">Allocated</Th>
                  <Th className="text-right">Active</Th>
                  <Th className="text-right">Login target</Th>
                  <Th>Target ÷ allocated</Th>
                  <Th className="text-right">Prev. day logins</Th>
                  <Th>Prev. day ÷ allocated</Th>
                </tr>
              </thead>
              <tbody>
                {block.hubs.map((h, k) => (
                  <tr key={`${h.hub}-${k}`}>
                    <Td className="text-muted-foreground">{block.hubs[k - 1]?.am === h.am ? "" : (h.am ?? "-")}</Td>
                    <Td className="font-medium">{h.hub}</Td>
                    <Td className="text-right tabular-nums">{num(h.allocated)}</Td>
                    <Td className="text-right tabular-nums">{num(h.active)}</Td>
                    <Td className="text-right font-semibold tabular-nums">{num(h.target)}</Td>
                    <Td>
                      <PctBar value={pct(h.target, h.allocated)} />
                    </Td>
                    <Td className="text-right tabular-nums">{h.prevDayLogins === null ? "-" : num(h.prevDayLogins)}</Td>
                    <Td>
                      <PctBar value={pct(h.prevDayLogins, h.allocated)} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
