import { ChevronLeft, ChevronRight, ExternalLink, IndianRupee, Target, Truck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { LiveRefresh } from "@/components/live-refresh";
import { TargetsChart } from "@/components/targets-chart";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { NO_TARGET, noTargetNote, RENT_NOTE, totals } from "@/lib/targets/parse";
import { tryGetTargets } from "@/lib/targets/source";
import { cn, first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const pct = (a: number | null, b: number) => (a === null || !b ? null : (a / b) * 100);
const shortDay = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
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

// Actual minus target revenue: red when short, green when on or above target.
function GapCell({ value, pending }: { value: number | null; pending: boolean }) {
  return (
    <Td className={cn("text-right tabular-nums", value === null ? "text-slate-400" : value < 0 ? "text-red-600" : "text-teal-700")}>
      {value === null ? (pending ? "Pending" : "-") : `${value < 0 ? "−" : "+"}${rupees(Math.abs(value))}`}
    </Td>
  );
}

// One group of headline figures: three numbers side by side, then a bar.
function Panel({ icon: Icon, title, tone: iconTone, note, children }: { icon: LucideIcon; title: string; tone: string; note?: string; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  return (
    <section className="surface flex flex-col p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100">
          <Icon className={cn("h-4 w-4", iconTone)} aria-hidden />
        </span>
        {title}
        {note ? <span className="ml-auto text-[11px] font-normal text-muted-foreground">{note}</span> : null}
      </h2>
      <div className="mt-3 grid grid-cols-3 divide-x divide-slate-200/70">{items.slice(0, -1)}</div>
      <div className="mt-auto pt-4">{items.at(-1)}</div>
    </section>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="min-w-0 px-3 first:pl-0 last:pr-0">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 truncate text-xl font-semibold tabular-nums text-slate-900", accent)} title={value}>
        {value}
      </p>
      {sub ? <p className="truncate text-xs text-muted-foreground" title={sub}>{sub}</p> : null}
    </div>
  );
}

function Progress({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-muted-foreground">{label}</span>
        <span className="shrink-0 tabular-nums">
          <span className="text-muted-foreground">{detail}</span>
          {value === null ? null : (
            <span className="ml-1.5 font-semibold" style={{ color: tone(value) }}>
              {value.toFixed(0)}%
            </span>
          )}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, value ?? 0)}%`, background: tone(value) }} />
      </div>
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
  const actualRevenue = hist.actualRevenue;
  // No target in the sheet for this day (mostly Sundays): logins still count
  // as earnings, but there is nothing to measure achievement against.
  const noTarget = t.target <= 0;
  const revenueGap = actualRevenue === null || noTarget ? null : actualRevenue - t.targetRevenue;
  const prevNoTarget = prevHist !== null && prevHist.target <= 0;
  const yesterdayPct = prevHist ? pct(t.prevDayLogins, prevHist.target) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Targets" description={`Rental operations · ${dayLong(block.day)} · from the Daily Target sheet, updates live every minute`}>
        <LiveRefresh seconds={60} />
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
                {new Date(`${d.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                {d.cities.every((c) => c.target <= 0) ? " · no target" : ""}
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

      {noTarget ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          {noTargetNote(block.day)}. Logins and revenue still count as earnings, but there is no achievement % for this day, and it is left out of month-to-date achievement.
        </p>
      ) : null}

      {/* ---------- Headline figures: logins, revenue, fleet ---------- */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel icon={Target} title="Logins" tone="text-indigo-600">
          <Stat label="Target" value={noTarget ? "Not set" : num(t.target)} sub={noTarget ? NO_TARGET : `${(pct(t.target, t.deployed) ?? 0).toFixed(0)}% of deployed`} accent={noTarget ? "text-slate-400" : "text-indigo-700"} />
          <Stat
            label={noTarget ? "Logins" : "Achieved"}
            value={achieved === null ? "Pending" : num(achieved)}
            sub={achieved === null ? "After next day's sheet" : noTarget ? "No target that day" : `${(pct(achieved, t.target) ?? 0).toFixed(1)}% of target`}
            accent={achieved === null ? "text-slate-400" : "text-teal-700"}
          />
          <Stat
            label="Previous day"
            value={num(t.prevDayLogins)}
            sub={prevNoTarget ? "No target that day" : yesterdayPct === null ? "Logins" : `of ${num(prevHist!.target)} target`}
          />
          <Progress
            {...(achieved !== null && !noTarget
              ? { label: `Achievement · ${shortDay(block.day)}`, value: pct(achieved, t.target), detail: `${num(achieved)} of ${num(t.target)}` }
              : prevHist && !prevNoTarget
                ? { label: `Previous day achievement · ${shortDay(prevHist.day)}`, value: yesterdayPct, detail: `${num(t.prevDayLogins)} of ${num(prevHist.target)}` }
                : { label: prevHist ? `Previous day · ${shortDay(prevHist.day)}` : "Achievement", value: null, detail: prevNoTarget ? `${num(t.prevDayLogins)} logins, no target set` : "Not known yet" })}
          />
        </Panel>

        <Panel icon={IndianRupee} title="Revenue" tone="text-teal-600" note={RENT_NOTE}>
          <Stat label="Target" value={noTarget ? "Not set" : rupees(t.targetRevenue)} sub={noTarget ? NO_TARGET : "Login target × rent"} accent={noTarget ? "text-slate-400" : "text-indigo-700"} />
          <Stat
            label="Actual"
            value={actualRevenue === null ? "Pending" : rupees(actualRevenue)}
            sub={actualRevenue === null ? "After next day's sheet" : noTarget ? "Earned, no target" : "Achieved × rent"}
            accent={actualRevenue === null ? "text-slate-400" : "text-teal-700"}
          />
          <Stat
            label="Gap"
            value={noTarget ? "-" : revenueGap === null ? "Pending" : `${revenueGap < 0 ? "−" : "+"}${rupees(Math.abs(revenueGap))}`}
            sub={noTarget ? "Nothing to compare" : revenueGap === null ? "Actual − target" : revenueGap < 0 ? "Below target" : "On or above target"}
            accent={noTarget || revenueGap === null ? "text-slate-400" : revenueGap < 0 ? "text-red-600" : "text-teal-700"}
          />
          <Progress
            {...(actualRevenue !== null && !noTarget
              ? { label: `Revenue achieved · ${shortDay(block.day)}`, value: pct(actualRevenue, t.targetRevenue), detail: `${rupees(actualRevenue)} of ${rupees(t.targetRevenue)}` }
              : prevHist && prevHist.actualRevenue !== null && !prevNoTarget
                ? { label: `Previous day revenue · ${shortDay(prevHist.day)}`, value: pct(prevHist.actualRevenue, prevHist.targetRevenue), detail: `${rupees(prevHist.actualRevenue)} of ${rupees(prevHist.targetRevenue)}` }
                : {
                    label: prevHist ? `Previous day revenue · ${shortDay(prevHist.day)}` : "Revenue achieved",
                    value: null,
                    detail: prevHist?.actualRevenue != null ? `${rupees(prevHist.actualRevenue)} earned, no target set` : "Not known yet",
                  })}
          />
        </Panel>

        <Panel icon={Truck} title="Fleet" tone="text-slate-600">
          <Stat label="Deployed" value={num(t.deployed)} sub={t.onboarding ? `${num(t.onboarding)} new onboarding` : `Total · ${block.cities.length} cities`} />
          <Stat label="Active (fit)" value={num(t.active)} sub={`${(pct(t.active, t.deployed) ?? 0).toFixed(0)}% of deployed`} accent="text-teal-700" />
          <Stat label="Unfit" value={num(t.unfit)} sub="Deployed − active" accent={t.unfit > 0 ? "text-red-600" : undefined} />
          <Progress label="Fit ÷ deployed" value={pct(t.active, t.deployed)} detail={`${num(t.active)} fit · ${num(t.unfit)} unfit`} />
        </Panel>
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
                <Th className="text-right">Active (fit)</Th>
                <Th className="text-right">Unfit</Th>
                <Th className="text-right">Target</Th>
                <Th className="text-right">Achieved</Th>
                <Th>Achievement</Th>
                <Th>Target ÷ deployed</Th>
                <Th>Fit ÷ deployed</Th>
                <Th className="text-right">Prev. day logins</Th>
                <Th className="text-right">Onboarding</Th>
                <Th className="text-right">Rent / day</Th>
                <Th className="text-right">Target revenue</Th>
                <Th className="text-right">Actual revenue</Th>
                <Th className="text-right">Revenue gap</Th>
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
                    <Td className={cn("text-right tabular-nums", c.unfit > 0 ? "font-medium text-red-600" : "text-muted-foreground")}>{num(c.unfit)}</Td>
                    <Td className="text-right font-semibold tabular-nums">{c.target > 0 ? num(c.target) : <span className="text-slate-400">Not set</span>}</Td>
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
                    <Td className="text-right tabular-nums text-muted-foreground">{rupees(c.rate)}</Td>
                    <Td className="text-right tabular-nums">{c.target > 0 ? rupees(c.targetRevenue) : <span className="text-slate-400">Not set</span>}</Td>
                    <Td className="text-right tabular-nums">{a === null ? <span className="text-slate-400">Pending</span> : rupees(a * c.rate)}</Td>
                    <GapCell value={a === null || c.target <= 0 ? null : a * c.rate - c.targetRevenue} pending={a === null} />
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-semibold">
                <Td>Total</Td>
                <Td />
                <Td className="text-right tabular-nums">{num(t.deployed)}</Td>
                <Td className="text-right tabular-nums">{num(t.active)}</Td>
                <Td className={cn("text-right tabular-nums", t.unfit > 0 ? "font-medium text-red-600" : "text-muted-foreground")}>{num(t.unfit)}</Td>
                <Td className="text-right tabular-nums">{noTarget ? <span className="text-slate-400">Not set</span> : num(t.target)}</Td>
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
                <Td />
                <Td className="text-right tabular-nums">{noTarget ? <span className="text-slate-400">Not set</span> : rupees(t.targetRevenue)}</Td>
                <Td className="text-right tabular-nums">{actualRevenue === null ? <span className="text-slate-400">Pending</span> : rupees(actualRevenue)}</Td>
                <GapCell value={revenueGap} pending={actualRevenue === null} />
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
          <TargetsChart data={trend.map((h) => ({ day: h.day, target: h.target, achieved: h.achieved, targetRevenue: h.targetRevenue, actualRevenue: h.actualRevenue }))} />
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
                  <Th className="text-right">Active (fit)</Th>
                  <Th className="text-right">Unfit</Th>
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
                    <Td className={cn("text-right tabular-nums", h.unfit > 0 ? "font-medium text-red-600" : "text-muted-foreground")}>{num(h.unfit)}</Td>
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
                {(() => {
                  const hs = block.hubs;
                  const sum = (f: (h: (typeof hs)[number]) => number | null) => hs.reduce((a, h) => a + (f(h) ?? 0), 0);
                  const allocated = sum((h) => h.allocated);
                  const target = sum((h) => h.target);
                  const prev = sum((h) => h.prevDayLogins);
                  const unfit = sum((h) => h.unfit);
                  return (
                    <tr className="bg-slate-50 font-semibold">
                      <Td>Total</Td>
                      <Td>{num(hs.length)} hubs</Td>
                      <Td className="text-right tabular-nums">{num(allocated)}</Td>
                      <Td className="text-right tabular-nums">{num(sum((h) => h.active))}</Td>
                      <Td className={cn("text-right tabular-nums", unfit > 0 ? "font-medium text-red-600" : "text-muted-foreground")}>{num(unfit)}</Td>
                      <Td className="text-right tabular-nums">{num(target)}</Td>
                      <Td>
                        <PctBar value={pct(target, allocated)} />
                      </Td>
                      <Td className="text-right tabular-nums">{num(prev)}</Td>
                      <Td>
                        <PctBar value={pct(prev, allocated)} />
                      </Td>
                    </tr>
                  );
                })()}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
