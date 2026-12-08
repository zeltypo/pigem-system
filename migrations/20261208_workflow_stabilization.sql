BEGIN;

CREATE TABLE pigem_private.application_receipts (
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submission_key uuid NOT NULL,
  application_id text NOT NULL UNIQUE REFERENCES public.applications(id) ON DELETE CASCADE,
  PRIMARY KEY (auth_user_id, submission_key)
);
REVOKE ALL ON pigem_private.application_receipts FROM PUBLIC, anon, authenticated;

-- Older applications do not retain an independently verifiable number snapshot after a correction.
UPDATE public.applications SET contact_phone_verified_at=NULL
WHERE contact_phone_verified_at IS NOT NULL AND original_submission->>'phone' IS DISTINCT FROM phone;

CREATE FUNCTION pigem_private.clear_changed_application_phone_verification()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.phone IS DISTINCT FROM OLD.phone THEN
    NEW.contact_phone_verified_at := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER clear_changed_application_phone_verification BEFORE UPDATE OF phone ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.clear_changed_application_phone_verification();

CREATE OR REPLACE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text;
  profile_activated boolean;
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
    form.birth_date, form.phone, form.phone_alt, account_email, form.house_no, form.house_suffix, form.unit_no, form.unit_type,
    form.floor_no, form.building_name, form.street, form.subdivision, form.barangay, form.city, form.province, form.landmark,
    form.address_line, form.lat, form.lng, form.id_type, form.id_number, front_key, back_key, front_key, back_key, form.remarks,
    coalesce(form.agree_tu, false), details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key),
    details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key,'email',account_email),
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

