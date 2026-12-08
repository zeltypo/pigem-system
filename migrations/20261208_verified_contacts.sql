BEGIN;

ALTER TABLE pigem_private.customer_contact_details ADD COLUMN email_verified_at timestamptz;
CREATE UNIQUE INDEX customer_verified_email_key ON pigem_private.customer_contact_details(email)
  WHERE email_verified_at IS NOT NULL;

CREATE TABLE pigem_private.email_challenges (
  account_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','recover')),
  email text NOT NULL,
  secret_digest text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  used boolean NOT NULL DEFAULT false,
  PRIMARY KEY(account_id,purpose)
);
CREATE INDEX email_challenge_rate ON pigem_private.email_challenges(email,issued_at);
ALTER TABLE pigem_private.email_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pigem_private.email_challenges FROM PUBLIC,anon,authenticated;

REVOKE ALL ON FUNCTION public.pigem_assign_referral() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pigem_can_upload_original()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT public.pigem_current_role()='customer' OR EXISTS (SELECT 1 FROM auth.users a
    WHERE a.id=auth.uid() AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE
      AND lower(a.email) LIKE '%@gmail.com'
      AND (NOT EXISTS (SELECT 1 FROM pigem_private.account_bindings b WHERE b.auth_user_id=a.id)
        OR EXISTS (SELECT 1 FROM pigem_private.account_bindings b JOIN public.users u ON u.id=b.profile_id
                   WHERE b.auth_user_id=a.id AND u.role='customer' AND u.active AND NOT u.activated)))
$$;

