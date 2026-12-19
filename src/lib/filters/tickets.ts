import { and, eq, gte, ilike, isNull, lt, or, type SQL, inArray } from "drizzle-orm";
import { serviceTickets, vehicles } from "@/db/schema";
import { CATEGORIES, TICKET_SERVICES, TICKET_STATUSES, pick } from "@/lib/constants";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Service ticket filters, shared by the Service Tickets page and its Excel
// download. Queries using them must left-join vehicles (category filter).
// where: all filters. statsWhere: all except status (the stat cards).
export function ticketFilters(sp: Params) {
  // Rental unless the URL asks for leasing; kept empty for rental so links stay short.
  const service = pick(first(sp.service), TICKET_SERVICES) ?? "rental";
  const f = {
    service: service === "rental" ? "" : service,
    q: first(sp.q),
    status: first(sp.status),
    city: first(sp.city),
    hub: first(sp.hub),
    category: first(sp.category),
    from: first(sp.from),
    to: first(sp.to),
    // Resolved between (India time): the service record for a period,
    // including tickets raised long before they were fixed.
    rfrom: first(sp.rfrom),
    rto: first(sp.rto),
  };

  const others: SQL[] = [eq(serviceTickets.service, service)];
  const status = pick(f.status, TICKET_STATUSES);
  if (f.city) others.push(eq(serviceTickets.cityText, f.city));
  if (f.hub) others.push(eq(serviceTickets.hubText, f.hub));
  const category = pick(f.category, CATEGORIES);
  if (category) others.push(eq(vehicles.category, category));
  if (f.category === "unlinked") others.push(isNull(serviceTickets.vehicleId));
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    others.push(
      or(
        ilike(serviceTickets.registrationText, like),
        ilike(serviceTickets.chassisText, like),
        ilike(serviceTickets.ticketNo, like),
      )!,
    );
  }
  // Date range is in India time, inclusive of both days.
  if (DATE.test(f.from))
    others.push(
      gte(serviceTickets.submittedAt, new Date(`${f.from}T00:00:00+05:30`)),
    );
  if (DATE.test(f.to))
    others.push(
      lt(
        serviceTickets.submittedAt,
        new Date(new Date(`${f.to}T00:00:00+05:30`).getTime() + 86400000),
      ),
    );

  const dayStart = (d: string) => new Date(`${d}T00:00:00+05:30`);
  if (DATE.test(f.rfrom)) others.push(gte(serviceTickets.resolvedAt, dayStart(f.rfrom)));
  if (DATE.test(f.rto)) others.push(lt(serviceTickets.resolvedAt, new Date(dayStart(f.rto).getTime() + 86400000)));
  const byResolved = DATE.test(f.rfrom) || DATE.test(f.rto);

  // The service split is always on, so it does not count as a filter.
  const narrowed = others.length > 1 || !!status;
  const conds = status
    ? [
        // "Open" covers in-progress tickets too (the screens show one Open count).
        status === "open" ? inArray(serviceTickets.status, ["open", "in_progress"]) : eq(serviceTickets.status, status),
        ...others,
      ]
    : others;
  return {
    f,
    service,
    where: and(...conds),
    statsWhere: and(...others),
    filtered: narrowed,
    // List newest-resolved first when filtering by resolved date.
    byResolved,
  };
}
