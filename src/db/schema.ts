import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  BUSINESS_MODELS,
  CATEGORIES,
  CONDITIONS,
  DEPLOYMENT_STATUSES,
  DRIVER_STATUSES,
  EMAIL_STATUSES,
  HUB_TYPES,
  MOVEMENT_STATUSES,
  MOVEMENT_TYPES,
  REGISTRATION_STATUSES,
  ROLES,
  TICKET_STATUSES,
} from "../lib/constants";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const roleEnum = pgEnum("user_role", [...ROLES]);
export const categoryEnum = pgEnum("vehicle_category", [...CATEGORIES]);
export const businessModelEnum = pgEnum("business_model", [...BUSINESS_MODELS]);
export const deploymentEnum = pgEnum("deployment_status", [...DEPLOYMENT_STATUSES]);
export const conditionEnum = pgEnum("vehicle_condition", [...CONDITIONS]);
export const registrationEnum = pgEnum("registration_status", [...REGISTRATION_STATUSES]);
export const hubTypeEnum = pgEnum("hub_type", [...HUB_TYPES]);
export const driverStatusEnum = pgEnum("driver_status", [...DRIVER_STATUSES]);
export const movementTypeEnum = pgEnum("movement_type", [...MOVEMENT_TYPES]);
export const movementStatusEnum = pgEnum("movement_status", [...MOVEMENT_STATUSES]);
export const ticketStatusEnum = pgEnum("ticket_status", [...TICKET_STATUSES]);
export const emailStatusEnum = pgEnum("email_status", [...EMAIL_STATUSES]);

// ---------- Users & permissions ----------

// id is the Supabase Auth user id.
export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull(),
  role: roleEnum("role").notNull().default("user"),
  isActive: boolean("is_active").notNull().default(true),
  // Set when an Admin removes the user: login deleted, profile kept only so
  // past records still show who did what. Hidden from the user list.
  removedAt: ts("removed_at"),
  createdAt: createdAt(),
});

export const userPermissions = pgTable(
  "user_permissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    module: text("module").notNull(),
    canView: boolean("can_view").notNull().default(false),
    canCreate: boolean("can_create").notNull().default(false),
    canEdit: boolean("can_edit").notNull().default(false),
    canExport: boolean("can_export").notNull().default(false),
  },
  (t) => [uniqueIndex("user_permissions_user_module_uq").on(t.userId, t.module)],
);

// ---------- Master data ----------

export const cities = pgTable("cities", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  createdAt: createdAt(),
});

export const hubs = pgTable(
  "hubs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    name: text("name").notNull(),
    hubType: hubTypeEnum("hub_type").notNull().default("hub"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    tlName: text("tl_name"),
    tlMobile: text("tl_mobile"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("hubs_city_name_uq").on(t.cityId, t.name)],
);

// ---------- Vehicles ----------

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chassisNo: text("chassis_no").notNull().unique(),
    registrationNo: text("registration_no"),
    registrationStatus: registrationEnum("registration_status").notNull().default("not_registered"),
    category: categoryEnum("category"),
    variant: text("variant"),
    make: text("make"),
    model: text("model"),
    owner: text("owner"),
    client: text("client"),
    // Three separate attributes; never merged into one status field.
    businessModel: businessModelEnum("business_model"),
    deploymentStatus: deploymentEnum("deployment_status").notNull(),
    condition: conditionEnum("condition").notNull(),
    cityId: uuid("city_id").references(() => cities.id),
    hubId: uuid("hub_id").references(() => hubs.id),
    areaManager: text("area_manager"),
    areaManagerContact: text("area_manager_contact"),
    statusNote: text("status_note"),
    insuranceExpiry: date("insurance_expiry"),
    insuranceNote: text("insurance_note"),
    fleetAge: text("fleet_age"),
    dispatchDate: date("dispatch_date"),
    invoiceNumber: text("invoice_number"),
    invoiceDate: date("invoice_date"),
    iotMake: text("iot_make"),
    iotNumber: text("iot_number"), // IoT device IMEI (2W tracker "IOT Number")
    otherRemark: text("other_remark"),
    remark: text("remark"),
    // The untouched source row from the Excel import.
    sourceData: jsonb("source_data"),
    // Fields edited in the app; the sheet sync leaves these alone. See src/lib/vehicles/locks.ts.
    appLocked: jsonb("app_locked").$type<Record<string, { by: string; byName: string; at: string }>>(),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("vehicles_registration_uq").on(t.registrationNo).where(sql`${t.registrationNo} is not null`),
    index("vehicles_status_idx").on(t.deploymentStatus, t.businessModel, t.condition),
    index("vehicles_city_hub_idx").on(t.cityId, t.hubId),
    index("vehicles_category_idx").on(t.category),
  ],
);

