BEGIN;

DROP POLICY read_personal_notifications ON public.notifications;
CREATE POLICY read_personal_notifications ON public.notifications FOR SELECT TO authenticated
USING (user_id=public.pigem_current_profile_id()
  OR (user_id IS NULL AND email IS NULL AND role=public.pigem_current_role() AND role<>'customer')
  OR (user_id IS NULL AND email IS NOT NULL AND lower(email)=lower(
    (SELECT u.email FROM public.users u WHERE u.id=public.pigem_current_profile_id()))));

CREATE TABLE public.application_form_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','archived')),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object'),
  created_by text REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_published_application_form ON public.application_form_versions (state) WHERE state='published';
CREATE TABLE public.site_announcements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','scheduled','published','ended','archived')),
  content jsonb NOT NULL CHECK (jsonb_typeof(content)='object'),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at>starts_at),
  created_by text REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE TABLE public.site_promotions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','archived')),
  content jsonb NOT NULL CHECK (jsonb_typeof(content)='object'),
  plan_id text REFERENCES public.plans(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at>starts_at),
  display_order integer NOT NULL DEFAULT 0
);
ALTER TABLE public.system_settings ADD COLUMN maintenance_announcement_id bigint REFERENCES public.site_announcements(id);
ALTER TABLE public.applications ADD COLUMN form_version_id bigint REFERENCES public.application_form_versions(id),
  ADD COLUMN form_snapshot jsonb, ADD COLUMN custom_answers jsonb, ADD COLUMN additional_documents jsonb;
ALTER TABLE public.notifications ADD COLUMN event_key text UNIQUE;
CREATE TABLE pigem_private.notification_preferences (
  profile_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  email_updates boolean NOT NULL DEFAULT true,
  sms_updates boolean NOT NULL DEFAULT false
);
CREATE TABLE pigem_private.notification_deliveries (
  notification_id bigint REFERENCES public.notifications(id) ON DELETE CASCADE,
  channel text CHECK (channel IN ('email','sms')),
  state text NOT NULL CHECK (state IN ('processing','accepted','failed','simulated')),
  attempted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(notification_id,channel)
);
CREATE TABLE pigem_private.active_phone_changes (
  phone text PRIMARY KEY,
  auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON pigem_private.notification_preferences, pigem_private.notification_deliveries,
  pigem_private.active_phone_changes FROM PUBLIC, anon, authenticated;
ALTER TABLE public.application_form_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_promotions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.application_form_versions, public.site_announcements, public.site_promotions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.application_form_versions, public.site_announcements, public.site_promotions TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.application_form_versions_id_seq, public.site_announcements_id_seq, public.site_promotions_id_seq TO service_role;
REVOKE INSERT, UPDATE ON public.system_settings FROM authenticated;
GRANT UPDATE (ai_enabled, updated_at, maintenance_message) ON public.system_settings TO authenticated;

CREATE FUNCTION public.pigem_maintenance_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.system_settings s JOIN public.site_announcements a ON a.id=s.maintenance_announcement_id
    WHERE s.id='main' AND s.maintenance_mode AND a.state='published'
      AND a.starts_at<=now() AND now()<a.ends_at
      AND a.content->>'type' IN ('scheduled_maintenance','emergency_maintenance')
  )
$$;
REVOKE ALL ON FUNCTION public.pigem_maintenance_active() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_maintenance_active() TO service_role;

