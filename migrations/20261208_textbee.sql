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
  THEN RETURN false; END IF;
  INSERT INTO pigem_private.textbee_attempts(send_key,kind,masked_recipient)
    VALUES(attempt_key,purpose,masked) ON CONFLICT DO NOTHING;
  RETURN FOUND;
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

COMMIT;
