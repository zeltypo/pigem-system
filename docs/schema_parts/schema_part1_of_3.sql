-- PIGEM schema part 1 of 3. Run parts in order on an EMPTY project.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL OR to_regclass('public.applications') IS NOT NULL THEN
    RAISE EXCEPTION 'PIGEM tables already exist. Use an empty project.';
  END IF;
END
$$;

CREATE TABLE public.users (
  id                  TEXT PRIMARY KEY,
  username            TEXT UNIQUE NOT NULL,
  email               TEXT UNIQUE,
  full_name           TEXT NOT NULL,
  role                TEXT NOT NULL DEFAULT 'customer'
                        CHECK (role IN ('admin', 'manager', 'agent', 'customer')),
  phone               TEXT,
  active              BOOLEAN NOT NULL DEFAULT true,
  activated           BOOLEAN NOT NULL DEFAULT true,
  agree_offers        BOOLEAN NOT NULL DEFAULT false,
  avatar_url          TEXT,
  intro               TEXT,
  -- The agent who owns this customer: new applications go straight to this agent.
  owner_agent_id      TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_username ON public.users (username);
CREATE UNIQUE INDEX idx_users_username_lower ON public.users (lower(username));
CREATE UNIQUE INDEX idx_users_single_admin ON public.users (role) WHERE role = 'admin';
CREATE INDEX idx_users_role ON public.users (role);


-- Internet service providers (ISP slots). Each plan and application form belongs to one ISP.
CREATE TABLE public.isps (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  logo_path   TEXT,
  description TEXT DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT now()
);
INSERT INTO public.isps (id, name, description) VALUES ('redfiber', 'RedFiber', 'Fiber internet for your home');


CREATE TABLE public.plans (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  speed    INTEGER NOT NULL,          -- Speed in Mbps (e.g., 100, 300, 500)
  price    NUMERIC(10, 2) NOT NULL,   -- Monthly price in PHP (e.g., 1000.00)
  tag      TEXT DEFAULT 'Fiber for your home',
  featured BOOLEAN NOT NULL DEFAULT false,
  active   BOOLEAN NOT NULL DEFAULT true,
  isp_id   TEXT NOT NULL DEFAULT 'redfiber' REFERENCES public.isps(id)
);


CREATE TABLE public.system_settings (
  id                  TEXT PRIMARY KEY,
  ai_enabled          BOOLEAN NOT NULL DEFAULT true,
  maintenance_mode    BOOLEAN NOT NULL DEFAULT false,
  maintenance_message TEXT NOT NULL DEFAULT '',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.website_content (
  id            TEXT PRIMARY KEY,
  data          JSONB NOT NULL DEFAULT '{}'::jsonb,
  draft_data    JSONB NOT NULL DEFAULT '{}'::jsonb,
  locked        BOOLEAN NOT NULL DEFAULT false,
  locked_by     TEXT,
  locked_at     TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.agent_links (
  id              BIGSERIAL PRIMARY KEY,
  code            TEXT UNIQUE NOT NULL,
  link_type       TEXT NOT NULL CHECK (link_type IN ('referral', 'invitation')),
  link_code       TEXT,
  agent_id        TEXT,
  agent_email     TEXT,
  agent_name      TEXT,
  invited_email   TEXT,
  invited_name    TEXT,
  invite_status   TEXT CHECK (invite_status IN ('pending', 'accepted', 'declined', 'expired', 'revoked')),
  decline_reason  TEXT,
  note            TEXT DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT true,
  approved_at     TIMESTAMPTZ,
  approved_by     TEXT,
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.applications (
  id                          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  ref_no                      TEXT UNIQUE NOT NULL,
  reference_no                TEXT,

  customer_id                 TEXT,
  agent_id                    TEXT,
  agent_link_code             TEXT,
  assigned_agent              TEXT,

  plan                        TEXT,
  plan_id                     TEXT,
  plan_name                   TEXT,

  first_name                  TEXT,
  middle_name                 TEXT,
  last_name                   TEXT,
  full_name                   TEXT NOT NULL,
  customer_name               TEXT,
  birth_date                  TEXT,
  phone                       TEXT NOT NULL,
  phone_alt                   TEXT,
  email                       TEXT NOT NULL,

  house_no                    TEXT,
  house_suffix                TEXT,
  unit_no                     TEXT,
  unit_type                   TEXT DEFAULT 'House',
  floor_no                    TEXT,
  building_name               TEXT DEFAULT 'N/A',
  street                      TEXT,
  subdivision                 TEXT DEFAULT 'N/A',
  barangay                    TEXT,
  city                        TEXT,
  province                    TEXT,
  landmark                    TEXT,
  address_line                TEXT,
  lat                         DOUBLE PRECISION DEFAULT 14.3294,
  lng                         DOUBLE PRECISION DEFAULT 120.9367,
  latitude                    DOUBLE PRECISION,
  longitude                   DOUBLE PRECISION,

  id_type                     TEXT NOT NULL,
  id_number                   TEXT NOT NULL,
  id_front_path               TEXT,
  id_back_path                TEXT,
  id_image_url                TEXT,
  id_back_image_url           TEXT,
  cropped_id_path             TEXT,
  id_cropped_url              TEXT DEFAULT '',
  id_back_cropped_url         TEXT DEFAULT '',
  cropped_id_url              TEXT,
  cropped_back_url            TEXT,

  remarks                     TEXT,
  agree_tu                    BOOLEAN NOT NULL DEFAULT false,

  original_copy               JSONB,
  original_submission         JSONB,
  corrected_copy              JSONB,
  has_correction              BOOLEAN NOT NULL DEFAULT false,

  screening                   JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_result                   JSONB,
  ai_log                      JSONB NOT NULL DEFAULT '[]'::jsonb,

  status                      TEXT NOT NULL DEFAULT 'Pending Review' CHECK (status IN ('Pending Review','Under Agent Review','Encoding','Approved','Rejected')),
  -- Who rejected the application, whether the customer can fix it, and why.
  rejection_source            TEXT CHECK (rejection_source IN ('screening','agent','provider')),
  rejection_level             TEXT CHECK (rejection_level IN ('minor','major')),
  rejection_reason            TEXT,
  correction_note             TEXT,
  correction_fields           JSONB NOT NULL DEFAULT '[]'::jsonb,
  validator_raw_remark        TEXT,

  agent_remarks               TEXT,
  provider_ref                TEXT,
  provider_remarks            TEXT,
  customer_instruction        TEXT,
  encoded                     BOOLEAN NOT NULL DEFAULT false,
  encoded_proof               TEXT,
  encoding_proof_url          TEXT,

  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_applications_email ON public.applications (email);
CREATE INDEX idx_applications_status ON public.applications (status);
CREATE INDEX idx_applications_created_at ON public.applications (created_at DESC);
CREATE INDEX idx_applications_agent_status ON public.applications (assigned_agent, status);
CREATE INDEX idx_applications_customer ON public.applications (customer_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.pigem_validate_status()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  -- A rejection must say minor or major, give a reason, and come from the right step:
  -- screening (automatic, server only), agent (before encoding) or provider (after encoding).
  IF NEW.status = 'Rejected' AND (
    NEW.rejection_level IS NULL OR nullif(btrim(NEW.rejection_reason),'') IS NULL OR NOT (
      (OLD.status IN ('Pending Review','Under Agent Review') AND NEW.rejection_source='screening'
        AND current_user IN ('postgres','service_role')) OR
      (OLD.status='Under Agent Review' AND NEW.rejection_source='agent') OR
      (OLD.status='Encoding' AND NEW.rejection_source='provider'))
  ) THEN RAISE EXCEPTION 'A rejection needs the correct source, minor or major, and a reason'; END IF;
  IF NOT (
    (OLD.status='Pending Review' AND NEW.status IN ('Under Agent Review','Rejected')) OR
    (OLD.status='Under Agent Review' AND NEW.status IN ('Encoding','Rejected')) OR
    (OLD.status='Under Agent Review' AND NEW.status='Pending Review' AND
      OLD.assigned_agent IS NOT NULL AND NEW.assigned_agent IS NULL AND current_user IN ('postgres','service_role')) OR
    (OLD.status='Encoding' AND NEW.status IN ('Approved','Rejected')) OR
    -- Only a minor rejection can go back to review, and only through the customer's resubmission.
    (OLD.status='Rejected' AND OLD.rejection_level='minor' AND NEW.status IN ('Pending Review','Under Agent Review')
      AND current_user IN ('postgres','service_role'))
  ) THEN RAISE EXCEPTION 'Invalid application status change: % to %',OLD.status,NEW.status; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pigem_status_transition BEFORE UPDATE OF status ON public.applications
FOR EACH ROW EXECUTE FUNCTION public.pigem_validate_status();


CREATE TABLE public.documents (
  id                BIGSERIAL PRIMARY KEY,
  application_id    TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  id_type           TEXT,
  id_number         TEXT,
  front_image_url   TEXT,
  back_image_url    TEXT,
  cropped_front_url TEXT,
  cropped_back_url  TEXT,
  doc_type          TEXT,
  file_path         TEXT,
  version           TEXT NOT NULL DEFAULT 'original',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.screenings (
  id                BIGSERIAL PRIMARY KEY,
  application_id    TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  document_id       BIGINT REFERENCES public.documents(id) ON DELETE SET NULL,
  quality_passed    BOOLEAN DEFAULT true,
  overall_match     BOOLEAN DEFAULT true,
  blur_score        DOUBLE PRECISION DEFAULT 0,
  brightness        DOUBLE PRECISION DEFAULT 0,
  glare_pct         DOUBLE PRECISION DEFAULT 0,
  extracted_fields  JSONB DEFAULT '{}'::jsonb,
  field_comparisons JSONB DEFAULT '{}'::jsonb,
  notes             JSONB DEFAULT '[]'::jsonb,
  summary           TEXT,
  quality           JSONB,
  ocr               JSONB,
  comparisons       JSONB,
  ai_remark         TEXT,
  status            TEXT NOT NULL DEFAULT 'completed',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.corrections (
  id                BIGSERIAL PRIMARY KEY,
  application_id    TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  agent_id          TEXT,
  issue_note        TEXT NOT NULL,
  customer_response JSONB,
  status            TEXT NOT NULL DEFAULT 'Pending Customer',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.provider_updates (
  id                   BIGSERIAL PRIMARY KEY,
  application_id       TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  recorded_by          TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  provider_ref         TEXT,
  provider_status      TEXT NOT NULL,
  provider_remark      TEXT,
  customer_instruction TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.notifications (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT,
  email      TEXT,
  role       TEXT,
  title      TEXT NOT NULL,
  message    TEXT NOT NULL,
  target_tab TEXT,
  target_id  TEXT,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user_id ON public.notifications (user_id);
CREATE INDEX idx_notifications_email ON public.notifications (email);


CREATE TABLE public.login_history (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT,
  username   TEXT,
  email      TEXT,
  role       TEXT,
  action     TEXT NOT NULL DEFAULT 'login',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.system_logs (
  id             BIGSERIAL PRIMARY KEY,
  actor_username TEXT,
  actor_email    TEXT,
  action         TEXT NOT NULL,
  detail         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);



ALTER TABLE public.users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_content  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_links      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.screenings       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corrections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_history    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_logs      ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.users, public.plans, public.system_settings, public.website_content,
  public.agent_links, public.applications, public.documents, public.screenings,
  public.corrections, public.provider_updates, public.notifications,
  public.login_history, public.system_logs FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.users, public.plans, public.system_settings, public.website_content,
  public.agent_links, public.applications, public.documents, public.screenings,
  public.corrections, public.provider_updates, public.notifications,
  public.login_history, public.system_logs TO service_role;
REVOKE ALL ON SEQUENCE public.agent_links_id_seq, public.documents_id_seq, public.screenings_id_seq,
  public.corrections_id_seq, public.provider_updates_id_seq,
  public.notifications_id_seq, public.login_history_id_seq, public.system_logs_id_seq
FROM PUBLIC, anon, authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.agent_links_id_seq, public.documents_id_seq, public.screenings_id_seq,
  public.corrections_id_seq, public.provider_updates_id_seq,
  public.notifications_id_seq, public.login_history_id_seq, public.system_logs_id_seq
TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit) VALUES
  ('website-assets', 'website-assets', true, 52428800),
  ('documents', 'documents', false, 12000000)
ON CONFLICT (id) DO NOTHING;

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'documents';

INSERT INTO public.plans (id, name, speed, price, tag, featured, active) VALUES
  ('1000', 'Plan 1000', 100, 1000.00, 'Fiber for your home', false, true),
  ('1400', 'Plan 1400', 300, 1400.00, 'Most Chosen',         true,  true),
  ('1900', 'Plan 1900', 500, 1900.00, 'Fiber for your home', false, true);

INSERT INTO public.system_settings (id, ai_enabled, maintenance_mode, maintenance_message)
VALUES ('main', true, false, '');

INSERT INTO public.website_content (id, data) VALUES (
  'main',
  '{"logo_image": "black-logo-white-mode.png", "dark_logo_image": "white-logo-dark-mode.png", "hero_slide_count": 3, "hero_slides": [], "about_slides": [], "client_images": ["Clients/client-infus8.png", "Clients/client-radius.png", "Clients/client-maxcyc.png"], "announcement": {"active": false, "headline": "", "body": ""}}'::jsonb
);



CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE FUNCTION public.jsonb_deep_merge(target jsonb, source jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_object_agg(
    COALESCE(k1, k2),
    CASE
      WHEN jsonb_typeof(v1) = 'object' AND jsonb_typeof(v2) = 'object'
      THEN public.jsonb_deep_merge(v1, v2)
      ELSE COALESCE(v2, v1)
    END
  )
  FROM jsonb_each(target) e1(k1, v1)
  FULL JOIN jsonb_each(source) e2(k2, v2) ON e1.k1 = e2.k2
$$;

-- The private schema holds the worker queue and ownership bindings.
CREATE SCHEMA IF NOT EXISTS pigem_private;
REVOKE ALL ON SCHEMA pigem_private FROM PUBLIC, anon, authenticated;

CREATE TABLE pigem_private.screening_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id text NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  revision text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','completed','failed','superseded')),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  UNIQUE (application_id, revision)
);
CREATE INDEX idx_screening_queue ON pigem_private.screening_jobs(state, created_at);
REVOKE ALL ON pigem_private.screening_jobs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION pigem_private.application_revision(a public.applications)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT COALESCE(NULLIF(a.corrected_copy->>'submitted_at',''), NULLIF(a.corrected_copy->>'resubmitted_at',''), a.created_at::text)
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
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE id='main' AND ai_enabled) THEN
    NEW.screening := COALESCE(NEW.screening,'{}'::jsonb) || '{"state":"manual_fallback","background_state":"failed","manual_fallback":true,"summary":"Review documents manually."}'::jsonb;
    RETURN NEW;
  END IF;
  NEW.screening := COALESCE(NEW.screening,'{}'::jsonb) - 'background_findings' - 'browser_check' - 'background_revision' - 'auto_correction_sent' - 'openai_response_id' - 'manual_fallback' - 'correction_photo_sides' - 'started_at' - 'deadline_at' - 'finished_at' - 'triage' - 'summary' - 'final_recommendation';
  NEW.screening := NEW.screening || jsonb_build_object('state','queued','background_state','queued','queued_at',now(),'phase','Waiting for document check','revision',rev,'eta_seconds',0);
  NEW.ai_result := NULL;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION pigem_private.record_application_job()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE rev text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.corrected_copy IS NOT DISTINCT FROM OLD.corrected_copy THEN RETURN NEW; END IF;
  END IF;
  rev := pigem_private.application_revision(NEW);
  UPDATE pigem_private.screening_jobs SET state='superseded',finished_at=now()
  WHERE application_id=NEW.id AND revision<>rev AND state IN ('queued','running');
  IF NEW.screening->>'background_state' <> 'queued' THEN RETURN NEW; END IF;
  INSERT INTO pigem_private.screening_jobs(application_id,revision)
  VALUES (NEW.id,rev) ON CONFLICT (application_id,revision) DO NOTHING;
  RETURN NEW;
END $$;

CREATE TRIGGER pigem_prepare_screening BEFORE INSERT OR UPDATE OF corrected_copy
ON public.applications FOR EACH ROW EXECUTE FUNCTION pigem_private.queue_application();
CREATE TRIGGER pigem_record_screening AFTER INSERT OR UPDATE OF corrected_copy
ON public.applications FOR EACH ROW EXECUTE FUNCTION pigem_private.record_application_job();

CREATE OR REPLACE FUNCTION public.pigem_enqueue_screening(app_id text, intake_ticket text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT EXISTS(SELECT 1 FROM pigem_private.screening_jobs j WHERE j.application_id=app_id)
$$;

CREATE OR REPLACE FUNCTION public.pigem_claim_screening()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  job pigem_private.screening_jobs%ROWTYPE;
  a public.applications%ROWTYPE;
  c jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(92163018);
  UPDATE pigem_private.screening_jobs SET state='failed',finished_at=now()
  WHERE state='queued' AND created_at<now()-interval '20 minutes';
  UPDATE pigem_private.screening_jobs SET state='failed',finished_at=now()
  WHERE state='running' AND attempts>=2 AND started_at<now()-interval '6 minutes';
  UPDATE public.applications a0 SET screening = a0.screening || jsonb_build_object(
    'state','manual_fallback','background_state','failed','manual_fallback',true,
    'summary','Document check could not finish. Review manually.','eta_seconds',0)
  FROM pigem_private.screening_jobs j WHERE j.application_id=a0.id
    AND j.revision=pigem_private.application_revision(a0) AND j.state='failed'
    AND a0.screening->>'background_state' IN ('running','queued');
  IF NOT EXISTS (SELECT 1 FROM public.system_settings WHERE id='main' AND ai_enabled) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM pigem_private.screening_jobs WHERE state='running' AND started_at>=now()-interval '6 minutes') THEN RETURN NULL; END IF;
  SELECT j.* INTO job FROM pigem_private.screening_jobs j
  JOIN public.applications a0 ON a0.id=j.application_id
  WHERE j.revision=pigem_private.application_revision(a0)
    AND a0.status IN ('Pending Review','Under Agent Review')
    AND (j.state='queued' OR (j.state='running' AND j.attempts<2 AND j.started_at<now()-interval '6 minutes'))
  ORDER BY j.created_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE pigem_private.screening_jobs SET state='running',attempts=attempts+1,started_at=now()
  WHERE id=job.id RETURNING * INTO job;
  SELECT * INTO a FROM public.applications WHERE id=job.application_id;
  c := COALESCE(a.corrected_copy,'{}'::jsonb);
  UPDATE public.applications SET screening=screening || jsonb_build_object(
    'background_state','running','state','layer1_running','phase','Checking documents',
    'started_at',job.started_at,'deadline_at',job.started_at+interval '6 minutes','eta_seconds',0), updated_at=now()
  WHERE id=a.id;
  RETURN jsonb_build_object('id',job.id,'application_id',a.id,'attempt',job.attempts,'revision',job.revision,
    'customer_email',COALESCE(NULLIF(c->>'contact_email',''),a.email),'reference_no',a.ref_no,
    'payload',jsonb_build_object(
      'front',COALESCE(NULLIF(c->>'id_image_url',''),NULLIF(c->>'id_front_path',''),a.id_image_url,a.id_front_path),
      'back',COALESCE(NULLIF(c->>'id_back_image_url',''),NULLIF(c->>'id_back_path',''),a.id_back_image_url,a.id_back_path),
      'full_name',COALESCE(c->>'full_name',a.full_name),'birth_date',COALESCE(c->>'birth_date',a.birth_date),
      'id_number',COALESCE(c->>'id_number',a.id_number),'id_type',COALESCE(c->>'id_type',a.id_type)));
END $$;

CREATE OR REPLACE FUNCTION public.pigem_screening_progress(job_id uuid, job_attempt integer, stage text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE phase_label text;
BEGIN
  phase_label := CASE stage WHEN 'quality_done' THEN 'Photo assessment completed'
    WHEN 'photo_preparation' THEN 'Preparing ID photos' WHEN 'extraction' THEN 'Reading ID details'
    WHEN 'comparison' THEN 'Comparing application details' WHEN 'recommendation' THEN 'Preparing recommendation' ELSE NULL END;
  IF phase_label IS NULL THEN RETURN false; END IF;
  UPDATE public.applications a SET screening=a.screening||jsonb_build_object('phase',phase_label)
  FROM pigem_private.screening_jobs j WHERE j.id=job_id AND j.attempts=job_attempt AND j.state='running'
    AND j.application_id=a.id AND j.revision=pigem_private.application_revision(a)
    AND a.status IN ('Pending Review','Under Agent Review');
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.pigem_finish_screening(job_id uuid, job_attempt integer, findings jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  job pigem_private.screening_jobs%ROWTYPE;
  a public.applications%ROWTYPE;
  result_state text;
  triage text;
  auto_correction boolean;
  correction_message text;
  correction_sides jsonb;
BEGIN
  SELECT * INTO job FROM pigem_private.screening_jobs WHERE id=job_id FOR UPDATE;
  IF NOT FOUND OR job.state<>'running' OR job.attempts<>job_attempt THEN RETURN false; END IF;
  SELECT * INTO a FROM public.applications WHERE id=job.application_id FOR UPDATE;
  IF NOT FOUND OR pigem_private.application_revision(a)<>job.revision OR a.status NOT IN ('Pending Review','Under Agent Review') THEN
    UPDATE pigem_private.screening_jobs SET state='superseded',finished_at=now() WHERE id=job_id;
    RETURN false;
  END IF;
  result_state := CASE WHEN findings IS NULL THEN 'failed' ELSE 'completed' END;
  triage := COALESCE(findings->>'triage','yellow');
  auto_correction := COALESCE(triage='red' AND findings->>'autoNeedsCorrection'='true' AND jsonb_array_length(COALESCE(findings->'confirmedDefects','[]'::jsonb))>0, false);
  correction_message := COALESCE(NULLIF(findings->>'suggestedPoliteRemark',''),'Please replace the affected ID photo in My Account with a clear photo of the correct side.');
  correction_sides := COALESCE(findings->'correctionPhotoSides','[]'::jsonb);
  UPDATE pigem_private.screening_jobs SET state=result_state,finished_at=now() WHERE id=job_id;
  UPDATE public.applications SET
    screening=screening || jsonb_build_object(
      'background_state',result_state,'state',CASE WHEN findings IS NULL THEN 'manual_fallback' ELSE 'completed' END,
      'manual_fallback',findings IS NULL OR COALESCE(findings->>'manualFallback'='true',false),'background_revision',job.revision,'background_findings',findings,
      'phase',CASE WHEN findings IS NULL THEN 'Manual review needed' WHEN auto_correction THEN 'Rejected by screening (customer can correct)' ELSE 'Ready for agent review' END,
      'auto_correction_sent',auto_correction,'auto_correction_type',CASE WHEN auto_correction THEN 'pigem_screening' ELSE '' END,
      'correction_photo_sides',CASE WHEN auto_correction THEN correction_sides ELSE '[]'::jsonb END,
      'finished_at',now(),'eta_seconds',0,'triage',triage,'route',COALESCE(findings->>'route',''),
      'summary',COALESCE(findings->>'queueSummary','Document check unavailable. Review manually.'),
      'final_recommendation',COALESCE(findings->>'finalRecommendation','Review original documents manually.'),
      'review_recommended',triage<>'green','overall_match',triage='green',
      'Suggested_remark',COALESCE(findings->>'suggestedPoliteRemark',''),
      'browser_check',jsonb_build_object('reader_version',5,'revision',COALESCE(a.corrected_copy->>'submitted_at',to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),'findings',findings)),
    updated_at=now(), status=CASE WHEN auto_correction THEN 'Rejected' ELSE a.status END,
    rejection_source=CASE WHEN auto_correction THEN 'screening' ELSE a.rejection_source END,
    rejection_level=CASE WHEN auto_correction THEN 'minor' ELSE a.rejection_level END,
    rejection_reason=CASE WHEN auto_correction THEN correction_message ELSE a.rejection_reason END,
    correction_fields=CASE WHEN auto_correction THEN '["id_photo"]'::jsonb ELSE a.correction_fields END,
    correction_note=CASE WHEN auto_correction THEN correction_message ELSE a.correction_note END,
    customer_instruction=CASE WHEN auto_correction THEN correction_message ELSE a.customer_instruction END,
    agent_remarks=CASE WHEN auto_correction THEN correction_message ELSE a.agent_remarks END,
    ai_result=jsonb_build_object('overall_status',CASE WHEN triage='green' THEN 'Verified' WHEN auto_correction THEN 'Rejected' ELSE 'Needs Review' END,'triage',triage,'route',findings->>'route',
      'name_match',EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(findings->'fields','[]'::jsonb)) f WHERE f->>'key'='name' AND f->>'status'='match'),
      'birth_date_match',EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(findings->'fields','[]'::jsonb)) f WHERE f->>'key'='birth_date' AND f->>'status'='match'),
      'id_number_match',EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(findings->'fields','[]'::jsonb)) f WHERE f->>'key'='id_number' AND f->>'status'='match'),
      'issues',COALESCE(findings->'aiFindings','[]'::jsonb)||COALESCE(findings->'tamperingFlags','[]'::jsonb)),
    id_cropped_url=COALESCE(findings#>>'{stages,photoPreparation,front,preview_data_url}',''),
    id_back_cropped_url=COALESCE(findings#>>'{stages,photoPreparation,back,preview_data_url}',''),
    ai_log=COALESCE(ai_log,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('at',now(),'who','Document check','text',COALESCE(findings->>'queueSummary','Manual review needed.'))),
    original_copy=CASE WHEN a.corrected_copy IS NULL AND findings IS NOT NULL THEN COALESCE(original_copy,'{}'::jsonb)||jsonb_build_object('screening_findings',findings) ELSE original_copy END,
    original_submission=CASE WHEN a.corrected_copy IS NULL AND findings IS NOT NULL THEN COALESCE(original_submission,'{}'::jsonb)||jsonb_build_object('screening_findings',findings) ELSE original_submission END
  WHERE id=job.application_id;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.pigem_enqueue_screening(text,text),public.pigem_claim_screening(),public.pigem_finish_screening(uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_enqueue_screening(text,text),public.pigem_claim_screening(),public.pigem_finish_screening(uuid,integer,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.pigem_screening_progress(uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_screening_progress(uuid,integer,text) TO service_role;



-- Resolve an approved referral without returning personal profile records.
CREATE OR REPLACE FUNCTION public.pigem_resolve_referral(referral_code text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT jsonb_build_object('code', l.code, 'agent_id', u.id,
    'assigned_agent', '@'||ltrim(u.username,'@'))
  FROM public.agent_links l
  JOIN public.users u ON (l.agent_id=u.id OR (coalesce(u.username,'')<>'' AND lower(ltrim(coalesce(l.agent_email,''),'@'))=lower(ltrim(u.username,'@')))
    OR lower(l.agent_email)=lower(u.email))
  WHERE l.code=upper(trim(referral_code)) AND l.code LIKE 'REF-%' AND l.active
    AND u.role='agent' AND u.active IS DISTINCT FROM false
    AND NOT (l.code='REF-CAV01' AND coalesce(l.agent_email,'')='agent@demo.test')
  ORDER BY l.id LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.pigem_resolve_referral(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pigem_resolve_referral(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.pigem_assign_referral()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE referral jsonb;
BEGIN
  IF coalesce(NEW.agent_link_code, '') <> '' THEN
    referral := public.pigem_resolve_referral(NEW.agent_link_code);
    IF referral IS NULL THEN RAISE EXCEPTION 'Application link is unavailable'; END IF;
    NEW.agent_link_code := referral->>'code';
    NEW.agent_id := referral->>'agent_id';
    NEW.assigned_agent := referral->>'assigned_agent';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pigem_assign_referral BEFORE INSERT ON public.applications
FOR EACH ROW EXECUTE FUNCTION public.pigem_assign_referral();

-- Verified Auth bindings and protected document ownership.
CREATE TABLE pigem_private.account_bindings (
    auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id),
    profile_id text NOT NULL UNIQUE REFERENCES public.users(id)
);

CREATE TABLE pigem_private.document_bindings (
    object_path text PRIMARY KEY,
    application_id text NOT NULL REFERENCES public.applications(id)
);

REVOKE ALL ON pigem_private.account_bindings, pigem_private.document_bindings
    FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.pigem_actor(auth_user uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT jsonb_build_object('id', u.id, 'role', u.role, 'username', u.username,
                              'email', u.email, 'full_name', u.full_name)
    FROM pigem_private.account_bindings b
    JOIN public.users u ON u.id = b.profile_id
    JOIN auth.users a ON a.id = b.auth_user_id
    WHERE b.auth_user_id = auth_user
      AND u.active IS TRUE
      AND u.activated IS TRUE
      AND a.email_confirmed_at IS NOT NULL
      AND a.is_anonymous IS NOT TRUE
      AND u.role IN ('customer', 'agent', 'manager', 'admin')
$$;

CREATE FUNCTION public.pigem_document_application(object_key text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT jsonb_build_object('id', a.id, 'customer_id', a.customer_id, 'status', a.status,
                             'agent_id', a.agent_id, 'assigned_agent', a.assigned_agent)
    FROM pigem_private.document_bindings d
    JOIN public.applications a ON a.id = d.application_id
    WHERE d.object_path = object_key
$$;

CREATE FUNCTION public.pigem_sign_in_identity(login_identifier text, portal_roles text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT CASE WHEN count(*) = 1 THEN jsonb_build_object(
        'id', min(a.id::text), 'email', min(a.email)) END
    FROM pigem_private.account_bindings b
    JOIN public.users u ON u.id = b.profile_id
    JOIN auth.users a ON a.id = b.auth_user_id
    WHERE u.active IS TRUE AND u.activated IS TRUE AND u.role = ANY(portal_roles)
      AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE
      AND (lower(u.username) = lower(ltrim(login_identifier, '@'))
           OR (u.role = 'customer' AND lower(a.email) = lower(login_identifier)))
$$;

CREATE FUNCTION public.pigem_register_document(application_key text, object_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
AS $$
    INSERT INTO pigem_private.document_bindings(object_path, application_id)
    VALUES (object_key, application_key)
$$;

CREATE FUNCTION public.pigem_bind_stored_document(application_key text, object_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    IF object_key IS NULL OR application_key IS NULL OR NOT EXISTS (
        SELECT 1 FROM storage.objects WHERE bucket_id = 'documents' AND name = object_key
    ) THEN
        RETURN false;
    END IF;
    INSERT INTO pigem_private.document_bindings(object_path, application_id)
    VALUES (object_key, application_key) ON CONFLICT (object_path) DO NOTHING;
    RETURN EXISTS (
        SELECT 1 FROM pigem_private.document_bindings d
        WHERE d.object_path = object_key AND d.application_id = application_key
    );
END
$$;

REVOKE ALL ON FUNCTION public.pigem_actor(uuid),
    public.pigem_document_application(text), public.pigem_register_document(text,text),
    public.pigem_sign_in_identity(text,text[]), public.pigem_bind_stored_document(text,text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_actor(uuid),
    public.pigem_document_application(text), public.pigem_register_document(text,text),
    public.pigem_sign_in_identity(text,text[]), public.pigem_bind_stored_document(text,text)
    TO service_role;

-- The owner binds an explicitly selected and verified Supabase Auth account.
CREATE TABLE pigem_private.admin_setup (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE FUNCTION public.pigem_generate_admin_code(owner_email text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  code text := encode(extensions.gen_random_bytes(24), 'hex');
  owner_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(73480315);
  IF EXISTS (SELECT 1 FROM public.users WHERE role = 'admin') THEN
    RAISE EXCEPTION 'An Admin already exists';
  END IF;
  SELECT id INTO STRICT owner_id FROM auth.users WHERE lower(email)=lower(btrim(owner_email))
    AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE;
  INSERT INTO pigem_private.admin_setup(singleton, auth_user_id, code_hash, expires_at)
  VALUES (true, owner_id, extensions.digest(code,'sha256'), now() + interval '15 minutes')
  ON CONFLICT (singleton) DO UPDATE SET auth_user_id=EXCLUDED.auth_user_id,
    code_hash=EXCLUDED.code_hash, expires_at=EXCLUDED.expires_at;
  RETURN code;
END
$$;

CREATE FUNCTION public.pigem_activate_admin(setup_code text, admin_username text, admin_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  owner_id uuid := auth.uid();
  owner_email text;
  profile_key text := gen_random_uuid()::text;
BEGIN
  IF setup_code IS NULL OR setup_code !~ '^[0-9a-f]{48}$'
    OR admin_username IS NULL OR admin_username !~ '^[A-Za-z0-9_.]{3,30}$'
    OR admin_name IS NULL OR length(btrim(admin_name)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Check the setup code, username and name';
  END IF;
  PERFORM pg_advisory_xact_lock(73480315);
  SELECT email INTO owner_email FROM auth.users WHERE id=owner_id
    AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE;
  IF owner_email IS NULL OR EXISTS (SELECT 1 FROM public.users WHERE role='admin')
    OR NOT EXISTS (SELECT 1 FROM pigem_private.admin_setup WHERE auth_user_id=owner_id
      AND expires_at > now() AND code_hash=extensions.digest(setup_code,'sha256')) THEN
    RAISE EXCEPTION 'Admin setup is unavailable or the code has expired';
  END IF;
  INSERT INTO public.users(id,username,email,full_name,role)
    VALUES(profile_key,admin_username,owner_email,btrim(admin_name),'admin');
  INSERT INTO pigem_private.account_bindings VALUES(owner_id,profile_key);
  DELETE FROM pigem_private.admin_setup
  WHERE singleton AND auth_user_id = owner_id
    AND code_hash = extensions.digest(setup_code, 'sha256');
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_generate_admin_code(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.pigem_activate_admin(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_activate_admin(text,text,text) TO authenticated;

-- Browser access is limited to public content and records allowed by role.
CREATE POLICY public_read ON public.plans FOR SELECT TO anon, authenticated USING (true);
-- ISPs: the browser may read active ISPs; only FastAPI (service role) may change them.
ALTER TABLE public.isps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.isps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.isps TO anon, authenticated;
GRANT ALL ON public.isps TO service_role;
CREATE POLICY public_read_isps ON public.isps FOR SELECT TO anon, authenticated USING (active);
CREATE POLICY public_read ON public.website_content FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY public_system_settings ON public.system_settings FOR SELECT TO anon, authenticated USING (id = 'main');
GRANT SELECT ON public.plans, public.system_settings TO anon, authenticated;
REVOKE SELECT ON public.website_content FROM PUBLIC, anon, authenticated;
GRANT SELECT (data) ON public.website_content TO anon, authenticated;

CREATE FUNCTION public.pigem_current_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT public.pigem_actor(auth.uid())->>'role'
$$;
REVOKE ALL ON FUNCTION public.pigem_current_role() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_current_role() TO authenticated;

CREATE FUNCTION public.pigem_current_profile_id()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT public.pigem_actor(auth.uid())->>'id'
$$;
REVOKE ALL ON FUNCTION public.pigem_current_profile_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_current_profile_id() TO authenticated;

-- Website content and plans are changed only through FastAPI (service role), never by the browser.
CREATE POLICY manage_system_settings ON public.system_settings FOR ALL TO authenticated
USING (id = 'main' AND (SELECT public.pigem_current_role()) = 'admin')
WITH CHECK (id = 'main' AND (SELECT public.pigem_current_role()) = 'admin');
GRANT INSERT, UPDATE ON public.system_settings TO authenticated;

CREATE FUNCTION public.pigem_can_read_application(owner_id text, referral_id text, assignment text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT coalesce(CASE actor->>'role'
        WHEN 'customer' THEN owner_id = actor->>'id'
        WHEN 'agent' THEN CASE WHEN nullif(btrim(assignment), '') IS NULL
            THEN referral_id = actor->>'id'
            ELSE lower(ltrim(btrim(assignment), '@')) IN (
                lower(nullif(btrim(actor->>'username'), '')),
                lower(nullif(btrim(actor->>'email'), '')))
            END
        WHEN 'manager' THEN true
        WHEN 'admin' THEN true
        ELSE false
    END, false)
    FROM (SELECT public.pigem_actor(auth.uid()) AS actor) AS identity
$$;
REVOKE ALL ON FUNCTION public.pigem_can_read_application(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_can_read_application(text,text,text) TO authenticated;

CREATE POLICY scoped_applications ON public.applications FOR SELECT TO authenticated
USING (public.pigem_can_read_application(customer_id, agent_id, assigned_agent));
CREATE POLICY read_agent_queue ON public.applications FOR SELECT TO authenticated
USING ((SELECT public.pigem_current_role()) = 'agent' AND status = 'Pending Review'
       AND nullif(btrim(assigned_agent), '') IS NULL);
GRANT SELECT ON public.applications TO authenticated;

CREATE FUNCTION public.pigem_claim_application(application_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  username text := actor->>'username';
BEGIN
  IF actor->>'role' IS DISTINCT FROM 'agent' OR nullif(username, '') IS NULL THEN
    RAISE EXCEPTION 'An Agent session is required.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.applications AS a
  SET assigned_agent = '@' || ltrim(username, '@'), status = 'Under Agent Review', updated_at = now()
  WHERE a.id = application_key AND a.status = 'Pending Review'
    AND (nullif(btrim(a.assigned_agent), '') IS NULL
         OR public.pigem_can_read_application(a.customer_id, a.agent_id, a.assigned_agent))
    AND coalesce(a.screening->>'background_state', '') NOT IN ('queued', 'running');
  IF NOT FOUND THEN RETURN false; END IF;
  -- The first agent who claims a customer's application becomes that customer's owner.
  UPDATE public.users SET owner_agent_id = actor->>'id'
  WHERE owner_agent_id IS NULL
    AND id = (SELECT customer_id FROM public.applications WHERE id = application_key);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.pigem_claim_application(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_claim_application(text) TO authenticated;

CREATE POLICY scoped_documents ON public.documents FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.applications a WHERE a.id = documents.application_id));
GRANT SELECT ON public.documents TO authenticated;

CREATE POLICY read_application_screening ON public.screenings FOR SELECT TO authenticated
USING (
  (SELECT public.pigem_current_role()) IN ('agent', 'manager', 'admin')
  AND EXISTS (SELECT 1 FROM public.applications a WHERE a.id = screenings.application_id)
);
GRANT SELECT ON public.screenings TO authenticated;

CREATE POLICY assets_select ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'website-assets' AND (SELECT public.pigem_current_role()) IN ('manager','admin'));
CREATE POLICY assets_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'website-assets' AND (SELECT public.pigem_current_role()) IN ('manager','admin'));
CREATE POLICY assets_update ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'website-assets' AND (SELECT public.pigem_current_role()) IN ('manager','admin'))
WITH CHECK (bucket_id = 'website-assets' AND (SELECT public.pigem_current_role()) IN ('manager','admin'));
CREATE POLICY assets_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'website-assets' AND (SELECT public.pigem_current_role()) IN ('manager','admin'));

CREATE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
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
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = form.plan AND active)
     OR EXISTS (SELECT 1 FROM public.system_settings WHERE id = 'main' AND maintenance_mode) THEN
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
  INSERT INTO public.documents(application_id, id_type, id_number, front_image_url, back_image_url, file_path, version)
    VALUES (app_key, form.id_type, form.id_number, front_key, back_key, front_key, 'original');
  RETURN jsonb_build_object('id', app_key, 'ref_no', reference, 'activated', profile_activated);
END
$$;

-- Registration (activate.html): the verified Gmail sign-in becomes a Customer account.
-- The API then calls pigem_attach_applications to connect this Gmail's applications.
CREATE FUNCTION public.pigem_activate_customer(auth_user uuid, chosen_username text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text := gen_random_uuid()::text;
BEGIN
  IF chosen_username IS NULL OR chosen_username !~ '^[A-Za-z0-9_.]{3,30}$' THEN
    RAISE EXCEPTION 'Invalid username';
  END IF;
  SELECT lower(email) INTO account_email FROM auth.users
  WHERE id = auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE
    AND lower(email) ~ '^[a-z0-9.]+@gmail[.]com$';
  IF account_email IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth_user::text, 0));
  -- Already registered (or a staff account): nothing to create.
  IF EXISTS (SELECT 1 FROM pigem_private.account_bindings WHERE auth_user_id = auth_user) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE lower(username) = lower(chosen_username)) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'That username is already taken.';
  END IF;
  INSERT INTO public.users(id, username, email, full_name, role, activated)
  VALUES (profile_key, chosen_username, account_email,
    coalesce((SELECT full_name FROM public.applications WHERE lower(email) = account_email
              ORDER BY created_at DESC LIMIT 1), chosen_username),
    'customer', true);
  INSERT INTO pigem_private.account_bindings VALUES (auth_user, profile_key);
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION public.pigem_submit_application(uuid,jsonb,text,text),
    public.pigem_activate_customer(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_submit_application(uuid,jsonb,text,text),
    public.pigem_activate_customer(uuid,text) TO service_role;


CREATE POLICY staff_update_application ON public.applications FOR UPDATE TO authenticated
USING (
  (SELECT public.pigem_current_role()) = 'manager' OR
  ((SELECT public.pigem_current_role()) = 'agent' AND nullif(btrim(assigned_agent),'') IS NOT NULL
    AND public.pigem_can_read_application(customer_id, agent_id, assigned_agent))
)
WITH CHECK (
  (SELECT public.pigem_current_role()) = 'manager' OR
  ((SELECT public.pigem_current_role()) = 'agent' AND nullif(btrim(assigned_agent),'') IS NOT NULL
    AND public.pigem_can_read_application(customer_id, agent_id, assigned_agent))
);
GRANT UPDATE (status, assigned_agent, agent_remarks, correction_note, correction_fields,
  validator_raw_remark, customer_instruction, has_correction, encoded, encoding_proof_url,
  provider_ref, provider_remarks, updated_at, ai_log,
  rejection_source, rejection_level, rejection_reason) ON public.applications TO authenticated;

CREATE POLICY staff_read_provider_updates ON public.provider_updates FOR SELECT TO authenticated
USING (
  (SELECT public.pigem_current_role()) IN ('agent','manager','admin')
  AND EXISTS (SELECT 1 FROM public.applications a WHERE a.id = provider_updates.application_id)
);
CREATE POLICY staff_record_provider_update ON public.provider_updates FOR INSERT TO authenticated
WITH CHECK (
  recorded_by = public.pigem_current_profile_id()
  AND EXISTS (SELECT 1 FROM public.applications a WHERE a.id = provider_updates.application_id
    AND ((SELECT public.pigem_current_role()) = 'manager' OR
      ((SELECT public.pigem_current_role()) = 'agent' AND nullif(btrim(a.assigned_agent),'') IS NOT NULL
        AND public.pigem_can_read_application(a.customer_id,a.agent_id,a.assigned_agent))))
);
GRANT SELECT, INSERT ON public.provider_updates TO authenticated;
GRANT USAGE ON SEQUENCE public.provider_updates_id_seq TO authenticated;

CREATE FUNCTION public.pigem_request_referral()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  new_link public.agent_links;
BEGIN
  IF actor->>'role' IS DISTINCT FROM 'agent' THEN RAISE EXCEPTION 'Agent sign-in required'; END IF;
  INSERT INTO public.agent_links (code,link_type,agent_id,agent_email,agent_name,note,active)
  VALUES ('REF-' || upper(replace(gen_random_uuid()::text,'-','')), 'referral', actor->>'id',
    '@' || (actor->>'username'), actor->>'full_name', 'Pending approval', false) RETURNING * INTO new_link;
  RETURN to_jsonb(new_link);
END
$$;

CREATE FUNCTION public.pigem_approve_referral(referral_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
BEGIN
  IF public.pigem_current_role() IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'Manager sign-in required'; END IF;
  UPDATE public.agent_links SET active=true,note='Approved',approved_at=now(),approved_by=actor->>'id'
  WHERE code=referral_code AND NOT active AND link_type='referral';
  RETURN FOUND;
END
$$;

CREATE FUNCTION public.pigem_create_invitation(invited_email text, invited_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  new_link public.agent_links;
BEGIN
  IF public.pigem_current_role() NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required'; END IF;
  IF invited_email IS NULL OR invited_email !~* '^[A-Za-z0-9._%+-]+@gmail\.com$' THEN RAISE EXCEPTION 'Enter a valid Gmail address'; END IF;
  IF invited_name IS NULL OR length(btrim(invited_name)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Enter the invitee name (1-200 characters)'; END IF;
  INSERT INTO public.agent_links (code,link_type,agent_id,agent_email,agent_name,invited_email,invited_name,invite_status,note,active,expires_at)
  VALUES ('INV-' || upper(replace(gen_random_uuid()::text,'-','')), 'invitation', actor->>'id',
    '@' || (actor->>'username'), actor->>'full_name', lower(trim(invited_email)), btrim(invited_name), 'pending', 'Invitation sent', true, now() + interval '7 days') RETURNING * INTO new_link;
  RETURN to_jsonb(new_link);
END
$$;

CREATE FUNCTION public.pigem_resend_invitation(invitation_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF public.pigem_current_role() NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required'; END IF;
  UPDATE public.agent_links SET expires_at=now() + interval '7 days',note='Invitation resent'
  WHERE code=invitation_code AND link_type='invitation' AND invite_status='pending';
  RETURN FOUND;
END
$$;

CREATE FUNCTION public.pigem_revoke_invitation(invitation_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF public.pigem_current_role() NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required'; END IF;
  UPDATE public.agent_links SET invite_status='revoked',active=false,note='Revoked by manager'
  WHERE code=invitation_code AND link_type='invitation' AND invite_status='pending';
  RETURN FOUND;
END
$$;

CREATE FUNCTION public.pigem_bind_invitation(auth_user uuid, invitation_id bigint, staff_username text, staff_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  inv public.agent_links;
  profile_key text := gen_random_uuid()::text;
BEGIN
  SELECT * INTO inv FROM public.agent_links WHERE id=invitation_id AND link_type='invitation' AND invite_status='pending' AND expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid or expired invitation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE AND email=inv.invited_email) THEN RAISE EXCEPTION 'Email not verified or mismatch'; END IF;
  IF staff_username IS NULL OR staff_username !~ '^[A-Za-z0-9_.]{3,30}$' THEN RAISE EXCEPTION 'Enter a valid username (3-30 characters, letters, numbers, underscore, dot)'; END IF;
  IF EXISTS (SELECT 1 FROM public.users WHERE username=staff_username) THEN RAISE EXCEPTION 'That username is already in use'; END IF;
  IF staff_name IS NULL OR length(btrim(staff_name)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Enter a valid name (1-200 characters)'; END IF;
  INSERT INTO public.users(id,username,full_name,role,email,active) VALUES (profile_key,staff_username,staff_name,'agent',inv.invited_email,true);
  INSERT INTO pigem_private.account_bindings VALUES (auth_user,profile_key);
  UPDATE public.agent_links SET invite_status='accepted',active=false,note='Accepted' WHERE id=inv.id;
  RETURN jsonb_build_object('id',profile_key,'username',staff_username,'role','agent','email',inv.invited_email);
END
$$;

CREATE FUNCTION public.pigem_release_claim(app_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF public.pigem_current_role() IS DISTINCT FROM 'agent' THEN RAISE EXCEPTION 'Agent sign-in required'; END IF;
  UPDATE public.applications a SET assigned_agent=NULL,status='Pending Review',updated_at=now()
  WHERE a.id=app_id AND nullif(btrim(a.assigned_agent),'') IS NOT NULL
    AND (a.status='Under Agent Review' OR (a.status='Pending Review' AND a.agent_link_code IS NOT NULL
      AND a.agent_id=public.pigem_current_profile_id()))
    AND public.pigem_can_read_application(a.customer_id,a.agent_id,a.assigned_agent);
  RETURN FOUND;
END
$$;

REVOKE ALL ON FUNCTION public.pigem_request_referral(), public.pigem_approve_referral(text),
  public.pigem_create_invitation(text,text), public.pigem_resend_invitation(text),
  public.pigem_revoke_invitation(text), public.pigem_bind_invitation(uuid,bigint,text,text),
  public.pigem_release_claim(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_request_referral(), public.pigem_approve_referral(text),
  public.pigem_create_invitation(text,text), public.pigem_resend_invitation(text),
  public.pigem_revoke_invitation(text), public.pigem_release_claim(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_bind_invitation(uuid,bigint,text,text) TO service_role;

-- B-01: Application Workflow & Status Transition RPCs
--
-- Manager starts encoding phase (Under Agent Review -> Encoding)
CREATE OR REPLACE FUNCTION public.pigem_start_encoding(auth_user uuid, application_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  app public.applications%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO app FROM public.applications WHERE id = application_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0001'; END IF;

  IF app.status <> 'Under Agent Review' THEN
    RAISE EXCEPTION 'Application must be in Under Agent Review to start encoding' USING ERRCODE = '55P03';
  END IF;

  -- Verify actor can access this application
  IF NOT public.pigem_can_read_application(app.customer_id, app.agent_id, app.assigned_agent) THEN
    RAISE EXCEPTION 'Application access denied' USING ERRCODE = '42501';
  END IF;

  UPDATE public.applications
  SET status = 'Encoding', updated_at = now()
  WHERE id = application_key;

  INSERT INTO public.system_logs(actor_username, actor_email, action, detail)
  VALUES (actor->>'username', actor->>'email', 'start_encoding', application_key);

  RETURN true;
END $$;

-- Manager approves application (Encoding -> Approved)
CREATE OR REPLACE FUNCTION public.pigem_approve_application(auth_user uuid, application_key text, provider_ref text, provider_remarks text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  app public.applications%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','admin') THEN RAISE EXCEPTION 'Manager or Admin sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO app FROM public.applications WHERE id = application_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0001'; END IF;

  IF app.status <> 'Encoding' THEN
    RAISE EXCEPTION 'Application must be in Encoding to approve' USING ERRCODE = '55P03';
  END IF;

  IF NOT public.pigem_can_read_application(app.customer_id, app.agent_id, app.assigned_agent) THEN
    RAISE EXCEPTION 'Application access denied' USING ERRCODE = '42501';
  END IF;

  UPDATE public.applications
  SET status = 'Approved',
      provider_ref = provider_ref,
      provider_remarks = provider_remarks,
      updated_at = now()
  WHERE id = application_key;

  INSERT INTO public.system_logs(actor_username, actor_email, action, detail)
  VALUES (actor->>'username', actor->>'email', 'approve_application', application_key);

  RETURN true;
END $$;

-- Agent or Manager rejects an application. Before encoding the source is 'agent';
-- during encoding it is 'provider' (the result of Red Fiber's validator).
-- minor = the customer can correct and resubmit; major = cannot be corrected.
CREATE OR REPLACE FUNCTION public.pigem_reject_application(auth_user uuid, application_key text,
  level_choice text, reason_text text, fields jsonb DEFAULT '[]'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  app public.applications%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','agent','admin') THEN RAISE EXCEPTION 'Staff sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO app FROM public.applications WHERE id = application_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0001'; END IF;

  IF app.status NOT IN ('Under Agent Review','Encoding') THEN
    RAISE EXCEPTION 'Only applications under review or in encoding can be rejected' USING ERRCODE = '55P03';
  END IF;
  IF actor->>'role' = 'agent' AND app.assigned_agent IS DISTINCT FROM '@' || ltrim(actor->>'username', '@') THEN
    RAISE EXCEPTION 'Only the assigned agent can reject this application' USING ERRCODE = '42501';
  END IF;
  IF level_choice IS NULL OR level_choice NOT IN ('minor','major') OR nullif(btrim(reason_text), '') IS NULL THEN
    RAISE EXCEPTION 'Choose minor or major and give a reason' USING ERRCODE = '22023';
  END IF;

  UPDATE public.applications
  SET status = 'Rejected',
      rejection_source = CASE WHEN app.status = 'Encoding' THEN 'provider' ELSE 'agent' END,
      rejection_level = level_choice,
      rejection_reason = btrim(reason_text),
      agent_remarks = btrim(reason_text),
      correction_fields = CASE WHEN level_choice = 'minor' THEN COALESCE(fields, '[]'::jsonb) ELSE '[]'::jsonb END,
      updated_at = now()
  WHERE id = application_key;

  INSERT INTO public.system_logs(actor_username, actor_email, action, detail)
  VALUES (actor->>'username', actor->>'email', 'reject_application', application_key);

  RETURN true;
END $$;

-- Get valid workflow transitions for an application (UI helper)
CREATE OR REPLACE FUNCTION public.pigem_get_application_workflow(auth_user uuid, application_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  app public.applications%ROWTYPE;
  transitions jsonb := '[]'::jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO app FROM public.applications WHERE id = application_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0001'; END IF;

  IF NOT public.pigem_can_read_application(app.customer_id, app.agent_id, app.assigned_agent) THEN
    RAISE EXCEPTION 'Application access denied' USING ERRCODE = '42501';
  END IF;

  -- Define valid transitions based on current status and actor role
  CASE app.status
    WHEN 'Pending Review' THEN
      IF COALESCE(actor->>'role', '') = 'agent' THEN
        transitions := '[{"action": "claim", "label": "Claim for Review", "target_status": "Under Agent Review"}]'::jsonb;
      ELSIF COALESCE(actor->>'role', '') IN ('manager','admin') THEN
        transitions := '[{"action": "assign", "label": "Assign Agent", "target_status": "Under Agent Review"}]'::jsonb;
      END IF;
    WHEN 'Under Agent Review' THEN
      IF COALESCE(actor->>'role', '') = 'agent' AND app.assigned_agent = '@' || ltrim(actor->>'username', '@') THEN
        transitions := '[{"action": "release", "label": "Release Claim", "target_status": "Pending Review"}, {"action": "start_encoding", "label": "Start Encoding", "target_status": "Encoding"}, {"action": "reject", "label": "Reject", "target_status": "Rejected"}]'::jsonb;
      ELSIF COALESCE(actor->>'role', '') IN ('manager','admin') THEN
        transitions := '[{"action": "reassign", "label": "Reassign Agent", "target_status": "Under Agent Review"}, {"action": "start_encoding", "label": "Start Encoding", "target_status": "Encoding"}, {"action": "reject", "label": "Reject", "target_status": "Rejected"}]'::jsonb;
      END IF;
    WHEN 'Encoding' THEN
      IF COALESCE(actor->>'role', '') IN ('manager','admin') THEN
        transitions := '[{"action": "approve", "label": "Approve", "target_status": "Approved"}, {"action": "reject", "label": "Record Provider Rejection", "target_status": "Rejected"}]'::jsonb;
      END IF;
    WHEN 'Rejected' THEN
      IF COALESCE(actor->>'role', '') = 'customer' AND app.customer_id = actor->>'id' AND app.rejection_level = 'minor' THEN
        transitions := '[{"action": "resubmit", "label": "Correct and resubmit", "target_status": "Under Agent Review"}]'::jsonb;
      END IF;
    ELSE
      transitions := '[]'::jsonb;
  END CASE;

  RETURN jsonb_build_object(
    'current_status', app.status,
    'assigned_agent', app.assigned_agent,
    'transitions', transitions,
    'screening_state', app.screening->>'state',
    'screening_background_state', app.screening->>'background_state'
  );
END $$;

GRANT EXECUTE ON FUNCTION public.pigem_start_encoding(uuid,text),
  public.pigem_approve_application(uuid,text,text,text),
  public.pigem_reject_application(uuid,text,text,text,jsonb),
  public.pigem_get_application_workflow(uuid,text)
  TO service_role;

REVOKE ALL ON FUNCTION public.pigem_start_encoding(uuid,text),
  public.pigem_approve_application(uuid,text,text,text),
  public.pigem_reject_application(uuid,text,text,text,jsonb),
  public.pigem_get_application_workflow(uuid,text)
  FROM PUBLIC, anon, authenticated;

CREATE POLICY read_referral_links ON public.agent_links FOR SELECT TO authenticated
USING (public.pigem_current_role() IN ('manager','admin')
  OR agent_id = public.pigem_current_profile_id()
  OR (link_type = 'invitation' AND invited_email = (SELECT email FROM public.users WHERE id = public.pigem_current_profile_id())));
GRANT SELECT ON public.agent_links TO authenticated;

CREATE FUNCTION public.pigem_bind_staff(auth_user uuid, staff_username text, staff_name text, staff_role text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  profile_key text := gen_random_uuid()::text;
BEGIN
  IF staff_role IS NULL OR staff_role NOT IN ('agent','manager') OR staff_username IS NULL
    OR staff_username !~ '^[A-Za-z0-9_.]{3,30}$' OR staff_name IS NULL OR length(btrim(staff_name)) NOT BETWEEN 1 AND 200
    OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id=auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE)
  THEN RAISE EXCEPTION 'Invalid staff account'; END IF;
  INSERT INTO public.users(id,username,full_name,role) VALUES (profile_key,staff_username,staff_name,staff_role);
  INSERT INTO pigem_private.account_bindings VALUES (auth_user,profile_key);
  RETURN jsonb_build_object('id',profile_key,'username',staff_username,'role',staff_role);
END
$$;
REVOKE ALL ON FUNCTION public.pigem_bind_staff(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_bind_staff(uuid,text,text,text) TO service_role;

CREATE POLICY read_profiles ON public.users FOR SELECT TO authenticated
USING (id=public.pigem_current_profile_id() OR public.pigem_current_role()='admin'
  OR (public.pigem_current_role()='manager' AND role IN ('agent','manager')) OR
     (public.pigem_current_role()='agent' AND role IN ('agent','manager')));
GRANT SELECT (id,username,full_name,role,email,phone,active,activated,agree_offers,avatar_url,intro,created_at)
  ON public.users TO authenticated;
COMMIT;