export const vehicleStatusHistory = pgTable(
  "vehicle_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id").notNull().references(() => vehicles.id, { onDelete: "cascade" }),
    field: text("field").notNull(), // deployment_status | condition | business_model | location
    oldValue: text("old_value"),
    newValue: text("new_value"),
    reason: text("reason"),
    changedBy: uuid("changed_by").references(() => users.id),
    changedAt: ts("changed_at").notNull().defaultNow(),
  },
  (t) => [index("vehicle_status_history_vehicle_idx").on(t.vehicleId, t.changedAt)],
);

// ---------- Drivers ----------

export const drivers = pgTable(
  "drivers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    driverCode: text("driver_code").notNull().unique(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    category: categoryEnum("category").notNull(),
    cityId: uuid("city_id").references(() => cities.id),
    hubId: uuid("hub_id").references(() => hubs.id),
    licenceNo: text("licence_no"),
    licenceExpiry: date("licence_expiry"),
    businessModel: businessModelEnum("business_model"),
    status: driverStatusEnum("status").notNull().default("active"),
    notes: text("notes"),
    // Onboarding details, filled from the driver sheet ("Rental Pro" tab).
    fatherName: text("father_name"),
    maritalStatus: text("marital_status"),
    children: text("children"),
    aadhaarNo: text("aadhaar_no"),
    panNo: text("pan_no"),
    homeCity: text("home_city"),
    reference: text("reference"),
    loan: text("loan"),
    joinedOn: date("joined_on"),
    documentsUrl: text("documents_url"),
    // True for drivers kept in step with the driver sheet.
    fromSheet: boolean("from_sheet").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("drivers_status_idx").on(t.status, t.category),
    index("drivers_city_hub_idx").on(t.cityId, t.hubId),
    index("drivers_phone_idx").on(t.phone),
  ],
);

export const driverStatusHistory = pgTable("driver_status_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  driverId: uuid("driver_id").notNull().references(() => drivers.id, { onDelete: "cascade" }),
  oldStatus: driverStatusEnum("old_status"),
  newStatus: driverStatusEnum("new_status").notNull(),
  reason: text("reason"),
  changedBy: uuid("changed_by").references(() => users.id),
  changedAt: ts("changed_at").notNull().defaultNow(),
});

// ---------- Assignments ----------

export const vehicleAssignments = pgTable(
  "vehicle_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id").notNull().references(() => vehicles.id),
    driverId: uuid("driver_id").notNull().references(() => drivers.id),
    assignedAt: ts("assigned_at").notNull().defaultNow(),
    assignedBy: uuid("assigned_by").references(() => users.id),
    unassignedAt: ts("unassigned_at"),
    unassignedBy: uuid("unassigned_by").references(() => users.id),
    unassignReason: text("unassign_reason"),
  },
  (t) => [
    // The database itself guarantees one active assignment per vehicle and per driver.
    uniqueIndex("assignments_active_vehicle_uq").on(t.vehicleId).where(sql`${t.unassignedAt} is null`),
    uniqueIndex("assignments_active_driver_uq").on(t.driverId).where(sql`${t.unassignedAt} is null`),
  ],
);

// ---------- Movements ----------

