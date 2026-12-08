BEGIN;

ALTER TABLE pigem_private.notification_deliveries
  ADD COLUMN provider_message_id text UNIQUE,
  ADD COLUMN notification_type text,
  ADD COLUMN masked_recipient text,
  ADD COLUMN provider_status text,
  ADD COLUMN credits_used numeric;

CREATE TABLE pigem_private.sms_diagnostics (
  key text PRIMARY KEY,
  fetched_at timestamptz NOT NULL,
  balance numeric,
  warning text
);
CREATE TABLE pigem_private.sms_hook_events (
  key text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  sent boolean NOT NULL DEFAULT false
);
REVOKE ALL ON pigem_private.sms_diagnostics, pigem_private.sms_hook_events FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.pigem_claim_sms_hook(event_key text, account_id uuid, number text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pigem_private.active_phone_changes c
    WHERE c.auth_user_id=account_id AND c.phone<>number AND c.expires_at>now()
  ) THEN RETURN 'denied'; END IF;
  IF public.pigem_phone_account(number) IS DISTINCT FROM account_id AND NOT EXISTS (
    SELECT 1 FROM pigem_private.active_phone_changes c
    WHERE c.phone=number AND c.auth_user_id=account_id AND c.expires_at>now()
      AND public.pigem_actor(account_id)->>'role'='customer'
  ) THEN RETURN 'denied'; END IF;
  DELETE FROM pigem_private.sms_hook_events WHERE received_at < now()-interval '15 minutes';
  INSERT INTO pigem_private.sms_hook_events(key) VALUES(event_key) ON CONFLICT DO NOTHING;
  IF FOUND THEN RETURN 'claimed'; END IF;
  IF EXISTS (SELECT 1 FROM pigem_private.sms_hook_events e WHERE e.key=event_key AND e.sent)
    THEN RETURN 'sent'; END IF;
  RETURN 'duplicate';
END $$;

