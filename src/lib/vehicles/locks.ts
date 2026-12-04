import { sql } from "drizzle-orm";

// Fields changed in the app are "locked": the Google Sheet sync no longer
// overwrites them for that vehicle, so an edit made here is not undone 15
// minutes later. Stored per vehicle as { field: { by, byName, at } } in
// vehicles.app_locked. "Let the sheet control it again" removes the entry.
export type AppLock = { by: string; byName: string; at: string };
export type AppLocks = Record<string, AppLock>;

// Fields that only make sense together: locking one locks its partner.
const PARTNERS: Record<string, string[]> = {
  registrationNo: ["registrationStatus"],
  registrationStatus: ["registrationNo"],
  cityId: ["hubId"],
  hubId: ["cityId"],
};

export function withPartners(fields: string[]): string[] {
  return [...new Set(fields.flatMap((f) => [f, ...(PARTNERS[f] ?? [])]))];
}

// SQL value for .set({ appLocked: ... }): merges new locks into the existing ones.
export function lockSql(fields: string[], user: { id: string; fullName: string }) {
  const all = withPartners(fields);
  if (!all.length) return undefined;
  const at = new Date().toISOString();
  const add: AppLocks = Object.fromEntries(all.map((f) => [f, { by: user.id, byName: user.fullName, at }]));
  return sql`coalesce(app_locked, '{}'::jsonb) || ${JSON.stringify(add)}::jsonb`;
}

// SQL value that removes a field (and its partner) from the locks.
export function unlockSql(field: string) {
  const all = withPartners([field]);
  return sql`coalesce(app_locked, '{}'::jsonb) - ${sql.raw(`array[${all.map((f) => `'${f.replace(/'/g, "")}'`).join(",")}]::text[]`)}`;
}

// Labels for the vehicle page and edit screen.
export const LOCKABLE_LABEL: Record<string, string> = {
  chassisNo: "Chassis number",
  registrationNo: "Registration number",
  category: "Category",
  variant: "Variant",
  owner: "Owner",
  client: "Client",
  businessModel: "Business model",
  deploymentStatus: "Deployment status",
  condition: "Condition",
  cityId: "City / hub",
  areaManager: "Area manager",
  areaManagerContact: "Area manager contact",
  statusNote: "Sheet description",
  insuranceExpiry: "Insurance expiry",
  insuranceNote: "Insurance note",
  fleetAge: "Fleet age",
  dispatchDate: "Dispatch date",
  invoiceNumber: "Invoice number",
  invoiceDate: "Invoice date",
  iotMake: "IoT make",
  otherRemark: "Other remark",
  remark: "Remark",
};