CREATE OR REPLACE FUNCTION pigem_private.queue_application()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  rev text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.corrected_copy IS NOT DISTINCT FROM OLD.corrected_copy THEN RETURN NEW; END IF;
  END IF;
  IF NEW.status NOT IN ('Pending Review','Under Agent Review') THEN RETURN NEW; END IF;
  rev := pigem_private.application_revision(NEW);
  NEW.screening := COALESCE(NEW.screening,'{}'::jsonb) - 'background_findings' - 'browser_check' - 'background_revision' - 'auto_correction_sent' - 'openai_response_id' - 'manual_fallback' - 'correction_photo_sides' - 'started_at' - 'deadline_at' - 'finished_at' - 'triage' - 'summary' - 'final_recommendation' - 'phase' - 'route' - 'queued_at' - 'auto_correction_type' - 'review_recommended' - 'overall_match' - 'Suggested_remark';
  NEW.ai_result := NULL;
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE id='main' AND ai_enabled) THEN
    NEW.screening := NEW.screening || '{"state":"manual_fallback","background_state":"failed","manual_fallback":true,"summary":"Review documents manually.","eta_seconds":0}'::jsonb;
    RETURN NEW;
  END IF;
  NEW.screening := NEW.screening || jsonb_build_object('state','queued','background_state','queued','queued_at',now(),'phase','Waiting for document check','revision',rev,'eta_seconds',0);
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.pigem_resubmit(application_key text, changes jsonb, expected_update timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  old_row public.applications;
  form public.applications := jsonb_populate_record(NULL::public.applications, changes);
  result public.applications;
  front_key text;
  back_key text;
  requested jsonb;
  photo_sides jsonb;
  prior_email text;
  next_email text;
BEGIN
  SELECT * INTO old_row FROM public.applications WHERE id = application_key
    AND customer_id = actor->>'id' AND actor->>'role' = 'customer'
    AND status = 'Needs Correction' AND updated_at = expected_update FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This application cannot be resubmitted'; END IF;
  front_key := coalesce(form.id_front_path, old_row.id_front_path);
  back_key := CASE WHEN changes ? 'id_back_path' THEN form.id_back_path ELSE old_row.id_back_path END;
  requested := coalesce(old_row.correction_fields,'[]'::jsonb);
  photo_sides := coalesce(old_row.screening->'correction_photo_sides','[]'::jsonb);
  prior_email := coalesce(old_row.corrected_copy->>'contact_email',old_row.email);
  next_email := coalesce(nullif(lower(changes#>>'{corrected_copy,contact_email}'),''),prior_email);
  IF next_email IS DISTINCT FROM prior_email AND next_email !~ '^[a-z0-9.]+@gmail[.]com$' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='Enter a valid Gmail address.';
  END IF;
  IF form.phone IS DISTINCT FROM old_row.phone AND form.phone IS NOT NULL AND form.phone !~ '^09[0-9]{9}$' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='Enter an 11-digit mobile number starting with 09.';
  END IF;
  IF jsonb_array_length(requested)>0 AND (
      (NOT (requested ? 'name') AND (
        coalesce(form.first_name,old_row.first_name) IS DISTINCT FROM old_row.first_name OR
        coalesce(nullif(upper(form.middle_name),'N/A'),'') IS DISTINCT FROM
          coalesce(nullif(upper(old_row.middle_name),'N/A'),'') AND form.middle_name IS NOT NULL OR
        coalesce(form.last_name,old_row.last_name) IS DISTINCT FROM old_row.last_name OR
        coalesce(form.full_name,old_row.full_name) IS DISTINCT FROM old_row.full_name))
      OR (NOT (requested ? 'birth_date') AND coalesce(form.birth_date,old_row.birth_date) IS DISTINCT FROM old_row.birth_date)
      OR (NOT (requested ?| ARRAY['id_number','id_photo']) AND
        (coalesce(form.id_number,old_row.id_number) IS DISTINCT FROM old_row.id_number OR
         coalesce(form.id_type,old_row.id_type) IS DISTINCT FROM old_row.id_type))
      OR (NOT (requested ?| ARRAY['email','email_or_phone']) AND next_email IS DISTINCT FROM prior_email)
      OR (NOT (requested ?| ARRAY['phone','email_or_phone']) AND coalesce(form.phone,old_row.phone) IS DISTINCT FROM old_row.phone)
      OR (NOT (requested ? 'address') AND coalesce(form.street,old_row.street) IS DISTINCT FROM old_row.street)
      OR (NOT (requested ?| ARRAY['id_photo','name','birth_date','id_number']) AND
         (front_key IS DISTINCT FROM old_row.id_front_path OR back_key IS DISTINCT FROM old_row.id_back_path))
    ) THEN RAISE SQLSTATE 'PT409' USING MESSAGE='Update only the requested details or photos.'; END IF;
  IF requested ? 'id_photo' AND (
     (front_key IS NOT DISTINCT FROM old_row.id_front_path AND back_key IS NOT DISTINCT FROM old_row.id_back_path)
     OR (photo_sides ? 'front' AND front_key IS NOT DISTINCT FROM old_row.id_front_path)
     OR (photo_sides ? 'back' AND back_key IS NOT DISTINCT FROM old_row.id_back_path
         AND coalesce(form.id_type,old_row.id_type) IS NOT DISTINCT FROM old_row.id_type)
  ) THEN RAISE SQLSTATE 'PT409' USING MESSAGE='Upload a replacement for the requested ID photo.'; END IF;
  IF front_key IS NULL OR EXISTS (
    SELECT 1 FROM unnest(ARRAY[front_key, back_key]) AS photo(key)
    WHERE photo.key IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pigem_private.document_bindings b
      WHERE b.object_path = photo.key AND b.application_id = old_row.id
        AND b.object_path LIKE ANY(ARRAY['original/%','correction/%'])
    )
  ) THEN RAISE EXCEPTION 'Application photos are unavailable'; END IF;
  UPDATE public.applications SET
    first_name = coalesce(form.first_name, old_row.first_name),
    middle_name = coalesce(form.middle_name, old_row.middle_name),
    last_name = coalesce(form.last_name, old_row.last_name),
    full_name = coalesce(form.full_name, old_row.full_name),
    customer_name = coalesce(form.full_name, old_row.full_name),
    birth_date = coalesce(form.birth_date, old_row.birth_date),
    phone = coalesce(form.phone, old_row.phone),
    id_type = coalesce(form.id_type, old_row.id_type),
    id_number = coalesce(form.id_number, old_row.id_number),
    street = coalesce(form.street, old_row.street),
    id_front_path = front_key, id_image_url = front_key,
    id_back_path = back_key, id_back_image_url = back_key,
    id_cropped_url = CASE WHEN front_key IS DISTINCT FROM old_row.id_front_path THEN '' ELSE old_row.id_cropped_url END,
    cropped_id_url = CASE WHEN front_key IS DISTINCT FROM old_row.id_front_path THEN NULL ELSE old_row.cropped_id_url END,
    cropped_id_path = CASE WHEN front_key IS DISTINCT FROM old_row.id_front_path THEN NULL ELSE old_row.cropped_id_path END,
    id_back_cropped_url = CASE WHEN back_key IS DISTINCT FROM old_row.id_back_path THEN '' ELSE old_row.id_back_cropped_url END,
    cropped_back_url = CASE WHEN back_key IS DISTINCT FROM old_row.id_back_path THEN NULL ELSE old_row.cropped_back_url END,
    corrected_copy = (to_jsonb(old_row) || jsonb_build_object(
      'first_name', coalesce(form.first_name, old_row.first_name),
      'middle_name', coalesce(form.middle_name, old_row.middle_name),
      'last_name', coalesce(form.last_name, old_row.last_name),
      'full_name', coalesce(form.full_name, old_row.full_name),
      'birth_date', coalesce(form.birth_date, old_row.birth_date),
      'id_type', coalesce(form.id_type, old_row.id_type),
      'id_number', coalesce(form.id_number, old_row.id_number),
      'phone', coalesce(form.phone, old_row.phone), 'street', coalesce(form.street, old_row.street),
      'contact_email', CASE WHEN lower(changes#>>'{corrected_copy,contact_email}') ~ '^[a-z0-9.]+@gmail[.]com$'
        THEN lower(changes#>>'{corrected_copy,contact_email}')
        ELSE coalesce(old_row.corrected_copy->>'contact_email',old_row.email) END,
      'id_front_path',front_key,'id_image_url',front_key,'id_back_path',back_key,'id_back_image_url',back_key,
      'submitted_at', now(), 'previous_submissions',
      coalesce(old_row.corrected_copy->'previous_submissions','[]'::jsonb) ||
        CASE WHEN old_row.corrected_copy IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(old_row.corrected_copy - 'previous_submissions') END
    )) - 'corrected_copy' - 'original_copy' - 'original_submission',
    status = CASE WHEN nullif(btrim(old_row.assigned_agent),'') IS NULL THEN 'Pending Review' ELSE 'Under Agent Review' END,
    has_correction = true, updated_at = now()
  WHERE id = old_row.id RETURNING * INTO result;
  IF front_key IS DISTINCT FROM old_row.id_front_path OR back_key IS DISTINCT FROM old_row.id_back_path THEN
    INSERT INTO public.documents(application_id, id_type, id_number, front_image_url, back_image_url, file_path, version)
    VALUES (result.id, result.id_type, result.id_number, front_key, back_key, front_key, 'corrected');
  END IF;
  RETURN to_jsonb(result);
END
$$;

CREATE FUNCTION public.pigem_decline_correction(application_key text, explanation text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  reason_text text := coalesce(nullif(btrim(explanation),''),'Customer chose not to submit the requested correction.');
BEGIN
  IF actor->>'role' IS DISTINCT FROM 'customer' OR length(reason_text)>1000 THEN RETURN false; END IF;
  UPDATE public.applications SET correction_declined=true, correction_declined_reason=reason_text,
    correction_declined_at=now(), status='Rejected', updated_at=now(),
    customer_instruction='Application closed because you declined the requested correction.',
    ai_log=coalesce(ai_log,'[]'::jsonb)||jsonb_build_array(
      jsonb_build_object('at',now(),'who','Customer','text','Customer closed the application.'))
  WHERE id=application_key AND customer_id=actor->>'id' AND status='Needs Correction';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.pigem_decline_correction(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_decline_correction(text,text) TO authenticated;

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
  ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.correction_declined THEN
    event_type := 'Customer Closed';
    title_text := 'Application Closed';
    body_text := 'Your application was closed because you declined the requested correction.';
  ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.correction_declined THEN
    event_type := 'Customer Closed';
    title_text := 'Application Closed';
    body_text := 'Your application was closed because you declined the requested correction.';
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
