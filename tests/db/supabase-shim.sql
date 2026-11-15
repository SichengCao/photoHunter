-- Minimal stand-in for the parts of Supabase the migrations depend on, so RLS can be
-- tested offline in PGlite. Mirrors Supabase: roles anon/authenticated, auth.users,
-- and auth.uid() reading the JWT `sub` claim from request.jwt.claims.
create role anon nologin;
create role authenticated nologin;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text
);

create function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

grant usage on schema public to anon, authenticated;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Supabase's default privileges grant everything on new public tables to these roles;
-- the migration is expected to tighten them.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
