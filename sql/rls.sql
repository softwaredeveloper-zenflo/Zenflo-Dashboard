-- Database-level lock-down.
-- The app reaches Postgres only from the server (Drizzle, DATABASE_URL), where
-- every query runs after the permission check in src/lib/auth.ts.
-- This turns on Row Level Security with NO policies and revokes table rights
-- from Supabase's public API roles, so the anon key shipped to browsers cannot
-- read or write any table through the Supabase REST/Realtime API.
-- Re-run after adding tables (npm run db:rls).
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on table public.%I from anon, authenticated', t.tablename);
  end loop;
end $$;
