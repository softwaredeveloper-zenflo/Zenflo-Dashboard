import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

function client() {
  // No connection is opened until the first query, so a missing URL only
  // fails when the database is actually used (not during `next build`).
  // Always use Supabase's SESSION-mode pooler (port 5432), locally AND on
  // Vercel. The transaction-mode pooler (6543) leaves postgres.js queries
  // stuck mid-protocol (server "active / ClientRead"): pages spin forever.
  // Session mode gives every open connection a fixed pool slot, so on Vercel
  // each instance keeps at most 2 and closes them after 5 s idle; otherwise
  // pages + cron jobs exhaust the pool ("EMAXCONNSESSION max clients reached").
  const onVercel = !!process.env.VERCEL;
  return postgres(process.env.DATABASE_URL ?? "postgres://DATABASE_URL-is-not-set", {
    prepare: false,
    max: onVercel ? 2 : 5,
    idle_timeout: onVercel ? 5 : 30,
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
