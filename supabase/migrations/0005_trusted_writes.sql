-- Browser sessions keep RLS reads, but all business writes go through authenticated
-- Next.js handlers. Only the server's service_role may call these functions.
-- Existing immutable snapshots are NOT backfilled: their location provenance is unknown.
alter table public.locations add column revision integer not null default 1 check (revision > 0);
alter table public.task_spec_versions add column location_revision integer check (location_revision > 0);

revoke insert, update, delete on public.tasks, public.task_spec_versions, public.locations, public.ai_calls
  from authenticated;
-- Column grants survive a table-level REVOKE.
revoke update (status, title, difficulty, orientation, total_duration_sec, current_spec_version)
  on public.tasks from authenticated;
revoke execute on function public.create_task_with_spec(text,text,text,text,text,integer,jsonb),
  public.add_spec_version(uuid,public.spec_source,integer,jsonb,public.task_status),
  public.add_spec_revision(uuid,integer,public.spec_source,integer,jsonb,jsonb,public.task_status)
  from public, anon, authenticated, service_role;
grant select, insert, update on public.tasks, public.task_spec_versions, public.locations, public.ai_calls to service_role;
grant select on public.profiles to service_role;

-- Explicit actor, checked by Next.js with auth.getUser(); never taken from a request body.
create function public.server_create_task(p_actor uuid, p_input jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid; s jsonb := p_input->'spec';
begin
  if not exists (select 1 from public.profiles where id=p_actor and role in ('buyer','admin')) then
    raise exception 'buyer role required' using errcode='42501';
  end if;
  insert into public.tasks (buyer_id,title,request_text,request_lang,safety_verdict,safety_reason,
    difficulty,orientation,total_duration_sec,current_spec_version)
  values (p_actor,p_input->>'title',p_input->>'requestText',p_input->>'requestLang',
    p_input->>'safetyVerdict',p_input->>'safetyReason',(s->>'difficulty')::public.difficulty_tier,
    s#>>'{deliverable,orientation}',(s#>>'{deliverable,totalDurationSec}')::numeric,1) returning id into v_id;
  insert into public.task_spec_versions (task_id,version,source,schema_version,spec,created_by)
    values (v_id,1,'ai_interpret',(p_input->>'schemaVersion')::integer,s,p_actor);
  return v_id;
end; $$;

-- Every mutating RPC locks the task FIRST, serializing location edits, archive and saves.
create function public.server_lock_task(p_actor uuid, p_task uuid) returns public.tasks
language plpgsql set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id=p_task and buyer_id=p_actor for update;
  if not found then raise exception 'task not found' using errcode='P0002'; end if;
  if t.status='archived' then raise exception 'task is archived' using errcode='P0004'; end if;
  return t;
end; $$;

create function public.server_save_revision(p_actor uuid, p_input jsonb) returns integer
language plpgsql set search_path = '' as $$
declare
  t public.tasks; v integer; loc_rev integer; plan_rev integer; s jsonb := p_input->'spec';
  src public.spec_source := (p_input->>'source')::public.spec_source;
  source_version integer; original public.task_spec_versions;
begin
  t := public.server_lock_task(p_actor,(p_input->>'taskId')::uuid);
  if t.current_spec_version is distinct from (p_input->>'baseVersion')::integer then
    raise exception 'version conflict' using errcode='P0003';
  end if;
  select revision into loc_rev from public.locations where task_id=t.id;
  if src='ai_plan' and coalesce((p_input->>'requireCurrentLocation')::boolean,false) then
    plan_rev := (p_input->>'locationRevision')::integer;
    if loc_rev is null or plan_rev is distinct from loc_rev then
      raise exception 'location changed during generation' using errcode='P0005';
    end if;
  else
    -- Edits inherit provenance; restores copy BOTH content and provenance from history.
    source_version := case when src='restore' then (p_input#>>'{revision,restoredFrom}')::integer
                           else t.current_spec_version end;
    select * into original from public.task_spec_versions where task_id=t.id and version=source_version;
    if not found then raise exception 'spec not found' using errcode='P0002'; end if;
    plan_rev := original.location_revision;
    if src='restore' and s is distinct from original.spec then
      raise exception 'restore must copy the stored snapshot' using errcode='22023';
    end if;
  end if;
  if src='ai_interpret' then raise exception 'invalid revision source' using errcode='22023'; end if;
  select coalesce(max(version),0)+1 into v from public.task_spec_versions where task_id=t.id;
  insert into public.task_spec_versions (task_id,version,source,schema_version,spec,revision,created_by,location_revision)
    values (t.id,v,src,(p_input->>'schemaVersion')::integer,s,p_input->'revision',p_actor,plan_rev);
  update public.tasks set current_spec_version=v,
    status=case when loc_rev is null then 'draft'::public.task_status
      when plan_rev=loc_rev and jsonb_array_length(coalesce(s->'shots','[]'))>0 then 'planned'::public.task_status
      else 'location_confirmed'::public.task_status end,
    title=coalesce(nullif(s->>'title',''),title),difficulty=(s->>'difficulty')::public.difficulty_tier,
    orientation=s#>>'{deliverable,orientation}',total_duration_sec=(s#>>'{deliverable,totalDurationSec}')::numeric
    where id=t.id;
  return v;
end; $$;

create function public.server_confirm_location(p_actor uuid,p_task uuid,p_location jsonb) returns public.locations
language plpgsql set search_path = '' as $$
declare l public.locations;
begin
  perform public.server_lock_task(p_actor,p_task);
  insert into public.locations (task_id,owner_id,label,shoot_lat,shoot_lng,shoot_heading_deg,user_notes,
    google_place_id,google_cache,google_cached_until,heading_conflict,heading_conflict_resolved_at,
    near_place,near_place_confirmed_at)
  values (p_task,p_actor,p_location->>'label',(p_location->>'shootLat')::float8,
    (p_location->>'shootLng')::float8,(p_location->>'shootHeadingDeg')::float8,p_location->>'userNotes',
    p_location->>'googlePlaceId',nullif(p_location->'googleCache','null'::jsonb),
    (p_location->>'googleCachedUntil')::timestamptz,p_location->>'headingConflict',
    case when p_location->>'headingConflict'='acknowledged' then now() else null end,
    (p_location->>'nearPlace')::boolean,(p_location->>'nearPlaceConfirmedAt')::timestamptz)
  on conflict (task_id) do update set
    label=excluded.label,shoot_lat=excluded.shoot_lat,shoot_lng=excluded.shoot_lng,
    shoot_heading_deg=excluded.shoot_heading_deg,user_notes=excluded.user_notes,
    google_place_id=excluded.google_place_id,google_cache=excluded.google_cache,
    google_cached_until=excluded.google_cached_until,heading_conflict=excluded.heading_conflict,
    heading_conflict_resolved_at=excluded.heading_conflict_resolved_at,near_place=excluded.near_place,
    near_place_confirmed_at=excluded.near_place_confirmed_at,confirmed_at=now(),revision=public.locations.revision+1
  returning * into l;
  update public.tasks set status='location_confirmed' where id=p_task;
  return l;
end; $$;

-- Direction confirmation does not change plan provenance: shots use relative movements.
-- Compare revision as well, so a stale resolve request cannot change a newly selected place.
create function public.server_resolve_location(p_actor uuid,p_task uuid,p_revision integer,p_patch jsonb)
returns public.locations language plpgsql set search_path = '' as $$
declare l public.locations;
begin
  perform public.server_lock_task(p_actor,p_task);
  select * into l from public.locations where task_id=p_task for update;
  if not found then raise exception 'location not found' using errcode='P0002'; end if;
  if l.revision is distinct from p_revision then raise exception 'location changed' using errcode='P0005'; end if;
  if p_patch ? 'nearPlaceConfirmedAt' then
    update public.locations set near_place_confirmed_at=(p_patch->>'nearPlaceConfirmedAt')::timestamptz
      where task_id=p_task returning * into l;
  else
    update public.locations set shoot_heading_deg=(p_patch->>'shootHeadingDeg')::float8,
      heading_conflict=p_patch->>'headingConflict',
      heading_conflict_resolved_at=(p_patch->>'headingConflictResolvedAt')::timestamptz
      where task_id=p_task returning * into l;
  end if;
  return l;
end; $$;

revoke all on function public.server_create_task(uuid,jsonb),public.server_lock_task(uuid,uuid),
  public.server_save_revision(uuid,jsonb),public.server_confirm_location(uuid,uuid,jsonb),
  public.server_resolve_location(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.server_create_task(uuid,jsonb),public.server_lock_task(uuid,uuid),
  public.server_save_revision(uuid,jsonb),public.server_confirm_location(uuid,uuid,jsonb),
  public.server_resolve_location(uuid,uuid,integer,jsonb) to service_role;