CREATE FUNCTION public.pigem_set_control(auth_user uuid, action text, item bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  PERFORM pg_advisory_xact_lock(71437010);
  IF action='publish_form' AND actor->>'role' IN ('manager','admin') THEN
    IF NOT EXISTS (SELECT 1 FROM public.application_form_versions WHERE id=item AND state='draft') THEN RETURN false; END IF;
    UPDATE public.application_form_versions SET state='archived' WHERE state='published';
    UPDATE public.application_form_versions SET state='published' WHERE id=item;
  ELSIF action='start_maintenance' AND actor->>'role'='admin' THEN
    PERFORM 1 FROM public.site_announcements WHERE id=item AND state='published'
      AND starts_at<=now() AND now()<ends_at
      AND content->>'type' IN ('scheduled_maintenance','emergency_maintenance') FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE public.system_settings SET maintenance_mode=true, maintenance_announcement_id=item WHERE id='main';
  ELSIF action='end_maintenance' AND actor->>'role'='admin' THEN
    UPDATE public.system_settings SET maintenance_mode=false, maintenance_announcement_id=NULL WHERE id='main';
  ELSE RETURN false;
  END IF;
  INSERT INTO public.system_logs(actor_username,actor_email,action,detail)
    VALUES(actor->>'username',actor->>'email',action,item::text);
  RETURN true;
END $$;

CREATE FUNCTION pigem_private.snapshot_application_form() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE current_form public.application_form_versions;
BEGIN
  PERFORM pg_advisory_xact_lock_shared(71437010);
  IF public.pigem_maintenance_active() THEN
    RAISE SQLSTATE 'PT503' USING MESSAGE='New application submissions are temporarily paused. Your existing applications remain available.';
  END IF;
  SELECT * INTO current_form FROM public.application_form_versions WHERE state='published';
  IF (NEW.original_submission->>'form_version_id') IS DISTINCT FROM current_form.id::text THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='The application form changed. Load the latest form and review your details before submitting.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(current_form.definition->'fields','[]'::jsonb)) f
    WHERE f->>'type'='document' AND (f->>'required')::boolean
      AND NOT coalesce(NEW.original_submission->'additional_documents','{}'::jsonb) ? (f->>'key')) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='The application is missing a required additional document.';
  END IF;
  NEW.form_version_id := current_form.id;
  NEW.form_snapshot := current_form.definition;
  NEW.custom_answers := NEW.original_submission->'custom_answers';
  NEW.additional_documents := NEW.original_submission->'additional_documents';
  NEW.original_submission := NEW.original_submission - 'form_version_id' - 'custom_answers' - 'additional_documents';
  NEW.original_copy := NEW.original_copy - 'form_version_id' - 'custom_answers' - 'additional_documents';
  RETURN NEW;
END $$;
CREATE TRIGGER snapshot_application_form BEFORE INSERT ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.snapshot_application_form();

CREATE FUNCTION pigem_private.application_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE title_text text; body_text text;
BEGIN
  IF NEW.customer_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    title_text := 'Application Received';
    body_text := 'Your application was received. Sign in to check its status.';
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
      concat('application:',NEW.id,':',NEW.status,':',txid_current()))
    ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_customer_application AFTER INSERT OR UPDATE OF status ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.application_event();

