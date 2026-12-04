import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { cities, hubs } from "@/db/schema";

export async function getCities() {
  return db.select({ id: cities.id, name: cities.name }).from(cities).orderBy(asc(cities.name));
}

export async function getHubs() {
  return db
    .select({ id: hubs.id, cityId: hubs.cityId, name: hubs.name, hubType: hubs.hubType, cityName: cities.name })
    .from(hubs)
    .innerJoin(cities, eq(cities.id, hubs.cityId))
    .orderBy(asc(cities.name), asc(hubs.name));
}
