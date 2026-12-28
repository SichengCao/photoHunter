-- Run once as the database administrator AFTER enabling Supabase Cron (pg_cron).
-- Separate from schema migrations so environments without Cron can still migrate.
-- A named schedule is updated on rerun; it is not duplicated.
select cron.schedule(
  'locashot-maintenance',
  '17 3 * * *',
  'select public.server_maintenance();'
);
