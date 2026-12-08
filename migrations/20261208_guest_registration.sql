BEGIN;
CREATE TABLE pigem_private.guest_intakes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_digest text NOT NULL UNIQUE,
  source_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  app_id text UNIQUE REFERENCES public.applications(id),
  claimed_by uuid REFERENCES auth.users(id),
  registration_username text,
  claim_digest text,
  claim_expires_at timestamptz,
  upload_count integer NOT NULL DEFAULT 0
);
CREATE INDEX guest_intakes_source_created ON pigem_private.guest_intakes(source_digest,created_at);
CREATE TABLE pigem_private.guest_uploads (
  path text PRIMARY KEY,
  intake_id uuid NOT NULL REFERENCES pigem_private.guest_intakes(id),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '2 hours 5 minutes'
);
CREATE INDEX guest_uploads_expiry ON pigem_private.guest_uploads(expires_at);
REVOKE ALL ON pigem_private.guest_intakes,pigem_private.guest_uploads FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_guest_start(digest_key text, source_key text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(source_key,20261208));
  IF (SELECT count(*) FROM pigem_private.guest_intakes WHERE source_digest=source_key
       AND created_at>now()-interval '2 hours')>=5 THEN RETURN NULL; END IF;
  INSERT INTO pigem_private.guest_intakes(secret_digest,source_digest) VALUES(digest_key,source_key)
    RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.pigem_guest_state(digest_key text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('id',g.id,'submitted',g.app_id IS NOT NULL,
           'reference',a.ref_no,'full_name',a.full_name,'email',a.email,'phone',a.phone)
  FROM pigem_private.guest_intakes g LEFT JOIN public.applications a ON a.id=g.app_id
  WHERE g.secret_digest=digest_key AND g.claimed_by IS NULL AND g.created_at>now()-interval '90 minutes'
$$;

CREATE FUNCTION public.pigem_guest_reserve_upload(digest_key text, extension text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE intake uuid; object_path text;
BEGIN
  IF extension NOT IN ('jpg','png','webp') THEN RETURN NULL; END IF;
  UPDATE pigem_private.guest_intakes SET upload_count=upload_count+1
    WHERE secret_digest=digest_key AND created_at>now()-interval '90 minutes'
      AND app_id IS NULL AND upload_count<18 RETURNING id INTO intake;
  IF NOT FOUND THEN RETURN NULL; END IF;
  object_path := 'original/'||intake||'/'||gen_random_uuid()||'.'||extension;
  INSERT INTO pigem_private.guest_uploads(path,intake_id) VALUES(object_path,intake);
  RETURN object_path;
END $$;

CREATE FUNCTION public.pigem_guest_submit(digest_key text, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  intake pigem_private.guest_intakes;
  app_key text;
  profile_key text := NULL;
  reference text := 'PIGEM-' || upper(replace(gen_random_uuid()::text, '-', ''));
  form public.applications := jsonb_populate_record(NULL::public.applications, details);
  contact_email text := lower(form.email);
BEGIN
  SELECT * INTO intake FROM pigem_private.guest_intakes WHERE secret_digest=digest_key
    AND created_at>now()-interval '90 minutes' AND claimed_by IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF intake.app_id IS NOT NULL THEN
    RETURN (SELECT jsonb_build_object('id',id,'ref_no',ref_no) FROM public.applications WHERE id=intake.app_id);
  END IF;
  IF public.pigem_maintenance_active() THEN RAISE SQLSTATE 'PT503' USING MESSAGE='New submissions are paused.'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[front_key,back_key]||ARRAY(
      SELECT value FROM jsonb_each_text(coalesce(details->'additional_documents','{}'::jsonb)))) AS files(path)
    WHERE files.path IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM pigem_private.guest_uploads u WHERE u.path=files.path AND u.intake_id=intake.id)
  ) THEN RAISE SQLSTATE 'PT409' USING MESSAGE='Choose files from the current application session.'; END IF;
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

  UPDATE pigem_private.guest_intakes SET app_id=app_key WHERE id=intake.id;
  RETURN jsonb_build_object('id',app_key,'ref_no',reference);
END $$;

