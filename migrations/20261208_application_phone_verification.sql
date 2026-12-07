BEGIN;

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

COMMIT;