// A bulk request: many vehicles moved together with the same type,
// destination, date, cost per vehicle and reason. Each vehicle still gets its
// own movement row (approved, dispatched and completed on its own or together).
export const movementBatches = pgTable("movement_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: serial("seq").notNull(),
  movementType: movementTypeEnum("movement_type").notNull(),
  toCityId: uuid("to_city_id").notNull().references(() => cities.id),
  toHubId: uuid("to_hub_id").notNull().references(() => hubs.id),
  proposedDate: date("proposed_date").notNull(),
  estimatedCostEach: numeric("estimated_cost_each", { precision: 12, scale: 2 }).notNull(),
  purpose: text("purpose").notNull(),
  reason: text("reason").notNull(),
  remarks: text("remarks"),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  createdAt: createdAt(),
});

export const vehicleMovements = pgTable(
  "vehicle_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: serial("seq").notNull(),
    vehicleId: uuid("vehicle_id").notNull().references(() => vehicles.id),
    movementType: movementTypeEnum("movement_type").notNull(),
    purpose: text("purpose").notNull(),
    estimatedCost: numeric("estimated_cost", { precision: 12, scale: 2 }).notNull(),
    fromCityId: uuid("from_city_id").references(() => cities.id),
    fromHubId: uuid("from_hub_id").references(() => hubs.id),
    toCityId: uuid("to_city_id").notNull().references(() => cities.id),
    toHubId: uuid("to_hub_id").notNull().references(() => hubs.id),
    driverId: uuid("driver_id").references(() => drivers.id),
    proposedDate: date("proposed_date").notNull(),
    reason: text("reason").notNull(),
    remarks: text("remarks"),
    status: movementStatusEnum("status").notNull().default("pending_approval"),
    requestedBy: uuid("requested_by").notNull().references(() => users.id),
    batchId: uuid("batch_id").references(() => movementBatches.id),
    dispatchedAt: ts("dispatched_at"),
    dispatchedBy: uuid("dispatched_by").references(() => users.id),
    arrivedAt: ts("arrived_at"),
    arrivedBy: uuid("arrived_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    // A vehicle can have only one movement in flight at a time.
    uniqueIndex("movements_open_vehicle_uq")
      .on(t.vehicleId)
      .where(sql`${t.status} in ('pending_approval', 'approved', 'in_transit')`),
    index("movements_status_idx").on(t.status, t.createdAt),
    index("movements_batch_idx").on(t.batchId),
  ],
);

// One decision per movement, enforced by the unique movement_id.
export const movementApprovals = pgTable("movement_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  movementId: uuid("movement_id").notNull().unique().references(() => vehicleMovements.id, { onDelete: "cascade" }),
  approverId: uuid("approver_id").notNull().references(() => users.id),
  decision: text("decision").notNull(), // approved | rejected
  reason: text("reason"),
  decidedAt: ts("decided_at").notNull().defaultNow(),
});

// ---------- Service tickets (fields mirror the real "Service Request Form-Zenflo") ----------

export const serviceTickets = pgTable(
  "service_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketNo: text("ticket_no").notNull().unique(),
    ticketSeq: integer("ticket_seq").notNull().unique(),
    // Stable reference to the Google Form response; makes re-syncs idempotent.
    sourceRef: text("source_ref").notNull().unique(),
    // rental (Service Request Form-Zenflo) or leasing (the leasing service form).
    service: text("service").notNull().default("rental"),
    submittedAt: ts("submitted_at").notNull(),
    submitterEmail: text("submitter_email"),
    tlName: text("tl_name"),
    cityText: text("city_text"),
    hubText: text("hub_text"),
    raiseDate: date("raise_date"),
    vehicleRunningStatus: text("vehicle_running_status"),
    issueTypes: text("issue_types"),
    issueDescription: text("issue_description"),
    chassisText: text("chassis_text"),
    registrationText: text("registration_text"),
    driverName: text("driver_name"),
    driverContact: text("driver_contact"),
    // Link only. Nothing in the ticket flow ever writes to the vehicle row.
    vehicleId: uuid("vehicle_id").references(() => vehicles.id),
    status: ticketStatusEnum("status").notNull().default("open"),
    technicianName: text("technician_name"),
    resolutionNotes: text("resolution_notes"),
    resolvedAt: ts("resolved_at"),
    sourceData: jsonb("source_data"),
    createdAt: createdAt(),
  },
  (t) => [
    index("tickets_status_idx").on(t.status, t.submittedAt),
    index("tickets_service_idx").on(t.service, t.submittedAt),
    index("tickets_vehicle_idx").on(t.vehicleId),
    index("tickets_city_hub_idx").on(t.cityText, t.hubText),
  ],
);

