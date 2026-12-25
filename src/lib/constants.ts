// Shared constants. This file must stay free of imports so it can be used by
// the database schema, server code, client components and tests alike.

export const ROLES = ["admin", "user"] as const;
export type Role = (typeof ROLES)[number];

export const CATEGORIES = ["2w", "3w"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { "2w": "2-Wheeler", "3w": "3-Wheeler" };

export const BUSINESS_MODELS = ["renting", "leasing"] as const;
export type BusinessModel = (typeof BUSINESS_MODELS)[number];
export const BUSINESS_MODEL_LABEL: Record<BusinessModel, string> = { renting: "Renting", leasing: "Leasing" };

export const DEPLOYMENT_STATUSES = ["deployed", "idle"] as const;
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];
export const DEPLOYMENT_LABEL: Record<DeploymentStatus, string> = { deployed: "Deployed", idle: "Idle" };

export const CONDITIONS = ["fit", "unfit"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const CONDITION_LABEL: Record<Condition, string> = { fit: "Fit", unfit: "Unfit" };

export const REGISTRATION_STATUSES = ["registered", "not_registered", "needs_review"] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];
export const REGISTRATION_LABEL: Record<RegistrationStatus, string> = {
  registered: "Registered",
  not_registered: "Not registered",
  needs_review: "Needs review",
};

export const HUB_TYPES = ["hub", "mega_hub", "plant", "customer_parking", "unknown"] as const;
export type HubType = (typeof HUB_TYPES)[number];
export const HUB_TYPE_LABEL: Record<HubType, string> = {
  hub: "Zenflo hub",
  mega_hub: "Mega hub",
  plant: "Plant",
  customer_parking: "Client hub (customer's own parking)",
  unknown: "Not identified",
};

export const DRIVER_STATUSES = ["active", "inactive"] as const;
export type DriverStatus = (typeof DRIVER_STATUSES)[number];
export const DRIVER_STATUS_LABEL: Record<DriverStatus, string> = { active: "Active", inactive: "Inactive" };

// Every type ever used (kept so older movements still show their type).
export const MOVEMENT_TYPES = [
  "hub_to_hub",
  "plant_to_operation",
  "plant_to_leasing",
  "operation_to_megahub",
  "client_to_zenflo_hub",
  "operation_to_plant",
  "leasing_to_plant",
  "megahub_to_operation",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];
// The types a new movement request can use, in the order shown on the form.
export const REQUESTABLE_MOVEMENT_TYPES = ["hub_to_hub", "plant_to_operation", "plant_to_leasing", "operation_to_megahub", "megahub_to_operation", "client_to_zenflo_hub"] as const;
export const MOVEMENT_TYPE_LABEL: Record<MovementType, string> = {
  hub_to_hub: "Hub to Hub",
  plant_to_operation: "Plant to Operations",
  plant_to_leasing: "Plant to Leasing",
  operation_to_megahub: "Operations to Mega hub",
  megahub_to_operation: "Mega hub to Operations",
  client_to_zenflo_hub: "Client hub to Zenflo hub",
  operation_to_plant: "Operations to Plant",
  leasing_to_plant: "Leasing to Plant",
};

export const MOVEMENT_STATUSES = ["pending_approval", "approved", "rejected", "in_transit", "completed"] as const;
export type MovementStatus = (typeof MOVEMENT_STATUSES)[number];
export const MOVEMENT_STATUS_LABEL: Record<MovementStatus, string> = {
  pending_approval: "Pending Approval",
  approved: "Approved",
  rejected: "Rejected",
  in_transit: "In Transit",
  completed: "Completed",
};

// Which service a ticket belongs to: the rental fleet form or the leasing form.
export const TICKET_SERVICES = ["rental", "leasing"] as const;
export type TicketService = (typeof TICKET_SERVICES)[number];
export const TICKET_SERVICE_LABEL: Record<TicketService, string> = { rental: "Rental", leasing: "Leasing" };

export const TICKET_STATUSES = ["open", "in_progress", "resolved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved",
};

export const EMAIL_STATUSES = ["pending", "sending", "sent", "failed"] as const;

// Permission model: two account types only. Admin has everything; a Normal
// User has exactly the module/action pairs an Admin ticks for them.
export const MODULES = [
  "dashboard",
  "vehicles",
  "drivers",
  "assignments",
  "movements",
  "tickets",
  "expenses",
  "targets",
  "reports",
] as const;
export type Module = (typeof MODULES)[number];
export const MODULE_LABEL: Record<Module, string> = {
  dashboard: "Main Dashboard",
  vehicles: "Vehicle Management",
  drivers: "Driver Management",
  assignments: "Vehicle Assignment",
  movements: "Vehicle Movement",
  tickets: "Service Tickets",
  expenses: "Expense Management",
  targets: "Daily Targets",
  reports: "Reports & Analytics",
};

export const ACTIONS = ["view", "create", "edit", "export"] as const;
export type Action = (typeof ACTIONS)[number];

export const SETTING_KEYS = {
  movementApproverUserId: "movement_approver_user_id",
  movementApproverEmail: "movement_approver_email",
  serviceManagerEmail: "service_manager_email",
  vehicleSheetLastSync: "vehicle_sheet_last_sync",
  ticketSheetLastSync: "ticket_sheet_last_sync",
  leasingTicketSheetLastSync: "leasing_ticket_sheet_last_sync",
  expenseSheetLastSync: "expense_sheet_last_sync",
  driverSheetLastSync: "driver_sheet_last_sync",
  expenseApproverUserId: "expense_approver_user_id",
  expenseApproverEmail: "expense_approver_email",
  dailyReportRecipients: "daily_report_recipients", // JSON: { name, role, email }[]
  dailyReportTime: "daily_report_time", // "HH:MM" India time, default 20:00
  dailyReportEnabled: "daily_report_enabled", // "0" = paused
  dailyReportLastSent: "daily_report_last_sent", // JSON: { day, at, sent, failed, recipients, trigger }
} as const;

// Who gets the end-of-day report (chosen per person in Settings).
export const REPORT_ROLES = ["GM", "Manager", "Project Manager", "MIS Executive", "Service Manager", "Finance Manager", "Other"] as const;
export type ReportRole = (typeof REPORT_ROLES)[number];
export const DEFAULT_REPORT_TIME = "20:00";

export function pick<T extends string>(value: unknown, list: readonly T[]): T | undefined {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : undefined;
}

// Rental 3W drivers shown until the real driver records are entered: while the
// platform has no active 3W drivers, dashboards and the daily report count
// this many (active, 3W, on Renting). Real data replaces it automatically.
export const RENTAL_3W_DRIVERS_DEFAULT = 300;
// Same for rental 2W drivers, while the platform has no active 2W drivers.
export const RENTAL_2W_DRIVERS_DEFAULT = 10;

// Leasing revenue for the daily snapshot: every running leased vehicle earns
// this much a month, counted per day as a 30-day month.
export const LEASE_RENT_PER_MONTH = 11200;
export const LEASE_DAYS_PER_MONTH = 30;
// Cities with rental vehicles on record but no rental operation: left out of
// the daily snapshot's rental figures.
export const RENTAL_SNAPSHOT_EXCLUDED_CITIES = ["Mumbai", "Pune", "Manesar"];
// Projected revenue on the daily snapshot: target fleet on the road for the
// month. Leasing earns the monthly lease; rental earns rent for 26 working days.
export const LEASING_TARGET_VEHICLES = 850;
export const RENTAL_TARGET_VEHICLES = 350;
export const RENTAL_WORKING_DAYS = 26;
