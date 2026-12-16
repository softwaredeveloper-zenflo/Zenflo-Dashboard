import { describe, expect, it } from "vitest";
import { can } from "@/lib/permissions";
import { checkAssignment, checkMovement, nextMovementStatuses } from "@/lib/rules";

const fitVehicle = { category: "3w" as const, condition: "fit" as const, hasActiveAssignment: false };
const activeDriver = { category: "3w" as const, status: "active" as const, hasActiveAssignment: false };

describe("assignment rules", () => {
  it("allows a matching, fit, free pair", () => {
    expect(checkAssignment(fitVehicle, activeDriver)).toBeNull();
  });
  it("blocks a 2-Wheeler driver on a 3-Wheeler and the reverse", () => {
    expect(checkAssignment(fitVehicle, { ...activeDriver, category: "2w" })).toMatch(/2-Wheeler driver/);
    expect(checkAssignment({ ...fitVehicle, category: "2w" }, activeDriver)).toMatch(/3-Wheeler driver/);
  });
  it("blocks an Unfit vehicle and an Inactive driver", () => {
    expect(checkAssignment({ ...fitVehicle, condition: "unfit" }, activeDriver)).toMatch(/Unfit/);
    expect(checkAssignment(fitVehicle, { ...activeDriver, status: "inactive" })).toMatch(/Inactive/);
  });
  it("blocks a second active assignment for the vehicle or the driver", () => {
    expect(checkAssignment({ ...fitVehicle, hasActiveAssignment: true }, activeDriver)).toMatch(/vehicle already/);
    expect(checkAssignment(fitVehicle, { ...activeDriver, hasActiveAssignment: true })).toMatch(/driver already/);
  });
  it("blocks a vehicle with no category", () => {
    expect(checkAssignment({ ...fitVehicle, category: null }, activeDriver)).toMatch(/no category/);
  });
});

