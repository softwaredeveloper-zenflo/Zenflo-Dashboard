import { and, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { vehicles } from "@/db/schema";
import {
  BUSINESS_MODELS,
  CATEGORIES,
  CONDITIONS,
  DEPLOYMENT_STATUSES,
  REGISTRATION_STATUSES,
  pick,
} from "@/lib/constants";
import { first } from "@/lib/utils";

type Params = Record<string, string | string[] | undefined>;

// Vehicle list filters, shared by the Vehicle Management page and its Excel
// download so both always select exactly the same vehicles.
// baseWhere: everything except category / variant / condition (the Type and
// variant classification uses it). where: all filters.
export function vehicleFilters(sp: Params) {
  const f = {
    q: first(sp.q),
    category: first(sp.category),
    variant: first(sp.variant),
    city: first(sp.city),
    hub: first(sp.hub),
    model: first(sp.model),
    deployment: first(sp.deployment),
    condition: first(sp.condition),
    registration: first(sp.registration),
    iot: first(sp.iot),
    client: first(sp.client),
    ticket: first(sp.ticket),
  };

  // base: filters the Type / variant classification follows too.
  // conds: base + category, variant and condition (the list only).
  const base: SQL[] = [];
  const conds: SQL[] = [];
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    base.push(
      or(
        ilike(vehicles.registrationNo, like),
        ilike(vehicles.chassisNo, like),
        ilike(vehicles.iotNumber, like),
      )!,
    );
  }
  const category = pick(f.category, CATEGORIES);
  if (category) conds.push(eq(vehicles.category, category));
  if (f.category === "none") conds.push(isNull(vehicles.category));
  const model = pick(f.model, BUSINESS_MODELS);
  if (model) base.push(eq(vehicles.businessModel, model));
  if (f.model === "none") base.push(isNull(vehicles.businessModel));
  const deployment = pick(f.deployment, DEPLOYMENT_STATUSES);
  if (deployment) base.push(eq(vehicles.deploymentStatus, deployment));
  const condition = pick(f.condition, CONDITIONS);
  if (condition) conds.push(eq(vehicles.condition, condition));
  if (f.variant === "none")
    conds.push(
      or(isNull(vehicles.variant), eq(sql`trim(${vehicles.variant})`, ""))!,
    );
  else if (f.variant) conds.push(eq(sql`trim(${vehicles.variant})`, f.variant));
  const registration = pick(f.registration, REGISTRATION_STATUSES);
  if (registration) base.push(eq(vehicles.registrationStatus, registration));
  // IoT number (IMEI) search, offered with the 2-Wheeler category. Spaces are ignored.
  const iot = f.iot.replace(/[\s%_]/g, "");
  if (iot) base.push(ilike(vehicles.iotNumber, `%${iot}%`));
  if (/^[0-9a-f-]{36}$/i.test(f.city)) base.push(eq(vehicles.cityId, f.city));
  if (/^[0-9a-f-]{36}$/i.test(f.hub)) base.push(eq(vehicles.hubId, f.hub));
  // Client filter (Leasing and Renting clients); combine with the business
  // model filter to narrow it to one model.
  if (f.client) {
    base.push(
      f.client === "none"
        ? or(isNull(vehicles.client), eq(sql`trim(${vehicles.client})`, ""))!
        : eq(vehicles.client, f.client),
    );
  }
  // Ticket cross-checks (from the dashboard's "Needs attention" tile).
  const openTicket = sql`exists (select 1 from service_tickets t where t.vehicle_id = ${vehicles.id} and t.status in ('open','in_progress'))`;
  const resolvedTicket = sql`exists (select 1 from service_tickets t where t.vehicle_id = ${vehicles.id} and t.status = 'resolved')`;
  if (f.ticket === "open") base.push(openTicket);
  else if (f.ticket === "open_on_fit") base.push(openTicket, eq(vehicles.condition, "fit"));
  else if (f.ticket === "resolved_unfit") base.push(resolvedTicket, sql`not ${openTicket}`, eq(vehicles.condition, "unfit"));
  const baseWhere = base.length ? and(...base) : undefined;
  conds.push(...base);
  const where = conds.length ? and(...conds) : undefined;
  return { f, where, baseWhere, category };
}
