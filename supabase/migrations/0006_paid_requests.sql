-- Shared across all application instances. A reservation counts even if upstream fails:
-- retries cannot bypass limits, and a crashed request is never automatically charged twice.
create table public.paid_requests (
  actor uuid not null references public.profiles(id) on delete cascade,
  operation text not null check (operation in ('create_task','generate_plan','location_search','confirm_location')),
  request_key text not null check (length(request_key) between 1 and 128),
  fingerprint text not null,
  resource text not null,
  token uuid not null default gen_random_uuid(),
  result jsonb,
  created_at timestamptz not null default now(),
  lease_until timestamptz not null default now() + interval '180 seconds',
  primary key (actor,operation,request_key)
);
alter table public.paid_requests enable row level security;
revoke all on public.paid_requests from public,anon,authenticated;
grant select,insert,update,delete on public.paid_requests to service_role;
create index paid_requests_quota on public.paid_requests(actor,operation,created_at);

create function public.server_claim_paid_request(p_actor uuid,p_operation text,p_key text,
  p_fingerprint text,p_resource text,p_minute_limit integer,p_day_limit integer) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.paid_requests; minute_n integer; day_n integer;
begin
  if p_minute_limit<1 or p_day_limit<1 then raise exception 'invalid quota'; end if;
  -- One quota decision per user at a time, including different request keys/resources.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text,0));
  select * into r from public.paid_requests where actor=p_actor and operation=p_operation and request_key=p_key;
  if found then
    if r.fingerprint<>p_fingerprint then return jsonb_build_object('kind','mismatch'); end if;
    if r.result is not null then return jsonb_build_object('kind','replay','result',r.result); end if;
    if r.lease_until<=now() then return jsonb_build_object('kind','unknown'); end if;
    return jsonb_build_object('kind','busy');
  end if;
  if exists (select 1 from public.paid_requests where actor=p_actor and operation=p_operation
      and resource=p_resource and result is null and lease_until>now()) then
    return jsonb_build_object('kind','busy');
  end if;
  select count(*) filter (where created_at>now()-interval '1 minute'),count(*)
    into minute_n,day_n from public.paid_requests
    where actor=p_actor and operation=p_operation and created_at>now()-interval '24 hours';
  if minute_n>=p_minute_limit or day_n>=p_day_limit then
    return jsonb_build_object('kind','limited','retryAfter',case when day_n>=p_day_limit then 86400 else 60 end);
  end if;
  insert into public.paid_requests(actor,operation,request_key,fingerprint,resource)
    values(p_actor,p_operation,p_key,p_fingerprint,p_resource) returning * into r;
  return jsonb_build_object('kind','start','token',r.token);
end; $$;

create function public.server_finish_paid_request(p_actor uuid,p_operation text,p_key text,p_token uuid,p_result jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  update public.paid_requests set result=p_result
    where actor=p_actor and operation=p_operation and request_key=p_key and token=p_token and result is null;
  if not found then raise exception 'reservation not found' using errcode='P0003'; end if;
end; $$;

create function public.server_maintenance() returns integer
language plpgsql set search_path = '' as $$
declare n integer;
begin
  perform public.purge_expired_google_cache();
  delete from public.paid_requests where created_at<now()-interval '48 hours';
  get diagnostics n = row_count;
  return n;
end; $$;
grant execute on function public.purge_expired_google_cache() to service_role;
revoke all on function public.server_claim_paid_request(uuid,text,text,text,text,integer,integer),
  public.server_finish_paid_request(uuid,text,text,uuid,jsonb),public.server_maintenance() from public,anon,authenticated;
grant execute on function public.server_claim_paid_request(uuid,text,text,text,text,integer,integer),
  public.server_finish_paid_request(uuid,text,text,uuid,jsonb),public.server_maintenance() to service_role;
