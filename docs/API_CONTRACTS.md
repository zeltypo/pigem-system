# PIGEM API Contracts

**Version:** Batch 1 Frontend Baseline (commit fb3b55b)  
**Source:** `api/index.py`, `db.js`, `schema.sql`  
**Purpose:** Shared contract between Laptop 1 (Frontend) and Laptop 2 (Backend)

---

## Core Endpoints

| Endpoint | Method | Purpose | Frontend Consumer | Auth |
|----------|--------|---------|-------------------|------|
| `/api/applications` | GET/POST | Application CRUD, status transitions | Customer, Agent, Manager, Admin | Role-based |
| `/api/screen` | POST | Trigger AI screening | Agent, Manager, Admin | Role-based |
| `/api/screen-async` | POST | Async screening job | Worker | Service role |
| `/api/notify` | POST | Notification dispatch | All roles | Role-based |
| `/api/verify-captcha` | POST | CAPTCHA verification | Customer, Agent | Public |
| `/api/assets/*` | GET | Logo/banner/image serving | All (public) | Public |
| `/api/site-content` | GET/POST | Website content (CMS) | Manager, Admin | Role-based |
| `/api/plans` | GET | Internet plans | Customer, Manager, Admin | Public/Role |
| `/api/agent-links` | GET/POST | Referral/registration links | Agent, Manager | Role-based |
| `/api/notifications` | GET/PATCH | User notifications | All | Role-based |
| `/api/reports` | GET | Report data | Manager, Admin | Role-based |
| `/api/health` | GET | Health check | Monitoring | Public |

---

## Data Contracts (from `db.js` / `pigemRequest`)

### Applications
```javascript
{
  id: string,
  status: "Pending Review"|"Under Agent Review"|"Encoding"|"Approved"|"Rejected"|"Needs Correction",
  screening: {
    state: "queued"|"layer1_running"|"completed"|"manual_fallback"|"unavailable",
    background_state: "queued"|"running"|"completed"|"failed"|"superseded",
    quality_passed: boolean,
    overall_match: boolean,
    extracted_fields: object,
    ai_remark: string,
    background_findings: object,
    browser_check: object,
    auto_correction_sent: boolean,
    review_recommended: boolean,
    triage: "green"|"yellow"|"red",
    route: string,
    phase: string,
    started_at: ISO8601,
    deadline_at: ISO8601,
    finished_at: ISO8601,
    eta_seconds: number,
    manual_fallback: boolean,
    correction_photo_sides: string[],
    summary: string,
    final_recommendation: string,
    Suggested_remark: string,
    fallback_original_only: boolean
  },
  correction_fields: string[],
  corrected_copy: object,
  original_copy: object,
  original_submission: object,
  referral_code: string, // REF- or INV-
  agent_link_code: string,
  agent_id: string,
  assigned_agent: string,
  assigned_at: ISO8601,
  created_at: ISO8601,
  updated_at: ISO8601,
  form_version_id: number,
  form_snapshot: object,
  custom_answers: object,
  additional_documents: object,
  has_correction: boolean,
  correction_note: string,
  correction_declined: boolean,
  correction_declined_reason: string,
  correction_declined_at: ISO8601,
  last_correction_reminder_at: ISO8601,
  agent_remarks: string,
  provider_ref: string,
  provider_remarks: string,
  customer_instruction: string,
  encoded: boolean,
  encoded_proof: string,
  encoding_proof_url: string,
  id_front_path: string,
  id_back_path: string,
  id_image_url: string,
  id_back_image_url: string,
  cropped_id_path: string,
  id_cropped_url: string,
  id_back_cropped_url: string,
  cropped_id_url: string,
  cropped_back_url: string,
  agree_tu: boolean,
  plan_id: string,
  plan_name: string,
  plan: string,
  ref_no: string,
  reference_no: string,
  full_name: string,
  customer_name: string,
  first_name: string,
  middle_name: string,
  last_name: string,
  birth_date: string,
  phone: string,
  phone_alt: string,
  email: string,
  house_no: string,
  house_suffix: string,
  unit_no: string,
  unit_type: string,
  floor_no: string,
  building_name: string,
  street: string,
  subdivision: string,
  barangay: string,
  city: string,
  province: string,
  landmark: string,
  address_line: string,
  lat: number,
  lng: number,
  latitude: number,
  longitude: number,
  id_type: string,
  id_number: string,
  remarks: string,
  ai_result: object,
  ai_log: object[],
  validator_raw_remark: string
}
```