CREATE FUNCTION public.pigem_finish_sms_hook(event_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.sms_hook_events SET sent=true WHERE key=event_key
$$;

CREATE FUNCTION public.pigem_record_sms_provider(note_id bigint, outcome text, message_key text, notice_type text, masked text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.notification_deliveries
    SET state=outcome, provider_message_id=message_key, notification_type=notice_type,
        masked_recipient=masked, provider_status=CASE WHEN outcome='accepted' THEN 'submitted' ELSE 'failed' END
    WHERE notification_id=note_id AND channel='sms' AND state='processing'
$$;

CREATE FUNCTION public.pigem_claim_sms_diagnostic(action_key text, cooldown_seconds integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO pigem_private.sms_diagnostics AS d(key,fetched_at) VALUES(action_key,now())
    ON CONFLICT(key) DO UPDATE SET fetched_at=excluded.fetched_at
    WHERE d.fetched_at<=now()-make_interval(secs=>cooldown_seconds);
  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_save_sms_credits(balance numeric) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  INSERT INTO pigem_private.sms_diagnostics(key,fetched_at,balance) VALUES('credits',now(),balance)
    ON CONFLICT(key) DO UPDATE SET balance=excluded.balance,fetched_at=excluded.fetched_at
$$;

CREATE FUNCTION public.pigem_save_sms_warning(reason text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.sms_diagnostics SET warning=reason WHERE key='refresh'
$$;

CREATE FUNCTION public.pigem_is_tracked_sms(message_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM pigem_private.notification_deliveries WHERE channel='sms' AND provider_message_id=message_key)
$$;

CREATE FUNCTION public.pigem_save_sms_status(message_key text, current_status text, credits numeric) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.notification_deliveries
    SET provider_status=current_status,credits_used=coalesce(credits,credits_used)
    WHERE channel='sms' AND provider_message_id=message_key
$$;

CREATE FUNCTION public.pigem_sms_overview() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'credits',(SELECT balance FROM pigem_private.sms_diagnostics WHERE key='credits'),
    'last_success',(SELECT fetched_at FROM pigem_private.sms_diagnostics WHERE key='credits'),
    'warning',(SELECT warning FROM pigem_private.sms_diagnostics WHERE key='refresh'),
    'submitted',(SELECT count(*) FROM pigem_private.notification_deliveries WHERE channel='sms' AND state='accepted'),
    'failed',(SELECT count(*) FROM pigem_private.notification_deliveries WHERE channel='sms'
                AND (state='failed' OR provider_status IN ('failed','undelivered','rejected','expired','cancelled'))),
    'activity',coalesce((SELECT jsonb_agg(to_jsonb(log) ORDER BY log.timestamp DESC) FROM (
      SELECT notification_type AS type, masked_recipient AS recipient, attempted_at AS timestamp,
        coalesce(provider_status,state) AS status, credits_used AS credits, provider_message_id AS message_id
      FROM pigem_private.notification_deliveries WHERE channel='sms' AND notification_type IS NOT NULL
      ORDER BY attempted_at DESC LIMIT 15
    ) AS log),'[]'::jsonb)
  )
$$;

CREATE FUNCTION public.pigem_cancel_application_phone(account_id uuid, session_key uuid, check_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.application_phone_checks SET confirmed=false, provider_sid=NULL, attempts=5
    WHERE auth_user_id=account_id AND session_id=session_key AND challenge=check_id
$$;

REVOKE ALL ON FUNCTION public.pigem_claim_sms_hook(text,uuid,text), public.pigem_finish_sms_hook(text),
  public.pigem_record_sms_provider(bigint,text,text,text,text), public.pigem_claim_sms_diagnostic(text,integer),
  public.pigem_save_sms_credits(numeric), public.pigem_save_sms_warning(text), public.pigem_is_tracked_sms(text),
  public.pigem_save_sms_status(text,text,numeric), public.pigem_sms_overview(),
  public.pigem_cancel_application_phone(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_claim_sms_hook(text,uuid,text), public.pigem_finish_sms_hook(text),
  public.pigem_record_sms_provider(bigint,text,text,text,text), public.pigem_claim_sms_diagnostic(text,integer),
  public.pigem_save_sms_credits(numeric), public.pigem_save_sms_warning(text), public.pigem_is_tracked_sms(text),
  public.pigem_save_sms_status(text,text,numeric), public.pigem_sms_overview(),
  public.pigem_cancel_application_phone(uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.pigem_begin_application_phone(account_id uuid, session_key uuid, number text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM pigem_private.account_bindings b JOIN public.users u ON u.id=b.profile_id
    WHERE b.auth_user_id=account_id AND (u.role<>'customer' OR NOT u.active)
  ) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(71437012);
  DELETE FROM pigem_private.application_phone_checks WHERE expires_at<=now();
  IF EXISTS (SELECT 1 FROM pigem_private.application_phone_checks c
    WHERE (c.phone=number AND (c.auth_user_id<>account_id OR c.session_id<>session_key))
       OR (c.auth_user_id=account_id AND c.issued_at>now()-interval '45 seconds')) THEN
    RETURN NULL;
  END IF;
  IF NOT public.pigem_phone_recovery_attempt(number,'send')
     OR NOT public.pigem_phone_recovery_attempt(account_id::text,'send') THEN RETURN NULL; END IF;
  DELETE FROM pigem_private.application_phone_checks WHERE auth_user_id=account_id;
  INSERT INTO pigem_private.application_phone_checks(auth_user_id,session_id,phone,expires_at)
    VALUES(account_id,session_key,number,now()+interval '5 minutes') RETURNING challenge INTO result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.pigem_set_application_phone_provider(check_id uuid, provider_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.application_phone_checks SET provider_sid=provider_key
    WHERE challenge=check_id AND expires_at>now() AND attempts<5
$$;

CREATE OR REPLACE FUNCTION public.pigem_confirm_application_phone(account_id uuid, session_key uuid, check_id uuid, number text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.application_phone_checks SET confirmed=true, expires_at=now()+interval '1 hour'
    WHERE auth_user_id=account_id AND session_id=session_key AND challenge=check_id AND phone=number
      AND NOT confirmed AND provider_sid IS NOT NULL AND expires_at>now();
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION pigem_private.application_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE title_text text; body_text text; event_type text := NEW.status;
BEGIN
  IF NEW.customer_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    title_text := 'Application Received';
    body_text := 'Your application was received. Sign in to check its status.';
  ELSIF OLD.status='Needs Correction' AND OLD.corrected_copy IS DISTINCT FROM NEW.corrected_copy THEN
    event_type := 'Resubmitted';
    title_text := 'Application Update Received';
    body_text := 'We received your corrections. Sign in to check the progress of your application.';
    IF nullif(btrim(NEW.assigned_agent),'') IS NOT NULL THEN
      INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
      SELECT u.id,'agent','Customer Update Submitted (' || NEW.ref_no || ')','Corrections are ready for review.',
        'tab-queue',NEW.id,concat('agent-resubmission:',NEW.id,':',txid_current())
      FROM public.users u WHERE lower(u.username)=lower(ltrim(NEW.assigned_agent,'@')) AND u.role='agent' AND u.active
      ON CONFLICT(event_key) DO NOTHING;
    END IF;
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
    SELECT t,b INTO title_text,body_text FROM (VALUES
      ('Needs Correction','Update Needed for Application','Sign in to review and update the requested requirements.'),
      ('Approved','Application Approved','The provider approved your application. Sign in for the next instructions.'),
      ('Rejected','Application Rejected','The provider did not approve your application. Sign in for any available instructions.'),
      ('Encoding','Application Encoding','Your application is with the provider. Sign in to check for updates.')
    ) AS messages(s,t,b) WHERE s=NEW.status;
  END IF;
  IF title_text IS NOT NULL THEN
    INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
    VALUES (NEW.customer_id,'customer',title_text || ' (' || NEW.ref_no || ')',body_text,'tab-apps',NEW.id,
      concat('application:',NEW.id,':',event_type,':',txid_current()))
    ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

COMMIT;
