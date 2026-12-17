import { sql } from "drizzle-orm";
import { ArrowRight, MapPin, Warehouse } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DownloadButton } from "@/components/download-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Table, Td, Th } from "@/components/ui/card";
import { BrandMark } from "@/components/brand-logo";
import { db } from "@/db";
import { serviceTickets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { cn, type SearchParams } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Service ticket summary: status counts and a row per city. The full ticket
// list with every detail is on /tickets/list.
export default async function TicketsSummaryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("tickets");
  const sp = await searchParams;

  // Older links (dashboard, reports, emails) open /tickets with filters: those
  // are list views, so send them to the full list with the same filters.
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    for (const one of Array.isArray(v) ? v : [v]) if (one) q.append(k, one);
  }
  if (q.size) redirect(`/tickets/list?${q.toString()}`);

  const n = (s: ReturnType<typeof sql>) => sql<number>`${s}`.mapWith(Number);
  const counts = {
    raised: n(sql`count(*)`),
    open: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved')`),
    resolved: n(sql`count(*) filter (where ${serviceTickets.status} = 'resolved')`),
    stale: n(sql`count(*) filter (where ${serviceTickets.status} <> 'resolved' and ${serviceTickets.submittedAt} < now() - interval '7 days')`),
    month: n(sql`count(*) filter (where ${serviceTickets.submittedAt} >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')`),
  };

  const [[all], cities, hubs] = await Promise.all([
    db.select(counts).from(serviceTickets),
    db
      .select({ name: sql<string | null>`nullif(trim(${serviceTickets.cityText}), '')`, ...counts })
      .from(serviceTickets)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`),
    db
      .select({ name: sql<string | null>`nullif(trim(${serviceTickets.hubText}), '')`, city: sql<string | null>`max(nullif(trim(${serviceTickets.cityText}), ''))`, ...counts })
      .from(serviceTickets)
      .groupBy(sql`1`)
      .orderBy(sql`3 desc`),
  ]);
  const num = (v: number) => v.toLocaleString("en-IN");
  const pct = all.raised ? Math.round((all.resolved / all.raised) * 100) : 0;
  const list = (p: Record<string, string>) => `/tickets/list?${new URLSearchParams(p).toString()}`;

  const boxes = [
    { k: "Raised", n: all.raised, sub: `${num(all.month)} this month`, href: "/tickets/list", tone: "text-slate-900" },
    { k: "Open", n: all.open, sub: "Not resolved yet", href: list({ status: "open" }), tone: "text-amber-600" },
    { k: "Open over 7 days", n: all.stale, sub: "Need follow-up", href: list({ status: "open" }), tone: "text-red-600" },
    { k: "Resolved", n: all.resolved, sub: "Fixed and closed", href: list({ status: "resolved" }), tone: "text-teal-700" },
  ];

  return (
    <div className="space-y-3">
      <PageHeader title="Service Tickets" description="Summary of service tickets from the Service Request Form. Open the full list for every ticket's details.">
        {can(user, "tickets", "export") ? <DownloadButton href="/tickets/export" params={{}} /> : null}
        {user.role === "admin" ? (
          <Link href="/tickets/sync" className={buttonVariants({ variant: "outline" })}>
            Sync log
          </Link>
        ) : null}
        <Link href="/tickets/list" className={buttonVariants()}>
          All tickets <ArrowRight className="h-4 w-4" />
        </Link>
      </PageHeader>

      {/* Left: rental summary, then the city table. Right: hub table. */}
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <div className="space-y-3">
          {/* Rental service summary: four counts and the resolution rate. */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <BrandMark className="h-5" label="" /> Rental · Zenflo
                <span className="ml-auto text-xs font-normal text-muted-foreground">Service tickets for the rental fleet</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-0">
              <div className="grid grid-cols-2 gap-2.5">
                {boxes.map((b) => (
                  <Link key={b.k} href={b.href} className="rounded-xl border border-slate-200/70 bg-white/70 px-4 py-2.5 transition hover:border-indigo-200 hover:shadow-elev-1">
                    <span className="block text-sm text-muted-foreground">{b.k}</span>
                    <span className={cn("block text-3xl font-semibold tabular-nums", b.tone)}>{num(b.n)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{b.sub}</span>
                  </Link>
                ))}
              </div>
              <div className="rounded-xl border border-slate-200/70 bg-white/70 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Resolution rate</span>
                  <span className="text-3xl font-semibold tabular-nums" style={{ color: pct >= 90 ? "#0f766e" : pct >= 75 ? "#d97706" : "#dc2626" }}>
                    {pct}%
                  </span>
                </div>
                <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-teal-500" style={{ width: `${pct}%` }} />
                  <div className="h-full bg-amber-400" style={{ width: `${all.raised ? ((all.open - all.stale) / all.raised) * 100 : 0}%` }} />
                  <div className="h-full bg-red-500" style={{ width: `${all.raised ? (all.stale / all.raised) * 100 : 0}%` }} />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
                  <span>
                    <span className="mr-1 inline-block h-2 w-2 rounded-full bg-teal-500" />
                    Resolved {pct}%
                  </span>
                  <span>
                    <span className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-400" />
                    Open under 7 days {all.raised ? Math.round(((all.open - all.stale) / all.raised) * 100) : 0}%
                  </span>
                  <span>
                    <span className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />
                    Open over 7 days {all.raised ? Math.round((all.stale / all.raised) * 100) : 0}%
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
          <Breakdown title="By city" icon={MapPin} label="City" rows={cities} total={all} link={(name, extra) => list({ city: name, ...extra })} />
        </div>
        <Breakdown title="By hub" icon={Warehouse} label="Hub" rows={hubs} total={all} link={(name, extra) => list({ hub: name, ...extra })} />
      </div>
    </div>
  );
}

type Row = { name: string | null; city?: string | null; raised: number; open: number; resolved: number; stale: number; month: number };

// One compact table: a row per city (or hub) with raised, open, resolved and
// open-over-7-days, in fixed equal number columns. Rows without a name go last.
function Breakdown({ title, icon: Icon, label, rows, total, link }: { title: string; icon: typeof MapPin; label: string; rows: Row[]; total: Omit<Row, "name">; link: (name: string, extra?: Record<string, string>) => string }) {
  const num = (v: number) => v.toLocaleString("en-IN");
  const sorted = [...rows].sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0));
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
    <Card>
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
