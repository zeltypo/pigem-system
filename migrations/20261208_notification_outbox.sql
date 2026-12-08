BEGIN;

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
    IF kind IN ('Pending Review','Needs Correction','Approved','Rejected','Resubmitted','Encoding','Account Created','Application Linked') THEN
      INSERT INTO pigem_private.notification_outbox(notification_id,event_type) VALUES(NEW.id,kind)
        ON CONFLICT DO NOTHING;
    END IF;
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

COMMIT;
