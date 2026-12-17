import { AlertTriangle, CheckCircle2, Gauge, IndianRupee, MapPin, Route, Target, Truck, UserRound, Wrench } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { BrandMark } from "@/components/brand-logo";
import { Donut, Figure, LegendRow, Tile } from "@/components/bento/tile";
import { requirePage } from "@/lib/auth";
import { CATEGORY_LABEL } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { dailyTrend, istDay } from "@/lib/reports/daily";
import { totals as targetTotals } from "@/lib/targets/parse";
import { tryGetTargets } from "@/lib/targets/source";
import { attentionStats, driverStats, expenseStats, movementStats, ticketStats, vehicleStats, vehiclesByCity, vehiclesByVariant } from "@/lib/stats";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Chart colours (validated together for colour-blind separation and contrast
// on white): indigo = deployed / raised, teal = ready / resolved / fit,
// red = needs repair / unfit. Every coloured mark is also labelled in text.
const C = { indigo: "#4f46e5", teal: "#0d9488", red: "#ef4444" };

export default async function DashboardPage() {
  const user = await requirePage("dashboard");
  const seeVehicles = can(user, "vehicles", "view");
  const seeDrivers = can(user, "drivers", "view");
  const seeMovements = can(user, "movements", "view");
  const seeTickets = can(user, "tickets", "view");
  const seeExpenses = can(user, "expenses", "view") || user.isExpenseApprover;
  const seeTargets = can(user, "targets", "view");
  const today = istDay();

  const [v, d, m, t, byCity, x, att, trend, targets, byVariant] = await Promise.all([
    seeVehicles ? vehicleStats() : null,
    seeDrivers ? driverStats() : null,
    seeMovements ? movementStats() : null,
    seeTickets ? ticketStats() : null,
    seeVehicles ? vehiclesByCity(10) : null,
    seeExpenses ? expenseStats() : null,
    seeVehicles && seeTickets ? attentionStats() : null,
    seeTickets || seeMovements || seeExpenses ? dailyTrend(today, 14) : null,
    seeTargets ? tryGetTargets() : null,
    seeVehicles ? vehiclesByVariant() : null,
  ]);
  const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
  const num = (n: number) => n.toLocaleString("en-IN");
  const pctOf = (a: number, b: number) => `${b ? Math.round((a / b) * 100) : 0}% of fleet`;
  const sum = (k: "ticketsRaised" | "ticketsResolved" | "movements" | "movementsDone" | "expenseAmount") => (trend ?? []).reduce((s, r) => s + r[k], 0);

  // Needs attention: only items that are non-zero, most urgent first.
  const attention = [
    m && m.pending ? { n: num(m.pending), text: "Movements waiting for approval", href: "/movements?status=pending_approval", tone: "amber" } : null,
    x && x.pendingCount ? { n: num(x.pendingCount), text: "Expenses waiting for approval", href: "/expenses?status=pending", tone: "amber" } : null,
    att && att.staleTickets ? { n: num(att.staleTickets), text: "Tickets open over 7 days", href: "/tickets?status=open", tone: "red" } : null,
    att && att.openOnFit ? { n: num(att.openOnFit), text: "Open ticket but marked Fit", href: "/vehicles?ticket=open_on_fit", tone: "red" } : null,
    att && att.resolvedStillUnfit ? { n: num(att.resolvedStillUnfit), text: "Repaired but still Unfit", href: "/vehicles?ticket=resolved_unfit", tone: "teal" } : null,
    v && v.idleUnfit ? { n: num(v.idleUnfit), text: "Idle vehicles waiting for repair", href: "/vehicles?deployment=idle&condition=unfit", tone: "slate" } : null,
    v && v.deployedUnmapped ? { n: num(v.deployedUnmapped), text: "Deployed with no business model", href: "/vehicles?deployment=deployed&model=none", tone: "slate" } : null,
    v && v.needsReview ? { n: num(v.needsReview), text: "Vehicle records need review", href: "/vehicles?registration=needs_review", tone: "slate" } : null,
  ].filter((a) => a !== null);
  const DOT: Record<string, string> = { amber: "bg-amber-500", red: "bg-red-500", teal: "bg-teal-600", slate: "bg-slate-400" };

  const cityMax = Math.max(1, ...(byCity ?? []).map((c) => c.total));

  return (
    <div className="stagger space-y-4">
      <div className="grid grid-flow-dense grid-cols-1 gap-3 md:grid-cols-6 lg:grid-cols-12">
        {/* ---------------- Fleet hero ---------------- */}
        {v ? (
          <Tile title="Fleet overview" icon={Truck} tone="indigo" href="/vehicles" hrefLabel="All vehicles" className="md:col-span-6 lg:col-span-12">
            {/* Four plain numbers: the whole fleet, then where it is. Deployed +
                idle (ready) + under repair add up to the total. */}
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5">
              {[
                { k: "Total vehicles", n: v.total, sub: "All categories", href: "/vehicles", tone: "text-slate-900" },
                { k: "On the road (deployed)", n: v.deployed, sub: pctOf(v.deployed, v.total), href: "/vehicles?deployment=deployed", tone: "text-indigo-700" },
                { k: "Ready to deploy", n: v.idleFit, sub: `Idle and fit · ${pctOf(v.idleFit, v.total)}`, href: "/vehicles?deployment=idle&condition=fit", tone: "text-teal-700" },
                { k: "Under repair", n: v.idleUnfit, sub: `Idle and unfit · ${pctOf(v.idleUnfit, v.total)}`, href: "/vehicles?deployment=idle&condition=unfit", tone: "text-red-600" },
              ].map((s, i) => (
                <Fragment key={s.k}>
                {i === 2 ? (
                  <div className="flex items-center rounded-xl border border-slate-200/70 bg-white/70 px-3.5 py-2">
                    <span className="grid min-w-0 flex-1 grid-cols-2 divide-x divide-slate-200/70">
                      {[
                        { k: "Leasing", n: v.leasing, href: "/vehicles?model=leasing" },
                        { k: "Renting", n: v.renting, href: "/vehicles?model=renting" },
                      ].map((b) => (
                        <Link key={b.k} href={b.href} className="min-w-0 px-3 first:pl-0 last:pr-0 hover:underline">
                          <span className="block text-sm text-muted-foreground">{b.k}</span>
                          <span className="block text-2xl font-semibold tabular-nums text-violet-700">{num(b.n)}</span>
                          <span className="block truncate text-xs text-muted-foreground">{pctOf(b.n, v.total)}</span>
                        </Link>
                      ))}
                    </span>
                  </div>
                ) : null}
                <Link href={s.href} className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white/70 px-3.5 py-2 transition hover:border-indigo-200 hover:shadow-elev-1">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-muted-foreground">{s.k}</span>
                    <span className={cn("block text-2xl font-semibold tabular-nums", s.tone)}>{num(s.n)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{s.sub}</span>
                  </span>
                  <BrandMark className="h-5 self-start opacity-40" label="" />
                </Link>
                </Fragment>
              ))}
            </div>
            {/* Categories (3-Wheeler left, 2-Wheeler right): one row per variant
                (Box, Loader, ...) with total, fit, unfit in four equal columns,
                so the numbers spread across the card with no empty gap. */}
            <div className="mt-3 grid items-start gap-3 md:grid-cols-2">
              {(["3w", "2w"] as const).map((c) => {
                const vs = (byVariant ?? []).filter((r) => r.category === c);
                const sum = (k: "total" | "fit" | "unfit") => vs.reduce((acc, r) => acc + r[k], 0);
                if (!sum("total")) return null;
                const q = (extra: string) => `/vehicles?category=${c}${extra}`;
                const row = "grid grid-cols-4 items-center px-3 py-1.5";
                const n = (v: number, href: string, tone: string) => (
                  <Link href={href} className={cn("text-center tabular-nums hover:underline", tone)}>
                    {num(v)}
                  </Link>
                );
                return (
                  <div key={c} className="overflow-hidden rounded-xl border border-slate-200/70 bg-white/70 text-sm">
                    <div className={cn(row, "border-b border-slate-200/70 text-xs font-medium text-muted-foreground")}>
                      <span className="font-semibold text-slate-900">{CATEGORY_LABEL[c]}</span>
                      <span className="text-center">Total</span>
                      <span className="text-center">Fit</span>
                      <span className="text-center">Unfit</span>
                    </div>
                    {vs.map((r) => {
                      const vq = `&variant=${encodeURIComponent(r.variant ?? "none")}`;
                      return (
                        <div key={r.variant ?? "none"} className={cn(row, "border-b border-slate-100")}>
                          <span className="truncate text-slate-700">{r.variant ?? "Variant not given"}</span>
                          {n(r.total, q(vq), "font-medium text-slate-900")}
                          {n(r.fit, q(`${vq}&condition=fit`), "text-teal-700")}
                          {n(r.unfit, q(`${vq}&condition=unfit`), "text-red-600")}
                        </div>
                      );
                    })}
                    <div className={cn(row, "bg-slate-50 font-semibold")}>
                      <span className="text-slate-900">Total</span>
                      {n(sum("total"), q(""), "text-slate-900")}
                      {n(sum("fit"), q("&condition=fit"), "text-teal-700")}
                      {n(sum("unfit"), q("&condition=unfit"), "text-red-600")}
                    </div>
                  </div>
                );
              })}
            </div>
          </Tile>
        ) : null}

        {/* ---------------- Deployed / Idle ---------------- */}
        {v ? (
          <>
            <Tile title="Deployed vehicles" icon={Gauge} tone="indigo" href="/vehicles?deployment=deployed" className="md:col-span-3 lg:col-span-4">
              <div className="flex items-center gap-4">
                <Donut
                  a={{ label: "Renting", value: v.deployedRenting, color: C.indigo }}
                  b={{ label: "Leasing", value: v.deployedLeasing, color: C.teal }}
                  center={num(v.deployed)}
                  sub="deployed"
                />
                <div className="flex-1 space-y-0.5">
                  <LegendRow seg={{ label: "Renting", value: v.deployedRenting, color: C.indigo, href: "/vehicles?deployment=deployed&model=renting" }} />
                  <LegendRow seg={{ label: "Leasing", value: v.deployedLeasing, color: C.teal, href: "/vehicles?deployment=deployed&model=leasing" }} />
                  {v.deployedUnmapped ? <LegendRow seg={{ label: "No model set", value: v.deployedUnmapped, color: "#cbd5e1", href: "/vehicles?deployment=deployed&model=none" }} /> : null}
                </div>
              </div>
            </Tile>
            <Tile title="Idle vehicles" icon={Wrench} tone="amber" href="/vehicles?deployment=idle" className="md:col-span-3 lg:col-span-4">
              <div className="flex items-center gap-4">
                <Donut a={{ label: "Fit", value: v.idleFit, color: C.teal }} b={{ label: "Unfit", value: v.idleUnfit, color: C.red }} center={num(v.idle)} sub="idle" />
                <div className="flex-1 space-y-0.5">
                  <LegendRow seg={{ label: "Fit · ready to deploy", value: v.idleFit, color: C.teal, href: "/vehicles?deployment=idle&condition=fit" }} />
                  <LegendRow seg={{ label: "Unfit · needs repair", value: v.idleUnfit, color: C.red, href: "/vehicles?deployment=idle&condition=unfit" }} />
                </div>
              </div>
            </Tile>
          </>
        ) : null}

        {/* ---------------- Drivers ---------------- */}
        {d ? (
          <Tile title="Drivers" icon={UserRound} tone="violet" href="/drivers" className="md:col-span-6 lg:col-span-4">
            <div className="flex items-end justify-between gap-4">
              <Figure size="lg" value={num(d.onRenting)} label="On Renting (own record or vehicle)" href="/drivers?model=renting" />
              <div className="flex gap-5 text-right">
                <Figure value={num(d.active)} label="Active" href="/drivers?status=active" tone="text-teal-700" />
                <Figure value={num(d.inactive)} label="Inactive" href="/drivers?status=inactive" tone="text-slate-500" />
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              {[
                { k: "Active 2W", n: d.active2w, href: "/drivers?status=active&category=2w" },
                { k: "Active 3W", n: d.active3w, href: "/drivers?status=active&category=3w" },
                { k: "Inactive 2W", n: d.inactive2w, href: "/drivers?status=inactive&category=2w" },
                { k: "Inactive 3W", n: d.inactive3w, href: "/drivers?status=inactive&category=3w" },
              ].map((s) => (
                <Link key={s.k} href={s.href} className="flex items-center justify-between rounded-lg bg-white/70 px-2.5 py-1.5 ring-1 ring-slate-200/70 hover:ring-violet-300">
                  <span className="text-muted-foreground">{s.k}</span>
                  <span className="font-semibold tabular-nums text-slate-900">{num(s.n)}</span>
                </Link>
              ))}
            </div>
          </Tile>
        ) : null}

        {/* ---------------- Daily target (rental operations sheet) ---------------- */}
        {targets ? (
          <Tile title="Daily target" icon={Target} tone="teal" href="/targets" hrefLabel="Daily targets" className="md:col-span-6 lg:col-span-12">
            {targets.data ? (
              (() => {
                const days = targets.data.days;
                const block = days[days.length - 1];
                const tt = targetTotals(block);
                const prev = targets.data.history[days.length - 2] ?? null;
                const pct = prev && prev.target ? Math.round((tt.prevDayLogins / prev.target) * 100) : null;
                const tone = pct === null ? undefined : pct >= 95 ? "text-teal-700" : pct >= 80 ? "text-amber-600" : "text-red-600";
                const dayName = new Date(`${block.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
                return (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <Figure value={tt.target > 0 ? num(tt.target) : "Not set"} label={`Login target · ${dayName}`} href="/targets" tone="text-indigo-700" />
                    <Figure value={num(tt.prevDayLogins)} label={pct === null ? "Logins previous day" : `Logins previous day · ${pct}%`} href="/targets" tone={tone} />
                    <Figure value={tt.target > 0 ? rupees(tt.targetRevenue) : "Not set"} label={`Target revenue · ${dayName}`} href="/targets" tone="text-indigo-700" />
                    <Figure value={rupees(tt.prevDayRevenue)} label="Revenue previous day" href="/targets" tone={tone} />
                  </div>
                );
              })()
            ) : (
              <p className="text-sm text-muted-foreground">{targets.error}</p>
            )}
          </Tile>
        ) : null}

        {/* ---------------- Tickets ---------------- */}
        {t ? (
          <Tile title="Service tickets" icon={Wrench} tone="red" href="/tickets" className="md:col-span-6 lg:col-span-7">
            <StatBoxes
              cols="grid-cols-3"
              items={[
                { k: "Issued", n: num(t.issued), href: "/tickets" },
                { k: "Open", n: num(t.open + t.inProgress), href: "/tickets?status=open", tone: "text-amber-600" },
                { k: "Resolved", n: num(t.resolved), sub: `${t.issued ? Math.round((t.resolved / t.issued) * 100) : 0}% of issued`, href: "/tickets?status=resolved", tone: "text-teal-700" },
              ]}
            />
            {trend ? <p className="mt-2.5 text-xs text-muted-foreground">Last 14 days: {num(sum("ticketsRaised"))} raised · {num(sum("ticketsResolved"))} resolved</p> : null}
          </Tile>
        ) : null}

        {/* ---------------- Movements ---------------- */}
        {m ? (
          <Tile title="Vehicle movement" icon={Route} tone="sky" href="/movements" className="md:col-span-6 lg:col-span-5">
            <StatBoxes
              cols="grid-cols-3"
              items={[
                { k: "Awaiting approval", n: num(m.pending), href: "/movements?status=pending_approval", tone: "text-amber-600" },
                { k: "Approved", n: num(m.approved), href: "/movements?status=approved", tone: "text-indigo-700" },
                { k: "In transit", n: num(m.inTransit), href: "/movements?status=in_transit", tone: "text-sky-700" },
              ]}
            />
            {trend ? <p className="mt-2.5 text-xs text-muted-foreground">Last 14 days: {num(sum("movements"))} requested · {num(sum("movementsDone"))} arrived</p> : null}
          </Tile>
        ) : null}

        {/* ---------------- Expenses ---------------- */}
        {x ? (
          <Tile title="Expenses" icon={IndianRupee} tone="violet" href="/expenses" className="md:col-span-6 lg:col-span-5">
            <StatBoxes
              cols="grid-cols-2"
              items={[
                { k: "This month", n: rupees(x.monthAmount), sub: `${num(x.monthCount)} expenses`, href: "/expenses" },
                { k: "Approved this month", n: rupees(x.approvedMonth), href: "/expenses?status=approved", tone: "text-teal-700" },
                { k: "Pending", n: rupees(x.pendingAmount), sub: `${num(x.pendingCount)} waiting`, href: "/expenses?status=pending", tone: "text-amber-600" },
                { k: "All to date", n: rupees(x.total), href: "/expenses" },
              ]}
            />
            {trend ? <p className="mt-2.5 text-xs text-muted-foreground">Last 14 days: {rupees(sum("expenseAmount"))} submitted</p> : null}
          </Tile>
        ) : null}

        {/* ---------------- Cities ---------------- */}
        {byCity && byCity.length ? (
          <Tile title="Vehicles by city" icon={MapPin} tone="teal" href="/vehicles" className="md:col-span-6 lg:col-span-7">
            <div className="mb-2 flex gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: C.indigo }} />
                Deployed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm" style={{ background: "#94a3b8" }} />
                Idle
              </span>
            </div>
            <ul className="space-y-2">
              {byCity.slice(0, 6).map((c) => (
                <li key={c.city}>
                  <Link href={c.cityId ? `/vehicles?city=${c.cityId}` : "/vehicles"} className="group/city block" title={`${c.city}: ${num(c.deployed)} deployed, ${num(c.idle)} idle`}>
                    <div className="mb-0.5 flex items-baseline justify-between text-xs">
                      <span className="font-medium text-slate-700 group-hover/city:text-slate-900">{c.city}</span>
                      <span className="tabular-nums text-muted-foreground">
                        <span className="font-semibold text-slate-900">{num(c.total)}</span> · {num(c.deployed)} / {num(c.idle)}
                      </span>
                    </div>
                    <div className="flex h-2 gap-0.5" style={{ width: `${(c.total / cityMax) * 100}%` }}>
                      {c.deployed ? <div className="bento-grow h-full rounded-l-full" style={{ width: `${(c.deployed / c.total) * 100}%`, background: C.indigo }} /> : null}
                      {c.idle ? <div className="bento-grow h-full flex-1 rounded-r-full bg-slate-400" /> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Tile>
        ) : null}

        {/* ---------------- Needs attention ---------------- */}
        {attention.length || v || m || t || x ? (
          <Tile title="Needs attention" icon={AlertTriangle} tone="amber" className="md:col-span-6 lg:col-span-12">
            {attention.length ? (
              <div className="flex flex-wrap justify-center gap-2.5" /* centred wrap: a short last row sits in the middle */>
                {attention.map((a) => (
                  <Link key={a.text} href={a.href} className="min-w-0 basis-[calc(50%-0.3125rem)] sm:basis-[calc(25%-0.46875rem)] rounded-xl border border-slate-200/70 bg-white/70 px-3.5 py-2 transition hover:border-indigo-200 hover:shadow-elev-1">
                    <span className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[a.tone])} />
                      <span className="text-2xl font-semibold tabular-nums text-slate-900">{a.n}</span>
                    </span>
                    <span className="block truncate text-sm text-muted-foreground" title={a.text}>
                      {a.text}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-3 py-1">
                <CheckCircle2 className="h-6 w-6 text-teal-600" aria-hidden />
                <p className="font-medium text-slate-900">All clear</p>
                <p className="text-sm text-muted-foreground">Nothing is waiting on anyone right now.</p>
              </div>
            )}
          </Tile>
        ) : null}
      </div>


      {!v && !d && !m && !t && !x && !targets ? (
        <p className="text-sm text-muted-foreground">Your account has dashboard access but no module permissions yet. Ask an Admin to grant them.</p>
      ) : null}
    </div>
  );
}

// A row of small count boxes (label, number, optional short line), the same
// style as Fleet overview. Each box opens the matching list.
function StatBoxes({ items, cols }: { items: { k: string; n: string; sub?: string; href: string; tone?: string }[]; cols: string }) {
  return (
    <div className={cn("grid gap-2.5", cols)}>
      {items.map((s) => (
        <Link key={s.k} href={s.href} className="min-w-0 rounded-xl border border-slate-200/70 bg-white/70 px-3.5 py-2 transition hover:border-indigo-200 hover:shadow-elev-1">
          <span className="block truncate text-sm text-muted-foreground">{s.k}</span>
          <span className={cn("block truncate text-2xl font-semibold tabular-nums", s.tone ?? "text-slate-900")}>{s.n}</span>
          {s.sub ? <span className="block truncate text-xs text-muted-foreground">{s.sub}</span> : null}
        </Link>
      ))}
    </div>
  );
}