ALTER TABLE pigem_private.guest_intakes ADD COLUMN qr_transfers integer NOT NULL DEFAULT 0;
CREATE FUNCTION public.pigem_reserve_guest_qr(digest_key text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.guest_intakes SET qr_transfers=qr_transfers+1
  WHERE secret_digest=digest_key AND created_at>now()-interval '90 minutes'
    AND app_id IS NULL AND qr_transfers<5;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.pigem_reserve_guest_qr(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_reserve_guest_qr(text) TO service_role;

CREATE FUNCTION public.pigem_independent_email(target uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('verified',c.email_verified_at IS NOT NULL,
    'pending',EXISTS(SELECT 1 FROM pigem_private.email_challenges h WHERE h.account_id=target
      AND h.purpose='verify' AND NOT h.used AND h.attempts<5 AND h.expires_at>now()))
  FROM pigem_private.customer_contact_details c WHERE c.auth_user_id=target
$$;

CREATE FUNCTION public.pigem_verified_email_owner(address text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT c.auth_user_id FROM pigem_private.customer_contact_details c
  JOIN auth.users a ON a.id=c.auth_user_id
  WHERE c.email=address AND c.email_verified_at IS NOT NULL
    AND a.email LIKE '%@customer.pigem.invalid' AND public.pigem_actor(a.id)->>'role'='customer'
$$;

CREATE FUNCTION pigem_private.contact_notice(target uuid, kind text, event_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE profile jsonb := public.pigem_actor(target);
DECLARE title_text text := CASE kind WHEN 'email_verified' THEN 'Email Verified'
  WHEN 'email_changed' THEN 'Account Email Changed' WHEN 'mobile_verified' THEN 'Mobile Number Verified'
  WHEN 'mobile_changed' THEN 'Recovery Mobile Changed' WHEN 'password_changed' THEN 'Password Changed'
  WHEN 'password_recovered' THEN 'Password Reset by Recovery' END;
BEGIN
  IF profile->>'role' IS DISTINCT FROM 'customer' OR title_text IS NULL THEN RETURN; END IF;
  INSERT INTO public.notifications(user_id,role,title,message,target_tab,event_key)
    VALUES(profile->>'id','customer',title_text,'If you did not make this change, contact PIGEM support.',
      'tab-account','security:'||target::text||':'||kind||':'||event_id)
    ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.system_logs(actor_username,action,detail) VALUES(profile->>'username',kind,
      jsonb_build_object('actor_id',profile->>'id','role','customer','outcome','success')::text);
  END IF;
END $$;
REVOKE ALL ON FUNCTION pigem_private.contact_notice(uuid,text,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_issue_email_challenge(target uuid, address text, operation text, proof text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE contact pigem_private.customer_contact_details;
DECLARE latest timestamptz;
BEGIN
  IF operation NOT IN ('verify','recover') OR address !~ '^[a-z0-9]{1,64}@gmail\.com$'
     OR proof !~ '^[a-f0-9]{64}$' OR public.pigem_actor(target)->>'role' IS DISTINCT FROM 'customer'
  THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(address,20261208));
  SELECT * INTO contact FROM pigem_private.customer_contact_details WHERE auth_user_id=target FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT issued_at INTO latest FROM pigem_private.email_challenges h
    WHERE h.account_id=target AND h.purpose=operation;
  IF latest>now()-interval '60 seconds' OR EXISTS(
    SELECT 1 FROM pigem_private.email_challenges h
    WHERE h.email=address AND h.issued_at>now()-interval '60 seconds'
  ) THEN RETURN false; END IF;
  IF operation='recover' AND public.pigem_verified_email_owner(address) IS DISTINCT FROM target
  THEN RETURN false; END IF;
  IF operation='verify' THEN
    IF contact.email=address AND contact.email_verified_at IS NOT NULL THEN RETURN false; END IF;
    IF EXISTS(SELECT 1 FROM auth.users a WHERE a.id<>target AND a.email_confirmed_at IS NOT NULL
      AND split_part(lower(a.email),'@',2)='gmail.com'
      AND replace(split_part(split_part(lower(a.email),'@',1),'+',1),'.','')||'@gmail.com'=address)
      OR EXISTS(SELECT 1 FROM pigem_private.customer_contact_details c
        WHERE c.email=address AND c.email_verified_at IS NOT NULL AND c.auth_user_id<>target)
    THEN RETURN false; END IF;
    IF contact.email IS DISTINCT FROM address THEN
      UPDATE pigem_private.customer_contact_details SET email=address,email_verified_at=NULL WHERE auth_user_id=target;
      DELETE FROM pigem_private.email_challenges WHERE account_id=target AND purpose='recover';
      PERFORM pigem_private.contact_notice(target,'email_changed',gen_random_uuid()::text);
    END IF;
  END IF;
  INSERT INTO pigem_private.email_challenges(account_id,purpose,email,secret_digest,expires_at)
    VALUES(target,operation,address,proof,now()+interval '10 minutes')
    ON CONFLICT(account_id,purpose) DO UPDATE SET email=excluded.email,secret_digest=excluded.secret_digest,
      issued_at=now(),expires_at=excluded.expires_at,attempts=0,used=false;
  RETURN true;
END $$;

CREATE FUNCTION public.pigem_consume_email_challenge(target uuid, address text, operation text, proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE challenge pigem_private.email_challenges;
DECLARE contact pigem_private.customer_contact_details;
BEGIN
  IF public.pigem_actor(target)->>'role' IS DISTINCT FROM 'customer' THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(address,20261208));
  SELECT * INTO contact FROM pigem_private.customer_contact_details WHERE auth_user_id=target FOR UPDATE;
  IF NOT FOUND OR contact.email IS DISTINCT FROM address THEN RETURN NULL; END IF;
  UPDATE pigem_private.email_challenges SET attempts=attempts+1
    WHERE account_id=target AND email=address AND purpose=operation AND NOT used AND expires_at>now()
      AND (attempts<5 OR (operation='recover' AND secret_digest=proof))
    RETURNING * INTO challenge;
  IF NOT FOUND OR challenge.secret_digest IS DISTINCT FROM proof THEN RETURN NULL; END IF;
  UPDATE pigem_private.email_challenges SET used=true WHERE account_id=target AND purpose=operation;
  IF operation='recover' THEN
    IF contact.email_verified_at IS NULL THEN RETURN NULL; END IF;
    RETURN (SELECT email FROM auth.users WHERE id=target AND email LIKE '%@customer.pigem.invalid');
  END IF;
  IF EXISTS(SELECT 1 FROM auth.users a WHERE a.id<>target AND a.email_confirmed_at IS NOT NULL
      AND split_part(lower(a.email),'@',2)='gmail.com'
      AND replace(split_part(split_part(lower(a.email),'@',1),'+',1),'.','')||'@gmail.com'=address)
  THEN RETURN NULL; END IF;
  BEGIN
    UPDATE pigem_private.customer_contact_details SET email_verified_at=now() WHERE auth_user_id=target;
  EXCEPTION WHEN unique_violation THEN RETURN NULL;
  END;
  PERFORM pigem_private.contact_notice(target,'email_verified',gen_random_uuid()::text);
  RETURN 'verified';
END $$;

CREATE FUNCTION public.pigem_email_recovery_owner(key_digest text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('account',h.account_id,'address',h.email)
  FROM pigem_private.email_challenges h WHERE h.secret_digest=key_digest AND h.purpose='recover'
    AND NOT h.used AND h.expires_at>now() AND public.pigem_verified_email_owner(h.email)=h.account_id
$$;
CREATE INDEX email_recovery_lookup ON pigem_private.email_challenges(secret_digest) WHERE purpose='recover' AND NOT used;

CREATE FUNCTION pigem_private.prevent_verified_gmail_collision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE address text;
BEGIN
  IF NEW.email_confirmed_at IS NULL OR split_part(lower(NEW.email),'@',2) IS DISTINCT FROM 'gmail.com' THEN
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND NEW.email IS NOT DISTINCT FROM OLD.email AND OLD.email_confirmed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  address := replace(split_part(split_part(lower(NEW.email),'@',1),'+',1),'.','')||'@gmail.com';
  PERFORM pg_advisory_xact_lock(hashtextextended(address,20261208));
  IF EXISTS(SELECT 1 FROM pigem_private.customer_contact_details c
    WHERE c.email=address AND c.email_verified_at IS NOT NULL AND c.auth_user_id<>NEW.id)
  THEN RAISE EXCEPTION 'Account email unavailable' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.prevent_verified_gmail_collision() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER protect_verified_pigem_gmail BEFORE INSERT OR UPDATE OF email,email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION pigem_private.prevent_verified_gmail_collision();

CREATE FUNCTION pigem_private.audit_auth_password_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- Work with a managed Auth row without copying password material into application tables.
  IF to_jsonb(NEW)->>'encrypted_password' IS DISTINCT FROM to_jsonb(OLD)->>'encrypted_password'
     AND nullif(to_jsonb(OLD)->>'encrypted_password','') IS NOT NULL THEN
    PERFORM pigem_private.contact_notice(NEW.id,'password_changed',gen_random_uuid()::text);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.audit_auth_password_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER audit_pigem_password_change AFTER UPDATE ON auth.users
FOR EACH ROW EXECUTE FUNCTION pigem_private.audit_auth_password_change();

CREATE FUNCTION public.pigem_record_email_recovery(target uuid, event_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT pigem_private.contact_notice(target,'password_recovered',event_id)
$$;

CREATE OR REPLACE FUNCTION public.pigem_notification_recipient(app_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('auth_user',b.auth_user_id,
    'email',CASE WHEN c.email_verified_at IS NOT NULL THEN c.email
                 WHEN identity.email_confirmed_at IS NOT NULL AND identity.email NOT LIKE '%@customer.pigem.invalid'
                 THEN identity.email END,
    'activated',u.activated,'reference',a.ref_no)
  FROM public.applications a JOIN public.users u ON u.id=a.customer_id
  JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  JOIN auth.users identity ON identity.id=b.auth_user_id
  LEFT JOIN pigem_private.customer_contact_details c ON c.auth_user_id=identity.id
  WHERE a.id=app_id AND u.role='customer' AND u.active AND identity.is_anonymous IS NOT TRUE
$$;

REVOKE ALL ON FUNCTION public.pigem_independent_email(uuid),public.pigem_verified_email_owner(text),
  public.pigem_issue_email_challenge(uuid,text,text,text),public.pigem_consume_email_challenge(uuid,text,text,text),
  public.pigem_email_recovery_owner(text),public.pigem_record_email_recovery(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_independent_email(uuid),public.pigem_verified_email_owner(text),
  public.pigem_issue_email_challenge(uuid,text,text,text),public.pigem_consume_email_challenge(uuid,text,text,text),
  public.pigem_email_recovery_owner(text),public.pigem_record_email_recovery(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.pigem_phone_account(number text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.id FROM auth.users a JOIN pigem_private.account_bindings b ON b.auth_user_id=a.id
  JOIN public.users u ON u.id=b.profile_id
  WHERE a.phone IN (number,ltrim(number,'+')) AND a.phone_confirmed_at IS NOT NULL AND a.email_confirmed_at IS NOT NULL
    AND a.is_anonymous IS NOT TRUE AND u.role='customer' AND u.active AND u.activated
    AND NOT EXISTS (SELECT 1 FROM pigem_private.active_phone_changes c
      WHERE c.auth_user_id=a.id AND c.expires_at>now() AND c.phone<>number)
    AND NOT EXISTS (SELECT 1 FROM auth.users other WHERE other.id<>a.id AND other.phone IN (number,ltrim(number,'+')))
$$;

CREATE OR REPLACE FUNCTION public.pigem_customer_channels(auth_user uuid, prefs jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account_id text; verified_phone text; result jsonb;
BEGIN
  SELECT u.id,CASE WHEN public.pigem_phone_account('+'||ltrim(a.phone,'+'))=a.id THEN a.phone END
    INTO account_id,verified_phone
  FROM auth.users a JOIN pigem_private.account_bindings b ON b.auth_user_id=a.id
  JOIN public.users u ON u.id=b.profile_id
  WHERE a.id=auth_user AND u.role='customer' AND u.active;
  IF account_id IS NULL THEN RETURN NULL; END IF;
  IF prefs IS NOT NULL THEN
    INSERT INTO pigem_private.notification_preferences(profile_id,email_updates,sms_updates)
    VALUES(account_id,(prefs->>'email')::boolean,(prefs->>'sms')::boolean AND verified_phone IS NOT NULL)
    ON CONFLICT(profile_id) DO UPDATE SET email_updates=excluded.email_updates,sms_updates=excluded.sms_updates;
  END IF;
  SELECT jsonb_build_object('phone',verified_phone,'email',coalesce(p.email_updates,true),
    'sms',coalesce(p.sms_updates,false)) INTO result
  FROM (VALUES(account_id)) account(id)
  LEFT JOIN pigem_private.notification_preferences p ON p.profile_id=account.id;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION pigem_private.report_verified_phone_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE event_id text := gen_random_uuid()::text;
BEGIN
  IF NEW.phone_confirmed_at IS NOT NULL AND nullif(NEW.phone,'') IS NOT NULL
      AND (NEW.phone IS DISTINCT FROM OLD.phone OR OLD.phone_confirmed_at IS NULL) THEN
    DELETE FROM pigem_private.active_phone_changes WHERE auth_user_id=NEW.id;
    IF nullif(OLD.phone,'') IS NOT NULL AND NEW.phone IS DISTINCT FROM OLD.phone THEN
      PERFORM pigem_private.contact_notice(NEW.id,'mobile_changed',event_id);
    END IF;
    PERFORM pigem_private.contact_notice(NEW.id,'mobile_verified',event_id);
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.pigem_staff_customer_association(app_key text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',u.id,'username',u.username,
    'status',CASE WHEN u.active AND u.activated THEN 'Associated' ELSE 'Awaiting Account Setup' END,
    'verification',CASE verified.total WHEN 2 THEN 'Fully Verified' WHEN 1 THEN 'Partially Verified' ELSE 'Unverified' END)
  FROM public.applications app JOIN public.users u ON u.id=app.customer_id AND u.role='customer'
  LEFT JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  LEFT JOIN auth.users a ON a.id=b.auth_user_id
  LEFT JOIN pigem_private.customer_contact_details c ON c.auth_user_id=a.id
  CROSS JOIN LATERAL (SELECT
    (CASE WHEN c.email_verified_at IS NOT NULL OR (a.email_confirmed_at IS NOT NULL
      AND a.email NOT LIKE '%@customer.pigem.invalid') THEN 1 ELSE 0 END)
    +(CASE WHEN a.phone_confirmed_at IS NOT NULL
      AND public.pigem_phone_account('+'||ltrim(a.phone,'+'))=a.id THEN 1 ELSE 0 END) AS total) verified
  WHERE app.id=app_key
$$;
REVOKE ALL ON FUNCTION public.pigem_staff_customer_association(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_staff_customer_association(text) TO service_role;

CREATE FUNCTION pigem_private.notify_assigned_agent_of_ownership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF OLD.customer_id IS NULL AND NEW.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
    SELECT u.id,'agent','Application Linked to Customer',
      'The applicant linked this application to a Customer account.',
      'tab-apps',NEW.id,'staff-ownership:'||NEW.id
    FROM public.users u WHERE u.role='agent' AND u.active
      AND lower(ltrim(u.username,'@'))=lower(ltrim(NEW.assigned_agent,'@'))
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.notify_assigned_agent_of_ownership() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notify_assigned_agent_of_ownership AFTER UPDATE OF customer_id ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.notify_assigned_agent_of_ownership();

ALTER TABLE pigem_private.notification_outbox ADD COLUMN completed_at timestamptz;

CREATE FUNCTION pigem_private.record_outbox_completion() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.state IS DISTINCT FROM OLD.state AND NEW.state IN ('finished','unknown') THEN
    NEW.completed_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.record_outbox_completion() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_outbox_completion BEFORE UPDATE OF state ON pigem_private.notification_outbox
FOR EACH ROW EXECUTE FUNCTION pigem_private.record_outbox_completion();

CREATE TABLE pigem_private.worker_activity (
  worker text PRIMARY KEY CHECK (worker IN ('screening','notifications')),
  last_run timestamptz NOT NULL DEFAULT now(),
  last_error timestamptz,
  outcome text NOT NULL CHECK (outcome IN ('processed','idle','failed'))
);
ALTER TABLE pigem_private.worker_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pigem_private.worker_activity FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_record_worker_activity(worker_name text, result text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  INSERT INTO pigem_private.worker_activity AS w(worker,outcome,last_error)
  VALUES(worker_name,result,CASE WHEN result='failed' THEN now() END)
  ON CONFLICT(worker) DO UPDATE SET outcome=excluded.outcome,last_run=now(),
    last_error=coalesce(excluded.last_error,w.last_error)
$$;
REVOKE ALL ON FUNCTION public.pigem_record_worker_activity(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_record_worker_activity(text,text) TO service_role;

CREATE FUNCTION public.pigem_worker_diagnostics() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'screening',(SELECT jsonb_build_object('pending',count(*) FILTER(WHERE state='queued'),
      'active',count(*) FILTER(WHERE state='running' AND started_at>now()-interval '6 minutes'),
      'failed',count(*) FILTER(WHERE state='failed'),
      'stale',count(*) FILTER(WHERE state='running' AND started_at<=now()-interval '6 minutes'),
      'last_success',max(finished_at) FILTER(WHERE state='completed')) FROM pigem_private.screening_jobs),
    'notifications',(SELECT jsonb_build_object('pending',count(*) FILTER(WHERE state='pending' AND attempts=0),
      'active',count(*) FILTER(WHERE state='pending' AND lease_until>now()),
      'stale',count(*) FILTER(WHERE state='pending' AND attempts>0 AND lease_until<=now()),
      'unknown',count(*) FILTER(WHERE state='unknown'),
      'last_finished',max(completed_at) FILTER(WHERE state='finished')) FROM pigem_private.notification_outbox),
    'runs',coalesce((SELECT jsonb_object_agg(worker,jsonb_build_object('last_run',last_run,
      'last_error',last_error,'outcome',outcome)) FROM pigem_private.worker_activity),'{}'::jsonb),
    'delivery',(SELECT jsonb_build_object('failed',count(*) FILTER(WHERE state='failed'),
      'last_accepted',max(attempted_at) FILTER(WHERE state='accepted')) FROM pigem_private.notification_deliveries)
  )
$$;
REVOKE ALL ON FUNCTION public.pigem_worker_diagnostics() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_worker_diagnostics() TO service_role;

CREATE OR REPLACE FUNCTION public.pigem_record_activity(activity text, description text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth.uid());
BEGIN
  IF actor IS NULL THEN RETURN false; END IF;
  INSERT INTO public.system_logs(actor_username,action,detail)
  VALUES(actor->>'username','client_activity',left(activity,180));
  RETURN true;
END $$;

CREATE FUNCTION pigem_private.audit_provider_and_referral() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth.uid());
DECLARE event text;
BEGIN
  IF TG_TABLE_NAME='provider_updates' THEN
    event := 'provider_update_recorded';
  ELSIF TG_OP='INSERT' THEN
    event := 'referral_recorded';
  ELSIF NEW.active IS DISTINCT FROM OLD.active THEN
    event := 'referral_availability_changed';
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO public.system_logs(actor_username,action,detail)
  VALUES(actor->>'username',event,jsonb_build_object(
    'actor_id',actor->>'id','role',actor->>'role','record_id',NEW.id,'outcome','recorded')::text);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION pigem_private.audit_provider_and_referral() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER audit_provider_record AFTER INSERT ON public.provider_updates
FOR EACH ROW EXECUTE FUNCTION pigem_private.audit_provider_and_referral();
CREATE TRIGGER audit_referral_record AFTER INSERT OR UPDATE OF active ON public.agent_links
FOR EACH ROW EXECUTE FUNCTION pigem_private.audit_provider_and_referral();

COMMIT;
