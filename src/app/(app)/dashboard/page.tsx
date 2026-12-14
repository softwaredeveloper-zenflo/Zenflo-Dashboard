import { AlertTriangle, ArrowRight, CheckCircle2, Gauge, IndianRupee, MapPin, Route, Target, Truck, UserRound, Wrench } from "lucide-react";
import Link from "next/link";
import { Sparkline } from "@/components/bento/spark";
import { Donut, Figure, LegendRow, SplitBar, Tile } from "@/components/bento/tile";
import { CommandDeck } from "@/components/command-deck";
import { ZenfloMark } from "@/components/zenflo-logo";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { dailyTrend, istDay } from "@/lib/reports/daily";
import { totals as targetTotals } from "@/lib/targets/parse";
import { tryGetTargets } from "@/lib/targets/source";
import { attentionStats, driverStats, expenseStats, movementStats, ticketStats, vehicleStats, vehiclesByCity } from "@/lib/stats";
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

  const [v, d, m, t, byCity, x, att, trend, targets] = await Promise.all([
    seeVehicles ? vehicleStats() : null,
    seeDrivers ? driverStats() : null,
    seeMovements ? movementStats() : null,
    seeTickets ? ticketStats() : null,
    seeVehicles ? vehiclesByCity(10) : null,
    seeExpenses ? expenseStats() : null,
    seeVehicles && seeTickets ? attentionStats() : null,
    seeTickets || seeMovements || seeExpenses ? dailyTrend(today, 14) : null,
    seeTargets ? tryGetTargets() : null,
  ]);
  const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
  const num = (n: number) => n.toLocaleString("en-IN");
  const labels = (trend ?? []).map((r) => new Date(`${r.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }));
  const sum = (k: "ticketsRaised" | "ticketsResolved" | "movements" | "movementsDone" | "expenseAmount") => (trend ?? []).reduce((s, r) => s + r[k], 0);

  // "Waiting on someone" chips for the Fleet Command panel.
  const pulses = [
    m ? { label: "Movements awaiting approval", value: num(m.pending), href: "/movements?status=pending_approval", tone: "amber" as const, icon: "move" as const } : null,
    t ? { label: "Service tickets open", value: num(t.open + t.inProgress), href: "/tickets?status=open", tone: "red" as const, icon: "ticket" as const } : null,
    x ? { label: "Expenses pending approval", value: `${num(x.pendingCount)} · ${rupees(x.pendingAmount)}`, href: "/expenses?status=pending", tone: "violet" as const, icon: "expense" as const } : null,
    v ? { label: "Idle and unfit vehicles", value: num(v.idleUnfit), href: "/vehicles?deployment=idle&condition=unfit", tone: "sky" as const, icon: "idle" as const } : null,
  ].filter((p) => p !== null);

  // Needs attention: only items that are non-zero, most urgent first.
  const attention = [
    m && m.pending ? { n: num(m.pending), text: "vehicle movement(s) waiting for approval", href: "/movements?status=pending_approval", tone: "amber" } : null,
    x && x.pendingCount ? { n: num(x.pendingCount), text: `expense(s) waiting for a decision (${rupees(x.pendingAmount)})`, href: "/expenses?status=pending", tone: "amber" } : null,
    att && att.staleTickets ? { n: num(att.staleTickets), text: "service ticket(s) open for more than 7 days", href: "/tickets?status=open", tone: "red" } : null,
    att && att.openOnFit ? { n: num(att.openOnFit), text: "vehicle(s) with an open ticket but still marked Fit", href: "/vehicles?ticket=open_on_fit", tone: "red" } : null,
    att && att.resolvedStillUnfit ? { n: num(att.resolvedStillUnfit), text: "vehicle(s) repaired (ticket resolved) but still marked Unfit", href: "/vehicles?ticket=resolved_unfit", tone: "teal" } : null,
    v && v.idleUnfit ? { n: num(v.idleUnfit), text: "idle vehicle(s) waiting for repair", href: "/vehicles?deployment=idle&condition=unfit", tone: "slate" } : null,
    v && v.deployedUnmapped ? { n: num(v.deployedUnmapped), text: "deployed vehicle(s) with no business model set", href: "/vehicles?deployment=deployed&model=none", tone: "slate" } : null,
    v && v.needsReview ? { n: num(v.needsReview), text: "vehicle record(s) need review (registration or category)", href: "/vehicles?registration=needs_review", tone: "slate" } : null,
  ].filter((a) => a !== null);
  const DOT: Record<string, string> = { amber: "bg-amber-500", red: "bg-red-500", teal: "bg-teal-600", slate: "bg-slate-400" };

  const cityMax = Math.max(1, ...(byCity ?? []).map((c) => c.total));

  return (
    <div className="stagger space-y-6">
      <section aria-label="Zenflo Solutions" className="deck deck-sm brand-hero">
        <div className="deck-grid" aria-hidden />
        <div className="deck-glow" aria-hidden />
        <div className="relative z-[1] flex items-center gap-4 p-4 sm:gap-7 sm:px-7 sm:py-5">
          <ZenfloMark size={84} orbit label="Zenflo Solutions" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-teal-300">Zenflo Solutions · Fleet platform</p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">Main Dashboard</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Every number is counted live from the vehicle, driver, movement, ticket and expense records. Hover the tiles and charts for detail, and give the Z a click.
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-flow-dense grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
        {/* ---------------- Daily target (rental operations sheet) ---------------- */}
        {targets ? (
          <Tile title="Daily target · Rental operations" icon={Target} tone="teal" href="/targets" hrefLabel="Daily targets" className="md:col-span-6 lg:col-span-12">
            {targets.data ? (
              (() => {
                const days = targets.data.days;
                const block = days[days.length - 1];
                const tt = targetTotals(block);
                const prev = targets.data.history[days.length - 2] ?? null;
                const prevPct = prev && prev.target ? (tt.prevDayLogins / prev.target) * 100 : null;
                const dayName = new Date(`${block.day}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
                const barMax = Math.max(1, ...block.cities.map((c) => Math.max(c.target, c.prevDayLogins ?? 0)));
                return (
                  <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                      <Figure size="lg" value={tt.target > 0 ? num(tt.target) : "Not set"} label={tt.target > 0 ? `Login target · ${dayName}` : `Login target · ${dayName} (no target in sheet)`} href="/targets" tone="text-indigo-700" />
                      <Figure
                        size="lg"
                        value={num(tt.prevDayLogins)}
                        label={prev && !prev.target ? "Prev. day logins · no target that day" : prevPct === null ? "Previous day logins" : `Prev. day logins · ${prevPct.toFixed(0)}% of target`}
                        href="/targets"
                        tone={prevPct === null ? undefined : prevPct >= 95 ? "text-teal-700" : prevPct >= 80 ? "text-amber-600" : "text-red-600"}
                      />
                      <Figure size="lg" value={`${tt.deployed ? Math.round((tt.active / tt.deployed) * 100) : 0}%`} label={`Fit ÷ deployed · ${num(tt.active)} fit, ${num(tt.unfit)} unfit of ${num(tt.deployed)}`} href="/targets" />
                      <Figure size="lg" value={tt.target > 0 ? rupees(tt.targetRevenue) : "Not set"} label={`Target revenue · ${dayName}`} href="/targets" tone="text-indigo-700" />
                      <Figure
                        size="lg"
                        value={rupees(tt.prevDayRevenue)}
                        label={prev && !prev.target ? "Actual revenue prev. day · no target that day" : prev && prev.targetRevenue ? `Actual revenue prev. day · ${Math.round((tt.prevDayRevenue / prev.targetRevenue) * 100)}% of ${rupees(prev.targetRevenue)}` : "Actual revenue prev. day"}
                        href="/targets"
                        tone={prevPct === null ? undefined : prevPct >= 95 ? "text-teal-700" : prevPct >= 80 ? "text-amber-600" : "text-red-600"}
                      />
                    </div>
                    <div>
                      <div className="mb-2 flex gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm" style={{ background: C.indigo }} />
                          Target {dayName}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm" style={{ background: C.teal }} />
                          Logins previous day
                        </span>
                      </div>
                      <ul className="space-y-2">
                        {block.cities.map((c) => (
                          <li key={c.city} className="grid grid-cols-[6rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-xs">
                            <span className="truncate font-medium text-slate-700">{c.city}</span>
                            <span className="space-y-0.5">
                              <span className="bento-grow block h-1.5 rounded-full" style={{ width: `${(c.target / barMax) * 100}%`, background: C.indigo }} />
                              <span className="bento-grow block h-1.5 rounded-full" style={{ width: `${((c.prevDayLogins ?? 0) / barMax) * 100}%`, background: C.teal }} />
                            </span>
                            <span className="text-right tabular-nums text-muted-foreground">
                              <span className="font-semibold text-slate-900">{num(c.target)}</span> · {c.prevDayLogins === null ? "-" : num(c.prevDayLogins)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-sm text-muted-foreground">{targets.error}</p>
            )}
          </Tile>
        ) : null}

        {/* ---------------- Fleet hero ---------------- */}
        {v ? (
          <Tile title="Fleet overview" icon={Truck} tone="indigo" href="/vehicles" hrefLabel="All vehicles" className="md:col-span-6 lg:col-span-7 lg:row-span-2">
            <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
              <Figure size="xl" value={num(v.total)} label="Total vehicles - Zenflo" href="/vehicles" />
              <div className="flex gap-8">
                <Figure size="lg" value={num(v.fit)} label="Fit" href="/vehicles?condition=fit" tone="text-teal-700" />
                <Figure size="lg" value={num(v.unfit)} label="Unfit" href="/vehicles?condition=unfit" tone="text-red-600" />
              </div>
            </div>
            <div className="mt-6">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Where the fleet is right now</p>
              <SplitBar
                height="h-4"
                parts={[
                  { label: "Deployed", value: v.deployed, color: C.indigo, href: "/vehicles?deployment=deployed" },
                  { label: "Idle · ready (fit)", value: v.idleFit, color: C.teal, href: "/vehicles?deployment=idle&condition=fit" },
                  { label: "Idle · repair (unfit)", value: v.idleUnfit, color: C.red, href: "/vehicles?deployment=idle&condition=unfit" },
                ]}
              />
            </div>
            <div className="mt-5">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Registration</p>
              <SplitBar
                height="h-2.5"
                parts={[
                  { label: "Registered", value: v.registered, color: C.teal, href: "/vehicles?registration=registered" },
                  { label: "Not registered", value: v.notRegistered, color: "#94a3b8", href: "/vehicles?registration=not_registered" },
                  { label: "Needs review", value: Math.max(0, v.total - v.registered - v.notRegistered), color: "#f59e0b", href: "/vehicles?registration=needs_review" },
                ]}
              />
            </div>
            <div className="mt-auto grid grid-cols-2 gap-3 pt-5 sm:grid-cols-4">
              {[
                { k: "2-Wheeler", n: v.cat2w, href: "/vehicles?category=2w" },
                { k: "3-Wheeler", n: v.cat3w, href: "/vehicles?category=3w" },
                { k: "Deployed but unfit", n: v.deployedUnfit, href: "/vehicles?deployment=deployed&condition=unfit" },
                { k: "Need review", n: v.needsReview, href: "/vehicles?registration=needs_review" },
              ].map((s) => (
                <Link key={s.k} href={s.href} className="rounded-xl border border-slate-200/70 bg-white/70 px-3 py-2 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-elev-1">
                  <span className="block text-lg font-semibold tabular-nums text-slate-900">{num(s.n)}</span>
                  <span className="block text-[11px] text-muted-foreground">{s.k}</span>
                </Link>
              ))}
            </div>
          </Tile>
        ) : null}

        {/* ---------------- Needs attention ---------------- */}
        {attention.length || v || m || t || x ? (
          <Tile title="Needs attention" icon={AlertTriangle} tone="amber" className="md:col-span-6 lg:col-span-5 lg:row-span-2">
            {attention.length ? (
              <ul className="-mx-1 space-y-1">
                {attention.map((a) => (
                  <li key={a.text}>
                    <Link href={a.href} className="group/item flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-white hover:shadow-elev-1">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[a.tone], a.tone === "red" && "bento-pulse bento-red")} />
                      <span className="min-w-[3.25rem] text-right text-lg font-semibold tabular-nums text-slate-900">{a.n}</span>
                      <span className="text-sm leading-snug text-slate-600">{a.text}</span>
                      <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-slate-300 transition group-hover/item:translate-x-0.5 group-hover/item:text-slate-600" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
                <CheckCircle2 className="h-10 w-10 text-teal-600" aria-hidden />
                <p className="font-medium text-slate-900">All clear</p>
                <p className="text-sm text-muted-foreground">Nothing is waiting on anyone right now.</p>
              </div>
            )}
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

        {/* ---------------- Tickets ---------------- */}
        {t ? (
          <Tile title="Service tickets" icon={Wrench} tone="red" href="/tickets" className="md:col-span-6 lg:col-span-7">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Figure value={num(t.issued)} label="Issued" href="/tickets" />
              <Figure value={num(t.open)} label="Open / pending" href="/tickets?status=open" tone="text-amber-600" />
              <Figure value={num(t.inProgress)} label="In progress" href="/tickets?status=in_progress" tone="text-sky-700" />
              <Figure value={num(t.resolved)} label={`Resolved · ${t.issued ? Math.round((t.resolved / t.issued) * 100) : 0}%`} href="/tickets?status=resolved" tone="text-teal-700" />
            </div>
            {trend ? (
              <div className="mt-5">
                <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Last 14 days</span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: C.indigo }} />
                    Raised {num(sum("ticketsRaised"))}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: C.teal }} />
                    Resolved {num(sum("ticketsResolved"))}
                  </span>
                </div>
                <Sparkline
                  labels={labels}
                  series={[
                    { name: "Raised", color: C.indigo, values: trend.map((r) => r.ticketsRaised) },
                    { name: "Resolved", color: C.teal, values: trend.map((r) => r.ticketsResolved) },
                  ]}
                />
              </div>
            ) : null}
          </Tile>
        ) : null}

        {/* ---------------- Movements pipeline ---------------- */}
        {m ? (
          <Tile title="Vehicle movement" icon={Route} tone="sky" href="/movements" className="md:col-span-6 lg:col-span-5">
            <ol className="relative flex items-start justify-between gap-2">
              <span aria-hidden className="absolute left-[12%] right-[12%] top-5 h-0.5 bg-gradient-to-r from-amber-300 via-indigo-300 to-sky-400" />
              {[
                { k: "Awaiting approval", n: m.pending, href: "/movements?status=pending_approval", ring: "ring-amber-400 text-amber-700" },
                { k: "Approved", n: m.approved, href: "/movements?status=approved", ring: "ring-indigo-400 text-indigo-700" },
                { k: "In transit", n: m.inTransit, href: "/movements?status=in_transit", ring: "ring-sky-400 text-sky-700" },
              ].map((s) => (
                <li key={s.k} className="relative z-10 flex flex-1 flex-col items-center text-center">
                  <Link href={s.href} className={cn("flex h-10 min-w-10 items-center justify-center rounded-full bg-white px-2 text-sm font-semibold tabular-nums shadow-elev-1 ring-2 transition hover:scale-110", s.ring)}>
                    {num(s.n)}
                  </Link>
                  <span className="mt-1.5 text-xs text-muted-foreground">{s.k}</span>
                </li>
              ))}
            </ol>
            {trend ? (
              <div className="mt-4">
                <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Last 14 days</span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: C.indigo }} />
                    Requested {num(sum("movements"))}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: C.teal }} />
                    Arrived {num(sum("movementsDone"))}
                  </span>
                </div>
                <Sparkline
                  height={56}
                  labels={labels}
                  series={[
                    { name: "Requested", color: C.indigo, values: trend.map((r) => r.movements) },
                    { name: "Arrived", color: C.teal, values: trend.map((r) => r.movementsDone) },
                  ]}
                />
              </div>
            ) : null}
          </Tile>
        ) : null}

        {/* ---------------- Expenses ---------------- */}
        {x ? (
          <Tile title="Expenses" icon={IndianRupee} tone="violet" href="/expenses" className="md:col-span-6 lg:col-span-7">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Figure value={rupees(x.monthAmount)} label={`Spent this month · ${num(x.monthCount)}`} href="/expenses" />
              <Figure value={rupees(x.approvedMonth)} label="Approved this month" href="/expenses?status=approved" tone="text-teal-700" />
              <Figure value={rupees(x.pendingAmount)} label={`Pending · ${num(x.pendingCount)} waiting`} href="/expenses?status=pending" tone="text-amber-600" />
              <Figure value={rupees(x.total)} label="All expenses to date" href="/expenses" />
            </div>
            {trend ? (
              <div className="mt-5">
                <div className="mb-1 flex items-center gap-4 text-xs text-muted-foreground">
                  <span>Submitted per day, last 14 days</span>
                  <span className="ml-auto font-medium text-slate-700">{rupees(sum("expenseAmount"))}</span>
                </div>
                <Sparkline money labels={labels} series={[{ name: "Submitted", color: C.indigo, values: trend.map((r) => r.expenseAmount) }]} />
              </div>
            ) : null}
          </Tile>
        ) : null}

        {/* ---------------- Cities ---------------- */}
        {byCity && byCity.length ? (
          <Tile title="Vehicles by city" icon={MapPin} tone="teal" href="/vehicles" className="md:col-span-6 lg:col-span-5">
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
      </div>

      <CommandDeck
        name={user.fullName}
        deployedPct={v && v.total ? (v.deployed / v.total) * 100 : null}
        deployed={v?.deployed ?? 0}
        total={v?.total ?? 0}
        pulses={pulses}
        cities={byCity}
      />

      {!v && !d && !m && !t && !x && !targets ? (
        <p className="text-sm text-muted-foreground">Your account has dashboard access but no module permissions yet. Ask an Admin to grant them.</p>
      ) : null}
    </div>
  );
}
