-- =============================================================================
-- Expiry reminders: the hourly run. Run ONCE in the SQL Editor, after the migration 20261219000200_reminders.sql and
-- after the function "send-reminders" is deployed. Not a migration: it needs the project's own address and the
-- extensions pg_cron / pg_net, which only a real Supabase project has.
--
-- Another copy of DocVault (another project): change the address in net.http_post below to that project's.
--
-- Keys (never in git, never in chat): "reminders_run_key" is made here, in the database. The Web Push keys are made
-- by the function itself the first time they are needed. All three live in the Vault.
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'reminders_run_key', 'Key of the hourly DocVault reminders run')
where not exists (select 1 from vault.secrets where name = 'reminders_run_key');

-- every hour at :05; each user gets their reminders on the first run after 9:00 in their own time zone
select cron.unschedule('docvault-reminders') where exists (select 1 from cron.job where jobname = 'docvault-reminders');
select cron.schedule(
  'docvault-reminders',
  '5 * * * *',
  $$
  select net.http_post(
    url := 'https://angyzsbzsegtloxbgzax.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-run-key', (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_run_key' order by created_at desc limit 1)),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- check: the job is there (one row, active)
select jobname, schedule, active from cron.job where jobname = 'docvault-reminders';
