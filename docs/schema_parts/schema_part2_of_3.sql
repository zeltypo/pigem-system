-- PIGEM schema part 2 of 3. Run parts in order on an EMPTY project.
BEGIN;
CREATE FUNCTION public.pigem_change_profile(profile_key text, changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  target public.users;
  desired_role text := changes->>'role';
BEGIN
  SELECT * INTO target FROM public.users WHERE id=profile_key FOR UPDATE;
  IF NOT FOUND OR actor IS NULL THEN RAISE EXCEPTION 'Profile unavailable'; END IF;
  IF changes ?| ARRAY['role','active'] THEN
    IF target.role NOT IN ('agent','manager')
      OR NOT (actor->>'role'='admin' OR (actor->>'role'='manager' AND target.role='agent' AND NOT changes ? 'role'))
      OR (changes ? 'role' AND (desired_role IS NULL OR desired_role NOT IN ('agent','manager')))
    THEN RAISE EXCEPTION 'Staff change unavailable'; END IF;
    UPDATE public.users SET role=coalesce(desired_role,role),
      active=coalesce((changes->>'active')::boolean,active) WHERE id=profile_key RETURNING * INTO target;
  ELSE
    IF actor->>'id' IS DISTINCT FROM profile_key THEN RAISE EXCEPTION 'Profile unavailable'; END IF;
    IF changes ? 'username' AND (changes->>'username' IS NULL OR changes->>'username' !~ '^[A-Za-z0-9_.]{3,30}$')
    THEN RAISE EXCEPTION 'Invalid username'; END IF;
    UPDATE public.users SET username=coalesce(changes->>'username',username),
      full_name=coalesce(nullif(left(btrim(changes->>'full_name'),200),''),full_name),
      phone=coalesce(left(changes->>'phone',30),phone),
      agree_offers=coalesce((changes->>'agree_offers')::boolean,agree_offers),
      avatar_url=coalesce(changes->>'avatar_url',avatar_url), intro=coalesce(left(changes->>'intro',500),intro)
    WHERE id=profile_key RETURNING * INTO target;
  END IF;
  RETURN to_jsonb(target);
END
$$;
REVOKE ALL ON FUNCTION public.pigem_change_profile(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_change_profile(text,jsonb) TO authenticated;

CREATE POLICY admin_read_login_history ON public.login_history FOR SELECT TO authenticated
USING (public.pigem_current_role()='admin');
CREATE POLICY admin_read_system_logs ON public.system_logs FOR SELECT TO authenticated
USING (public.pigem_current_role()='admin');
GRANT SELECT ON public.login_history, public.system_logs TO authenticated;

CREATE FUNCTION public.pigem_staff_auth_id(profile_key text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT b.auth_user_id FROM pigem_private.account_bindings b JOIN public.users u ON u.id=b.profile_id
  WHERE b.profile_id=profile_key AND u.role IN ('agent','manager')
$$;
REVOKE ALL ON FUNCTION public.pigem_staff_auth_id(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_staff_auth_id(text) TO service_role;

CREATE POLICY read_personal_notifications ON public.notifications FOR SELECT TO authenticated
USING (user_id=public.pigem_current_profile_id()
  OR (user_id IS NULL AND role=public.pigem_current_role())
  OR (email IS NOT NULL AND lower(email)=lower((SELECT u.email FROM public.users u WHERE u.id=public.pigem_current_profile_id()))));
CREATE POLICY mark_personal_notification ON public.notifications FOR UPDATE TO authenticated
USING (user_id=public.pigem_current_profile_id())
WITH CHECK (user_id=public.pigem_current_profile_id());
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;

CREATE FUNCTION public.pigem_record_login(auth_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  IF actor IS NULL THEN RETURN false; END IF;
  INSERT INTO public.login_history(user_id,username,email,role)
  VALUES(actor->>'id',actor->>'username',actor->>'email',actor->>'role');
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_record_login(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_record_login(uuid) TO service_role;
CREATE FUNCTION public.pigem_record_activity(activity text, description text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth.uid());
BEGIN
  IF actor IS NULL THEN RETURN false; END IF;
  INSERT INTO public.system_logs(actor_username,actor_email,action,detail)
  VALUES(actor->>'username',actor->>'email',left(activity,180),left(description,500));
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_record_activity(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_record_activity(text,text) TO authenticated;

CREATE FUNCTION public.pigem_can_upload_original()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM auth.users a
    WHERE a.id=auth.uid() AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE
      AND lower(a.email) LIKE '%@gmail.com'
      AND (NOT EXISTS (SELECT 1 FROM pigem_private.account_bindings b WHERE b.auth_user_id=a.id)
        OR public.pigem_current_role()='customer'
        OR EXISTS (SELECT 1 FROM pigem_private.account_bindings b JOIN public.users u ON u.id=b.profile_id
                   WHERE b.auth_user_id=a.id AND u.role='customer' AND u.active AND NOT u.activated)))
$$;
REVOKE ALL ON FUNCTION public.pigem_can_upload_original() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_can_upload_original() TO authenticated;

CREATE POLICY upload_own_private_photo ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='documents' AND split_part(name,'/',2)=auth.uid()::text
 AND name ~ '^(original|correction|provider-evidence)/[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'
 AND CASE split_part(name,'/',1)
 WHEN 'original' THEN public.pigem_can_upload_original()
 WHEN 'correction' THEN public.pigem_current_role()='customer'
 WHEN 'provider-evidence' THEN public.pigem_current_role()='agent'
 ELSE false END);

CREATE FUNCTION public.pigem_remove_staff_access(profile_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.pigem_current_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin sign-in required' USING ERRCODE='42501';
  END IF;
  UPDATE public.users SET active=false WHERE id=profile_key AND role IN ('agent','manager');
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.agent_links SET active=false WHERE agent_id=profile_key;
  PERFORM public.pigem_record_activity('staff_access_removed',profile_key);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_remove_staff_access(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_remove_staff_access(text) TO authenticated;

CREATE FUNCTION public.pigem_staff_recovery_request(identifier text, note text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE staff public.users;
BEGIN
  SELECT u.* INTO staff FROM public.users u WHERE u.active AND u.role IN ('agent','manager')
    AND (lower(u.username)=lower(identifier) OR lower(u.full_name)=lower(identifier))
  ORDER BY (lower(u.username)=lower(identifier)) DESC, u.id LIMIT 1;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(staff.id, 3));
    IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE role='admin' AND target_id=staff.id
      AND title='Staff recovery request' AND created_at > now()-interval '15 minutes') THEN
      INSERT INTO public.notifications(role,title,message,target_tab,target_id)
      VALUES ('admin','Staff recovery request','Verify the identity of @' || staff.username ||
        ' before helping with access. ' || left(note,300), 'tab-accounts',staff.id);
    END IF;
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_staff_recovery_request(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_staff_recovery_request(text,text) TO service_role;

DROP POLICY IF EXISTS read_personal_notifications ON public.notifications;
CREATE POLICY read_personal_notifications ON public.notifications FOR SELECT TO authenticated
USING (user_id=public.pigem_current_profile_id()
  OR (user_id IS NULL AND email IS NULL AND role=public.pigem_current_role() AND role<>'customer')
  OR (user_id IS NULL AND email IS NOT NULL AND lower(email)=lower(
    (SELECT u.email FROM public.users u WHERE u.id=public.pigem_current_profile_id()))));

CREATE TABLE public.application_form_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','archived')),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object'),
  isp_id text NOT NULL DEFAULT 'redfiber' REFERENCES public.isps(id),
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
    -- Tell the other staff (not the person who turned it on) that maintenance started.
    INSERT INTO public.notifications(user_id,role,title,message,event_key)
      SELECT id, role, 'Maintenance mode is on',
        'New applications are paused while PIGEM is under maintenance.',
        concat('maintenance:',item,':',id)
      FROM public.users
      WHERE role IN ('agent','manager','admin') AND active AND id IS DISTINCT FROM actor->>'id'
      ON CONFLICT(event_key) DO NOTHING;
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

-- Customer notifications. Unowned applications (customer_id IS NULL) get none here;
-- they get the "connect your account" emails from pigem_claim_ownership_email instead.
CREATE FUNCTION pigem_private.application_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE title_text text; body_text text; event_type text := NEW.status;
BEGIN
  IF NEW.customer_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    -- "Received" notice even when the application went straight to the customer's owner agent.
    event_type := 'Pending Review';
    title_text := 'Application Received';
    body_text := 'Your application was received. Sign in to check its status.';
  ELSIF OLD.status='Rejected' AND OLD.corrected_copy IS DISTINCT FROM NEW.corrected_copy THEN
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
  ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.status='Approved' THEN
    title_text := 'Application Approved';
    body_text := 'The provider approved your application. Sign in for the next instructions.';
  ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.status='Rejected' THEN
    -- The notice names the reason, so the customer knows exactly what to do.
    title_text := CASE WHEN NEW.rejection_level='minor' THEN 'Correction Needed' ELSE 'Application Not Approved' END;
    body_text := CASE WHEN NEW.rejection_level='minor'
      THEN 'Correction needed: ' || coalesce(nullif(rtrim(left(btrim(NEW.rejection_reason),300),'. '),''),'see the reason in your account')
           || '. Open the application and choose Correct and resubmit.'
      ELSE 'Not approved: ' || coalesce(nullif(rtrim(left(btrim(NEW.rejection_reason),300),'. '),''),'see the reason in your account')
           || '. This application cannot be corrected. You may send a new application or contact PIGEM.' END;
  END IF;
  IF title_text IS NOT NULL THEN
    INSERT INTO public.notifications(user_id,role,title,message,target_tab,target_id,event_key)
    VALUES (NEW.customer_id,'customer',title_text || ' (' || NEW.ref_no || ')',body_text,'tab-apps',NEW.id,
      concat('application:',NEW.id,':',event_type,':',txid_current()))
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

CREATE FUNCTION public.pigem_edit_website_draft(auth_user uuid, patch jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  content_row public.website_content%ROWTYPE;
  merged_draft jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO content_row FROM public.website_content WHERE id='main' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Website content not found' USING ERRCODE = 'P0001'; END IF;

  IF content_row.locked AND content_row.locked_by IS DISTINCT FROM actor->>'id' THEN
    RAISE EXCEPTION 'Content is locked by another user' USING ERRCODE = '55P03';
  END IF;

  merged_draft := COALESCE(content_row.draft_data, '{}'::jsonb);
  IF merged_draft = '{}'::jsonb THEN
    merged_draft := content_row.data;
  END IF;

  merged_draft := public.jsonb_deep_merge(merged_draft, patch->'draft_data');

  UPDATE public.website_content
  SET draft_data = merged_draft,
      updated_at = now()
  WHERE id='main';

  RETURN true;
END $$;

CREATE FUNCTION public.pigem_lock_website(auth_user uuid, lock boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501'; END IF;

  IF lock THEN
    UPDATE public.website_content SET
      locked = true,
      locked_by = actor->>'id',
      locked_at = now()
    WHERE id='main' AND locked IS DISTINCT FROM true;
  ELSE
    UPDATE public.website_content SET
      locked = false,
      locked_by = NULL,
      locked_at = NULL
    WHERE id='main' AND locked_by = actor->>'id';
  END IF;

  RETURN FOUND;
END $$;

CREATE FUNCTION public.pigem_publish_website(auth_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  content_row public.website_content%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO content_row FROM public.website_content WHERE id='main' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Website content not found' USING ERRCODE = 'P0001'; END IF;

  IF content_row.draft_data IS NULL OR content_row.draft_data = '{}'::jsonb THEN
    RETURN false;
  END IF;

  IF content_row.locked AND content_row.locked_by IS DISTINCT FROM actor->>'id' THEN
    RAISE EXCEPTION 'Content is locked by another user' USING ERRCODE = '55P03';
  END IF;

  UPDATE public.website_content SET
    data = content_row.draft_data,
    draft_data = '{}'::jsonb,
    locked = false,
    locked_by = NULL,
    locked_at = NULL,
    updated_at = now()
  WHERE id='main';

  INSERT INTO public.system_logs(actor_username,actor_email,action,detail)
    VALUES(actor->>'username',actor->>'email','publish website_content','main');

  RETURN true;
END $$;


CREATE FUNCTION public.pigem_discard_website_draft(auth_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  content_row public.website_content%ROWTYPE;
BEGIN
  -- Null-safe authentication
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Null-safe role authorization
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN
    RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501';
  END IF;

  -- Acquire row lock for concurrency safety
  SELECT * INTO content_row
  FROM public.website_content
  WHERE id = 'main'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Website content not found' USING ERRCODE = 'P0001';
  END IF;

  -- Lock ownership enforcement: if locked by another user, reject
  IF content_row.locked
     AND content_row.locked_by IS DISTINCT FROM actor->>'id' THEN
    RAISE EXCEPTION 'Content is locked by another user'
      USING ERRCODE = '55P03';
  END IF;

  -- Case 1: No draft to discard (empty or NULL draft_data)
  IF content_row.draft_data IS NULL
     OR content_row.draft_data = '{}'::jsonb THEN

    -- If locked by current user, release the lock
    IF content_row.locked
       AND content_row.locked_by = actor->>'id' THEN

      UPDATE public.website_content
      SET locked = false,
          locked_by = NULL,
          locked_at = NULL
      WHERE id = 'main';

      INSERT INTO public.system_logs(
        actor_username,
        actor_email,
        action,
        detail
      )
      VALUES(
        actor->>'username',
        actor->>'email',
        'discard website_content draft (lock release)',
        'main'
      );

      RETURN true;
    END IF;

    -- No draft, no lock owned by caller -- nothing to do
    RETURN false;
  END IF;

  -- Case 2: Draft exists -- discard it and release lock
  UPDATE public.website_content
  SET draft_data = '{}'::jsonb,
      locked = false,
      locked_by = NULL,
      locked_at = NULL
  WHERE id = 'main';

  INSERT INTO public.system_logs(
    actor_username,
    actor_email,
    action,
    detail
  )
  VALUES(
    actor->>'username',
    actor->>'email',
    'discard website_content draft',
    'main'
  );

  RETURN true;
END $$;

CREATE FUNCTION public.pigem_promotion_image_exists(asset_path text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='website-assets' AND name=asset_path)
$$;
REVOKE ALL ON FUNCTION public.pigem_promotion_image_exists(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_promotion_image_exists(text) TO service_role;

REVOKE ALL ON FUNCTION public.pigem_edit_website_draft(uuid,jsonb),
  public.pigem_lock_website(uuid,boolean),
  public.pigem_publish_website(uuid),
  public.pigem_discard_website_draft(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_edit_website_draft(uuid,jsonb),
  public.pigem_lock_website(uuid,boolean),
  public.pigem_publish_website(uuid),
  public.pigem_discard_website_draft(uuid)
  TO service_role;

CREATE FUNCTION public.pigem_publish_due_announcements() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE changed integer;
BEGIN
  -- Scheduled announcements go live at their start time.
  UPDATE public.site_announcements SET state='published'
    WHERE state='scheduled' AND starts_at<=now() AND ends_at>now();
  GET DIAGNOSTICS changed=ROW_COUNT;
  -- Announcements past their end time become "ended" (this also locks website editing again).
  UPDATE public.system_settings SET maintenance_mode=false, maintenance_announcement_id=NULL
    WHERE id='main' AND maintenance_announcement_id IN
      (SELECT id FROM public.site_announcements WHERE state IN ('published','scheduled') AND ends_at<=now());
  UPDATE public.site_announcements SET state='ended'
    WHERE state IN ('published','scheduled') AND ends_at<=now();
  RETURN changed;
END $$;

-- Notice text for an announcement: type and Philippine time first, then the details.
-- Each line becomes one paragraph in the email.
CREATE FUNCTION pigem_private.announcement_message(item public.site_announcements) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
  SELECT concat_ws(E'\n',
    CASE item.content->>'type' WHEN 'scheduled_maintenance' THEN 'Scheduled maintenance'
      WHEN 'emergency_maintenance' THEN 'Emergency maintenance' WHEN 'service_advisory' THEN 'Service advisory'
      ELSE 'Announcement' END
      || ' from ' || to_char(item.starts_at AT TIME ZONE 'Asia/Manila', 'Mon FMDD, YYYY, FMHH12:MI AM')
      || ' to ' || to_char(item.ends_at AT TIME ZONE 'Asia/Manila', 'Mon FMDD, YYYY, FMHH12:MI AM')
      || ' (Philippine time).',
    nullif(btrim(item.content->>'description'), ''),
    'Affected services: ' || nullif(btrim(item.content->>'services'), ''),
    nullif(btrim(item.content->>'instructions'), ''))
$$;
REVOKE ALL ON FUNCTION pigem_private.announcement_message(public.site_announcements) FROM PUBLIC, anon, authenticated;

-- Everyone is told once, as soon as the announcement is scheduled (advance notice) or goes live.
-- The event key stops a second notice when a scheduled announcement goes live.
CREATE FUNCTION pigem_private.notify_announcement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.state IN ('scheduled','published') AND OLD.state IS DISTINCT FROM NEW.state THEN
    INSERT INTO public.notifications(user_id,role,title,message,event_key)
      SELECT id,role,NEW.content->>'title',pigem_private.announcement_message(NEW),concat('announcement:',NEW.id,':',id)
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
    -- "publish" goes live now, or waits as "scheduled" when the start time is still ahead.
    UPDATE public.site_announcements SET state=CASE
      WHEN action='publish' AND starts_at>now() THEN 'scheduled'
      WHEN action='publish' THEN 'published'
      WHEN action='schedule' THEN 'scheduled' WHEN action='end' THEN 'ended' ELSE 'archived' END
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
  RETURN jsonb_build_object('id', app_key, 'ref_no', reference, 'activated', profile_activated);
END
$$;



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


CREATE TABLE pigem_private.application_phone_checks (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  phone text NOT NULL UNIQUE,
  challenge uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  provider_sid text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  confirmed boolean NOT NULL DEFAULT false
);
REVOKE ALL ON pigem_private.application_phone_checks FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.pigem_begin_application_phone(account_id uuid, session_key uuid, number text) RETURNS uuid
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
    VALUES(account_id,session_key,number,now()+interval '10 minutes') RETURNING challenge INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.pigem_set_application_phone_provider(check_id uuid, provider_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.application_phone_checks SET provider_sid=provider_key
    WHERE challenge=check_id AND expires_at>now()
$$;

CREATE FUNCTION public.pigem_check_application_phone(account_id uuid, session_key uuid, check_id uuid, number text) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  UPDATE pigem_private.application_phone_checks SET attempts=attempts+1
    WHERE auth_user_id=account_id AND session_id=session_key AND challenge=check_id AND phone=number
      AND expires_at>now() AND provider_sid IS NOT NULL AND NOT confirmed AND attempts<5
    RETURNING provider_sid
$$;

CREATE FUNCTION public.pigem_confirm_application_phone(account_id uuid, session_key uuid, check_id uuid, number text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE pigem_private.application_phone_checks SET confirmed=true, expires_at=now()+interval '1 hour'
    WHERE auth_user_id=account_id AND session_id=session_key AND challenge=check_id AND phone=number
      AND NOT confirmed AND expires_at>now();
  RETURN FOUND;
END $$;

ALTER TABLE public.applications ADD COLUMN contact_phone_verified_at timestamptz;
CREATE FUNCTION pigem_private.consume_application_phone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.original_submission ? 'phone_auth_user' THEN
    DELETE FROM pigem_private.application_phone_checks c
      WHERE c.auth_user_id=(NEW.original_submission->>'phone_auth_user')::uuid
        AND c.session_id=(NEW.original_submission->>'phone_session_id')::uuid
        AND c.challenge=(NEW.original_submission->>'phone_challenge')::uuid
        AND c.phone=NEW.original_submission->>'phone_e164' AND c.confirmed AND c.expires_at>now()
        AND c.phone=CASE
          WHEN NEW.phone ~ '^09[0-9]{9}$' THEN '+63' || substr(NEW.phone,2)
          ELSE NEW.phone END;
    IF NOT FOUND THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE='Verify your mobile number again before submitting.';
    END IF;
    NEW.contact_phone_verified_at := now();
    NEW.original_submission := NEW.original_submission - ARRAY['phone_auth_user','phone_session_id','phone_challenge','phone_e164'];
    NEW.original_copy := NEW.original_copy - ARRAY['phone_auth_user','phone_session_id','phone_challenge','phone_e164'];
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consume_application_phone BEFORE INSERT ON public.applications
FOR EACH ROW EXECUTE FUNCTION pigem_private.consume_application_phone();

REVOKE ALL ON FUNCTION public.pigem_begin_application_phone(uuid,uuid,text),
  public.pigem_set_application_phone_provider(uuid,text), public.pigem_check_application_phone(uuid,uuid,uuid,text),
  public.pigem_confirm_application_phone(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_begin_application_phone(uuid,uuid,text),
  public.pigem_set_application_phone_provider(uuid,text), public.pigem_check_application_phone(uuid,uuid,uuid,text),
  public.pigem_confirm_application_phone(uuid,uuid,uuid,text) TO service_role;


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

-- Customer corrects a minor rejection. It goes back to the same Agent (or the Public Queue if none).
CREATE FUNCTION public.pigem_resubmit(application_key text, changes jsonb, expected_update timestamptz)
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
    AND status = 'Rejected' AND rejection_level = 'minor' AND updated_at = expected_update FOR UPDATE;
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
    rejection_source = NULL, rejection_level = NULL, rejection_reason = NULL,
    has_correction = true, updated_at = now()
  WHERE id = old_row.id RETURNING * INTO result;
  IF front_key IS DISTINCT FROM old_row.id_front_path OR back_key IS DISTINCT FROM old_row.id_back_path THEN
    INSERT INTO public.documents(application_id, id_type, id_number, front_image_url, back_image_url, file_path, version)
    VALUES (result.id, result.id_type, result.id_number, front_key, back_key, front_key, 'corrected');
  END IF;
  RETURN to_jsonb(result);
END
$$;
REVOKE ALL ON FUNCTION public.pigem_resubmit(text,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_resubmit(text,jsonb,timestamptz) TO authenticated;
COMMIT;
