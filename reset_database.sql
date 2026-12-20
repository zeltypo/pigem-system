-- PIGEM: wipe the database so schema.sql can be installed again.
-- DESTRUCTIVE: deletes every PIGEM table, function, account and record. Use only before the defense setup.
-- Keeps: Supabase settings, Auth email templates, SMTP, API keys, storage buckets, and the Vault worker secret.
-- After this: run schema.sql (or its 3 parts), then workers.sql.
BEGIN;

-- 1. Stop the worker schedule (it is created again by workers.sql).
DO $$ BEGIN
  IF to_regnamespace('cron') IS NOT NULL THEN
    PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname LIKE 'pigem-%';
  END IF;
END $$;

-- 2. Remove PIGEM triggers from Supabase's own users table.
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT tgname FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal
           AND tgname IN ('protect_pigem_recovery_phone','report_verified_phone_change','protect_guest_login_identity',
                          'protect_verified_pigem_gmail','audit_pigem_password_change') LOOP
    EXECUTE format('DROP TRIGGER %I ON auth.users', t.tgname);
  END LOOP;
END $$;

-- 3. Remove PIGEM storage rules (buckets stay).
DROP POLICY IF EXISTS assets_select ON storage.objects;
DROP POLICY IF EXISTS assets_insert ON storage.objects;
DROP POLICY IF EXISTS assets_update ON storage.objects;
DROP POLICY IF EXISTS assets_delete ON storage.objects;
DROP POLICY IF EXISTS upload_own_private_photo ON storage.objects;

-- 4. Remove all PIGEM tables and functions.
DROP SCHEMA IF EXISTS pigem_private CASCADE;
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.tablename);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS fn FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', r.fn);
  END LOOP;
END $$;

-- 5. Remove all login accounts (test users). Staff and customers register again after setup.
DELETE FROM auth.users;

COMMIT;
