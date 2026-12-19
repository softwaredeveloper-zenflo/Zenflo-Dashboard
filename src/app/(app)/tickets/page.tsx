import { eq, sql } from "drizzle-orm";
import { ArrowRight, CalendarDays, ClipboardList, MapPin, Warehouse } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DownloadButton } from "@/components/download-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { BrandMark } from "@/components/brand-logo";
import { db } from "@/db";
import { serviceTickets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { TICKET_SERVICES, TICKET_SERVICE_LABEL, pick } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { cn, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Service ticket summary for one service (Rental or Leasing, picked with the
// buttons in the header): status counts, month-wise, city and hub tables. The
// full ticket list with every detail is on /tickets/list.
export default async function TicketsSummaryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("tickets");
  const sp = await searchParams;

  // Older links (dashboard, reports, emails) open /tickets with filters: those
  // are list views, so send them to the full list with the same filters.
  // "service" alone stays here: it picks Rental or Leasing for this summary.
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    for (const one of Array.isArray(v) ? v : [v]) if (one) q.append(k, one);
  }
  if ([...q.keys()].some((k) => k !== "service")) redirect(`/tickets/list?${q.toString()}`);
  const service = pick(typeof sp.service === "string" ? sp.service : undefined, TICKET_SERVICES) ?? "rental";
  const label = TICKET_SERVICE_LABEL[service];
  const mine = eq(serviceTickets.service, service);
  const extra: Record<string, string> = service === "rental" ? {} : { service };

  const n = (s: ReturnType<typeof sql>) => sql<number>`${s}`.mapWith(Number);
  const counts = {
    raised: n(sql`count(*)`),
    open: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
    resolved: n(sql`count(*) filter (where ${serviceTickets.status} = 'resolved')`),
    stale: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved' and ${serviceTickets.submittedAt} < now() - interval '7 days')`),
    month: n(sql`count(*) filter (where ${serviceTickets.submittedAt} >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')`),
  };

  const monthKey = sql<string>`to_char(date_trunc('month', ${serviceTickets.submittedAt} at time zone 'Asia/Kolkata'), 'YYYY-MM')`;
  const [[all], months, cities, hubs] = await Promise.all([
    db.select(counts).from(serviceTickets).where(mine),
    db
      .select({ month: monthKey, raised: counts.raised, open: counts.open, resolved: counts.resolved })
      .from(serviceTickets)
      .where(mine)
      .groupBy(sql`1`)
      .orderBy(sql`1 desc`),
    db
      .select({ name: sql<string | null>`nullif(trim(${serviceTickets.cityText}), '')`, ...counts })
      .from(serviceTickets)
      .where(mine)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`),
    db
      .select({ name: sql<string | null>`nullif(trim(${serviceTickets.hubText}), '')`, city: sql<string | null>`max(nullif(trim(${serviceTickets.cityText}), ''))`, ...counts })
      .from(serviceTickets)
      .where(mine)
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
  ]);
  const num = (v: number) => v.toLocaleString("en-IN");
  const pct = all.raised ? Math.round((all.resolved / all.raised) * 100) : 0;
  const list = (p: Record<string, string>) => `/tickets/list?${new URLSearchParams({ ...extra, ...p }).toString()}`;
  const hubLimit = Math.max(months.length + cities.length + 2, 15);
  const underPct = all.raised ? Math.round(((all.open - all.stale) / all.raised) * 100) : 0;
  const overPct = all.raised ? Math.round((all.stale / all.raised) * 100) : 0;

  const boxes = [
    { k: "Raised", n: all.raised, sub: `${num(all.month)} this month`, href: list({}), tone: "text-slate-900" },
    { k: "Open", n: all.open, sub: "Not resolved yet", href: list({ status: "open" }), tone: "text-amber-600" },
    { k: "Open over 7 days", n: all.stale, sub: "Need follow-up", href: list({ status: "open" }), tone: "text-red-600" },
    { k: "Resolved", n: all.resolved, sub: "Fixed and closed", href: list({ status: "resolved" }), tone: "text-teal-700" },
  ];

  return (
    <div className="space-y-3">
      <PageHeader title="Service Tickets" description={`Summary of ${label.toLowerCase()} service tickets from the service request form. Open the full list for every ticket's details.`}>
        {/* Rental / Leasing switch, next to the download. */}
        <div className="inline-flex rounded-lg border border-border bg-white/70 p-0.5" role="tablist" aria-label="Service">
          {TICKET_SERVICES.map((s) => (
            <Link
              key={s}
              href={s === "rental" ? "/tickets" : `/tickets?service=${s}`}
              role="tab"
              aria-selected={s === service}
              className={cn("rounded-md px-3.5 py-1.5 text-sm font-medium transition", s === service ? "bg-teal-700 text-white shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {TICKET_SERVICE_LABEL[s]}
            </Link>
          ))}
        </div>
        {can(user, "tickets", "export") ? <DownloadButton href="/tickets/export" params={extra} /> : null}
        {user.role === "admin" ? (
          <Link href="/tickets/sync" className={buttonVariants({ variant: "outline" })}>
            Sync log
          </Link>
        ) : null}
        <Link href={list({})} className={buttonVariants()}>
          All tickets <ArrowRight className="h-4 w-4" />
        </Link>
      </PageHeader>

      {/* Leasing before its form is connected: say so instead of empty tables. */}
      {all.raised === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <ClipboardList className="h-8 w-8 text-teal-600" aria-hidden />
            <p className="text-base font-semibold">No {label.toLowerCase()} service tickets yet</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {service === "leasing"
                ? "The leasing service request form is not connected yet. Once its link is set up, tickets will show here with the same summary as Rental."
                : "Tickets from the service request form will show here."}
            </p>
          </CardContent>
        </Card>
      ) : (
      <>
      {/* Top: summary across the full width (four counts + resolution rate). */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <BrandMark className="h-5" label="" /> {label} · Zenflo
            <span className="ml-auto text-xs font-normal text-muted-foreground">Service tickets for the {label.toLowerCase()} fleet</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
            {boxes.map((b) => (
              <Link key={b.k} href={b.href} className="rounded-xl border border-slate-200/70 bg-white/70 px-4 py-2.5 transition hover:border-indigo-200 hover:shadow-elev-1">
                <span className="block text-sm text-muted-foreground">{b.k}</span>
                <span className={cn("block text-3xl font-semibold tabular-nums", b.tone)}>{num(b.n)}</span>
                <span className="block truncate text-xs text-muted-foreground">{b.sub}</span>
              </Link>
            ))}
            <div className="col-span-2 rounded-xl border border-slate-200/70 bg-white/70 px-4 py-2.5 lg:col-span-1">
              <span className="block text-sm text-muted-foreground">Resolution rate</span>
              <span className="block text-3xl font-semibold tabular-nums" style={{ color: pct >= 90 ? "#0f766e" : pct >= 75 ? "#d97706" : "#dc2626" }}>
                {pct}%
              </span>
              <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-slate-100" title={`Resolved ${pct}% · Open under 7 days ${underPct}% · Open over 7 days ${overPct}%`}>
                <div className="h-full bg-teal-500" style={{ width: `${pct}%` }} />
                <div className="h-full bg-amber-400" style={{ width: `${underPct}%` }} />
                <div className="h-full bg-red-500" style={{ width: `${overPct}%` }} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Below: month-wise and city on the left, hub on the right, same height.
          The hub table shows about as many rows as the left column holds. */}
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="flex flex-col gap-3">
          <MonthWise rows={months} total={all} link={list} />
          <Breakdown className="flex-1" title="By city" icon={MapPin} label="City" rows={cities} total={all} link={(name, extra) => list({ city: name, ...extra })} />
        </div>
        <Breakdown className="h-full" limit={hubLimit} title="By hub" icon={Warehouse} label="Hub" rows={hubs} total={all} link={(name, extra) => list({ hub: name, ...extra })} />
      </div>
      </>
      )}
    </div>
  );
}

type MonthRow = { month: string; raised: number; open: number; resolved: number };

// Month-wise summary: tickets raised in each month (by submit date, IST) and
// how many of those are resolved or still open. Newest month first.
function MonthWise({ rows, total, link }: { rows: MonthRow[]; total: Omit<MonthRow, "month">; link: (p: Record<string, string>) => string }) {
  const num = (v: number) => v.toLocaleString("en-IN");
  const rate = (r: Omit<MonthRow, "month">) => (r.raised ? Math.round((r.resolved / r.raised) * 100) : 0);
  const rateTone = (p: number) => (p >= 90 ? "text-teal-700" : p >= 75 ? "text-amber-600" : "text-red-600");
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarDays className="h-4 w-4 text-teal-600" aria-hidden /> Month wise
          <span className="ml-auto text-xs font-normal text-muted-foreground">By month raised</span>
        </CardTitle>
      </CardHeader>
      <Table className="table-fixed">
        <colgroup>
          <col />
          <col className="w-[4.5rem]" />
          <col className="w-[5.5rem]" />
          <col className="w-[4.5rem]" />
          <col className="w-[5.5rem]" />
        </colgroup>
        <thead>
          <tr>
            <Th>Month</Th>
            <Th className="text-right">Raised</Th>
            <Th className="text-right">Resolved</Th>
            <Th className="text-right">Open</Th>
            <Th className="text-right">Resolved %</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const [y, m] = r.month.split("-").map(Number);
            const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
            const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
            const range = { from: `${r.month}-01`, to: `${r.month}-${String(last).padStart(2, "0")}` };
            const p = rate(r);
            return (
              <tr key={r.month} className="hover:bg-muted/40">
                <Td className="py-2 font-medium">{label}</Td>
                <Td className="py-2 text-right tabular-nums">
                  <Link href={link(range)} className="font-medium text-slate-900 hover:underline">
                    {num(r.raised)}
                  </Link>
                </Td>
                <Td className="py-2 text-right tabular-nums">
                  <Link href={link({ ...range, status: "resolved" })} className="text-teal-700 hover:underline">
                    {num(r.resolved)}
                  </Link>
                </Td>
                <Td className="py-2 text-right tabular-nums">
                  {r.open ? (
                    <Link href={link({ ...range, status: "open" })} className="text-amber-600 hover:underline">
                      {num(r.open)}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </Td>
                <Td className={cn("py-2 text-right font-medium tabular-nums", rateTone(p))}>{p}%</Td>
              </tr>
            );
          })}
          <tr className="border-t-2 border-border bg-slate-50 font-semibold">
            <Td className="py-2">Total</Td>
            <Td className="py-2 text-right tabular-nums">{num(total.raised)}</Td>
            <Td className="py-2 text-right tabular-nums text-teal-700">{num(total.resolved)}</Td>
            <Td className="py-2 text-right tabular-nums text-amber-600">{num(total.open)}</Td>
            <Td className={cn("py-2 text-right tabular-nums", rateTone(rate(total)))}>{rate(total)}%</Td>
          </tr>
        </tbody>
      </Table>
    </Card>
  );
}

type Row = { name: string | null; city?: string | null; raised: number; open: number; resolved: number; stale: number; month: number };

// One compact table: a row per city (or hub) with raised, open, resolved and
// open-over-7-days, in fixed equal number columns. Rows without a name go last.
// limit: show the busiest rows only, the rest summed in one "Other" row.
function Breakdown({ className, title, icon: Icon, label, rows, total, link, limit }: { className?: string; limit?: number; title: string; icon: typeof MapPin; label: string; rows: Row[]; total: Omit<Row, "name">; link: (name: string, extra?: Record<string, string>) => string }) {
  const num = (v: number) => v.toLocaleString("en-IN");
  const ordered = [...rows].sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0));
  const sorted = limit && ordered.length > limit + 1 ? ordered.slice(0, limit) : ordered;
  const rest = ordered.slice(sorted.length);
  const other = rest.reduce((o, r) => ({ raised: o.raised + r.raised, open: o.open + r.open, resolved: o.resolved + r.resolved, stale: o.stale + r.stale }), { raised: 0, open: 0, resolved: 0, stale: 0 });
  const cell = (v: number, href: string | null, tone: string) => (
    <Td className="py-2 text-right tabular-nums">
      {v && href ? (
        <Link href={href} className={cn("hover:underline", tone)}>
          {num(v)}
        </Link>
      ) : (
        <span className={v ? tone : "text-muted-foreground"}>{num(v)}</span>
      )}
    </Td>
  );
  return (
    // When the card is stretched to line up with the other column, the table
    // fills it: the extra height is shared by the rows, not left blank below.
    <Card className={cn("flex flex-col [&>div:last-child]:flex-1 [&_table]:h-full", className)}>
      <CardHeader className="pb-1">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-teal-600" aria-hidden /> {title}
        </CardTitle>
      </CardHeader>
      <Table className="table-fixed">
        <colgroup>
          <col />
          <col className="w-[4.5rem]" />
          <col className="w-[4.5rem]" />
          <col className="w-[5.5rem]" />
          <col className="w-[5.5rem]" />
        </colgroup>
        <thead>
          <tr>
            <Th>{label}</Th>
            <Th className="text-right">Raised</Th>
            <Th className="text-right">Open</Th>
            <Th className="text-right">Resolved</Th>
            <Th className="text-right">Over 7 days</Th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const at = (extra: Record<string, string> = {}) => (r.name ? link(r.name, extra) : null);
            return (
              <tr key={r.name ?? "none"} className="hover:bg-muted/40">
                <Td className="truncate py-2 font-medium">
                  {r.name ?? <span className="font-normal text-muted-foreground">Not given</span>}
                  {r.city && r.city !== r.name ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.city}</span> : null}
                </Td>
                {cell(r.raised, at(), "font-medium text-slate-900")}
                {cell(r.open, at({ status: "open" }), "text-amber-600")}
                {cell(r.resolved, at({ status: "resolved" }), "text-teal-700")}
                {cell(r.stale, null, "font-medium text-red-600")}
              </tr>
            );
          })}
          {rest.length ? (
            <tr className="text-muted-foreground">
              <Td className="truncate py-2">Other {num(rest.length)} {label.toLowerCase()}s</Td>
              <Td className="py-2 text-right tabular-nums">{num(other.raised)}</Td>
              <Td className="py-2 text-right tabular-nums">{num(other.open)}</Td>
              <Td className="py-2 text-right tabular-nums">{num(other.resolved)}</Td>
              <Td className="py-2 text-right tabular-nums">{num(other.stale)}</Td>
            </tr>
          ) : null}
          <tr className="border-t-2 border-border bg-slate-50 font-semibold">
            <Td className="py-2">Total</Td>
            <Td className="py-2 text-right tabular-nums">{num(total.raised)}</Td>
            <Td className="py-2 text-right tabular-nums text-amber-600">{num(total.open)}</Td>
            <Td className="py-2 text-right tabular-nums text-teal-700">{num(total.resolved)}</Td>
            <Td className="py-2 text-right tabular-nums text-red-600">{num(total.stale)}</Td>
          </tr>
        </tbody>
      </Table>
    </Card>
  );
}
