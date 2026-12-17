import { ChevronLeft, ChevronRight, ExternalLink, Target } from "lucide-react";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { TargetsChart } from "@/components/targets-chart";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { requirePage } from "@/lib/auth";
import { noTargetNote, RENT_NOTE, totals } from "@/lib/targets/parse";
import { tryGetTargets } from "@/lib/targets/source";
import { cn, first, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

const num = (v: number) => v.toLocaleString("en-IN");
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const pct = (a: number | null, b: number) => (a === null || !b ? null : (a / b) * 100);
const shortDay = (day: string) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const dayLong = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// Ways to order the City-wise table. "perf" ranks by achievement %: the
// selected day's achieved ÷ target when known, otherwise the previous day's
// logins ÷ that day's target (the latest result the sheet has).
const SORTS = [
  { key: "sheet", label: "Sheet order" },
  { key: "best", label: "Best performing" },
  { key: "worst", label: "Needs attention" },
  { key: "fit", label: "Highest fit %" },
  { key: "unfit", label: "Most unfit" },
  { key: "deployed", label: "Most deployed" },
  { key: "city", label: "City A-Z" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];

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

// One plain figure: small label, big number, one short line under it.
function Fig({ label, value, sub, color, muted }: { label: string; value: string; sub?: string; color?: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-2xl font-semibold tabular-nums", muted ? "text-slate-400" : "text-slate-900")}>{value}</p>
      {sub ? (
        <p className="text-xs text-muted-foreground" style={color ? { color } : undefined}>
          {sub}
        </p>
      ) : null}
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

  // City performance + sorting for the City-wise table.
  const sortWanted = first(sp.sort);
  const sort: SortKey = SORTS.some((o) => o.key === sortWanted) ? (sortWanted as SortKey) : "sheet";
  const sortHref = (key: SortKey) => {
    const q = new URLSearchParams();
    if (wanted && found >= 0) q.set("day", block.day);
    if (key !== "sheet") q.set("sort", key);
    const qs = q.toString();
    return qs ? `/targets?${qs}` : "/targets";
  };
  const perfBasis = block.cities.some((c) => (hist.cities[c.city]?.achieved ?? null) !== null && c.target > 0) ? "today" : prevHist ? "prev" : null;
  const perfLabel = perfBasis === "today" ? `Achieved ÷ target · ${shortDay(block.day)}` : perfBasis === "prev" ? `Prev. day logins ÷ target · ${shortDay(prevHist!.day)}` : "Performance";
  const perfOf = (c: (typeof block.cities)[number]): number | null => {
    if (perfBasis === "today") return c.target > 0 ? pct(hist.cities[c.city]?.achieved ?? null, c.target) : null;
    if (perfBasis === "prev") return pct(c.prevDayLogins, prevHist!.cities[c.city]?.target ?? 0);
    return null;
  };
  const rows = block.cities.map((c) => ({ c, perf: perfOf(c), fit: pct(c.active, c.deployed) ?? 0 }));
  const ranked = rows.filter((r) => r.perf !== null).sort((a, b) => b.perf! - a.perf!);
  const rankOf = new Map(ranked.map((r, k) => [r.c.city, k + 1]));
  const bestCity = ranked.length > 1 ? ranked[0].c.city : null;
  const worstCity = ranked.length > 1 ? ranked[ranked.length - 1].c.city : null;
  const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : dir * (a - b));
  const sorted = [...rows].sort((a, b) => {
    switch (sort) {
      case "best": return nullsLast(a.perf, b.perf, -1);
      case "worst": return nullsLast(a.perf, b.perf, 1);
      case "fit": return b.fit - a.fit;
      case "unfit": return b.c.unfit - a.c.unfit;
      case "deployed": return b.c.deployed - a.c.deployed;
      case "city": return a.c.city.localeCompare(b.c.city);
      default: return 0;
    }
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Daily Targets" description={`Rental operations · ${dayLong(block.day)} · from the Daily Target sheet, updates live every minute`}>
        <LiveRefresh seconds={60} />
        <Link
          href={i > 0 ? `/targets?day=${days[i - 1].day}${sort !== "sheet" ? `&sort=${sort}` : ""}` : "#"}
          aria-disabled={i === 0}
          className={cn(buttonVariants({ variant: "outline", size: "icon" }), i === 0 && "pointer-events-none opacity-40")}
          aria-label="Previous day"
          title="Previous day"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <form action="/targets" className="flex items-center gap-2">
          {sort !== "sheet" ? <input type="hidden" name="sort" value={sort} /> : null}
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
          href={i < days.length - 1 ? `/targets?day=${days[i + 1].day}${sort !== "sheet" ? `&sort=${sort}` : ""}` : "#"}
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

      {/* ---------- Summary: one row of plain figures ---------- */}
      <Card>
        <CardHeader>
          <CardTitle>Summary · {shortDay(block.day)}</CardTitle>
          <p className="text-xs text-muted-foreground">
            {noTarget ? <span className="font-medium text-amber-700">{noTargetNote(block.day)}. </span> : null}
            Rent: {RENT_NOTE}
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
            <Fig label="Login target" value={noTarget ? "Not set" : num(t.target)} sub={noTarget ? "No target in sheet" : `Revenue ${rupees(t.targetRevenue)}`} muted={noTarget} />
            <Fig
              label="Logins"
              value={achieved === null ? "Pending" : num(achieved)}
              sub={achieved === null ? "Known after next day" : noTarget ? "No target that day" : `${(pct(achieved, t.target) ?? 0).toFixed(0)}% of target`}
              muted={achieved === null}
              color={achieved === null || noTarget ? undefined : tone(pct(achieved, t.target))}
            />
            <Fig
              label="Previous day logins"
              value={num(t.prevDayLogins)}
              sub={prevHist && !prevNoTarget && yesterdayPct !== null ? `${yesterdayPct.toFixed(0)}% of ${num(prevHist.target)}` : "No target that day"}
              color={prevNoTarget ? undefined : tone(yesterdayPct)}
            />
            <Fig
              label="Previous day revenue"
              value={prevHist?.actualRevenue != null ? rupees(prevHist.actualRevenue) : "-"}
              sub={prevHist?.actualRevenue != null && !prevNoTarget ? `${(pct(prevHist.actualRevenue, prevHist.targetRevenue) ?? 0).toFixed(0)}% of ${rupees(prevHist.targetRevenue)}` : "No target that day"}
              color={prevHist?.actualRevenue != null && !prevNoTarget ? tone(pct(prevHist.actualRevenue, prevHist.targetRevenue)) : undefined}
            />
            <Fig label="Deployed" value={num(t.deployed)} sub={`${block.cities.length} cities${t.onboarding ? ` · ${num(t.onboarding)} onboarding` : ""}`} />
            <Fig label="Fit / unfit" value={`${num(t.active)} / ${num(t.unfit)}`} sub={`${(pct(t.active, t.deployed) ?? 0).toFixed(0)}% fit`} color={tone(pct(t.active, t.deployed))} />
          </div>
        </CardContent>
      </Card>

      {/* ---------- Cities ---------- */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-4 w-4 text-teal-600" aria-hidden /> City-wise target
          </CardTitle>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Sort by</span>
            {SORTS.map((o) => (
              <Link
                key={o.key}
                href={sortHref(o.key)}
                scroll={false}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium ring-1 transition",
                  sort === o.key ? "bg-teal-600 text-white ring-teal-600" : "bg-white text-slate-600 ring-slate-200 hover:ring-teal-400 hover:text-slate-900",
                )}
              >
                {o.label}
              </Link>
            ))}
          </div>
          {bestCity && worstCity ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Ranked by {perfLabel.toLowerCase()}. Best: <span className="font-semibold text-teal-700">{bestCity}</span> · Lowest: <span className="font-semibold text-red-600">{worstCity}</span>
            </p>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <thead>
              <tr>
                <Th className="w-10 text-center">#</Th>
                <Th>City</Th>
                <Th>Performance</Th>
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
              {sorted.map(({ c, perf }) => {
                const a = hist.cities[c.city]?.achieved ?? null;
                const rank = rankOf.get(c.city);
                return (
                  <tr key={c.city} className={cn(c.city === bestCity && "bg-teal-50/60", c.city === worstCity && "bg-red-50/50")}>
                    <Td className="text-center tabular-nums">
                      {rank ? (
                        <span
                          className={cn(
                            "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                            c.city === bestCity ? "bg-teal-600 text-white" : c.city === worstCity ? "bg-red-500 text-white" : "bg-slate-100 text-slate-600",
                          )}
                        >
                          {rank}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </Td>
                    <Td className="font-medium">{c.city}</Td>
                    <Td title={perfLabel}>
                      <PctBar value={perf} />
                    </Td>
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
                <Td />
                <Td>Total</Td>
                <Td>
                  <PctBar value={perfBasis === "today" ? pct(achieved, t.target) : perfBasis === "prev" ? yesterdayPct : null} />
                </Td>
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
                    <Td className="text-muted-foreground">{h.am ?? "-"}</Td>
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

      {/* ---------- Trend ---------- */}
      <Card>
        <CardHeader>
          <CardTitle>Last {trend.length} days</CardTitle>
        </CardHeader>
        <CardContent>
          <TargetsChart data={trend.map((h) => ({ day: h.day, target: h.target, achieved: h.achieved, targetRevenue: h.targetRevenue, actualRevenue: h.actualRevenue }))} />
        </CardContent>
      </Card>
    </div>
  );
}
