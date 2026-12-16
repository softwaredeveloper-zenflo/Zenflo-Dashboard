// Business rules as pure functions so they can be unit-tested without a database.
import type { BusinessModel, Category, Condition, DriverStatus, HubType, MovementType } from "./constants";

export function checkAssignment(
  vehicle: { category: Category | null; condition: Condition; hasActiveAssignment: boolean },
  driver: { category: Category; status: DriverStatus; hasActiveAssignment: boolean },
): string | null {
  if (vehicle.condition === "unfit") return "An Unfit vehicle cannot receive a new assignment.";
  if (driver.status === "inactive") return "An Inactive driver cannot receive a new assignment.";
  if (!vehicle.category) return "This vehicle has no category (2-Wheeler / 3-Wheeler) set. An Admin must correct it first.";
  if (vehicle.category !== driver.category) {
    return vehicle.category === "2w"
      ? "A 3-Wheeler driver cannot be assigned to a 2-Wheeler."
      : "A 2-Wheeler driver cannot be assigned to a 3-Wheeler.";
  }
  if (vehicle.hasActiveAssignment) return "This vehicle already has an active assignment.";
  if (driver.hasActiveAssignment) return "This driver already has an active assignment.";
  return null;
}

export function checkMovement(input: {
  type: MovementType;
  fromHubId: string | null;
  toHubId: string;
  fromHubType: HubType | null;
  toHubType: HubType;
  businessModel: BusinessModel | null;
}): string | null {
  const { type, fromHubType, toHubType } = input;
  if (input.fromHubId && input.fromHubId === input.toHubId) return "Destination must be different from the vehicle's current hub.";
  const fromPlant = fromHubType === "plant";
  const toPlant = toHubType === "plant";
  if (!destinationAllowed(type, toHubType)) return DESTINATION_RULE[type];
  switch (type) {
    case "hub_to_hub":
      if (fromPlant) return "Hub to Hub cannot start at the Plant. Choose Plant to Operations or Plant to Leasing.";
      return null;
    case "plant_to_operation":
      if (!fromPlant) return "Plant to Operations needs a vehicle that is currently at the Plant.";
      return null;
    case "plant_to_leasing":
      if (!fromPlant) return "Plant to Leasing needs a vehicle that is currently at the Plant.";
      if (input.businessModel === "renting") return "This vehicle's Business Model is Renting (Porter). Plant to Leasing is for leasing vehicles.";
      return null;
    case "operation_to_megahub":
      if (fromPlant) return "This vehicle is at the Plant. Use Plant to Operations instead.";
      if (fromHubType === "mega_hub") return "This vehicle is already at a Mega hub. Use Hub to Hub to move it to another hub.";
      return null;
    case "megahub_to_operation":
      if (fromHubType !== "mega_hub") return "Mega hub to Operations needs a vehicle that is currently at a Mega hub.";
      return null;
    case "client_to_zenflo_hub":
      if (fromHubType !== "customer_parking") return "Client hub to Zenflo hub needs a vehicle that is currently at a client hub (customer's own parking).";
      return null;
    case "operation_to_plant":
      if (fromPlant) return "This vehicle is already at the Plant.";
      return toPlant ? null : DESTINATION_RULE[type];
    case "leasing_to_plant":
      if (input.businessModel !== "leasing") return "Leasing to Plant is only for vehicles whose Business Model is Leasing.";
      if (fromPlant) return "This vehicle is already at the Plant.";
      return toPlant ? null : DESTINATION_RULE[type];
    default:
      return "Unknown movement type.";
  }
}

// Which kinds of hub each movement type may end at. Shared by the request form
// (to list only valid destinations) and the server check above.
const ZENFLO_HUBS: HubType[] = ["hub", "mega_hub"];
const DESTINATIONS: Record<MovementType, HubType[]> = {
  hub_to_hub: ZENFLO_HUBS,
  plant_to_operation: ZENFLO_HUBS,
  plant_to_leasing: ["customer_parking"],
  operation_to_megahub: ["mega_hub"],
  megahub_to_operation: ["hub"],
  client_to_zenflo_hub: ZENFLO_HUBS,
  operation_to_plant: ["plant"],
  leasing_to_plant: ["plant"],
};
const DESTINATION_RULE: Record<MovementType, string> = {
  hub_to_hub: "Hub to Hub must end at a Zenflo hub or Mega hub.",
  plant_to_operation: "Plant to Operations must end at a Zenflo hub or Mega hub.",
  plant_to_leasing: "Plant to Leasing must end at a client hub (customer's own parking).",
  operation_to_megahub: "Operations to Mega hub must end at a hub marked as Mega hub in Settings.",
  megahub_to_operation: "Mega hub to Operations must end at a Zenflo hub (not a Mega hub). To move between Mega hubs use Hub to Hub.",
  client_to_zenflo_hub: "Client hub to Zenflo hub must end at a Zenflo hub or Mega hub.",
  operation_to_plant: "Operations to Plant must end at the Plant.",
  leasing_to_plant: "Leasing to Plant must end at the Plant.",
};
export function destinationAllowed(type: MovementType, toHubType: HubType): boolean {
  return DESTINATIONS[type].includes(toHubType);
}

// Which status moves are legal for a movement request.
export function nextMovementStatuses(status: string): string[] {
  switch (status) {
    case "pending_approval":
      return ["approved", "rejected"];
    case "approved":
      return ["in_transit"];
    case "in_transit":
      return ["completed"];
    default:
      return [];
  }
}

// Known variants -> category (keys squashed: lower-case, no spaces or punctuation).
export const VARIANT_CATEGORY: Record<string, Category> = { box: "3w", loader: "3w", pixipod: "2w", pixi: "2w" };
export const variantCategory = (variant: string | null | undefined): Category | null =>
  VARIANT_CATEGORY[(variant ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "")] ?? null;

// Every Renting 3-Wheeler is run for Porter, so its client is always Porter.
// Rental 2-Wheelers go to different clients (Blinkit and others), so theirs is
// kept as entered; a Rental 2W with no client stays blank.
export const RENTING_CLIENT = "Porter";
export function clientForModel(businessModel: BusinessModel | null, client: string | null, category: Category | null = null): string | null {
  if (businessModel !== "renting") return client;
  return category === "2w" ? client : RENTING_CLIENT;
}
