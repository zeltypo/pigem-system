BEGIN;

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

CREATE FUNCTION public.pigem_guest_abandoned_identities() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.id FROM auth.users a
  JOIN pigem_private.guest_intakes g ON a.email=g.id||'@customer.pigem.invalid'
  WHERE a.raw_app_meta_data->>'pigem_guest_identity'='true'
    AND a.created_at<now()-interval '1 day'
    AND g.created_at<now()-interval '1 day' AND g.claimed_by IS NULL
    AND NOT EXISTS (SELECT 1 FROM pigem_private.account_bindings b WHERE b.auth_user_id=a.id)
  ORDER BY a.created_at LIMIT 10
$$;
REVOKE ALL ON FUNCTION public.pigem_guest_abandoned_identities() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_guest_abandoned_identities() TO service_role;

CREATE FUNCTION public.pigem_guest_prune_sessions() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  DELETE FROM pigem_private.guest_intakes
  WHERE id IN (
    SELECT g.id FROM pigem_private.guest_intakes g
    WHERE g.app_id IS NULL AND g.created_at<now()-interval '1 day'
      AND NOT EXISTS (SELECT 1 FROM pigem_private.guest_uploads u WHERE u.intake_id=g.id)
    ORDER BY g.created_at LIMIT 25
  )
$$;
REVOKE ALL ON FUNCTION public.pigem_guest_prune_sessions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_guest_prune_sessions() TO service_role;

COMMIT;
