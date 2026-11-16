-- Shooting-direction conflict between the buyer's heading and the estimated target bearing.
-- 'unresolved' blocks publishing (not drafts); it clears when the buyer corrects the heading
-- or explicitly acknowledges the conflict.
-- Idempotent: first applied by hand in the SQL editor on 2026-11-16, so a later
-- `npm run db:migrate` must be able to run it again without failing.
alter table public.locations
  add column if not exists heading_conflict text not null default 'none'
    check (heading_conflict in ('none', 'unresolved', 'acknowledged')),
  add column if not exists heading_conflict_resolved_at timestamptz;
