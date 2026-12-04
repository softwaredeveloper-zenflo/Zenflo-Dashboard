import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

function client() {
  // No connection is opened until the first query, so a missing URL only
  // fails when the database is actually used (not during `next build`).
  // Use Supabase's SESSION-mode pooler (port 5432). The transaction-mode
  // pooler (6543) leaves parallel queries hanging with postgres.js: pages
  // stuck on their loading state. prepare:false keeps either mode working.
  return postgres(process.env.DATABASE_URL ?? "postgres://DATABASE_URL-is-not-set", { prepare: false, max: 5 });
}

const pg = globalForDb.pgClient ?? client();
if (process.env.NODE_ENV !== "production") globalForDb.pgClient = pg;

export const db = drizzle(pg, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export async function closeDb() {
  await pg.end();
}