### Users
```javascript
{
  id: string,
  username: string,
  email: string,
  role: "admin"|"agent"|"manager"|"customer",
  active: boolean,
  activated: boolean,
  agree_offers: boolean, // B-05 consent tracking
  referral_code: string, // Agent's REF- code
  created_at: ISO8601
}
```

### Agent Links
```javascript
{
  code: string, // REF-xxx or INV-xxx
  agent_id: string,
  active: boolean,
  status: "pending"|"accepted"|"declined"|"expired"|"revoked",
  invited_email: string, // for INV- links
  decline_reason: string,
  created_at: ISO8601,
  accepted_at: ISO8601|null
}
```

### Documents
```javascript
{
  id: string,
  application_id: string,
  version: "original"|"corrected"|"additional",
  file_path: string,
  mime_type: string,
  uploaded_at: ISO8601,
  id_type: string,
  id_number: string,
  front_image_url: string,
  back_image_url: string,
  cropped_front_url: string,
  cropped_back_url: string,
  doc_type: string
}
```

### Document Storage Architecture
- **Storage Bucket:** `documents` (private, 12MB limit, JPEG/PNG/WebP only)
- **Upload Categories (path prefixes):**
  - `original/{uuid}/{uuid}.{ext}` — Initial application ID photos (customer upload)
  - `correction/{uuid}/{uuid}.{ext}` — Correction resubmission ID photos (customer upload)
  - `provider-evidence/{uuid}/{uuid}.{ext}` — Encoding proof documents (agent upload via `secureDocumentUpload("provider-evidence", ...)`)
- **Access Control:** `pigem_private.document_bindings` table maps `object_path` → `application_id`. RLS policies enforce role-based access (customer: own original/correction; agent: provider-evidence for assigned apps).

### Screenings
```javascript
{
  application_id: string,
  quality_passed: boolean,
  overall_match: number,
  extracted_fields: object,
  ai_remark: string,
  comparison_result: object,
  created_at: ISO8601
}
```

### Corrections
```javascript
{
  id: string,
  application_id: string,
  issue_note: string,
  status: "pending"|"responded"|"resolved",
  customer_response: string,
  requested_at: ISO8601,
  responded_at: ISO8601|null
}
```

### Provider Updates
```javascript
{
  id: string,
  application_id: string,
  provider_ref: string,
  provider_status: string,
  provider_remark: string,
  customer_instruction: string,
  created_at: ISO8601
}
```

### Notifications
```javascript
{
  id: string,
  user_id: string,
  role: "admin"|"agent"|"manager"|"customer",
  title: string,
  message: string,
  target_tab: string,
  target_id: string,
  event_key: string,
  read: boolean,
  created_at: ISO8601
}
```

### Application Form Versions
```javascript
{
  id: string,
  state: "draft"|"published"|"archived",
  definition: object, // JSONB form schema
  created_at: ISO8601,
  published_at: ISO8601|null
}
```

### Site Announcements
```javascript
{
  id: string,
  state: "draft"|"scheduled"|"published"|"ended"|"archived",
  content: object,
  starts_at: ISO8601|null,
  ends_at: ISO8601|null,
  created_at: ISO8601
}
```

### Site Promotions
```javascript
{
  id: string,
  state: "draft"|"published"|"archived",
  content: object,
  plan_id: string|null,
  starts_at: ISO8601|null,
  ends_at: ISO8601|null,
  created_at: ISO8601
}
```

---

## Frontend Demo Mode Contracts (localStorage)

### Offers (`pigem_offers`)
```javascript
{
  id: "offer-" + timestamp,
  headline: string,
  target: "all"|"website_only"|"test",
  testRecipient: string, // email when target="test"
  body: string,
  status: "draft"|"published"|"archived",
  created_at: ISO8601,
  published_at: ISO8601|null,
  sent_count: number,
  recipient_scope: string // display string
}
```
**Note:** F-12 uses `IS_DEMO_MODE` from `db.js`. `getOffersFromStorage()` / `saveOffersToStorage()` guard with this flag. Backend B-05 will replace with Supabase `offers` table.

### CMS Draft Content
- `cms_draft_home` — Home page draft (banners, promotions, featured, FAQs)
- `cms_draft_about` — About page draft (slides, company, contact, media)
- `cms_draft_footer` — Footer draft (links, social, legal, copyright)
- `cms_draft_announcements` — Announcements draft
- `cms_draft_plans` — Plans draft
- `cms_draft_forms` — Forms draft
**Note:** F-13 uses localStorage for draft persistence. Backend B-04 will replace with versioned `website_content` table and lock mechanism.

