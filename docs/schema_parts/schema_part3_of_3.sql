-- PIGEM schema part 3 of 3. Run parts in order on an EMPTY project.
BEGIN;
CREATE TABLE pigem_private.textbee_attempts (
  send_key text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('otp','notification')),
  masked_recipient text NOT NULL CHECK (masked_recipient ~ '^\*{4}[0-9]{4}$'),
  requested_at timestamptz NOT NULL DEFAULT now(),
  batch_id text UNIQUE,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','accepted','dispatched','sent','delivered','failed','unknown')),
  warning text,
  message_id text,
  sent_at timestamptz,
  delivered_at timestamptz
);
REVOKE ALL ON pigem_private.textbee_attempts FROM PUBLIC, anon, authenticated;

-- SMS-low alert: one in-app notice per day for the Admin. The unique event_key (one per Manila date)
-- makes it once a day; queue_external_notification also sends it to the Admin by email.
CREATE FUNCTION pigem_private.sms_low_alert(used integer, lim integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  INSERT INTO public.notifications(user_id,role,title,message,target_tab,event_key)
  SELECT u.id,'admin','SMS is running low',
    format('SMS is running low: %s of %s used today. Follow docs/TROUBLESHOOTING.md section 1.',used,lim),
    'tab-apis','sms-low:'||(now() AT TIME ZONE 'Asia/Manila')::date
  FROM public.users u WHERE u.role='admin' AND u.active
  ORDER BY u.id LIMIT 1
  ON CONFLICT(event_key) DO NOTHING
$$;
REVOKE ALL ON FUNCTION pigem_private.sms_low_alert(integer,integer) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_textbee_reserve(attempt_key text, purpose text, masked text, daily_limit integer, monthly_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  daily_used integer;
  monthly_used integer;
  start_day timestamptz := date_trunc('day',now(),'Asia/Manila');
  start_month timestamptz := date_trunc('month',now(),'Asia/Manila');
BEGIN
  PERFORM pg_advisory_xact_lock(71437084);
  SELECT count(*) FILTER (WHERE requested_at>=start_day), count(*)
    INTO daily_used, monthly_used FROM pigem_private.textbee_attempts WHERE requested_at>=start_month;
  IF purpose NOT IN ('otp','notification')
     OR daily_used>=least(daily_limit,CASE WHEN purpose='otp' THEN 50 ELSE 45 END)
     OR monthly_used>=least(monthly_limit,CASE WHEN purpose='otp' THEN 300 ELSE 270 END)
  THEN
    -- The SMS is skipped, but the Admin still gets the warning (email + in-app).
    IF daily_used>=daily_limit*4/5 THEN PERFORM pigem_private.sms_low_alert(daily_used,daily_limit); END IF;
    RETURN false;
  END IF;
  INSERT INTO pigem_private.textbee_attempts(send_key,kind,masked_recipient)
    VALUES(attempt_key,purpose,masked) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Warn the Admin when 80% of the daily limit is used (40 of 50).
  IF daily_used+1>=daily_limit*4/5 THEN PERFORM pigem_private.sms_low_alert(daily_used+1,daily_limit); END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.pigem_textbee_result(attempt_key text, batch_key text, outcome text, reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.textbee_attempts SET batch_id=batch_key,state=outcome,warning=reason
    WHERE send_key=attempt_key AND state='pending'
$$;

CREATE FUNCTION public.pigem_textbee_track(batch_key text, outcome text, provider_id text, sent_time timestamptz, delivered_time timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.textbee_attempts SET state=outcome,message_id=coalesce(provider_id,message_id),
    sent_at=coalesce(sent_time,sent_at),delivered_at=coalesce(delivered_time,delivered_at)
  WHERE batch_id=batch_key AND state<>'delivered'
    AND (state<>'sent' OR outcome IN ('sent','delivered','failed'));
  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_textbee_overview()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'day', count(*) FILTER (WHERE requested_at>=date_trunc('day',now(),'Asia/Manila')),
    'month', count(*) FILTER (WHERE requested_at>=date_trunc('month',now(),'Asia/Manila')),
    'activity', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.requested_at DESC) FROM (
      SELECT kind, masked_recipient, requested_at, batch_id, state, warning, sent_at, delivered_at
      FROM pigem_private.textbee_attempts ORDER BY requested_at DESC LIMIT 20
    ) a),'[]'::jsonb),
    'history', coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.day) FROM (
      SELECT (requested_at AT TIME ZONE 'Asia/Manila')::date AS day, kind, state, count(*) AS count
      FROM pigem_private.textbee_attempts WHERE requested_at>=now()-interval '30 days'
      GROUP BY 1,2,3
    ) h),'[]'::jsonb)
  ) FROM pigem_private.textbee_attempts
