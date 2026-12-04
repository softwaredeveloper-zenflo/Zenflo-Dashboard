import { desc, eq, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { cities, drivers, hubs, movementBatches, users, vehicleMovements, vehicles } from "@/db/schema";

const fromCity = alias(cities, "from_city");
const toCity = alias(cities, "to_city");
const fromHub = alias(hubs, "from_hub");
const toHub = alias(hubs, "to_hub");
const requester = alias(users, "requester");

export function movementRows(where?: SQL, limit = 100, offset = 0) {
  return db
    .select({
      m: vehicleMovements,
      chassisNo: vehicles.chassisNo,
      registrationNo: vehicles.registrationNo,
      category: vehicles.category,
      fromCity: fromCity.name,
      fromHub: fromHub.name,
      toCity: toCity.name,
      toHub: toHub.name,
      requesterName: requester.fullName,
      requesterEmail: requester.email,
      driverName: drivers.name,
      driverCode: drivers.driverCode,
      batchSeq: movementBatches.seq,
    })
    .from(vehicleMovements)
    .innerJoin(vehicles, eq(vehicles.id, vehicleMovements.vehicleId))
    .leftJoin(fromCity, eq(fromCity.id, vehicleMovements.fromCityId))
    .leftJoin(fromHub, eq(fromHub.id, vehicleMovements.fromHubId))
    .leftJoin(toCity, eq(toCity.id, vehicleMovements.toCityId))
    .leftJoin(toHub, eq(toHub.id, vehicleMovements.toHubId))
    .leftJoin(requester, eq(requester.id, vehicleMovements.requestedBy))
    .leftJoin(drivers, eq(drivers.id, vehicleMovements.driverId))
    .leftJoin(movementBatches, eq(movementBatches.id, vehicleMovements.batchId))
    .where(where)
    .orderBy(desc(vehicleMovements.createdAt))
    .limit(limit)
    .offset(offset);
}

export type MovementRow = Awaited<ReturnType<typeof movementRows>>[number];

export function place(city: string | null, hub: string | null): string {
  if (!city && !hub) return "Not recorded";
  return [city, hub].filter(Boolean).join(" / ");
}
