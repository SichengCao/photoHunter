-- LocaShot M0 schema.
-- Runtime access goes through Supabase (PostgREST) with the user's JWT, so RLS is the
-- authorization layer. Every table has RLS enabled; no table is readable by `anon`.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('buyer', 'creator', 'admin');
create type public.task_status as enum ('draft', 'location_confirmed', 'planned', 'archived');
create type public.difficulty_tier as enum ('T1', 'T2', 'T3', 'T4');
create type public.spec_source as enum ('ai_interpret', 'ai_plan', 'user_edit');
create type public.ai_call_status as enum ('ok', 'invalid_output', 'refusal', 'max_tokens', 'timeout', 'error');

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'buyer',
  display_name text check (char_length(display_name) <= 80),
  preferred_lang text not null default 'zh' check (preferred_lang in ('en', 'zh')),
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role helpers. SECURITY DEFINER so policies can read profiles without recursing into
-- the profiles policies.
create function public.has_role(r public.user_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = r);
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.has_role('admin');
$$;

-- ---------------------------------------------------------------------------
-- Tasks: one custom shooting request
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status public.task_status not null default 'draft',
  title text not null check (char_length(title) between 1 and 160),
  request_text text not null check (char_length(request_text) between 10 and 4000),
  request_lang text not null check (request_lang in ('en', 'zh')),
  -- Denormalized from the current spec version for filtering and listing.
  difficulty public.difficulty_tier,
  orientation text check (orientation in ('vertical', 'horizontal', 'square')),
  total_duration_sec numeric(6, 1) check (total_duration_sec > 0),
  current_spec_version integer check (current_spec_version > 0),
  -- Rejected requests are never stored; "review" means a human checks before publishing.
  safety_verdict text not null default 'allow' check (safety_verdict in ('allow', 'review')),
  safety_reason text check (char_length(safety_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index tasks_buyer_created_idx on public.tasks (buyer_id, created_at desc);
create index tasks_status_idx on public.tasks (status);
create index tasks_difficulty_idx on public.tasks (difficulty);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Task spec versions: immutable JSONB snapshots, validated by Zod in the app
-- ---------------------------------------------------------------------------
create table public.task_spec_versions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  version integer not null check (version > 0),
  source public.spec_source not null,
  schema_version integer not null check (schema_version > 0),
  spec jsonb not null check (jsonb_typeof(spec) = 'object'),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (task_id, version)
);

create function public.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are immutable', tg_table_name using errcode = 'P0001';
end;
$$;

create trigger task_spec_versions_immutable before update on public.task_spec_versions
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Locations: the confirmed target place and the user-chosen shooting position
-- ---------------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.tasks (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,

  -- User-created data (stored indefinitely).
  label text not null check (char_length(label) between 1 and 200),
  shoot_lat double precision not null check (shoot_lat between -90 and 90),
  shoot_lng double precision not null check (shoot_lng between -180 and 180),
  shoot_heading_deg double precision check (shoot_heading_deg >= 0 and shoot_heading_deg < 360),
  user_notes text check (char_length(user_notes) <= 1000),

  -- Google-provided identifiers: place IDs may be stored indefinitely.
  google_place_id text check (char_length(google_place_id) <= 300),

  -- Google-provided content (name, address, coordinates, Street View metadata).
  -- Cache only; must be cleared within 30 days (see purge_expired_google_cache).
  google_cache jsonb check (google_cache is null or jsonb_typeof(google_cache) = 'object'),
  google_cached_until timestamptz,

  confirmed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check ((google_cache is null) = (google_cached_until is null))
);

create index locations_owner_idx on public.locations (owner_id);

create trigger locations_touch before update on public.locations
  for each row execute function public.touch_updated_at();

-- Google content may be cached for at most 30 days. Enforced in a trigger because a
-- CHECK constraint must not depend on now().
create function public.enforce_google_cache_ttl() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.google_cached_until is not null and new.google_cached_until > now() + interval '30 days' then
    raise exception 'google_cached_until may be at most 30 days ahead' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger locations_google_ttl before insert or update on public.locations
  for each row execute function public.enforce_google_cache_ttl();

create function public.purge_expired_google_cache() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.locations
     set google_cache = null, google_cached_until = null
   where google_cached_until is not null and google_cached_until <= now();
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.purge_expired_google_cache() from public;

-- ---------------------------------------------------------------------------
-- AI call log: usage, latency, failures and estimated cost for every Claude call
-- ---------------------------------------------------------------------------
create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  operation text not null check (operation in ('screen_request', 'interpret_request', 'plan_shots')),
  model text not null,
  served_model text,
  prompt_version text not null,
  attempt integer not null default 1 check (attempt between 1 and 5),
  status public.ai_call_status not null,
  stop_reason text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  cache_read_tokens integer check (cache_read_tokens >= 0),
  cache_write_tokens integer check (cache_write_tokens >= 0),
  estimated_cost_usd numeric(10, 6) check (estimated_cost_usd >= 0),
  latency_ms integer not null check (latency_ms >= 0),
  request_id text,
  error_message text check (char_length(error_message) <= 2000),
  created_at timestamptz not null default now()
);

create index ai_calls_user_created_idx on public.ai_calls (user_id, created_at desc);
create index ai_calls_task_idx on public.ai_calls (task_id);

create trigger ai_calls_immutable before update on public.ai_calls
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Minimal asset and license records (no workflows in M0)
-- ---------------------------------------------------------------------------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  source_task_id uuid references public.tasks (id) on delete set null,
  storage_key text check (char_length(storage_key) <= 500),
  created_at timestamptz not null default now()
);

