// Zod schemas shared by the client forms (React Hook Form) and the Server
// Actions. All form values are strings; the server converts after validating.
import { z } from "zod";
import {
  BUSINESS_MODELS,
  CATEGORIES,
  CONDITIONS,
  DEPLOYMENT_STATUSES,
  DRIVER_STATUSES,
  REQUESTABLE_MOVEMENT_TYPES,
  TICKET_STATUSES,
} from "./constants";

const required = (label: string) => z.string().trim().min(1, `${label} is required`);
const optional = z.string().trim().max(500);
const optionalEnum = <T extends [string, ...string[]]>(values: T) => z.union([z.enum(values), z.literal("")]);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date");
const optionalDate = z.union([isoDate, z.literal("")]);
const phone = z
  .string()
  .trim()
  .regex(/^[0-9+\- ]{8,15}$/, "Enter a valid contact number");

export const vehicleSchema = z.object({
  chassisNo: required("Chassis number").regex(/^[A-Za-z0-9]{6,25}$/, "Chassis number must be 6-25 letters and digits"),
  registrationNo: z
    .string()
    .trim()
    .regex(/^$|^[A-Za-z0-9 ]{5,15}$/, "Enter a valid registration number or leave blank if not registered"),
  category: z.enum([...CATEGORIES], { errorMap: () => ({ message: "Select a category" }) }),
  variant: optional,
  make: optional,
  model: optional,
  owner: optional,
  client: optional,
  businessModel: optionalEnum([...BUSINESS_MODELS]),
  deploymentStatus: z.enum([...DEPLOYMENT_STATUSES], { errorMap: () => ({ message: "Select a deployment status" }) }),
  condition: z.enum([...CONDITIONS], { errorMap: () => ({ message: "Select a condition" }) }),
  cityId: required("City"),
  hubId: required("Hub"),
  areaManager: optional,
  areaManagerContact: optional,
  insuranceExpiry: optionalDate,
  insuranceNote: optional,
  fleetAge: optional,
  dispatchDate: optionalDate,
  invoiceNumber: optional,
  invoiceDate: optionalDate,
  iotMake: optional,
  iotNumber: optional,
  statusNote: optional,
  otherRemark: optional,
  remark: optional,
});
export type VehicleFormValues = z.infer<typeof vehicleSchema>;

// The details edit covers every field except status and location: status goes
// through the status form (with a reason, and the driver-assignment check),
// location through a completed movement or the location correction form.
export const vehicleEditSchema = vehicleSchema.omit({
  deploymentStatus: true,
  condition: true,
  businessModel: true,
  cityId: true,
  hubId: true,
});

export const vehicleLocationSchema = z.object({
  vehicleId: z.string().uuid(),
  cityId: z.string().uuid("Select a city"),
  hubId: z.string().uuid("Select a hub"),
  reason: required("Reason"),
});

export const vehicleStatusSchema = z.object({
  vehicleId: z.string().uuid(),
  businessModel: optionalEnum([...BUSINESS_MODELS]),
  deploymentStatus: z.enum([...DEPLOYMENT_STATUSES]),
  condition: z.enum([...CONDITIONS]),
  reason: required("Reason"),
  assignmentDecision: z.union([z.enum(["keep", "end"]), z.literal("")]).optional(),
});

export const driverSchema = z.object({
  driverCode: required("Driver ID").max(40),
  name: required("Driver name").max(120),
  phone,
  category: z.enum([...CATEGORIES], { errorMap: () => ({ message: "Select vehicle category eligibility" }) }),
  cityId: z.string(),
  hubId: z.string(),
  licenceNo: optional,
  licenceExpiry: optionalDate,
  businessModel: optionalEnum([...BUSINESS_MODELS]),
  status: z.enum([...DRIVER_STATUSES]),
  notes: optional,
});
export type DriverFormValues = z.infer<typeof driverSchema>;

export const driverStatusSchema = z.object({
  driverId: z.string().uuid(),
  status: z.enum([...DRIVER_STATUSES]),
  reason: required("Reason"),
  assignmentDecision: z.union([z.enum(["keep", "end"]), z.literal("")]).optional(),
});

export const assignSchema = z.object({
  vehicleRef: required("Chassis or registration number"),
  driverId: z.string().uuid("Select a driver"),
});

export const unassignSchema = z.object({
  assignmentId: z.string().uuid(),
  reason: required("Reason"),
});

export const movementSchema = z.object({
  chassisNo: required("Chassis number"),
  movementType: z.enum([...REQUESTABLE_MOVEMENT_TYPES], { errorMap: () => ({ message: "Select a movement type" }) }),
  toCityId: z.string().uuid("Select the destination city"),
  toHubId: z.string().uuid("Select the destination hub"),
  purpose: required("Purpose of movement").max(300),
  estimatedCost: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter the cost in rupees, e.g. 1500 or 1500.50 (0 if none)"),
  proposedDate: isoDate,
  reason: required("Reason for movement").max(1000),
  remarks: z.string().trim().max(1000),
});
export type MovementFormValues = z.infer<typeof movementSchema>;

export const movementDecisionSchema = z
  .object({
    movementId: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    reason: z.string().trim().max(1000),
  })
  .refine((v) => v.decision === "approved" || v.reason.length > 0, {
    message: "A rejection must include a reason",
    path: ["reason"],
  });

export const ticketUpdateSchema = z
  .object({
    ticketId: z.string().uuid(),
    status: z.enum([...TICKET_STATUSES]),
    technicianName: z.string().trim().max(120),
    resolutionNotes: z.string().trim().max(2000),
    note: z.string().trim().max(1000),
  })
  .refine((v) => v.status !== "resolved" || v.resolutionNotes.length > 0, {
    message: "Resolution notes are required to resolve a ticket",
    path: ["resolutionNotes"],
  });

export const userCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  fullName: required("Full name").max(120),
  role: z.enum(["admin", "user"]),
  password: z.string().min(10, "Temporary password must be at least 10 characters"),
});

export const emailOrBlank = z.union([z.string().trim().toLowerCase().email("Enter a valid email"), z.literal("")]);