CREATE TABLE pigem_private.customer_contact_details (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  phone text NOT NULL
);
REVOKE ALL ON pigem_private.customer_contact_details FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_guest_reserve_registration(digest_key text, chosen_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE intake uuid;
BEGIN
  IF chosen_name !~ '^[a-z0-9_.-]{3,30}$'
     OR EXISTS (SELECT 1 FROM public.users WHERE lower(username)=chosen_name) THEN RETURN NULL; END IF;
  UPDATE pigem_private.guest_intakes SET registration_username=chosen_name
    WHERE secret_digest=digest_key AND app_id IS NOT NULL AND claimed_by IS NULL
      AND created_at>now()-interval '90 minutes'
      RETURNING id INTO intake;
  RETURN intake;
END $$;

CREATE FUNCTION public.pigem_guest_claim(digest_key text, account_id uuid, registration jsonb DEFAULT NULL, recovery boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE intake pigem_private.guest_intakes; profile text; app_ref text; chosen_name text;
BEGIN
  SELECT * INTO intake FROM pigem_private.guest_intakes WHERE secret_digest=digest_key AND app_id IS NOT NULL
     AND (created_at>now()-interval '90 minutes' OR (recovery AND claim_expires_at>now())) FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF intake.claimed_by IS NOT NULL THEN RETURN intake.claimed_by=account_id; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(account_id::text,0));
  SELECT id INTO profile FROM public.users WHERE id=public.pigem_actor(account_id)->>'id' AND role='customer';
  IF profile IS NULL AND registration IS NOT NULL THEN
    chosen_name := registration->>'username';
    IF chosen_name IS NULL OR chosen_name IS DISTINCT FROM intake.registration_username
       OR NOT EXISTS (SELECT 1 FROM auth.users a WHERE a.id=account_id
            AND a.email=intake.id||'@customer.pigem.invalid' AND a.email_confirmed_at IS NOT NULL
            AND to_jsonb(a)->'raw_app_meta_data'->>'pigem_guest_identity'='true')
       OR EXISTS (SELECT 1 FROM pigem_private.account_bindings b WHERE b.auth_user_id=account_id)
    THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(chosen_name,20261209));
    IF EXISTS (SELECT 1 FROM public.users WHERE lower(username)=chosen_name) THEN RETURN false; END IF;
    profile := gen_random_uuid()::text;
    INSERT INTO public.users(id,username,full_name,role) VALUES(profile,chosen_name,registration->>'full_name','customer');
    INSERT INTO pigem_private.account_bindings VALUES(account_id,profile);
    INSERT INTO pigem_private.customer_contact_details VALUES(account_id,registration->>'email',registration->>'phone');
  END IF;
  IF profile IS NULL THEN RETURN false; END IF;
  UPDATE public.applications SET customer_id=profile WHERE id=intake.app_id AND customer_id IS NULL RETURNING ref_no INTO app_ref;
  IF NOT FOUND THEN RAISE SQLSTATE 'PT409' USING MESSAGE='This application is already associated with an account.'; END IF;
  UPDATE pigem_private.guest_intakes SET claimed_by=account_id,claim_digest=NULL,claim_expires_at=NULL WHERE id=intake.id;
  INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
  VALUES(profile,'customer',CASE WHEN registration IS NULL THEN 'Application Successfully Linked' ELSE 'Customer Account Created' END,
         CASE WHEN registration IS NULL THEN 'Your submitted application is now in My Applications. Your account information remains unchanged.'
              ELSE 'Your PIGEM Customer account is ready. You can manage your applications now. Verify your contacts later to use them for recovery.' END,
         'tab-apps',intake.app_id,'application:'||intake.app_id||':'||
           CASE WHEN registration IS NULL THEN 'Application Linked' ELSE 'Account Created' END||':guest')
  ON CONFLICT DO NOTHING;
  RETURN true;
END $$;

CREATE FUNCTION public.pigem_guest_cleanup() RETURNS SETOF text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT u.path FROM pigem_private.guest_uploads u JOIN pigem_private.guest_intakes g ON g.id=u.intake_id
  WHERE u.expires_at<now() AND g.created_at<now()-interval '90 minutes'
    AND NOT EXISTS(SELECT 1 FROM pigem_private.document_bindings b WHERE b.object_path=u.path)
  ORDER BY u.expires_at LIMIT 25
