-- PIGEM background workers (run once in Supabase SQL Editor, AFTER schema.sql and after the site is deployed).
-- Supabase Cron calls our two Vercel worker endpoints every minute.
-- The worker secret is stored in Supabase Vault, never written in this file.

-- 1. Turn on the scheduler (pg_cron) and the HTTP caller (pg_net).
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Save the worker secret in Vault. Run this line ONCE, with the same value as
--    SCREENING_WORKER_SECRET in Vercel, then delete the value from the editor.
-- SELECT vault.create_secret('PASTE_THE_SECRET_HERE', 'pigem_worker_secret');

-- 3. Screening worker: checks the ID photos of one waiting application per run.
SELECT cron.schedule('pigem-screening-worker', '* * * * *', $$
  SELECT net.http_post(
    url := 'https://pigem-seven.vercel.app/api/screen/worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pigem_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000);
$$);

-- 4. Notification worker: sends one waiting email/SMS notification per run.
SELECT cron.schedule('pigem-notification-worker', '* * * * *', $$
  SELECT net.http_post(
    url := 'https://pigem-seven.vercel.app/api/notifications/worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pigem_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);

-- Check: SELECT jobname, schedule, active FROM cron.job;
-- Last runs: SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
-- Stop a worker: SELECT cron.unschedule('pigem-screening-worker');