---

## Backend RPC Contracts (Supabase)

| Function | Purpose | Frontend Dependency |
|----------|---------|---------------------|
| `pigem_private.queue_application(app_id)` | Queue application for screening | Agent submit, Manager re-screen |
| `pigem_private.record_application_job(app_id, job_type, payload)` | Record async job | Screening worker |
| `pigem_private.application_event(app_id, event_type, metadata)` | Audit trail | All status changes |
| `pigem_request_referral(agent_id, email)` | Create REF- link | Agent referral UI |
| `pigem_approve_referral(code)` | Approve referral link | Manager approval |
| `pigem_set_control(key, value)` | System controls (maintenance, AI screening) | Admin toggles |
| `pigem_send_notification(user_id, title, message, ...)` | Queue notification | Notification dispatch |

---

## Screening Pipeline (Batch 2 — B-07)

```
Quality Gate → Dynamsoft Normalizer → Azure DI IDP → NLP Rules → GPT-5.4 Remarks
     ↓              ↓                    ↓            ↓            ↓
  Pass/Fail    Enhanced image      Extracted      Rule-based   AI recommendation
  (JS/Worker)  (Python)            fields (JSON)  findings     + confidence
```

**Existing Python Modules:** `screening.py`, `extraction.py`, `comparison.py`, `nlp_rules.py`, `gpt_remarks.py`

---

## Authentication & Security

- **CAPTCHA:** reCAPTCHA v2 (site key in `CONFIG.RECAPTCHA_SITE_KEY`, secret in Vercel env). Frontend loads `https://www.google.com/recaptcha/api.js` on apply.html. The v3 terminology in earlier docs was incorrect — implementation uses v2 checkbox/invisible.
- **RLS:** Enabled on all Supabase tables; policies in `schema.sql` migrations
- **RPC Grants:** `EXECUTE` on `pigem_private.*` functions to authenticated roles
- **Role Access:** `PORTAL_ALLOWED_ROLES` per page (`portal-shell.js`)

---

## Configuration Variables (Vercel Environment)

| Variable | Purpose | Frontend Access |
|----------|---------|-----------------|
| `OPENAI_API_KEY` | GPT-5.4 screening model | Admin status panel only |
| `OPENAI_MODEL` | Model identifier (gpt-5.4) | Admin status panel only |
| `RECAPTCHA_SECRET_KEY` | Server-side SiteVerify (v2) | Backend only |
| `LOCATIONIQ_API_KEY` | Address lookup | Backend only |
| `SMTP_USER` / `SMTP_PASSWORD` | Email delivery | Backend only |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Client connection | `db.js` `CONFIG` |
| `SUPABASE_SERVICE_ROLE_KEY` | Admin operations | Backend only |

---

## Application Contact vs Account Verification Separation

**Application Contact (Form Submission):**
- Email field in application form (`email` / `contact_email`) — receives OTP for form submission verification
- Must be `@gmail.com` (enforced client-side and server-side)
- Used for: application status notifications, correction requests, approval/rejection notices
- Stored in `applications.email` and `applications.corrected_copy.contact_email`

**Account Verification (Customer Portal Access):**
- Supabase Auth email (linked via `pigem_private.account_bindings`)
- Customer activates account via email link after application submission
- Username chosen during activation (`pigem_activate_customer`)
- Used for: portal login, notification preferences, linking applications to account
- Stored in `auth.users.email` and `public.users.email`

**Key Distinction:** An application's contact email and the customer's Supabase Auth email *may differ* (though typically same). The application contact email is for application workflow communications. The Supabase Auth email is for account authentication. The `pigem_sign_in_identity` function accepts either username or customer Gmail for login.

## Contract Preservation Rules

1. **No endpoint changes** without coordinated frontend/backend update
2. **Response shapes** must match data contracts above
3. **Error format:** `{ error: string, code?: string, details?: object }`
4. **Pagination:** `?page=N&limit=M` → `{ data: [], total: N, page: N, limit: M }`
5. **Filtering:** `?status=X&search=Y&date_from=Z` — preserve parameter names
6. **Demo mode isolation:** `IS_DEMO_MODE` in `db.js` controls localStorage vs API routing