describe("movement rules", () => {
  const base = { fromHubId: "a", toHubId: "b", businessModel: null as null | "renting" | "leasing" };
  it("hub to hub cannot touch the plant", () => {
    expect(checkMovement({ ...base, type: "hub_to_hub", fromHubType: "hub", toHubType: "hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "hub_to_hub", fromHubType: "plant", toHubType: "hub" })).not.toBeNull();
    expect(checkMovement({ ...base, type: "hub_to_hub", fromHubType: "hub", toHubType: "plant" })).not.toBeNull();
  });
  it("plant to operation starts at the plant and ends at a hub", () => {
    expect(checkMovement({ ...base, type: "plant_to_operation", fromHubType: "plant", toHubType: "hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "plant_to_operation", fromHubType: "hub", toHubType: "hub" })).not.toBeNull();
  });
  it("operation to plant ends at the plant", () => {
    expect(checkMovement({ ...base, type: "operation_to_plant", fromHubType: "customer_parking", toHubType: "plant" })).toBeNull();
    expect(checkMovement({ ...base, type: "operation_to_plant", fromHubType: "hub", toHubType: "hub" })).not.toBeNull();
  });
  it("leasing to plant needs a leasing vehicle", () => {
    expect(checkMovement({ ...base, businessModel: "leasing", type: "leasing_to_plant", fromHubType: "customer_parking", toHubType: "plant" })).toBeNull();
    expect(checkMovement({ ...base, businessModel: "renting", type: "leasing_to_plant", fromHubType: "hub", toHubType: "plant" })).toMatch(/Leasing/);
  });
  it("plant to operations ends at a Zenflo hub or mega hub, never a client hub", () => {
    expect(checkMovement({ ...base, type: "plant_to_operation", fromHubType: "plant", toHubType: "mega_hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "plant_to_operation", fromHubType: "plant", toHubType: "customer_parking" })).toMatch(/Zenflo hub/);
  });
  it("plant to leasing goes from the plant to a client hub, not for renting vehicles", () => {
    expect(checkMovement({ ...base, type: "plant_to_leasing", fromHubType: "plant", toHubType: "customer_parking" })).toBeNull();
    expect(checkMovement({ ...base, businessModel: "leasing", type: "plant_to_leasing", fromHubType: "plant", toHubType: "customer_parking" })).toBeNull();
    expect(checkMovement({ ...base, type: "plant_to_leasing", fromHubType: "plant", toHubType: "hub" })).toMatch(/client hub/);
    expect(checkMovement({ ...base, type: "plant_to_leasing", fromHubType: "hub", toHubType: "customer_parking" })).toMatch(/at the Plant/);
    expect(checkMovement({ ...base, businessModel: "renting", type: "plant_to_leasing", fromHubType: "plant", toHubType: "customer_parking" })).toMatch(/Renting/);
  });
  it("operations to mega hub ends at a mega hub", () => {
    expect(checkMovement({ ...base, type: "operation_to_megahub", fromHubType: "hub", toHubType: "mega_hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "operation_to_megahub", fromHubType: "customer_parking", toHubType: "mega_hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "operation_to_megahub", fromHubType: "hub", toHubType: "hub" })).toMatch(/Mega hub/);
    expect(checkMovement({ ...base, type: "operation_to_megahub", fromHubType: "plant", toHubType: "mega_hub" })).toMatch(/Plant/);
    expect(checkMovement({ ...base, type: "megahub_to_operation", fromHubType: "mega_hub", toHubType: "hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "megahub_to_operation", fromHubType: "hub", toHubType: "hub" })).toMatch(/currently at a Mega hub/);
    expect(checkMovement({ ...base, type: "megahub_to_operation", fromHubType: "mega_hub", toHubType: "mega_hub" })).toMatch(/Zenflo hub/);
    expect(checkMovement({ ...base, type: "megahub_to_operation", fromHubType: "mega_hub", toHubType: "plant" })).toMatch(/Zenflo hub/);
  });
  it("client hub to Zenflo hub starts at a client hub", () => {
    expect(checkMovement({ ...base, type: "client_to_zenflo_hub", fromHubType: "customer_parking", toHubType: "hub" })).toBeNull();
    expect(checkMovement({ ...base, type: "client_to_zenflo_hub", fromHubType: "hub", toHubType: "hub" })).toMatch(/client hub/);
    expect(checkMovement({ ...base, type: "client_to_zenflo_hub", fromHubType: "customer_parking", toHubType: "customer_parking" })).toMatch(/Zenflo hub/);
  });
  it("destination must differ from the current hub", () => {
    expect(checkMovement({ ...base, toHubId: "a", type: "hub_to_hub", fromHubType: "hub", toHubType: "hub" })).toMatch(/different/);
  });
  it("status can only move forward", () => {
    expect(nextMovementStatuses("pending_approval")).toEqual(["approved", "rejected"]);
    expect(nextMovementStatuses("rejected")).toEqual([]);
    expect(nextMovementStatuses("completed")).toEqual([]);
  });
});

describe("permissions", () => {
  const row = { module: "vehicles", canView: true, canCreate: false, canEdit: true, canExport: false };
  const normal = { role: "user" as const, isActive: true, permissions: [row] };
  it("admin can do everything; inactive accounts nothing", () => {
    expect(can({ role: "admin", isActive: true, permissions: [] }, "expenses", "export")).toBe(true);
    expect(can({ role: "admin", isActive: false, permissions: [] }, "vehicles", "view")).toBe(false);
  });
  it("a Normal User gets exactly what was ticked", () => {
    expect(can(normal, "vehicles", "view")).toBe(true);
    expect(can(normal, "vehicles", "edit")).toBe(true);
    expect(can(normal, "vehicles", "create")).toBe(false);
    expect(can(normal, "drivers", "view")).toBe(false);
  });
  it("create/edit/export need view as well", () => {
    expect(can({ ...normal, permissions: [{ ...row, canView: false }] }, "vehicles", "edit")).toBe(false);
  });
});