export const serviceTicketHistory = pgTable("service_ticket_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => serviceTickets.id, { onDelete: "cascade" }),
  fromStatus: ticketStatusEnum("from_status"),
  toStatus: ticketStatusEnum("to_status").notNull(),
  note: text("note"),
  changedBy: uuid("changed_by").references(() => users.id),
  changedAt: ts("changed_at").notNull().defaultNow(),
});

export const serviceFormSync = pgTable(
  "service_form_sync",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceRef: text("source_ref"),
    status: text("status").notNull(), // created | duplicate | failed
    error: text("error"),
    payload: jsonb("payload").notNull(),
    ticketId: uuid("ticket_id").references(() => serviceTickets.id),
    attempts: integer("attempts").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("service_form_sync_status_idx").on(t.status, t.createdAt)],
);

// ---------- Cross-cutting ----------

export const importIssues = pgTable("import_issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").notNull(),
  rowNumber: integer("row_number"),
  chassisNo: text("chassis_no"),
  severity: text("severity").notNull(), // error (row skipped) | warning (row imported, needs review)
  message: text("message").notNull(),
  createdAt: createdAt(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    details: jsonb("details"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_entity_idx").on(t.entityType, t.entityId), index("audit_logs_created_idx").on(t.createdAt)],
);

export const emailOutbox = pgTable(
  "email_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // One row per business event; a repeat of the same event cannot queue a second email.
    eventKey: text("event_key").notNull().unique(),
    toEmail: text("to_email").notNull(),
    subject: text("subject").notNull(),
    payload: jsonb("payload").notNull(),
    status: emailStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    providerId: text("provider_id"),
    sentAt: ts("sent_at"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("email_outbox_status_idx").on(t.status, t.createdAt)],
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: text("value"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------- Expenses ----------
// One row per "Zenflo Expense" Google Form response (synced from the response
// sheet). The form's fields are kept as submitted; the manager's decision is
// made in the platform.
export const EXPENSE_STATUSES = ["pending", "approved", "rejected"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // "<response time, India local>|<email>": identifies a form response.
    sourceRef: text("source_ref").notNull().unique(),
    submittedAt: ts("submitted_at").notNull(),
    submitterEmail: text("submitter_email"),
    city: text("city"),
    hubName: text("hub_name"),
    category: text("category"), // the form's "Hub Base"
    subCategory: text("sub_category"), // Settlement / Legal / Service Base, when given
    expenseDate: date("expense_date"),
    amount: numeric("amount", { precision: 12, scale: 2 }),
    amountText: text("amount_text"), // what was typed, when it was not a plain number
    amountNeedsReview: boolean("amount_needs_review").notNull().default(false),
    invoiceUrl: text("invoice_url"),
    amName: text("am_name"),
    approvalSubject: text("approval_subject"),
    approvalImageUrl: text("approval_image_url"),
    notes: text("notes"), // the form's "Others"
    status: text("status").$type<ExpenseStatus>().notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note"),
    decisionSource: text("decision_source"), // app | sheet
    sheetTab: text("sheet_tab"),
    sourceData: jsonb("source_data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("expenses_status_idx").on(t.status, t.submittedAt), index("expenses_expense_date_idx").on(t.expenseDate)],
);
