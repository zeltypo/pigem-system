-- Fresh Supabase database only. Use an empty project.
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
  avatar_url          TEXT,
  intro               TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_username ON public.users (username);
CREATE UNIQUE INDEX idx_users_username_lower ON public.users (lower(username));
CREATE UNIQUE INDEX idx_users_single_admin ON public.users (role) WHERE role = 'admin';
CREATE INDEX idx_users_role ON public.users (role);


CREATE TABLE public.plans (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  speed    INTEGER NOT NULL,          -- Speed in Mbps (e.g., 100, 300, 500)
  price    NUMERIC(10, 2) NOT NULL,   -- Monthly price in PHP (e.g., 1000.00)
  tag      TEXT DEFAULT 'Fiber for your home',
  featured BOOLEAN NOT NULL DEFAULT false,
  active   BOOLEAN NOT NULL DEFAULT true
);


CREATE TABLE public.system_settings (
  id                  TEXT PRIMARY KEY,
  ai_enabled          BOOLEAN NOT NULL DEFAULT true,
  maintenance_mode    BOOLEAN NOT NULL DEFAULT false,
  maintenance_message TEXT NOT NULL DEFAULT '',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.website_content (
  id         TEXT PRIMARY KEY,
  data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE TABLE public.agent_links (
  id          BIGSERIAL PRIMARY KEY,
  code        TEXT UNIQUE NOT NULL,
  link_code   TEXT,
  agent_id    TEXT,
  agent_email TEXT,
  agent_name  TEXT,
  note        TEXT DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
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

  status                      TEXT NOT NULL DEFAULT 'Pending Review' CHECK (status IN ('Pending Review','Under Agent Review','Encoding','Approved','Rejected','Needs Correction')),
  correction_note             TEXT,
  correction_fields           JSONB NOT NULL DEFAULT '[]'::jsonb,
  validator_raw_remark        TEXT,
  correction_declined         BOOLEAN NOT NULL DEFAULT false,
  correction_declined_reason  TEXT,
  correction_declined_at      TIMESTAMPTZ,
  last_correction_reminder_at TIMESTAMPTZ,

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
  IF NOT (
    (OLD.status='Pending Review' AND NEW.status='Under Agent Review') OR
    (OLD.status='Pending Review' AND NEW.status='Needs Correction' AND current_user IN ('postgres','service_role') AND NEW.screening->>'auto_correction_sent'='true') OR
    (OLD.status='Under Agent Review' AND NEW.status IN ('Encoding','Needs Correction')) OR
    (OLD.status='Under Agent Review' AND NEW.status='Pending Review' AND
      OLD.assigned_agent IS NOT NULL AND NEW.assigned_agent IS NULL AND current_user IN ('postgres','service_role')) OR
    (OLD.status='Encoding' AND NEW.status IN ('Approved','Rejected','Needs Correction')) OR
    (OLD.status='Needs Correction' AND NEW.status IN ('Pending Review','Under Agent Review','Rejected'))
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
  ('documents',      'documents',      false, 12000000);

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
      'phase',CASE WHEN findings IS NULL THEN 'Manual review needed' WHEN auto_correction THEN 'Correction requested' ELSE 'Ready for agent review' END,
      'auto_correction_sent',auto_correction,'auto_correction_type',CASE WHEN auto_correction THEN 'pigem_screening' ELSE '' END,
      'correction_photo_sides',CASE WHEN auto_correction THEN correction_sides ELSE '[]'::jsonb END,
      'finished_at',now(),'eta_seconds',0,'triage',triage,'route',COALESCE(findings->>'route',''),
      'summary',COALESCE(findings->>'queueSummary','Document check unavailable. Review manually.'),
      'final_recommendation',COALESCE(findings->>'finalRecommendation','Review original documents manually.'),
      'review_recommended',triage<>'green','overall_match',triage='green',
      'Suggested_remark',COALESCE(findings->>'suggestedPoliteRemark',''),
      'browser_check',jsonb_build_object('reader_version',5,'revision',COALESCE(a.corrected_copy->>'submitted_at',to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),'findings',findings)),
    updated_at=now(), status=CASE WHEN auto_correction THEN 'Needs Correction' ELSE a.status END,
    correction_fields=CASE WHEN auto_correction THEN '["id_photo"]'::jsonb ELSE a.correction_fields END,
    correction_note=CASE WHEN auto_correction THEN correction_message ELSE a.correction_note END,
    customer_instruction=CASE WHEN auto_correction THEN correction_message ELSE a.customer_instruction END,
    agent_remarks=CASE WHEN auto_correction THEN correction_message ELSE a.agent_remarks END,
    correction_declined=CASE WHEN auto_correction THEN false ELSE a.correction_declined END,
    ai_result=jsonb_build_object('overall_status',CASE WHEN triage='green' THEN 'Verified' WHEN auto_correction THEN 'Needs Correction' ELSE 'Needs Review' END,'triage',triage,'route',findings->>'route',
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
  IF auto_correction THEN
    INSERT INTO public.notifications(user_id,email,role,title,message,target_tab,target_id)
    VALUES (a.customer_id,COALESCE(a.corrected_copy->>'contact_email',a.email),'customer',
      'Update needed for application '||a.ref_no,correction_message,'tab-apps',a.id);
  END IF;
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
CREATE POLICY public_read ON public.website_content FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY public_system_settings ON public.system_settings FOR SELECT TO anon, authenticated USING (id = 'main');
GRANT SELECT ON public.plans, public.website_content, public.system_settings TO anon, authenticated;

CREATE FUNCTION public.pigem_current_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT public.pigem_actor(auth.uid())->>'role'
$$;
REVOKE ALL ON FUNCTION public.pigem_current_role() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_current_role() TO authenticated;

CREATE POLICY manage_public_content ON public.website_content FOR ALL TO authenticated
USING (id = 'main' AND (SELECT public.pigem_current_role()) = 'manager')
WITH CHECK (id = 'main' AND (SELECT public.pigem_current_role()) = 'manager');
CREATE POLICY manage_public_plans ON public.plans FOR ALL TO authenticated
USING ((SELECT public.pigem_current_role()) = 'manager')
WITH CHECK ((SELECT public.pigem_current_role()) = 'manager');
CREATE POLICY manage_system_settings ON public.system_settings FOR ALL TO authenticated
USING (id = 'main' AND (SELECT public.pigem_current_role()) = 'admin')
WITH CHECK (id = 'main' AND (SELECT public.pigem_current_role()) = 'admin');
GRANT INSERT, UPDATE ON public.website_content, public.plans, public.system_settings TO authenticated;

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
  RETURN FOUND;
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
    true, details || jsonb_build_object('id_image_url',front_key,'id_back_image_url',back_key),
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

CREATE FUNCTION public.pigem_activate_customer(auth_user uuid, chosen_username text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF chosen_username IS NULL OR chosen_username !~ '^[A-Za-z0-9_.]{3,30}$' THEN
    RAISE EXCEPTION 'Invalid username';
  END IF;
  UPDATE public.users AS u SET username = chosen_username, activated = true
  FROM pigem_private.account_bindings b JOIN auth.users a ON a.id = b.auth_user_id
  WHERE b.auth_user_id = auth_user AND a.email_confirmed_at IS NOT NULL AND a.is_anonymous IS NOT TRUE
    AND u.id = b.profile_id AND u.role = 'customer' AND u.active AND NOT u.activated;
  RETURN FOUND;
END
$$;

REVOKE ALL ON FUNCTION public.pigem_submit_application(uuid,jsonb,text,text),
    public.pigem_activate_customer(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_submit_application(uuid,jsonb,text,text),
    public.pigem_activate_customer(uuid,text) TO service_role;

CREATE FUNCTION public.pigem_resubmit(application_key text, changes jsonb, expected_update timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth.uid());
  old_row public.applications;
  form public.applications := jsonb_populate_record(NULL::public.applications, changes);
  result public.applications;
  front_key text;
  back_key text;
BEGIN
  SELECT * INTO old_row FROM public.applications WHERE id = application_key
    AND customer_id = actor->>'id' AND actor->>'role' = 'customer'
    AND status = 'Needs Correction' AND updated_at = expected_update FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This application cannot be resubmitted'; END IF;
  front_key := coalesce(form.id_front_path, old_row.id_front_path);
  back_key := CASE WHEN changes ? 'id_back_path' THEN form.id_back_path ELSE old_row.id_back_path END;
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
REVOKE ALL ON FUNCTION public.pigem_resubmit(text,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_resubmit(text,jsonb,timestamptz) TO authenticated;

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
  provider_ref, provider_remarks, updated_at, ai_log) ON public.applications TO authenticated;

CREATE FUNCTION public.pigem_current_profile_id()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT public.pigem_actor(auth.uid())->>'id'
$$;
REVOKE ALL ON FUNCTION public.pigem_current_profile_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_current_profile_id() TO authenticated;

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
  INSERT INTO public.agent_links (code,agent_id,agent_email,agent_name,note,active)
  VALUES ('REF-' || upper(replace(gen_random_uuid()::text,'-','')), actor->>'id',
    '@' || (actor->>'username'), actor->>'full_name', 'Pending approval', false) RETURNING * INTO new_link;
  RETURN to_jsonb(new_link);
END
$$;

CREATE FUNCTION public.pigem_approve_referral(referral_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF public.pigem_current_role() IS DISTINCT FROM 'manager' THEN RAISE EXCEPTION 'Manager sign-in required'; END IF;
  UPDATE public.agent_links SET active=true,note='Approved' WHERE code=referral_code AND NOT active;
  RETURN FOUND;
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
  public.pigem_release_claim(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pigem_request_referral(), public.pigem_approve_referral(text),
  public.pigem_release_claim(text) TO authenticated;
CREATE POLICY read_referral_links ON public.agent_links FOR SELECT TO authenticated
USING (public.pigem_current_role() IN ('manager','admin') OR agent_id = public.pigem_current_profile_id());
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
GRANT SELECT (id,username,full_name,role,email,phone,active,activated,avatar_url,intro,created_at)
  ON public.users TO authenticated;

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

COMMIT;
