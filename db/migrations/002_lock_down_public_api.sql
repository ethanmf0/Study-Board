-- Supabase exposes every table in the "public" schema through its auto-generated REST/GraphQL API
-- (reachable with the project's anon key). This app never uses that API: it connects directly as the
-- database owner, which bypasses row-level security. Enabling RLS with NO policies makes every table
-- unreadable and unwritable through Supabase's API, while the app keeps working.
-- Harmless on plain Postgres (Neon, local). Re-run by future migrations for any new tables.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- Also remove the API roles' privileges where those roles exist (Supabase only).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
    execute 'alter default privileges in schema public revoke all on tables from anon';
    execute 'alter default privileges in schema public revoke all on sequences from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
    execute 'alter default privileges in schema public revoke all on tables from authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from authenticated';
  end if;
end $$;
