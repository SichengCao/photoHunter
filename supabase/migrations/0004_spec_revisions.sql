-- Revision metadata for Task Spec versions (M1: manual edits, AI shot/plan regeneration,
-- restores). Every accepted change is a new immutable version that records where it came from.
-- Idempotent so it can be applied by hand and again by `npm run db:migrate`.

alter type public.spec_source add value if not exists 'ai_shot';
alter type public.spec_source add value if not exists 'restore';

-- { source, baseVersion, summary, instruction, targetShotId, acknowledgedWarnings, restoredFrom }
-- Validated by the app (Zod); null for versions written before M1.
alter table public.task_spec_versions
  add column if not exists revision jsonb check (revision is null or jsonb_typeof(revision) = 'object');

-- Writes a new version only if p_base_version is still the task's current version, so two
-- editors (or a stale browser tab) cannot silently overwrite each other. SECURITY INVOKER:
-- the caller's RLS policies apply to every statement.
create or replace function public.add_spec_revision(
  p_task_id uuid,
  p_base_version integer,
  p_source public.spec_source,
  p_schema_version integer,
  p_spec jsonb,
  p_revision jsonb,
  p_status public.task_status
) returns integer
language plpgsql set search_path = '' as $$
declare
  v_current integer;
  v_version integer;
begin
  select current_spec_version into v_current from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  if v_current is distinct from p_base_version then
    raise exception 'version conflict: base % but current is %', p_base_version, v_current using errcode = 'P0003';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
    from public.task_spec_versions where task_id = p_task_id;

  insert into public.task_spec_versions (task_id, version, source, schema_version, spec, revision)
  values (p_task_id, v_version, p_source, p_schema_version, p_spec, p_revision);

  update public.tasks
     set current_spec_version = v_version,
         status = p_status,
         title = coalesce(nullif(p_spec ->> 'title', ''), title),
         difficulty = (p_spec ->> 'difficulty')::public.difficulty_tier,
         orientation = p_spec #>> '{deliverable,orientation}',
         total_duration_sec = (p_spec #>> '{deliverable,totalDurationSec}')::numeric
   where id = p_task_id;

  return v_version;
end;
$$;

revoke execute on function public.add_spec_revision(uuid, integer, public.spec_source, integer, jsonb, jsonb, public.task_status)
  from public, anon;
grant execute on function public.add_spec_revision(uuid, integer, public.spec_source, integer, jsonb, jsonb, public.task_status)
  to authenticated;
