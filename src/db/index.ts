import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

function client() {
  // No connection is opened until the first query, so a missing URL only
  // fails when the database is actually used (not during `next build`).
  // Local dev: Supabase's SESSION-mode pooler (port 5432).
  // Vercel: the TRANSACTION-mode pooler (port 6543). Session mode gives each
  // open connection a fixed slot, and many serverless instances (pages + cron
  // jobs) exhaust them: "EMAXCONNSESSION max clients reached".
  // prepare:false keeps either mode working. idle_timeout closes connections
  // an idle instance would otherwise hold on to.
  const onVercel = !!process.env.VERCEL;
  return postgres(process.env.DATABASE_URL ?? "postgres://DATABASE_URL-is-not-set", {
    prepare: false,
    max: onVercel ? 3 : 5,
    idle_timeout: onVercel ? 10 : 30,
    max_lifetime: 60 * 10,
    connect_timeout: 15,
  });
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
