import { asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import Link from "next/link";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { syncTicketSheetNow } from "@/actions/tickets";
import { SheetSync } from "@/components/sheet-sync";
import { StatCard } from "@/components/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { db } from "@/db";
import { serviceTickets, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { lastTicketSheetSync } from "@/lib/tickets/sheet-sync";
import { CATEGORIES, CATEGORY_LABEL, TICKET_STATUSES, TICKET_STATUS_LABEL } from "@/lib/constants";
import { formatDate, formatDateTime, pageNumber, type SearchParams } from "@/lib/utils";
import { Suspense } from "react";
import { TicketsShowcase } from "@/components/showcases";
import { DeckPanelSkeleton } from "@/components/viz3d/panel";
import { DownloadButton } from "@/components/download-button";
import { ticketFilters } from "@/lib/filters/tickets";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 50;

// "same day" / "after 4 days", by India calendar day.
const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
function daysOpen(raised: Date, resolved: Date): string {
  const days = Math.max(0, Math.round((Date.parse(istDate(resolved)) - Date.parse(istDate(raised))) / 86400000));
  return days === 0 ? "same day" : `after ${days} day${days === 1 ? "" : "s"}`;
}

export default async function TicketsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePage("tickets");
  const sp = await searchParams;
  const { f, where, statsWhere, filtered, byResolved } = ticketFilters(sp);
  const page = pageNumber(sp.page);

  const joined = () => db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(serviceTickets).leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId));

  const [[{ total }], rows, cityRows, hubRows, stats, lastSync] = await Promise.all([
    joined().where(where),
    db
      .select({ t: serviceTickets, category: vehicles.category })
      .from(serviceTickets)
      .leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
      .where(where)
      .orderBy(...(byResolved ? [desc(serviceTickets.resolvedAt)] : []), desc(serviceTickets.submittedAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.selectDistinct({ v: serviceTickets.cityText }).from(serviceTickets).where(isNotNull(serviceTickets.cityText)).orderBy(asc(serviceTickets.cityText)),
    db.selectDistinct({ v: serviceTickets.hubText }).from(serviceTickets).where(isNotNull(serviceTickets.hubText)).orderBy(asc(serviceTickets.hubText)),
    // Cards follow the filters, except the status filter itself (so all four stay comparable).
    (async () => {
      const [r] = await db
        .select({
          issued: sql<number>`count(*)`.mapWith(Number),
          resolved: sql<number>`count(*) filter (where ${serviceTickets.status} = 'resolved')`.mapWith(Number),
          open: sql<number>`count(*) filter (where ${serviceTickets.status} = 'open')`.mapWith(Number),
          inProgress: sql<number>`count(*) filter (where ${serviceTickets.status} = 'in_progress')`.mapWith(Number),
        })
        .from(serviceTickets)
        .leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
        .where(statsWhere);
      return r;
    })(),
    lastTicketSheetSync(),
  ]);
  const sheetId = process.env.TICKETS_SHEET_ID?.trim();
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : null;

  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/tickets?${s}` : "/tickets";
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Service Tickets" description="Tickets come from the Service Request Form-Zenflo Google Form. A ticket never changes a vehicle's condition, deployment status or assignment.">
        {can(user, "tickets", "export") ? <DownloadButton href="/tickets/export" params={f} /> : null}
        {user.role === "admin" ? (
          <Link href="/tickets/sync" className={buttonVariants({ variant: "outline" })}>
            Sync log
          </Link>
        ) : null}
      </PageHeader>

      <Card className="mb-5">
        <CardHeader className="pb-2">
          <CardTitle>Google Form responses</CardTitle>
          <p className="text-sm text-muted-foreground">
            New responses to the Service Request Form become tickets automatically every 15 minutes, and the service manager is emailed for each one.
          </p>
        </CardHeader>
        <CardContent>
          <SheetSync last={lastSync} sheetUrl={sheetUrl} action={syncTicketSheetNow} noun="ticket" issueHint="open Sync log to fix and retry them" />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard title="Service Tickets Raised" total={stats.issued} href={qs({ status: "" })} accent="border-t-slate-700" />
        <StatCard title="Service Tickets Resolved" total={stats.resolved} href={qs({ status: "resolved" })} accent="border-t-emerald-600" />
        <StatCard
          title="Resolved / Raised"
          total={stats.issued > 0 ? stats.resolved / stats.issued : 0}
          display={`${stats.issued > 0 ? Math.round((stats.resolved / stats.issued) * 100) : 0}%`}
          note={`${stats.resolved.toLocaleString("en-IN")} of ${stats.issued.toLocaleString("en-IN")} tickets resolved`}
          accent="border-t-violet-600"
        />
        <StatCard title="Open / Pending" total={stats.open} href={qs({ status: "open" })} accent="border-t-amber-500" />
        <StatCard title="In Progress" total={stats.inProgress} href={qs({ status: "in_progress" })} accent="border-t-sky-500" />
      </div>

      <Card>
        <FilterBar basePath="/tickets">
          <SearchInput value={f.q} placeholder="Vehicle no., chassis or ticket ID" />
          <FilterSelect name="status" label="Ticket status" value={f.status} options={TICKET_STATUSES.map((s) => ({ value: s, label: TICKET_STATUS_LABEL[s] }))} />
          <FilterSelect name="city" label="City" value={f.city} options={cityRows.map((c) => ({ value: c.v!, label: c.v! }))} />
          <FilterSelect name="hub" label="Hub" value={f.hub} options={hubRows.map((h) => ({ value: h.v!, label: h.v! }))} />
          <FilterSelect name="category" label="Vehicle category" value={f.category} options={[...CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] })), { value: "unlinked", label: "Vehicle not in master" }]} />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Raised from
            <input type="date" name="from" defaultValue={f.from} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Raised to
            <input type="date" name="to" defaultValue={f.to} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground" title="Tickets fixed in this period, whenever they were raised">
            Resolved from
            <input type="date" name="rfrom" defaultValue={f.rfrom} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Resolved to
            <input type="date" name="rto" defaultValue={f.rto} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground" />
          </label>
        </FilterBar>
        {rows.length === 0 ? (
          <EmptyState title={filtered ? "No tickets match these filters" : "No tickets yet"} hint={filtered ? "Clear the filters to see all tickets." : "Run `npm run seed:tickets` to load the existing responses."} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Ticket ID</Th>
                <Th>Raised</Th>
                <Th>Vehicle</Th>
                <Th>Category</Th>
                <Th>City</Th>
                <Th>Hub</Th>
                <Th>Issue</Th>
                <Th>Technician</Th>
                <Th>Resolved</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ t, category: cat }) => (
                <tr key={t.id} className="hover:bg-muted/40">
                  <Td className="whitespace-nowrap">
                    <Link href={`/tickets/${t.id}`} className="font-medium text-primary hover:underline">
                      {t.ticketNo}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">{formatDateTime(t.submittedAt)}</Td>
                  <Td>
                    {t.registrationText ?? "-"}
                    <span className="block font-mono text-xs text-muted-foreground">{t.chassisText ?? ""}</span>
                  </Td>
                  <Td>{cat ? CATEGORY_LABEL[cat] : t.vehicleId ? "-" : <span className="text-xs text-muted-foreground">Not in master</span>}</Td>
                  <Td>{t.cityText ?? "-"}</Td>
                  <Td>{t.hubText ?? "-"}</Td>
                  <Td className="max-w-xs">
                    <span className="line-clamp-2">{t.issueTypes ?? t.issueDescription ?? "-"}</span>
                  </Td>
                  <Td>{t.technicianName ?? "-"}</Td>
                  <Td className="whitespace-nowrap">
                    {t.resolvedAt ? (
                      <>
                        {formatDate(t.resolvedAt)}
                        <span className="block text-xs text-muted-foreground">{daysOpen(t.submittedAt, t.resolvedAt)}</span>
                      </>
                    ) : (
                      "-"
                    )}
                  </Td>
                  <Td>
                    <StatusBadge value={t.status} label={TICKET_STATUS_LABEL[t.status]} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination basePath="/tickets" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>

      <Suspense fallback={<DeckPanelSkeleton />}>
        <TicketsShowcase />
      </Suspense>
    </div>
  );
}
