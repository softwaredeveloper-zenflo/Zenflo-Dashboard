import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { FilterBar, FilterSelect, Pagination, SearchInput } from "@/components/list-tools";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, EmptyState, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui/card";
import { SheetSync } from "@/components/sheet-sync";
import { syncLeasingSheetNow, syncTicketSheetNow } from "@/actions/tickets";
import { lastTicketSheetSync } from "@/lib/tickets/sheet-sync";
import { lastLeasingSheetSync, leasingSheetId } from "@/lib/tickets/leasing-sync";
import { db } from "@/db";
import { serviceTickets, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { CATEGORIES, CATEGORY_LABEL, TICKET_SERVICE_LABEL, TICKET_STATUSES, TICKET_STATUS_LABEL } from "@/lib/constants";
import { formatDate, formatDateTime, pageNumber, type SearchParams } from "@/lib/utils";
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
  const { f, service, where, filtered, byResolved } = ticketFilters(sp);
  const mine = eq(serviceTickets.service, service);
  const keep = { service: f.service };
  const label = TICKET_SERVICE_LABEL[service];
  const page = pageNumber(sp.page);

  const joined = () => db.select({ total: sql<number>`count(*)`.mapWith(Number) }).from(serviceTickets).leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId));

  const [[{ total }], rows, cityRows, hubRows, lastSync] = await Promise.all([
    joined().where(where),
    db
      .select({ t: serviceTickets, category: vehicles.category })
      .from(serviceTickets)
      .leftJoin(vehicles, eq(vehicles.id, serviceTickets.vehicleId))
      .where(where)
      .orderBy(...(byResolved ? [desc(serviceTickets.resolvedAt)] : []), desc(serviceTickets.submittedAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.selectDistinct({ v: serviceTickets.cityText }).from(serviceTickets).where(and(mine, isNotNull(serviceTickets.cityText))).orderBy(asc(serviceTickets.cityText)),
    db.selectDistinct({ v: serviceTickets.hubText }).from(serviceTickets).where(and(mine, isNotNull(serviceTickets.hubText))).orderBy(asc(serviceTickets.hubText)),
    service === "leasing" ? lastLeasingSheetSync() : lastTicketSheetSync(),
  ]);
  const sheetId = service === "leasing" ? leasingSheetId() : process.env.TICKETS_SHEET_ID?.trim();
  const sheetUrl = sheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit` : null;
  return (
    <div className="space-y-5">
      <PageHeader title={`All ${label.toLowerCase()} service tickets`} description={`${total.toLocaleString("en-IN")} ticket(s)${filtered ? " match these filters" : ""}. Open any ticket for its full details.`}>
        <Link href={f.service ? `/tickets?service=${f.service}` : "/tickets"} className={buttonVariants({ variant: "outline" })}>
          <ArrowLeft className="h-4 w-4" /> Summary
        </Link>
        {can(user, "tickets", "export") ? <DownloadButton href="/tickets/export" params={f} /> : null}
        {user.role === "admin" ? (
          <Link href="/tickets/sync" className={buttonVariants({ variant: "outline" })}>
            Sync log
          </Link>
        ) : null}
      </PageHeader>

      {/* Each service syncs from its own form sheet. */}
      <Card>
        <CardContent className="py-3">
          {service === "rental" ? (
            <SheetSync last={lastSync} sheetUrl={sheetUrl} action={syncTicketSheetNow} noun="ticket" issueHint="open Sync log to fix and retry them" />
          ) : (
            <SheetSync last={lastSync} sheetUrl={sheetUrl} action={syncLeasingSheetNow} noun="ticket" issueHint="rows without a readable date or ticket number are skipped" />
          )}
        </CardContent>
      </Card>

      <Card>
        <FilterBar basePath="/tickets/list" keep={keep}>
          <SearchInput value={f.q} placeholder="Vehicle no., chassis or ticket ID" />
          <FilterSelect name="status" label="Ticket status" value={f.status} options={TICKET_STATUSES.filter((s) => s !== "in_progress").map((s) => ({ value: s, label: TICKET_STATUS_LABEL[s] }))} />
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
          <EmptyState title={filtered ? "No tickets match these filters" : "No tickets yet"} hint={filtered ? "Clear the filters to see all tickets." : service === "leasing" ? "Leasing tickets will show here once the leasing form is connected." : "Run `npm run seed:tickets` to load the existing responses."} />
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
                    <StatusBadge value={t.status === "in_progress" ? "open" : t.status} label={TICKET_STATUS_LABEL[t.status === "in_progress" ? "open" : t.status]} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination basePath="/tickets/list" params={f} page={page} pageSize={PAGE_SIZE} total={total} />
      </Card>
    </div>
  );
}