$$;

CREATE FUNCTION public.pigem_textbee_has_batch(batch_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM pigem_private.textbee_attempts WHERE batch_id=batch_key)
$$;

REVOKE ALL ON FUNCTION public.pigem_textbee_reserve(text,text,text,integer,integer),
  public.pigem_textbee_result(text,text,text,text),
  public.pigem_textbee_track(text,text,text,timestamptz,timestamptz),
  public.pigem_textbee_overview(), public.pigem_textbee_has_batch(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_textbee_reserve(text,text,text,integer,integer),
  public.pigem_textbee_result(text,text,text,text),
  public.pigem_textbee_track(text,text,text,timestamptz,timestamptz),
  public.pigem_textbee_overview(), public.pigem_textbee_has_batch(text) TO service_role;

CREATE OR REPLACE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text;
  profile_activated boolean;
  contact_email text;
  app_key text;
  retry_key uuid := nullif(details->>'submission_key','')::uuid;
  saved jsonb;
  reference text := 'PIGEM-' || upper(replace(gen_random_uuid()::text, '-', ''));
  form public.applications := jsonb_populate_record(NULL::public.applications, details);
BEGIN
  SELECT lower(email) INTO account_email FROM auth.users
  WHERE id = auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE;
  IF account_email IS NULL THEN RAISE EXCEPTION 'Verified account required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth_user::text, 0));
  SELECT u.id, u.activated INTO profile_key, profile_activated
  FROM pigem_private.account_bindings b JOIN public.users u ON u.id = b.profile_id
  WHERE b.auth_user_id = auth_user AND u.role = 'customer' AND u.active;
  IF profile_key IS NULL THEN
    profile_key := gen_random_uuid()::text;
    profile_activated := false;
    INSERT INTO public.users(id, username, email, full_name, role, activated)
    VALUES (profile_key, profile_key, account_email, concat_ws(' ', form.first_name, form.middle_name, form.last_name), 'customer', false);
    INSERT INTO pigem_private.account_bindings VALUES (auth_user, profile_key);
  END IF;
  contact_email := CASE WHEN profile_activated AND lower(form.email) ~ '^[a-z0-9.]+@gmail[.]com$'
    THEN lower(form.email) ELSE account_email END;
  IF retry_key IS NOT NULL THEN
    SELECT jsonb_build_object('id', a.id, 'ref_no', a.ref_no, 'activated', profile_activated) INTO saved
    FROM pigem_private.application_receipts r JOIN public.applications a ON a.id=r.application_id
    WHERE r.auth_user_id=auth_user AND r.submission_key=retry_key AND a.customer_id=profile_key;
    IF FOUND THEN RETURN saved; END IF;
    details := details - 'submission_key';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = form.plan AND active) THEN
    RAISE EXCEPTION 'Applications for this plan are unavailable';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'documents' AND name = front_key)
     OR (back_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'documents' AND name = back_key)) THEN
    RAISE EXCEPTION 'Application photos are unavailable';
  END IF;
  INSERT INTO public.applications (
    ref_no, reference_no, customer_id, agent_link_code, plan, first_name, middle_name, last_name, full_name,
    birth_date, phone, phone_alt, email, house_no, house_suffix, unit_no, unit_type, floor_no, building_name,
    street, subdivision, barangay, city, province, landmark, address_line, lat, lng, id_type, id_number,
    id_front_path, id_back_path, id_image_url, id_back_image_url, remarks, agree_tu, original_copy, original_submission,
    plan_id, plan_name, customer_name
  ) VALUES (
    reference, reference, profile_key, form.agent_link_code, form.plan, form.first_name, form.middle_name, form.last_name,
    concat_ws(' ', form.first_name, nullif(nullif(form.middle_name, 'N/A'), ''), form.last_name),
    form.birth_date, form.phone, form.phone_alt, contact_email, form.house_no, form.house_suffix, form.unit_no, form.unit_type,
    form.floor_no, form.building_name, form.street, form.subdivision, form.barangay, form.city, form.province, form.landmark,
    form.address_line, form.lat, form.lng, form.id_type, form.id_number, front_key, back_key, front_key, back_key, form.remarks,
    coalesce(form.agree_tu, false), details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key),
    details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key,'email',contact_email),
    form.plan, (SELECT name FROM public.plans WHERE id=form.plan),
    concat_ws(' ', form.first_name, nullif(nullif(form.middle_name, 'N/A'), ''), form.last_name)
  ) RETURNING id INTO app_key;
  INSERT INTO pigem_private.document_bindings VALUES (front_key, app_key);
  IF back_key IS NOT NULL THEN INSERT INTO pigem_private.document_bindings VALUES (back_key, app_key); END IF;
  INSERT INTO pigem_private.document_bindings(object_path, application_id)
    SELECT val #>> '{}', app_key FROM jsonb_each(coalesce(details->'additional_documents','{}'::jsonb)) AS extra(k,val);
  INSERT INTO public.documents(application_id, doc_type, file_path, version)
    SELECT app_key, k, val #>> '{}', 'additional'
    FROM jsonb_each(coalesce(details->'additional_documents','{}'::jsonb)) AS extra(k,val);
  INSERT INTO public.documents(application_id, id_type, id_number, front_image_url, back_image_url, file_path, version)
    VALUES (app_key, form.id_type, form.id_number, front_key, back_key, front_key, 'original');
  IF retry_key IS NOT NULL THEN
    INSERT INTO pigem_private.application_receipts(auth_user_id, submission_key, application_id)
    VALUES(auth_user, retry_key, app_key);
  END IF;
  RETURN jsonb_build_object('id', app_key, 'ref_no', reference, 'activated', profile_activated);