$$;
CREATE FUNCTION public.pigem_guest_cleanup_done(object_path text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  DELETE FROM pigem_private.guest_uploads u WHERE u.path=object_path AND u.expires_at<now()
    AND NOT EXISTS(SELECT 1 FROM pigem_private.document_bindings b WHERE b.object_path=u.path)
$$;

REVOKE ALL ON FUNCTION public.pigem_guest_start(text,text),public.pigem_guest_state(text),
 public.pigem_guest_reserve_upload(text,text),public.pigem_guest_submit(text,jsonb,text,text),
 public.pigem_guest_reserve_registration(text,text),public.pigem_guest_claim(text,uuid,jsonb,boolean),
 public.pigem_guest_cleanup(),public.pigem_guest_cleanup_done(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_guest_start(text,text),public.pigem_guest_state(text),
 public.pigem_guest_reserve_upload(text,text),public.pigem_guest_submit(text,jsonb,text,text),
 public.pigem_guest_reserve_registration(text,text),public.pigem_guest_claim(text,uuid,jsonb,boolean),
 public.pigem_guest_cleanup(),public.pigem_guest_cleanup_done(text) TO service_role;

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
  IF contact_email LIKE '%@customer.pigem.invalid' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='Enter a valid application Gmail address.';
  END IF;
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

CREATE FUNCTION public.pigem_guest_owns_uploads(digest_key text, object_paths text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM pigem_private.guest_intakes i
    WHERE i.secret_digest=digest_key AND i.app_id IS NULL AND i.created_at>now()-interval '90 minutes'
    AND cardinality(object_paths) BETWEEN 1 AND 18
    AND NOT EXISTS (SELECT 1 FROM unnest(object_paths) f(path) WHERE NOT EXISTS (
      SELECT 1 FROM pigem_private.guest_uploads u WHERE u.intake_id=i.id AND u.path=f.path
    ))
  )
$$;
REVOKE ALL ON FUNCTION public.pigem_guest_owns_uploads(text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_guest_owns_uploads(text,text[]) TO service_role;

CREATE TABLE pigem_private.guest_claim_attempts (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL
);
REVOKE ALL ON pigem_private.guest_claim_attempts FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_guest_issue_claim(digest_key text, claim_key text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.guest_intakes SET claim_digest=claim_key,
    claim_expires_at=now()+interval '7 days'
  WHERE secret_digest=digest_key AND app_id IS NOT NULL AND claimed_by IS NULL
    AND created_at>now()-interval '90 minutes' AND claim_digest IS NULL;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_guest_recover_claim(app_reference text, claim_key text, account_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE attempts_used integer; actor jsonb; app record; intake pigem_private.guest_intakes;
BEGIN
  actor := public.pigem_actor(account_id);
  IF actor->>'role' IS DISTINCT FROM 'customer' THEN RETURN NULL; END IF;
  INSERT INTO pigem_private.guest_claim_attempts AS attempts(account_id,window_start,attempts)
    VALUES(account_id,date_trunc('hour',now()),1)
  ON CONFLICT ON CONSTRAINT guest_claim_attempts_pkey DO UPDATE SET
    attempts=CASE WHEN attempts.window_start=excluded.window_start THEN attempts.attempts+1 ELSE 1 END,
    window_start=excluded.window_start
    WHERE attempts.window_start<>excluded.window_start OR attempts.attempts<10
  RETURNING attempts.attempts INTO attempts_used;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id,customer_id INTO app FROM public.applications WHERE ref_no=app_reference;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF app.customer_id=actor->>'id' THEN RETURN jsonb_build_object('status','already_owned','id',app.id); END IF;
  IF app.customer_id IS NOT NULL THEN RETURN NULL; END IF;
  SELECT * INTO intake FROM pigem_private.guest_intakes WHERE app_id=app.id
    AND claimed_by IS NULL AND claim_digest=claim_key AND claim_expires_at>now() FOR UPDATE;
  IF NOT FOUND OR NOT public.pigem_guest_claim(intake.secret_digest,account_id,NULL,true) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('status','linked','id',app.id);
END $$;
REVOKE ALL ON FUNCTION public.pigem_guest_issue_claim(text,text),public.pigem_guest_recover_claim(text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_guest_issue_claim(text,text),public.pigem_guest_recover_claim(text,text,uuid) TO service_role;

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

COMMIT;
