// Runs the import logic against the real exported business data.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeVehicles, summarize } from "@/lib/import/normalize";
import { normalizeTicket } from "@/lib/tickets/normalize";

const load = (f: string) => JSON.parse(readFileSync(path.join(process.cwd(), "data", f), "utf8"));

describe("vehicle master import (Nov 2026 sheet)", () => {
  const { vehicles, issues } = normalizeVehicles(load("zenflo-vehicles-nov-2026.json"));
  const s = summarize(vehicles);

  it("imports every row once, registered and not registered", () => {
    expect(s.total).toBe(1816);
    expect(new Set(vehicles.map((v) => v.chassisNo)).size).toBe(1816);
    expect(s.registered + s.notRegistered + s.needsReview).toBe(1816);
    expect(s.notRegistered).toBe(496);
  });
  it("dashboard breakdowns add up to their totals", () => {
    expect(s.deployed + s.idle).toBe(s.total);
    expect(s.deployedRenting + s.deployedLeasing).toBe(s.deployed);
    expect(s.idleFit + s.idleUnfit).toBe(s.idle);
  });
  it("flags duplicate vehicle numbers instead of dropping the vehicle", () => {
    expect(s.needsReview).toBe(2);
    expect(issues.every((i) => i.severity === "warning")).toBe(true);
  });
  it("keeps Box and Loader as variants of 3-Wheeler", () => {
    expect(vehicles.every((v) => v.category === "3w")).toBe(true);
    expect(new Set(vehicles.map((v) => v.variant))).toEqual(new Set(["Box", "Loader"]));
  });
  it("never invents a business model", () => {
    expect(vehicles.filter((v) => v.businessModel === null).every((v) => String(v.sourceData["Business Model"]) === "No Client")).toBe(true);
  });
});

describe("service ticket import (form responses)", () => {
  const results = load("service-tickets-to-2026-12-02.json").map(normalizeTicket);
  const tickets = results.flatMap((r: ReturnType<typeof normalizeTicket>) => ("ticket" in r ? [r.ticket] : []));

  it("reads every response with a unique reference and ticket number", () => {
    expect(tickets.length).toBe(578);
    expect(new Set(tickets.map((t: { sourceRef: string }) => t.sourceRef)).size).toBe(578);
    expect(new Set(tickets.map((t: { ticketNo: string | null }) => t.ticketNo)).size).toBe(578);
  });
  it("maps the sheet's Pending / Closed to Open / Resolved", () => {
    expect(tickets.filter((t: { status: string }) => t.status === "open").length).toBe(206);
    expect(tickets.filter((t: { status: string }) => t.status === "resolved").length).toBe(372);
  });
});
