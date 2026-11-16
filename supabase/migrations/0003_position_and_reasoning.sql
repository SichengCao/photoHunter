-- 1. A shooting position that sits almost on the place's map point usually means the buyer
--    clicked the place marker rather than where the camera will stand. near_place is our own
--    analysis at confirmation time; it blocks publishing until the buyer moves the camera or
--    confirms the position (near_place_confirmed_at).
-- 2. Reasoning tokens are recorded separately so runaway reasoning can be measured.
-- Idempotent so it can be applied by hand and again by `npm run db:migrate`.
alter table public.locations
  add column if not exists near_place boolean not null default false,
  add column if not exists near_place_confirmed_at timestamptz;

alter table public.ai_calls
  add column if not exists reasoning_tokens integer check (reasoning_tokens >= 0);