create table public.licenses (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets (id) on delete restrict,
  licensee_id uuid not null references public.profiles (id),
  tier text not null check (tier in ('shared', 'timed_exclusive', 'full_exclusive')),
  protection_ends_at timestamptz,
  library_eligible boolean not null default false,
  consent_text_version text,
  consented_at timestamptz,
  created_at timestamptz not null default now()
);

create trigger licenses_immutable before update on public.licenses
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Multi-step writes as single transactions. SECURITY INVOKER (the default), so the
-- caller's RLS policies apply to every statement inside.
-- ---------------------------------------------------------------------------
create function public.create_task_with_spec(
  p_title text,
  p_request_text text,
  p_request_lang text,
  p_safety_verdict text,
  p_safety_reason text,
  p_schema_version integer,
  p_spec jsonb
) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_task_id uuid;
begin
  insert into public.tasks (title, request_text, request_lang, safety_verdict, safety_reason,
                            difficulty, orientation, total_duration_sec, current_spec_version)
  values (p_title, p_request_text, p_request_lang, p_safety_verdict, p_safety_reason,
          (p_spec ->> 'difficulty')::public.difficulty_tier,
          p_spec #>> '{deliverable,orientation}',
          (p_spec #>> '{deliverable,totalDurationSec}')::numeric,
          1)
  returning id into v_task_id;

  insert into public.task_spec_versions (task_id, version, source, schema_version, spec)
  values (v_task_id, 1, 'ai_interpret', p_schema_version, p_spec);

  return v_task_id;
end;
$$;

create function public.add_spec_version(
  p_task_id uuid,
  p_source public.spec_source,
  p_schema_version integer,
  p_spec jsonb,
  p_status public.task_status
) returns integer
language plpgsql set search_path = '' as $$
declare
  v_version integer;
begin
  -- Lock the task row so concurrent writers get consecutive version numbers.
  perform 1 from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'task not found' using errcode = 'P0002';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
    from public.task_spec_versions where task_id = p_task_id;

  insert into public.task_spec_versions (task_id, version, source, schema_version, spec)
  values (p_task_id, v_version, p_source, p_schema_version, p_spec);

  update public.tasks
     set current_spec_version = v_version,
         status = p_status,
         difficulty = (p_spec ->> 'difficulty')::public.difficulty_tier,
         orientation = p_spec #>> '{deliverable,orientation}',
         total_duration_sec = (p_spec #>> '{deliverable,totalDurationSec}')::numeric
   where id = p_task_id;

  return v_version;
end;
$$;

revoke execute on function public.create_task_with_spec(text, text, text, text, text, integer, jsonb) from public, anon;
revoke execute on function public.add_spec_version(uuid, public.spec_source, integer, jsonb, public.task_status) from public, anon;
grant execute on function public.create_task_with_spec(text, text, text, text, text, integer, jsonb) to authenticated;
grant execute on function public.add_spec_version(uuid, public.spec_source, integer, jsonb, public.task_status) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges. Supabase grants table privileges to anon/authenticated by default;
-- tighten them so RLS is not the only line of defense.
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.tasks, public.task_spec_versions, public.locations,
  public.ai_calls, public.assets, public.licenses from anon;

revoke all on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, preferred_lang) on public.profiles to authenticated;

revoke all on public.tasks, public.task_spec_versions, public.locations, public.ai_calls,
  public.assets, public.licenses from authenticated;
grant select, insert on public.tasks to authenticated;
-- Not updatable by users: buyer_id, request_text, request_lang, safety_verdict, safety_reason.
grant update (status, title, difficulty, orientation, total_duration_sec, current_spec_version)
  on public.tasks to authenticated;
grant select, insert on public.task_spec_versions to authenticated;
grant select, insert, update on public.locations to authenticated;
grant select, insert on public.ai_calls to authenticated;
grant select on public.assets, public.licenses to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.task_spec_versions enable row level security;
alter table public.locations enable row level security;
alter table public.ai_calls enable row level security;
alter table public.assets enable row level security;
alter table public.licenses enable row level security;

-- profiles
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- tasks: buyers (and admins) create; owners read and update their own
create policy tasks_select on public.tasks
  for select to authenticated using (buyer_id = auth.uid() or public.is_admin());
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (buyer_id = auth.uid() and (public.has_role('buyer') or public.is_admin()));
create policy tasks_update on public.tasks
  for update to authenticated using (buyer_id = auth.uid()) with check (buyer_id = auth.uid());

-- task_spec_versions: follow the parent task
create policy specs_select on public.task_spec_versions
  for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id
                 and (t.buyer_id = auth.uid() or public.is_admin())));
create policy specs_insert on public.task_spec_versions
  for insert to authenticated
  with check (created_by = auth.uid()
              and exists (select 1 from public.tasks t where t.id = task_id and t.buyer_id = auth.uid()));

-- locations: follow the parent task
create policy locations_select on public.locations
  for select to authenticated using (owner_id = auth.uid() or public.is_admin());
create policy locations_insert on public.locations
  for insert to authenticated
  with check (owner_id = auth.uid()
              and exists (select 1 from public.tasks t where t.id = task_id and t.buyer_id = auth.uid()));
create policy locations_update on public.locations
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ai_calls: users log and read their own calls; admins read all
create policy ai_calls_select on public.ai_calls
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy ai_calls_insert on public.ai_calls
  for insert to authenticated
  with check (user_id = auth.uid()
              and (task_id is null
                   or exists (select 1 from public.tasks t where t.id = task_id and t.buyer_id = auth.uid())));

-- assets / licenses: read-only for the owner or licensee; no write paths in M0
create policy assets_select on public.assets
  for select to authenticated using (owner_id = auth.uid() or public.is_admin());
create policy licenses_select on public.licenses
  for select to authenticated using (licensee_id = auth.uid() or public.is_admin());
