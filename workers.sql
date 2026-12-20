-- PIGEM background workers: event-driven (like AWS Lambda triggers) + 1-minute safety net.
-- Run ONCE in Supabase SQL Editor, AFTER schema.sql and AFTER the site is deployed.
--
-- How it works:
--  1. EVENT: when a new screening job or notification is saved, a database trigger
--     immediately calls our Vercel worker (pg_net sends the HTTP request after the save commits).
--  2. SAFETY NET: Supabase Cron also calls both workers every minute, so anything that failed
--     or was missed is retried automatically.
-- The worker secret is kept in Supabase Vault, never written in this file.

-- Step 1. Turn on the HTTP caller (pg_net) and the scheduler (pg_cron).
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Step 2. Save the worker secret in Vault. Run this ONE line separately with the same value as
-- SCREENING_WORKER_SECRET in Vercel, then remove the value from the editor:
-- SELECT vault.create_secret('PASTE_THE_SECRET_HERE', 'pigem_worker_secret');

-- Step 3. One small function that "wakes" a worker by calling its Vercel URL.
CREATE OR REPLACE FUNCTION pigem_private.call_worker(worker text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  secret text := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'pigem_worker_secret');
  url text := CASE worker
    WHEN 'screening' THEN 'https://pigem-seven.vercel.app/api/screen/worker'
    WHEN 'notifications' THEN 'https://pigem-seven.vercel.app/api/notifications/worker'
  END;
BEGIN
  IF secret IS NULL OR url IS NULL THEN
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := CASE worker WHEN 'screening' THEN 300000 ELSE 60000 END);
END $$;
REVOKE ALL ON FUNCTION pigem_private.call_worker(text) FROM PUBLIC, anon, authenticated;

-- Step 4. Trigger function: wake the right worker. A failed wake never blocks the save;
-- the 1-minute safety net will pick the job up instead.
CREATE OR REPLACE FUNCTION pigem_private.wake_worker()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pigem_private.call_worker(TG_ARGV[0]);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.wake_worker() FROM PUBLIC, anon, authenticated;

-- EVENT 1: a screening job is created (new application or resubmission) or put back in the queue.
DROP TRIGGER IF EXISTS wake_screening_worker ON pigem_private.screening_jobs;
CREATE TRIGGER wake_screening_worker
AFTER INSERT OR UPDATE OF state ON pigem_private.screening_jobs
FOR EACH ROW WHEN (NEW.state = 'queued')
EXECUTE FUNCTION pigem_private.wake_worker('screening');

-- EVENT 2: a notification is waiting to be sent by email/SMS.
DROP TRIGGER IF EXISTS wake_notification_worker ON pigem_private.notification_outbox;
CREATE TRIGGER wake_notification_worker
AFTER INSERT ON pigem_private.notification_outbox
FOR EACH ROW WHEN (NEW.state = 'pending')
EXECUTE FUNCTION pigem_private.wake_worker('notifications');

-- Step 5. Safety net: every minute, call both workers once.
SELECT cron.schedule('pigem-screening-worker', '* * * * *', $$ SELECT pigem_private.call_worker('screening') $$);
SELECT cron.schedule('pigem-notification-worker', '* * * * *', $$ SELECT pigem_private.call_worker('notifications') $$);

-- Checks you can run any time:
--   SELECT jobname, schedule, active FROM cron.job;
--   SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
--   SELECT id, status_code, created FROM net._http_response ORDER BY created DESC LIMIT 10;   -- 200 = worker answered
-- Stop the safety net: SELECT cron.unschedule('pigem-screening-worker'); SELECT cron.unschedule('pigem-notification-worker');
