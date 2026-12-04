import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set in .env.local");
  const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
  await sql.unsafe(readFileSync(path.join(process.cwd(), "sql/rls.sql"), "utf8"));
  const rows = await sql`select count(*)::int as n from pg_tables where schemaname = 'public' and rowsecurity`;
  console.log(`Row Level Security enabled on ${rows[0].n} tables.`);
  await sql.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