CREATE FUNCTION public.pigem_customer_channels(auth_user uuid, prefs jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account_id text; verified_phone text; result jsonb;
BEGIN
  SELECT u.id, CASE WHEN a.phone_confirmed_at IS NOT NULL THEN a.phone END INTO account_id,verified_phone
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
  FROM (VALUES (account_id)) AS account(id)
  LEFT JOIN pigem_private.notification_preferences p ON p.profile_id=account.id;
  RETURN result;
END $$;

CREATE FUNCTION public.pigem_notification_recipient(app_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object('auth_user',b.auth_user_id,'email',u.email,'activated',u.activated,'reference',a.ref_no)
  FROM public.applications a JOIN public.users u ON u.id=a.customer_id
  JOIN pigem_private.account_bindings b ON b.profile_id=u.id
  WHERE a.id=app_id AND u.role='customer' AND u.active
$$;

CREATE FUNCTION public.pigem_delivery_record(note_id bigint, medium text, outcome text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF outcome='processing' THEN
    INSERT INTO pigem_private.notification_deliveries(notification_id,channel,state) VALUES(note_id,medium,outcome)
      ON CONFLICT DO NOTHING;
  ELSE
    UPDATE pigem_private.notification_deliveries SET state=outcome
      WHERE notification_id=note_id AND channel=medium AND state='processing';
  END IF;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_phone_account(number text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.id FROM auth.users a JOIN pigem_private.account_bindings b ON b.auth_user_id=a.id
  JOIN public.users u ON u.id=b.profile_id
  WHERE a.phone IN (number,ltrim(number,'+')) AND a.phone_confirmed_at IS NOT NULL AND a.email_confirmed_at IS NOT NULL
    AND a.is_anonymous IS NOT TRUE AND u.role='customer' AND u.active AND u.activated
    AND NOT EXISTS (SELECT 1 FROM auth.users other WHERE other.id<>a.id AND other.phone IN (number,ltrim(number,'+')))
$$;

CREATE FUNCTION public.pigem_reserve_phone(auth_user uuid, number text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.pigem_actor(auth_user)->>'role' IS DISTINCT FROM 'customer' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(71437011);
  UPDATE auth.users SET phone_change='', phone_change_token=''
  WHERE phone_change IN (number,ltrim(number,'+')) AND phone_change_sent_at < now()-interval '10 minutes';
  DELETE FROM pigem_private.active_phone_changes WHERE expires_at<=now() OR auth_user_id=auth_user;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id<>auth_user AND
    (phone IN (number,ltrim(number,'+')) OR phone_change IN (number,ltrim(number,'+')))) THEN RETURN false; END IF;
  INSERT INTO pigem_private.active_phone_changes VALUES(number,auth_user,now()+interval '10 minutes') ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;

CREATE FUNCTION pigem_private.protect_recovery_phone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF nullif(NEW.phone,'') IS NOT NULL THEN
      RAISE EXCEPTION 'Create the account by email before registering a recovery phone' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF nullif(NEW.phone_change,'') IS NOT NULL AND NEW.phone_change IS DISTINCT FROM OLD.phone_change
    AND NOT EXISTS (SELECT 1 FROM pigem_private.active_phone_changes c WHERE c.auth_user_id=NEW.id
      AND c.phone='+' || ltrim(NEW.phone_change,'+') AND c.expires_at>now()) THEN
    RAISE EXCEPTION 'Phone change requires PIGEM verification' USING ERRCODE='42501';
  END IF;
  IF nullif(OLD.phone,'') IS NOT NULL AND nullif(NEW.phone,'') IS NULL THEN
    RAISE EXCEPTION 'Use a new verified recovery number' USING ERRCODE='42501';
  END IF;
  IF nullif(NEW.phone,'') IS NOT NULL AND (NEW.phone IS DISTINCT FROM OLD.phone OR (OLD.phone_confirmed_at IS NULL AND NEW.phone_confirmed_at IS NOT NULL))
    AND NOT EXISTS (SELECT 1 FROM pigem_private.active_phone_changes c WHERE c.auth_user_id=NEW.id
      AND c.phone='+' || ltrim(NEW.phone,'+') AND c.expires_at>now()) THEN
    RAISE EXCEPTION 'Phone change requires PIGEM verification' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_pigem_recovery_phone BEFORE INSERT OR UPDATE OF phone,phone_change,phone_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION pigem_private.protect_recovery_phone();

REVOKE ALL ON FUNCTION public.pigem_set_control(uuid,text,bigint), public.pigem_customer_channels(uuid,jsonb),
  public.pigem_notification_recipient(text), public.pigem_delivery_record(bigint,text,text),
  public.pigem_phone_account(text), public.pigem_reserve_phone(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_set_control(uuid,text,bigint), public.pigem_customer_channels(uuid,jsonb),
  public.pigem_notification_recipient(text), public.pigem_delivery_record(bigint,text,text),
  public.pigem_phone_account(text), public.pigem_reserve_phone(uuid,text) TO service_role;


CREATE FUNCTION public.pigem_edit_draft(collection text, item bigint, patch jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF collection='forms' THEN
    UPDATE public.application_form_versions SET definition=patch->'definition' WHERE id=item AND state='draft';
  ELSIF collection='announcements' THEN
    UPDATE public.site_announcements SET content=patch->'content', starts_at=(patch->>'starts_at')::timestamptz,
      ends_at=(patch->>'ends_at')::timestamptz WHERE id=item AND state IN ('draft','scheduled');
  ELSIF collection='promotions' THEN
    UPDATE public.site_promotions SET content=patch->'content', plan_id=patch->>'plan_id',
      display_order=(patch->>'display_order')::integer, starts_at=(patch->>'starts_at')::timestamptz,
      ends_at=(patch->>'ends_at')::timestamptz WHERE id=item AND state='draft';
  ELSE RETURN false;
  END IF;
  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_promotion_image_exists(asset_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='website-assets' AND name=asset_path)
$$;
REVOKE ALL ON FUNCTION public.pigem_promotion_image_exists(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_promotion_image_exists(text) TO service_role;

CREATE FUNCTION public.pigem_publish_due_announcements() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE changed integer;
BEGIN
  UPDATE public.site_announcements SET state='published'
    WHERE state='scheduled' AND starts_at<=now() AND ends_at>now();
  GET DIAGNOSTICS changed=ROW_COUNT;
  RETURN changed;
END $$;

CREATE FUNCTION pigem_private.notify_announcement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.state='published' AND OLD.state IS DISTINCT FROM NEW.state THEN
    INSERT INTO public.notifications(user_id,role,title,message,event_key)
      SELECT id,role,NEW.content->>'title',NEW.content->>'description',concat('announcement:',NEW.id,':',id)
      FROM public.users WHERE role IN ('customer','agent','manager','admin') AND active AND activated
      ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_site_announcement AFTER UPDATE OF state ON public.site_announcements
FOR EACH ROW EXECUTE FUNCTION pigem_private.notify_announcement();

CREATE FUNCTION public.pigem_site_transition(auth_user uuid, collection text, item bigint, action text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  IF coalesce(actor->>'role','') NOT IN ('manager','admin') THEN RETURN false; END IF;
  IF collection='announcements' THEN
    PERFORM pg_advisory_xact_lock(71437010);
    UPDATE public.site_announcements SET state=CASE action WHEN 'publish' THEN 'published'
      WHEN 'schedule' THEN 'scheduled' WHEN 'end' THEN 'ended' ELSE 'archived' END
    WHERE id=item AND ((action='publish' AND state IN ('draft','scheduled') AND ends_at>now())
      OR (action='schedule' AND state='draft' AND starts_at>now())
      OR (action='end' AND state IN ('published','scheduled'))
      OR (action='archive' AND state IN ('draft','ended')));
    IF FOUND AND action='end' THEN
      UPDATE public.system_settings SET maintenance_mode=false, maintenance_announcement_id=NULL
        WHERE id='main' AND maintenance_announcement_id=item;
      PERFORM 1;
    END IF;
  ELSIF collection='promotions' THEN
    UPDATE public.site_promotions SET state=CASE action WHEN 'publish' THEN 'published' ELSE 'archived' END
      WHERE id=item AND ((action='publish' AND state='draft' AND ends_at>now())
        OR (action='archive' AND state IN ('draft','published')));
  ELSIF collection='forms' AND action='archive' THEN
    UPDATE public.application_form_versions SET state='archived' WHERE id=item AND state='draft';
  ELSE RETURN false;
  END IF;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.system_logs(actor_username,actor_email,action,detail)
    VALUES(actor->>'username',actor->>'email',action || ' ' || collection,item::text);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.pigem_edit_draft(text,bigint,jsonb), public.pigem_site_transition(uuid,text,bigint,text),
  public.pigem_publish_due_announcements() FROM PUBLIC, anon, authenticated;
CREATE TABLE pigem_private.phone_recovery_limits (
  phone text NOT NULL, action text NOT NULL, window_start timestamptz NOT NULL,
  attempts integer NOT NULL, PRIMARY KEY(phone,action)
);
CREATE FUNCTION public.pigem_phone_recovery_attempt(number text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE used integer;
BEGIN
  DELETE FROM pigem_private.phone_recovery_limits WHERE window_start<now()-interval '1 hour';
  INSERT INTO pigem_private.phone_recovery_limits VALUES(number,step,now(),1)
    ON CONFLICT(phone,action) DO UPDATE SET attempts=pigem_private.phone_recovery_limits.attempts+1
    RETURNING attempts INTO used;
  RETURN used <= CASE step WHEN 'send' THEN 3 ELSE 8 END;
END $$;
REVOKE ALL ON FUNCTION public.pigem_phone_recovery_attempt(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_phone_recovery_attempt(text,text) TO service_role;

GRANT EXECUTE ON FUNCTION public.pigem_edit_draft(text,bigint,jsonb), public.pigem_site_transition(uuid,text,bigint,text),
  public.pigem_publish_due_announcements() TO service_role;


CREATE OR REPLACE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text;
  profile_activated boolean;
  app_key text;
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
    true, details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key),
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
  RETURN jsonb_build_object('id', app_key, 'ref_no', reference, 'activated', profile_activated);
END
$$;


CREATE FUNCTION pigem_private.skip_legacy_correction_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.event_key IS NULL AND NEW.target_tab='tab-apps'
      AND NEW.title LIKE 'Update needed for application %'
      AND EXISTS (SELECT 1 FROM public.notifications n WHERE n.target_id=NEW.target_id
        AND n.event_key=concat('application:',NEW.target_id,':Needs Correction:',txid_current())) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER skip_legacy_correction_notice BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION pigem_private.skip_legacy_correction_notice();

CREATE FUNCTION public.pigem_account_security_notice(auth_user uuid, reason text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  INSERT INTO public.notifications(user_id,role,title,message)
    SELECT b.profile_id,'customer',
      CASE reason WHEN 'phone_recovery' THEN 'Password changed by mobile recovery' ELSE 'Recovery mobile changed' END,
      'If you did not make this change, contact PIGEM support.'
    FROM pigem_private.account_bindings b JOIN public.users u ON u.id=b.profile_id
    WHERE b.auth_user_id=auth_user AND u.role='customer' AND u.active
      AND reason IN ('phone_recovery','phone_changed')
$$;
REVOKE ALL ON FUNCTION public.pigem_account_security_notice(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_account_security_notice(uuid,text) TO service_role;

CREATE FUNCTION pigem_private.report_verified_phone_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.phone_confirmed_at IS NOT NULL AND NEW.phone IS DISTINCT FROM OLD.phone AND nullif(NEW.phone,'') IS NOT NULL THEN
    PERFORM public.pigem_account_security_notice(NEW.id,'phone_changed');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_verified_phone_change AFTER UPDATE OF phone,phone_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION pigem_private.report_verified_phone_change();

COMMIT;