END
$$;

CREATE OR REPLACE FUNCTION public.pigem_notification_recipient(app_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('auth_user',b.auth_user_id,
    'email',CASE WHEN identity.email_confirmed_at IS NOT NULL THEN identity.email END,
    'activated',u.activated,'reference',a.ref_no)
  FROM public.applications a JOIN public.users u ON u.id=a.customer_id
  JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  JOIN auth.users identity ON identity.id=b.auth_user_id
  WHERE a.id=app_id AND u.role='customer' AND u.active AND identity.is_anonymous IS NOT TRUE
$$;

CREATE TABLE pigem_private.notification_outbox (
  notification_id bigint PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','finished','unknown'))
);
CREATE INDEX notification_outbox_pending_idx ON pigem_private.notification_outbox(queued_at) WHERE state='pending';
REVOKE ALL ON pigem_private.notification_outbox FROM PUBLIC,anon,authenticated;

CREATE FUNCTION pigem_private.queue_external_notification()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE kind text;
BEGIN
  IF NEW.event_key LIKE 'application:%' AND NEW.role='customer' THEN
    kind := split_part(NEW.event_key,':',3);
    IF kind IN ('Pending Review','Approved','Rejected','Resubmitted') THEN
      INSERT INTO pigem_private.notification_outbox(notification_id,event_type) VALUES(NEW.id,kind)
        ON CONFLICT DO NOTHING;
    END IF;
  ELSIF NEW.event_key LIKE 'sms-low:%' AND NEW.role='admin' THEN
    INSERT INTO pigem_private.notification_outbox(notification_id,event_type) VALUES(NEW.id,'SMS Low')
      ON CONFLICT DO NOTHING;
  ELSIF NEW.event_key LIKE 'announcement:%' THEN
    INSERT INTO pigem_private.notification_outbox(notification_id,event_type) VALUES(NEW.id,'Announcement')
      ON CONFLICT DO NOTHING;
  ELSIF NEW.event_key LIKE 'offer:%' AND NEW.role='customer' THEN
    INSERT INTO pigem_private.notification_outbox(notification_id,event_type) VALUES(NEW.id,'Offer')
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER queue_external_notification AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION pigem_private.queue_external_notification();

CREATE FUNCTION public.pigem_claim_notification_outbox()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE work record;
BEGIN
  WITH expired AS (
    SELECT notification_id FROM pigem_private.notification_outbox
    WHERE state='pending' AND attempts>=3 AND lease_until<=now() ORDER BY queued_at LIMIT 25
    FOR UPDATE SKIP LOCKED
  )
  UPDATE pigem_private.notification_outbox q SET state='unknown',lease_until=NULL
  FROM expired e WHERE q.notification_id=e.notification_id;
  WITH next_job AS (
    SELECT notification_id FROM pigem_private.notification_outbox
    WHERE state='pending' AND attempts<3 AND (lease_until IS NULL OR lease_until<=now())
    ORDER BY queued_at,notification_id LIMIT 1 FOR UPDATE SKIP LOCKED
  )
  UPDATE pigem_private.notification_outbox q SET attempts=q.attempts+1,lease_until=now()+interval '10 minutes'
  FROM next_job j WHERE q.notification_id=j.notification_id
  RETURNING q.notification_id,q.event_type,q.attempts INTO work;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('note_id',work.notification_id,'status',work.event_type,'attempt',work.attempts,
    'app_id',(SELECT target_id FROM public.notifications WHERE id=work.notification_id));
END $$;

CREATE FUNCTION public.pigem_finish_notification_outbox(note_id bigint, attempt integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.notification_outbox q SET lease_until=NULL,
    state=CASE WHEN EXISTS (
      SELECT 1 FROM pigem_private.notification_deliveries d
      WHERE d.notification_id=note_id AND d.state='processing'
    ) THEN 'unknown' ELSE 'finished' END
  WHERE q.notification_id=note_id AND q.attempts=attempt AND q.state='pending' AND q.lease_until>now();
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.pigem_claim_notification_outbox(),public.pigem_finish_notification_outbox(bigint,integer)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_claim_notification_outbox(),public.pigem_finish_notification_outbox(bigint,integer)
TO service_role;

CREATE FUNCTION public.pigem_get_notification_content(note_id bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id', id, 'title', title, 'message', message,
    'event_key', event_key, 'target_tab', target_tab, 'target_id', target_id,
    'created_at', created_at)
  FROM public.notifications WHERE id = note_id
$$;
REVOKE ALL ON FUNCTION public.pigem_get_notification_content(bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_get_notification_content(bigint) TO service_role;

-- Where the worker sends Admin alerts (the SMS-low warning): the Admin account's confirmed email.
CREATE FUNCTION public.pigem_admin_alert_email()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.email FROM public.users u
  JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  JOIN auth.users a ON a.id=b.auth_user_id
  WHERE u.role='admin' AND u.active AND a.email_confirmed_at IS NOT NULL
  ORDER BY u.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.pigem_admin_alert_email() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_admin_alert_email() TO service_role;

CREATE TABLE pigem_private.textbee_monitor_cache (
  device_key text PRIMARY KEY,
  snapshot jsonb NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON pigem_private.textbee_monitor_cache FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_textbee_monitor_cache(cache_key text, sanitized jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF sanitized IS NOT NULL THEN
    INSERT INTO pigem_private.textbee_monitor_cache(device_key,snapshot) VALUES(cache_key,sanitized)
      ON CONFLICT(device_key) DO UPDATE SET snapshot=excluded.snapshot,checked_at=now();
  END IF;
  RETURN (SELECT snapshot || jsonb_build_object('checked_at',extract(epoch FROM checked_at))
          FROM pigem_private.textbee_monitor_cache WHERE device_key=cache_key);
END $$;
REVOKE ALL ON FUNCTION public.pigem_textbee_monitor_cache(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_textbee_monitor_cache(text,jsonb) TO service_role;

CREATE TABLE pigem_private.contact_reminders (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  preference text NOT NULL CHECK (preference IN ('later','dismissed','never')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON pigem_private.contact_reminders FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.pigem_contact_reminder(account_id uuid, choice text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.pigem_actor(account_id)->>'role' IS DISTINCT FROM 'customer' THEN RETURN NULL; END IF;
  IF choice IS NOT NULL THEN
    INSERT INTO pigem_private.contact_reminders(auth_user_id,preference) VALUES(account_id,choice)
    ON CONFLICT(auth_user_id) DO UPDATE SET preference=excluded.preference,updated_at=now();
  END IF;
  RETURN coalesce((SELECT CASE WHEN preference='later' AND updated_at<now()-interval '7 days' THEN 'show'
                              ELSE preference END
                   FROM pigem_private.contact_reminders WHERE auth_user_id=account_id),'show');
END $$;
REVOKE ALL ON FUNCTION public.pigem_contact_reminder(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_contact_reminder(uuid,text) TO service_role;

CREATE TABLE pigem_private.customer_contact_details (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  phone text NOT NULL
);
REVOKE ALL ON pigem_private.customer_contact_details FROM PUBLIC,anon,authenticated;

CREATE FUNCTION pigem_private.protect_guest_login_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.email LIKE '%@customer.pigem.invalid' AND NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Use PIGEM Account Security to manage your contact details.';
  END IF;
  IF NEW.email LIKE '%@customer.pigem.invalid' AND coalesce(to_jsonb(NEW)->'raw_app_meta_data'->>'pigem_guest_identity','') <> 'true'
     AND (TG_OP='INSERT' OR NEW.email IS DISTINCT FROM OLD.email) THEN
    RAISE EXCEPTION 'This login namespace is reserved.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_guest_login_identity BEFORE INSERT OR UPDATE OF email ON auth.users
FOR EACH ROW EXECUTE FUNCTION pigem_private.protect_guest_login_identity();

CREATE FUNCTION public.pigem_customer_registration_contact(account_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM pigem_private.customer_contact_details WHERE auth_user_id=account_id)
$$;
REVOKE ALL ON FUNCTION public.pigem_customer_registration_contact(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_customer_registration_contact(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.pigem_notification_recipient(app_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('auth_user',b.auth_user_id,
    'email',CASE WHEN identity.email_confirmed_at IS NOT NULL AND identity.email NOT LIKE '%@customer.pigem.invalid'
                 THEN identity.email END,
    'activated',u.activated,'reference',a.ref_no)
  FROM public.applications a JOIN public.users u ON u.id=a.customer_id
  JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  JOIN auth.users identity ON identity.id=b.auth_user_id
  WHERE a.id=app_id AND u.role='customer' AND u.active AND identity.is_anonymous IS NOT TRUE
$$;

CREATE OR REPLACE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text;
  profile_activated boolean;
  contact_email text;
  app_key text;
  retry_key uuid := nullif(details->>'submission_key','')::uuid;
  saved jsonb;
  reference text := 'PIGEM-' || upper(replace(gen_random_uuid()::text, '-', ''));
  form public.applications := jsonb_populate_record(NULL::public.applications, details);
  owner_id text;
  owner_username text;
BEGIN
  SELECT lower(email) INTO account_email FROM auth.users
  WHERE id = auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE;
  IF account_email IS NULL THEN RAISE EXCEPTION 'Verified account required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth_user::text, 0));
  IF EXISTS (SELECT 1 FROM pigem_private.account_bindings b JOIN public.users u ON u.id = b.profile_id
             WHERE b.auth_user_id = auth_user AND u.role <> 'customer') THEN
    RAISE EXCEPTION 'Use a Customer account to apply';
  END IF;
  -- Owner = the registered Customer account of this verified Gmail. A public applicant who has
  -- not registered yet gets no account: customer_id stays NULL until pigem_attach_applications.
  SELECT u.id, u.activated INTO profile_key, profile_activated
  FROM pigem_private.account_bindings b JOIN public.users u ON u.id = b.profile_id
  WHERE b.auth_user_id = auth_user AND u.role = 'customer' AND u.active AND u.activated;
  profile_activated := profile_key IS NOT NULL;
  -- A customer who already has an owner agent (and no referral link this time) goes straight to
  -- that agent, as long as the agent account is still active. Otherwise: public queue.
  IF profile_key IS NOT NULL AND coalesce(form.agent_link_code, '') = '' THEN
    SELECT agent.id, agent.username INTO owner_id, owner_username
    FROM public.users customer JOIN public.users agent ON agent.id = customer.owner_agent_id
    WHERE customer.id = profile_key AND agent.role = 'agent' AND agent.active;
  END IF;
  contact_email := CASE WHEN profile_activated AND lower(form.email) ~ '^[a-z0-9.]+@gmail[.]com$'
    THEN lower(form.email) ELSE account_email END;
  IF contact_email LIKE '%@customer.pigem.invalid' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='Enter a valid application Gmail address.';
  END IF;
  IF retry_key IS NOT NULL THEN
    SELECT jsonb_build_object('id', a.id, 'ref_no', a.ref_no, 'activated', profile_activated) INTO saved
    FROM pigem_private.application_receipts r JOIN public.applications a ON a.id=r.application_id
    WHERE r.auth_user_id=auth_user AND r.submission_key=retry_key;
    IF FOUND THEN RETURN saved; END IF;
    details := details - 'submission_key';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = form.plan AND active) THEN
    RAISE EXCEPTION 'Applications for this plan are unavailable';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'documents' AND name = front_key)
     OR (back_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'documents' AND name = back_key)) THEN
    RAISE EXCEPTION 'Application photos are unavailable';
  END IF;
  INSERT INTO public.applications (
    ref_no, reference_no, customer_id, agent_link_code, plan, first_name, middle_name, last_name, full_name,
    birth_date, phone, phone_alt, email, house_no, house_suffix, unit_no, unit_type, floor_no, building_name,
    street, subdivision, barangay, city, province, landmark, address_line, lat, lng, id_type, id_number,
    id_front_path, id_back_path, id_image_url, id_back_image_url, remarks, agree_tu, original_copy, original_submission,
    plan_id, plan_name, customer_name, agent_id, assigned_agent, status
  ) VALUES (
    reference, reference, profile_key, form.agent_link_code, form.plan, form.first_name, form.middle_name, form.last_name,
    concat_ws(' ', form.first_name, nullif(nullif(form.middle_name, 'N/A'), ''), form.last_name),
    form.birth_date, form.phone, form.phone_alt, contact_email, form.house_no, form.house_suffix, form.unit_no, form.unit_type,
    form.floor_no, form.building_name, form.street, form.subdivision, form.barangay, form.city, form.province, form.landmark,
    form.address_line, form.lat, form.lng, form.id_type, form.id_number, front_key, back_key, front_key, back_key, form.remarks,
    coalesce(form.agree_tu, false), details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key),
    details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key,'email',contact_email),
    form.plan, (SELECT name FROM public.plans WHERE id=form.plan),
    concat_ws(' ', form.first_name, nullif(nullif(form.middle_name, 'N/A'), ''), form.last_name),
    owner_id, '@' || owner_username,
    CASE WHEN owner_id IS NOT NULL THEN 'Under Agent Review' ELSE 'Pending Review' END
  ) RETURNING id INTO app_key;
  INSERT INTO pigem_private.document_bindings VALUES (front_key, app_key);
  IF back_key IS NOT NULL THEN INSERT INTO pigem_private.document_bindings VALUES (back_key, app_key); END IF;
  INSERT INTO pigem_private.document_bindings(object_path, application_id)
    SELECT val #>> '{}', app_key FROM jsonb_each(coalesce(details->'additional_documents','{}'::jsonb)) AS extra(k,val);
  INSERT INTO public.documents(application_id, doc_type, file_path, version)
    SELECT app_key, k, val #>> '{}', 'additional'
    FROM jsonb_each(coalesce(details->'additional_documents','{}'::jsonb)) AS extra(k,val);
  INSERT INTO public.documents(application_id, id_type, id_number, front_image_url, back_image_url, file_path, version)
    VALUES (app_key, form.id_type, form.id_number, front_key, back_key, front_key, 'original');
  IF retry_key IS NOT NULL THEN
    INSERT INTO pigem_private.application_receipts(auth_user_id, submission_key, application_id)
    VALUES(auth_user, retry_key, app_key);
  END IF;
  IF profile_key IS NULL THEN
    INSERT INTO pigem_private.ownership_emails(application_id) VALUES (app_key);
  END IF;
  RETURN jsonb_build_object('id', app_key, 'ref_no', reference, 'activated', profile_activated);
END
$$;

CREATE FUNCTION pigem_private.label_new_customer_application() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.event_key LIKE 'application:%:Pending Review:%'
     AND EXISTS (SELECT 1 FROM public.users WHERE id=NEW.user_id AND role='customer' AND activated)
  THEN NEW.title := 'New Application Received';
       NEW.message := 'A new internet service application has been added to your Customer account. Open My Applications to monitor its progress.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER label_new_customer_application BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION pigem_private.label_new_customer_application();

CREATE FUNCTION pigem_private.audit_application_workflow() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
BEGIN
  INSERT INTO public.system_logs(actor_username, action, detail)
  SELECT actor->>'username', event.action,
    jsonb_build_object('actor_id', actor->>'id', 'role', actor->>'role',
                       'application_id', NEW.id, 'outcome', event.outcome)::text
  FROM (VALUES
    ('application_ownership_assigned', NEW.customer_id IS DISTINCT FROM OLD.customer_id
      AND OLD.customer_id IS NULL AND NEW.customer_id IS NOT NULL, 'assigned'),
    ('application_assignment_changed', NEW.assigned_agent IS DISTINCT FROM OLD.assigned_agent,
      CASE WHEN NEW.assigned_agent IS NULL THEN 'released' ELSE 'assigned' END),
    ('application_status_changed', NEW.status IS DISTINCT FROM OLD.status, NEW.status)
  ) AS event(action, changed, outcome)
  WHERE event.changed;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION pigem_private.audit_application_workflow() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_application_workflow
AFTER UPDATE OF customer_id, assigned_agent, status ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.audit_application_workflow();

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
    'activated',u.activated,'reference',a.ref_no,'first_name',a.first_name,
    'rejection_level',a.rejection_level,'rejection_reason',a.rejection_reason)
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



-- ===== Application ownership by verified Gmail =====
-- An application with customer_id IS NULL has no owner yet. It is connected automatically when a
-- Customer account with the same verified Gmail signs in or finishes registering.

-- Connects every unowned application whose Gmail equals this Customer account's verified Gmail.
-- Called by the API right after sign-in (access.sign_in) and after registration (/api/account/activate).
CREATE FUNCTION public.pigem_attach_applications(auth_user uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  profile_key text;
  account_email text;
  attached integer;
BEGIN
  SELECT u.id, lower(a.email) INTO profile_key, account_email
  FROM pigem_private.account_bindings b
  JOIN public.users u ON u.id = b.profile_id
  JOIN auth.users a ON a.id = b.auth_user_id
  WHERE b.auth_user_id = auth_user AND u.role = 'customer' AND u.active AND u.activated
    AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE;
  IF profile_key IS NULL THEN RETURN 0; END IF;
  UPDATE public.applications SET customer_id = profile_key
  WHERE customer_id IS NULL AND lower(email) = account_email;
  GET DIAGNOSTICS attached = ROW_COUNT;
  -- The agent of the customer's oldest referred application becomes the owner (only if none yet).
  UPDATE public.users SET owner_agent_id = (
    SELECT agent_id FROM public.applications
    WHERE customer_id = profile_key AND agent_id IS NOT NULL
    ORDER BY created_at LIMIT 1)
  WHERE id = profile_key AND owner_agent_id IS NULL;
  RETURN attached;
END $$;

-- "Connect your account" emails for unowned applications. Step 1 = confirmation after submitting,
-- step 2 = reminder after 1 day, step 3 = reminder after 3 days. They stop once there is an owner.
CREATE TABLE pigem_private.ownership_emails (
  application_id text PRIMARY KEY REFERENCES public.applications(id) ON DELETE CASCADE,
  steps_sent     integer NOT NULL DEFAULT 0,
  last_try_at    timestamptz,
  correction_sent_for text  -- revision of the application whose screening correction was emailed
);
REVOKE ALL ON pigem_private.ownership_emails FROM PUBLIC, anon, authenticated;

-- The notification worker takes one email that is due. last_try_at keeps two workers from sending
-- the same email at once; a failed send is tried again after 10 minutes.
CREATE FUNCTION public.pigem_claim_ownership_email()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  job record;
BEGIN
  -- First: the screening returned an application that has no owner yet (a photo is not an ID).
  -- The applicant is told by Gmail right away, once per rejection.
  SELECT o.application_id, a.email, a.ref_no, a.rejection_reason, pigem_private.application_revision(a) AS revision
    INTO job
  FROM pigem_private.ownership_emails o JOIN public.applications a ON a.id = o.application_id
  WHERE a.customer_id IS NULL AND a.status = 'Rejected' AND a.rejection_source = 'screening' AND o.steps_sent >= 1
    AND o.correction_sent_for IS DISTINCT FROM pigem_private.application_revision(a)
    AND (o.last_try_at IS NULL OR o.last_try_at < now() - interval '10 minutes')
  ORDER BY a.updated_at LIMIT 1
  FOR UPDATE OF o SKIP LOCKED;
  IF FOUND THEN
    UPDATE pigem_private.ownership_emails SET last_try_at = now() WHERE application_id = job.application_id;
    RETURN jsonb_build_object('kind', 'correction', 'app_id', job.application_id, 'step', 0, 'email', job.email,
                              'reference', job.ref_no, 'reason', job.rejection_reason, 'revision', job.revision);
  END IF;
  SELECT o.application_id, o.steps_sent + 1 AS step, a.email, a.ref_no INTO job
  FROM pigem_private.ownership_emails o JOIN public.applications a ON a.id = o.application_id
  WHERE a.customer_id IS NULL
    AND (o.last_try_at IS NULL OR o.last_try_at < now() - interval '10 minutes')
    AND (o.steps_sent = 0
      OR (o.steps_sent = 1 AND a.created_at < now() - interval '1 day')
      OR (o.steps_sent = 2 AND a.created_at < now() - interval '3 days'))
  ORDER BY a.created_at LIMIT 1
  FOR UPDATE OF o SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE pigem_private.ownership_emails SET last_try_at = now() WHERE application_id = job.application_id;
  RETURN jsonb_build_object('app_id', job.application_id, 'step', job.step,
                            'email', job.email, 'reference', job.ref_no);
END $$;

-- The worker reports a sent screening correction email (once per rejection).
CREATE FUNCTION public.pigem_finish_correction_email(app_id text, revision text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE pigem_private.ownership_emails SET correction_sent_for = revision, last_try_at = NULL
  WHERE application_id = app_id
  RETURNING true
$$;

-- The worker reports a sent email so the next step waits for its time.
CREATE FUNCTION public.pigem_finish_ownership_email(app_id text, step integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE pigem_private.ownership_emails SET steps_sent = step, last_try_at = NULL
  WHERE application_id = app_id AND steps_sent = step - 1
  RETURNING true
$$;

REVOKE ALL ON FUNCTION public.pigem_attach_applications(uuid), public.pigem_claim_ownership_email(),
  public.pigem_finish_ownership_email(text,integer), public.pigem_finish_correction_email(text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_attach_applications(uuid), public.pigem_claim_ownership_email(),
  public.pigem_finish_ownership_email(text,integer), public.pigem_finish_correction_email(text,text) TO service_role;

-- ===== Batch A3a: business rules =====
-- These functions are called by FastAPI with the service role, so auth.uid() is empty there.
-- That is why they take auth_user as a parameter, like pigem_set_control.

-- The assigned agent (or a Manager/Admin) hands an application over to another active agent.
CREATE FUNCTION public.pigem_hand_over_application(auth_user uuid, app_id text, target_username text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  target public.users;
  reference text;
BEGIN
  SELECT * INTO target FROM public.users
  WHERE lower(username) = lower(ltrim(btrim(target_username), '@')) AND role = 'agent' AND active;
  IF NOT FOUND OR actor IS NULL THEN RETURN false; END IF;
  UPDATE public.applications a
  SET agent_id = target.id, assigned_agent = '@' || target.username, updated_at = now()
  WHERE a.id = app_id AND a.status IN ('Pending Review','Under Agent Review')
    AND (actor->>'role' IN ('manager','admin')
      OR (actor->>'role' = 'agent' AND (a.agent_id = actor->>'id'
          OR lower(ltrim(btrim(a.assigned_agent), '@')) = lower(actor->>'username'))))
  RETURNING a.ref_no INTO reference;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
  VALUES (target.id, 'agent', 'Application handed over to you (' || reference || ')',
    'An application was handed over to you. Open your queue to review it.',
    'tab-queue', app_id, concat('handover:', app_id, ':', txid_current()))
  ON CONFLICT(event_key) DO NOTHING;
  RETURN true;
END $$;

-- The invited person declines an agent registration link. Managers get an in-app notice.
CREATE FUNCTION public.pigem_decline_invitation(invitation_code text, reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE invited text;
BEGIN
  UPDATE public.agent_links
  SET invite_status = 'declined', active = false, decline_reason = reason, note = 'Declined'
  WHERE code = invitation_code AND link_type = 'invitation' AND invite_status = 'pending'
  RETURNING invited_email INTO invited;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.notifications(role,title,message,target_tab)
  VALUES ('manager', 'An agent invitation was declined', invited || ' - ' || reason, 'tab-agents');
  RETURN true;
END $$;

-- Website editing is allowed only while an announcement is published or scheduled and not over.
CREATE FUNCTION public.pigem_cms_unlocked() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.site_announcements
                 WHERE state IN ('published','scheduled') AND now() < ends_at)
$$;

-- Title, text and Gmail address for one notice email: announcements (every account) and offers (customers).
-- Staff who sign in with a username use their profile Gmail (from the invitation); placeholder
-- addresses ending in .invalid never receive email. Gmail is always on; offers go only to customers
-- who agreed to receive them (pigem_publish_offers).
CREATE FUNCTION public.pigem_customer_notice_email(note_id bigint) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('title', n.title, 'message', n.message, 'email', address.email)
  FROM public.notifications n
  JOIN public.users u ON u.id = n.user_id
  JOIN pigem_private.account_bindings b ON b.profile_id = u.id
  JOIN auth.users identity ON identity.id = b.auth_user_id
  CROSS JOIN LATERAL (SELECT CASE
      WHEN identity.email_confirmed_at IS NOT NULL AND identity.email NOT LIKE '%.invalid' THEN identity.email
      WHEN u.role <> 'customer' AND u.email LIKE '%_@_%' AND u.email NOT LIKE '%.invalid' THEN u.email
    END AS email) address
  WHERE n.id = note_id AND u.active AND identity.is_anonymous IS NOT TRUE
    AND (u.role = 'customer' OR n.event_key LIKE 'announcement:%')
    AND address.email IS NOT NULL
$$;

-- Offers: written by Managers/Admin, sent to customers who agreed to receive offers.
CREATE TABLE public.offers (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  headline     text NOT NULL,
  body         text NOT NULL,
  state        text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published')),
  created_by   text REFERENCES public.users(id),
  created_at   timestamptz DEFAULT now(),
  published_at timestamptz
);
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offers FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.offers TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.offers_id_seq TO service_role;

-- Publishes draft offers. One in-app notice per offer and customer; the outbox emails it.
-- Returns how many customers receive the offers.
CREATE FUNCTION public.pigem_publish_offers(auth_user uuid, offer_ids bigint[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  IF coalesce(actor->>'role', '') NOT IN ('manager','admin') THEN
    RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501';
  END IF;
  WITH published AS (
    UPDATE public.offers SET state = 'published', published_at = now()
    WHERE id = ANY(offer_ids) AND state = 'draft'
    RETURNING id, headline, body
  )
  INSERT INTO public.notifications(user_id,role,title,message,event_key)
  SELECT u.id, 'customer', o.headline, o.body, concat('offer:', o.id, ':', u.id)
  FROM published o CROSS JOIN public.users u
  WHERE u.role = 'customer' AND u.active AND u.agree_offers
  ON CONFLICT(event_key) DO NOTHING;
  RETURN (SELECT count(*) FROM public.users WHERE role = 'customer' AND active AND agree_offers);
END $$;

REVOKE ALL ON FUNCTION public.pigem_hand_over_application(uuid,text,text),
  public.pigem_decline_invitation(text,text), public.pigem_cms_unlocked(),
  public.pigem_customer_notice_email(bigint), public.pigem_publish_offers(uuid,bigint[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_hand_over_application(uuid,text,text),
  public.pigem_decline_invitation(text,text), public.pigem_cms_unlocked(),
  public.pigem_customer_notice_email(bigint), public.pigem_publish_offers(uuid,bigint[])
  TO service_role;
COMMIT;
