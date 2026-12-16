# PIGEM Development Progress

## Current State (2026-12-13)

**Branch:** `batch1-frontend`
**Baseline:** `6271f21`
**Current HEAD:** `5d50c93` — fix: reCAPTCHA defensive fallback and remove health endpoint dependency
**Working Tree:** Clean (all changes committed)
**Untracked:** `CLAUDE.md`, `GIT_STATUS.txt`, `docs/`, `OWNER_ACCEPTANCE_CHECKLIST.md`

### Batch 1 Status: PROVISIONALLY COMPLETE
Manual frontend acceptance testing deferred until full system integration. Hosted Preview verification confirmed:
- ✅ reCAPTCHA renders correctly using authorized stable branch hostname (deployment-specific hostname was the mismatch)
- ✅ First Admin activation and login succeeded
- ✅ Admin, Manager, and Agent portals are accessible

---

## Work Distribution Decision

**Status:** DEFERRED — Previous proposal to assign Laptop 1 (frontend) and Laptop 2 (backend) is not finalized. Additional frontend development may continue on current laptop before dividing remaining work. Backend assignment will be decided after Batch 1 completion review.

---

## Completed Frontend Requirements (Batch 1)

| ID | Area | Status | Notes |
|----|------|--------|-------|
| F-01 | Portal Shell | ✅ Implemented | Shared header, sidebar, search, notifications, account menu across all 4 roles. `portal-shell.js` initialization. Static verification complete. |
| F-02 | Admin Accounts & Roles | ✅ Implemented | User listing, role assignment, invite/create/disable/delete modals, audit log viewer. Static verification complete. |
| F-03 | Admin Audit & Login Logs | ✅ Implemented | Login history, action audit trail, pagination, search, export. Static verification complete. |
| F-04 | Admin Screening UI | ✅ Implemented | Screening job monitor, quality gates, AI remarks viewer, manual fallback controls. Static verification complete. |
| F-05 | Admin APIs Panel | ✅ Implemented | API health checks, configuration status, endpoint testing, secret masking. Static verification complete. |
| F-06 | Admin Reports & Export | ✅ Implemented | Application reports, agent performance, date-range filters, CSV/PDF export. Static verification complete. |
| F-07 | Encoding Preparation | ✅ Implemented | Agent workspace modal: applicant details, document status, proof upload to `provider-evidence`, provider ref, quick actions. Static verification complete. |
| F-11 | Manager Workspace | ✅ Provisionally implemented | Navigation restructure (3 Agent Management subnavs), Referral Links (REF-), Registration Links (INV-), Overview clickable headings, Report search/filter/reset, Calendar pagination. **Runtime acceptance pending.** |
| F-12 | Offers Management | ✅ Provisionally implemented (through F-12-C3) | Draft/Published tabs, localStorage demo mode, search/filter/pagination, Select/Select All with live counts, bulk delete confirmations, preview (See Details), publish disabled with Batch 2 notice. **Runtime acceptance pending.** |
| F-13-A1 | CMS Restoration | ✅ Provisionally implemented with static verification | Banner upload/preview restored (Home tab), slide editors (cms-home-slides, cms-about-slides), media assets (logos, clients, vehicles, permits in About tab), FAQ editor in Home tab, Preview Website tab, Manager maintenance controls removed (Admin only). Static fixes applied: `saveBannersCms()`/`cancelBannerEdits()` target new tab structure; `dash-ui.js` notification routing updated. **Runtime verification pending.** |
| F-13-A2 | CMS Announcements & Maintenance CRUD | ✅ Implemented (UI + localStorage simulation) | Create/Edit/View modals, state transitions (draft→scheduled→published→ended→archived), all actions labeled "Requires Batch 2 backend" with localStorage persistence. Error handling added. **Backend integration deferred to B-04.** |
| F-13-A3 | CMS Lock State UI Placeholders | ✅ Implemented | 🔒 lock indicators on CMS nav tabs when `cms_locked[tabId]` is true, tooltip explains atomic publication lock (Batch 2), `updateAllCmsLockIndicators()` called on CMS tab show. |
| F-13-A4 | CMS Draft/Publish Workflow UI | ✅ Implemented (UI + localStorage simulation) | Global "Save All Drafts" / "Publish Changes" / "Discard Drafts" in Announcements tab — all labeled as localStorage simulations requiring Batch 2 (B-04), version tracking (`cms_draft_version`, `cms_live_version`), draft changes indicator, Publish disabled when locked. Error handling added. |
| F-14 | Customer Portal | ✅ Complete | Navigation: Removed Calendar sidebar entry, consolidated My Account into Settings. Overview: Removed calendar widget, added Quick Actions panel. Settings: Consolidated Contact Verification, Notifications & Appearance. Password: per-field toggles, mismatch hidden while confirm empty, validation on input, submit blocked on mismatch. Application history timeline. **Runtime acceptance pending.** |
| F-08 | Public Website | ✅ Implemented (static verification) | index.html, about.html, privacy.html, login.html, activate.html with slider, plans grid, FAQ accordion, client/vehicle/permit strips, responsive mobile menu, conditional CMS-driven sections. **Runtime acceptance pending.** |
| F-09 | Application Form | ✅ Implemented (static verification) | apply.html with 6 panels (Plan, Personal, Contact, Location, ID Photos, Declaration), map integration, ID quality checks, phone transfer QR, OTP flow, reCAPTCHA v2, guest flow. **Runtime acceptance pending.** |
| F-10 | Agent Workspace | ✅ Implemented (static verification) | agent.html with Overview, Application queues (7 tabs), Reports, Calendar, Settings drawer. agent.js with workspace logic, encoding prep, weekly report validation. **Runtime acceptance pending.** |
| — | Weekly Reports Frontend — ISO Week Validation | ✅ Implemented | `hasIsoWeek53(year)` correctly identifies years with 53 ISO weeks. `getIsoWeekRange()` rejects week 53 for years without it. UI validation added via `onWeekInputChange()` in Manager, Agent, Admin reports with inline error messages. |
| — | Documentation Fixes | ✅ Implemented | API_CONTRACTS.md corrected: application status values, screening states, reCAPTCHA v2 (not v3), document storage bucket vs provider-evidence category, application contact vs account verification separation. KI-010 through KI-013 documented. |

---

## Pending Frontend Requirements (Batch 1)

| ID | Area | Priority | Dependencies |
|----|------|----------|--------------|
| F-08 | Public Website | High | F-13 CMS content — **Static implementation complete, runtime pending** |
| F-09 | Application Form | High | B-06 (form versioning) — **Static implementation complete, runtime pending** |
| F-10 | Agent Workspace | High | — **Static implementation complete, runtime pending** |
| — | Weekly Reports Frontend | Medium | F-11 Reports, B-07 — **ISO week validation complete** |
| — | Encoding Assistance Frontend | Medium | F-07 Agent workspace — **Encoding Preparation workspace verified** |
| — | Consolidated Acceptance Testing | High | All above — **Deferred until full system integration** |

## Outstanding Issues (Recorded for Batch 2 Resolution)

| Issue | Area | Severity | Notes |
|-------|------|----------|-------|
| Missing website and portal logo assets | F-08/F-13 | Medium | Assets not deployed to Preview Supabase Storage |
| Admin dashboard refresh failure | F-04/F-05 | High | Dashboard data not loading on refresh |
| Unavailable technical activity and calendar data | F-03/F-11 | Medium | API endpoints return empty/no data |
| Manager assigned applications stuck in loading | F-11 | High | Application queue tabs not rendering data |
| Agent overview showing dev-stage dependency messages | F-10 | Medium | UI shows placeholder/development text |
| Email verification: "Couldn't send the code. Try again." | F-05/B-05 | High | Gmail/Textbee integration not configured in Preview |

---

## Backend Requirements (Batch 2 — Preserved Original Mapping)

| ID | Requirement | Schema Dependencies |
|----|-------------|---------------------|
| B-01 | Application workflow and status transitions | `applications`, `screening_jobs`, `screening_events` |
| B-02 | Agent referral and Customer ownership | `agent_links`, `applications.referral_code` |
| B-03 | Staff registration and invitations | `users`, `agent_links` (INV- codes) |
| B-04 | CMS, ISP, plans and application forms | `website_content`, `application_form_versions`, `plans` |
| B-05 | Authentication and guest application | `users`, `sessions`, CAPTCHA |
| B-06 | Notifications, Gmail and SMS | `notifications`, `notification_outbox`, `notification_deliveries` |
| B-07 | AI screening, image enhancement, OCR and comparison | `screening` JSONB, `documents`, external APIs |
| B-08 | Database consistency, security and cleanup | RLS, RPC grants, migrations |

---

## Checkpoint History

| Commit | Date | Description |
|--------|------|-------------|
| 6271f21 | 2026-12-11 | Prepare PIGEM release candidate (baseline) |
| fb3b55b | 2026-12-12 | checkpoint: preserve Batch 1 frontend WIP through F-13-A1 |
| 0724fd3 | 2026-12-13 | fix: reCAPTCHA site key fallback and remove health endpoint dependency |
| 5d50c93 | 2026-12-13 | fix: reCAPTCHA defensive fallback and remove health endpoint dependency (Production key 6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq) |
| (working tree) | 2026-12-13 | Documentation updates: KI-014 resolved (reCAPTCHA hostname authorization confirmed); DEVELOPMENT_PROGRESS.md updated with Batch 1 provisional completion, outstanding issues, Batch 2 sequence; Batch 1 manual acceptance deferred |

---

## F-13-A1 Validation Results (2026-12-12)

### Restored DOM IDs Verified
- `cms-home-slides`, `cms-about-slides` — Hero slide editors (Home & About tabs)
- `cms-hero-slide-count` — Slide count selector
- `cms-local-banners`, `cms-upload-banner-file`, `cms-banners-msg` — Banner upload/preview
- `cms-clients-gallery`, `cms-vehicles-gallery`, `cms-permits-gallery` — Media strips (About tab)
- `cms-upload-logo-file`, `cms-logo-preview`, `cms-active-logo`, `cms-dark-logo-preview`, `cms-active-dark-logo` — Logo selectors
- `cms-upload-client-file`, `cms-upload-vehicle-file`, `cms-upload-permit-file` — Asset uploads
- `cms-faqs-list`, `cms-faqs-msg` — FAQ editor (Home tab)

### Fixes Applied
1. **`saveBannersCms()`** — Updated from `tab-cms-banners` to `tab-cms-home`; `onSaved` callback now updates both `#cms-home-slides` and `#cms-about-slides` published state
2. **`cancelBannerEdits()`** — Now iterates both Home and About slide editors; resets selections in both
3. **`dash-ui.js` notification routing** — Manager "maintenance/website" notifications now route to `cms-announcements` (was `tab-cms-banners`)

### Verification
- ✅ `node --check web/js/manager.js` — PASS
- ✅ `node --check web/js/dash-ui.js` — PASS
- ✅ All restored DOM IDs present in `manager.html`
- ✅ `cms-maint-bar` simplified (Preview link + Manage announcements only; no maintenance toggle)
- ✅ `refreshBannerPreviews()` works across both Home and About editors (static source inspection)
- ⚠️ Runtime testing NOT TESTED — no testing infrastructure available. Static verification only.

---

## F-13-A2/A3/A4 Validation Results (2026-12-13)

### Features Implemented

#### F-13-A2: CMS Announcements & Maintenance CRUD
- **Create Announcement**: `createNewAnnouncement()` — generates new ID, adds to `c.announcements`, opens editor modal
- **Edit/View Announcement**: `openCmsAnnouncementEditor(id)` — modal with title, type, description, link, publish/end dates; read-only for published/ended/archived states
- **Save Draft**: `saveCmsAnnouncementDraft(id)` — persists changes to localStorage via `saveSiteContent()`, try/catch error handling, success message notes "(localStorage). Backend sync requires Batch 2."
- **State Transitions**: `cmsAnnouncementAction(action, id)` handles (all labeled as localStorage simulations requiring Batch 2 backend):
  - `publish` — draft/scheduled → published (sets `publish_at`)
  - `schedule` — draft → scheduled (requires `publish_at`)
  - `end` — published/scheduled → ended (sets `end_at`)
  - `archive` — ended/draft → archived
  - `preview` — placeholder alert (Batch 2 backend)
  - `start_maintenance` — placeholder alert (Batch 2 backend)
- **Toolbar**: Status filter (All/Draft/Scheduled/Published/Ended/Archived), rows per page
- **List Rendering**: State badges, action buttons per state (Edit, Publish, Schedule, End, Archive, Preview)

#### F-13-A3: CMS Lock State UI Placeholders
- **Lock Indicator**: `renderCmsLockIndicator(tabId)` adds 🔒 emoji with tooltip "Content locked for atomic publication (Batch 2)" to CMS nav buttons
- **Lock Source**: Reads `c.cms_locked[tabId]` from site content (set by Admin/Batch 2 backend)
- **Auto-update**: `updateAllCmsLockIndicators()` called in `showTab()` for all CMS tabs
- **CSS**: `.cms-lock-indicator` class with hover effect, dark theme support

#### F-13-A4: CMS Draft/Publish Workflow UI
- **Publish Controls**: `renderCmsPublishControls()` renders in Announcements tab (`#cms-publish-controls`)
  - Shows draft version (`cms_draft_version`) and live version (`cms_live_version`)
  - "Save All Drafts" — calls all tab save functions with individual try/catch, aggregates results, increments `cms_draft_version`, labeled as localStorage simulation
  - "Publish Changes" — sets `cms_live_version = cms_draft_version`, records `cms_last_published`, labeled "localStorage version bump — atomic publication requires Batch 2 (B-04)"
  - "Discard Drafts" — reverts `cms_draft_version` to live, reloads editors, labeled as localStorage simulation
  - Disabled when `cms_locked` has any true values (shows 🔒 Locked badge)
- **Draft Changes Indicator**: Shows notice when `cms_draft_version !== cms_live_version`
- **Version Tracking**: `cms_draft_version`, `cms_live_version`, `cms_last_published` in site content
- **Error Handling**: All three functions use try/catch and report failures via `showMsg`

### Verification
- ✅ `node --check web/js/manager.js` — PASS
- ✅ `node --check web/js/dash-ui.js` — PASS
- ✅ `node --check web/js/agent.js` — PASS
- ✅ `node --check web/js/admin.js` — PASS
- ✅ `node --check web/js/customer.js` — PASS
- ✅ `node --check web/js/secure-access.js` — PASS
- ✅ `node --check web/js/portal-shell.js` — PASS
- ✅ `node --check web/js/application-workspace.js` — PASS
- ✅ `node --check web/js/home.js` — PASS
- ✅ `node --check web/js/site-content.js` — PASS
- ✅ `node --check web/js/config.js` — PASS
- ✅ `node --check web/js/apply.js` — PASS
- ✅ `node --check web/js/guest-application.js` — PASS
- ✅ `node --check web/js/phone-transfer.js` — PASS
- ✅ New DOM IDs: `cms-publish-controls`, `cms-ann-title`, `cms-ann-type`, `cms-ann-desc`, `cms-ann-link`, `cms-ann-publish-date`, `cms-ann-end-date`, `cms-ann-editor-msg` present in generated modals
- ✅ CSS additions: `.cms-lock-indicator`, `#cms-publish-controls .ui-toolbar`, `.cms-ann-record` in `components.css`
- ✅ Lock indicators integrate with existing `showTab()` flow
- ✅ Publish controls use existing `saveSiteContent()` / `getSiteContent()` persistence with error handling
- ⚠️ Runtime testing NOT TESTED — no testing infrastructure available. Static verification only.
- ⚠️ All announcement state transitions and publish workflow actions are localStorage simulations — **not production-ready without Batch 2 backend (B-04)**

---

## Next Actions (Batch 2 — Backend Development)

**Strategy:** Proceed to Batch 2 backend development using original approved B-01 through B-08 scope and mock defense requirements. Preserve completed frontend functionality and integrate all remaining backend features properly. Prioritize accurate AI-assisted screening results, reliable application workflows, data integrity, and security.

Perform necessary local technical verification during development, but do not require the owner to conduct incremental manual testing. Prepare for one comprehensive final acceptance testing session after all development, integration, optimization, and final configuration are complete.

### Batch 2 Implementation Sequence (B-01 through B-08)

| Phase | Backend Requirement | Key Deliverables | Integration Points |
|-------|---------------------|------------------|-------------------|
| **1** | **B-05: Authentication & Guest Application** | Supabase Auth config, email/password, magic links, guest flow, CAPTCHA verification (`access.py`), session management | F-09 Apply, F-10 Agent, F-14 Customer login/registration |
| **2** | **B-01: Application Workflow & Status Transitions** | Status state machine (Pending Review → Under Agent Review → Encoding → Approved/Rejected/Needs Correction), screening job orchestration, status change RPCs | F-09 Apply submission, F-10 Agent queues, F-11 Manager overview |
| **3** | **B-07: AI Screening, Image Enhancement, OCR & Comparison** | OpenAI screening pipeline (Quality Gate → Dynamsoft → Azure DI → NLP Rules → GPT-5.4 Remarks), image enhancement, document comparison, result persistence | F-04 Admin Screening UI, F-07 Encoding prep, F-10 Agent review |
| **4** | **B-02: Agent Referral & Customer Ownership** | Referral link generation (REF-), registration links (INV-), attribution tracking, commission logic | F-11 Manager Agent Management (Referral/Registration Links tabs) |
| **5** | **B-03: Staff Registration & Invitations** | Admin invite flow, agent registration, role assignment, email verification | F-02 Admin Accounts, F-11 Manager Registration Links |
| **6** | **B-04: CMS, ISP, Plans & Application Forms** | `website_content` atomic publish, form versioning, plans CRUD, lock/unlock RPC | F-13 CMS (all tabs), F-08 Public Website, F-09 Apply form versioning |
| **7** | **B-06: Notifications, Gmail & SMS** | Notification outbox, delivery tracking, Gmail API, Textbee SMS, email templates, consent handling | F-12 Offers publish, F-14 Customer notifications, F-10 Agent alerts |
| **8** | **B-08: Database Consistency, Security & Cleanup** | RLS policies, RPC grants, migration scripts, audit triggers, data retention, backup verification | All — production hardening |

### Release Preparation (Post-Batch 2)
- Final Supabase installation and migration scripts
- Vercel configuration (functions, rewrites, env vars)
- Gmail, Textbee, OpenAI, Azure OCR, reCAPTCHA credentials
- Storage assets (logos, clients, vehicles, permits)
- Worker configuration (screening queue, notifications)
- Environment variables (Preview + Production isolation)
- Vercel Functions Storage optimization
- Clean repository: remove obsolete code, temp messages, dev artifacts; preserve tests, security controls, docs, Git checkpoints

---

## Checkpoint: ISO Week Validation & Encoding Preparation Verification (2026-12-13)

### Files Modified
- `web/js/dash-ui.js` — Added `validateIsoWeek()`, `getMaxWeekString()`, updated `getIsoWeekRange()` documentation
- `web/js/manager.js` — Added `onWeekInputChange()` for weekly report validation
- `web/js/agent.js` — Added `onWeekInputChange()`; updated `onEncodingPrepProofPick()` to use `PIGEM_CONFIG` limits
- `web/js/admin.js` — Added `onWeekInputChange()` for weekly report validation
- `web/html/manager.html` — Added validation error element for week input
- `web/html/agent.html` — Added validation error element for week input
- `web/html/admin.html` — Added validation error element for week input
- `web/css/components.css` — Added `.validation-error` styling
- `web/js/secure-access.js` — Exposed `PIGEM_DOCUMENT_LIMIT`, `PIGEM_PHONE_TRANSFER_LIMIT`, `PIGEM_IMAGE_MIME` globals

### Verification
- ✅ `node --check` on all 8 modified JS files — PASS
- ✅ `hasIsoWeek53(year)` correctly implements ISO 8601 week 53 rule (Jan 1 is Thursday, or Wednesday in leap year)
- ✅ `getIsoWeekRange()` rejects week 53 for years without it (2025, 2027 have 52 weeks; 2026 has 53)
- ✅ Encoding Preparation uses `secureDocumentUpload("provider-evidence", ...)` — private storage path
- ✅ Client-side validation in encoding prep now uses same `PIGEM_CONFIG` limits as secure upload

---

## Checkpoint: B-02 Agent Referral & Customer Ownership Backend (2026-12-13)

### Files Modified
- `schema.sql` — Extended `public.agent_links` table with `link_type`, `invited_email`, `invite_status`, `decline_reason`, `approved_at`, `approved_by`, `expires_at` columns. Updated `pigem_request_referral()` and `pigem_approve_referral()` to use new columns. Added new functions: `pigem_create_invitation()`, `pigem_resend_invitation()`, `pigem_revoke_invitation()`, `pigem_accept_invitation()`. Updated grants and policies.
- `api/index.py` — Added B-02 API endpoints:
  - `POST /api/agent/referral-link` — Agent requests referral link (REF-)
  - `POST /api/agent/referral-link/approve` — Manager approves referral link
  - `GET /api/agent/referral-links` — List referral links (agent sees own, manager/admin sees all)
  - `POST /api/agent/registration-link` — Manager creates invitation link (INV-)
  - `POST /api/agent/registration-link/resend` — Resend invitation
  - `POST /api/agent/registration-link/revoke` — Revoke pending invitation
  - `POST /api/agent/registration-link/accept` — Agent accepts invitation (creates account)
  - `GET /api/agent/registration-links` — List invitation links (manager/admin)
  - `GET /api/agent/referral-attribution` — Referral attribution tracking with application counts by status

### Verification
- ✅ `python3 -m py_compile` on all API modules — PASS
- ✅ `node --check` on all JS modules — PASS
- ✅ Schema changes maintain backward compatibility (REF- links unchanged, INV- links added)
- ✅ RLS policies updated for invitation link access by invited email
- ✅ Role-based access control: agents can request/see referral links; managers/admins can approve, create/manage invitations, view attribution

---

## Checkpoint: B-02 Agent Referral & Customer Ownership + B-03 Staff Registration & Invitations Backend (2026-12-13) — Provisionally Implemented

### Files Modified (Cumulative B-02 + B-03)
- `schema.sql` — Extended `public.agent_links` with `link_type` ('referral'|'invitation'), `invited_email`, `invited_name`, `invite_status` ('pending'|'accepted'|'declined'|'expired'|'revoked'), `decline_reason`, `approved_at`, `approved_by`, `expires_at`. Updated `pigem_request_referral()` (removed 90-day expiration), `pigem_approve_referral()` (tracks approval). Added `pigem_create_invitation()`, `pigem_resend_invitation()`, `pigem_revoke_invitation()`, `pigem_bind_invitation(auth_user, invitation_id, staff_username, staff_name)` — uses existing Supabase Auth + `pigem_bind_staff` architecture. Grants: `pigem_bind_invitation` EXECUTE to `service_role` only; other invitation RPCs to `authenticated`. RLS policy allows invited email to read own invitation.
- `api/index.py` — B-02/B-03 endpoints:
  - `POST /api/agent/referral-link` — Agent requests REF- link
  - `POST /api/agent/referral-link/approve` — Manager approves REF- link
  - `GET /api/agent/referral-links` — List REF- links (agent: own; manager/admin: all)
  - `POST /api/agent/registration-link` — Manager creates INV- link
  - `POST /api/agent/registration-link/resend` — Resend INV- link (extends expiry 7 days)
  - `POST /api/agent/registration-link/revoke` — Revoke pending INV- link
  - `POST /api/agent/invitation/complete` — Completes invitation registration using verified Supabase Auth identity (access token). Flow: Manager creates INV- → Invitee signs up via Supabase Auth OTP email verification → Invitee signs in → Invitee calls completion with code + username → Backend binds verified Auth identity via `pigem_bind_invitation`
  - `GET /api/agent/registration-links` — List INV- links (manager/admin)
  - `GET /api/agent/referral-attribution` — Attribution tracking with app counts by status

### Verification Status

| Component | Syntax Check | Code Review | Functional Test |
|-----------|--------------|-------------|-----------------|
| Schema (DDL + RPCs) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| API endpoints | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires integration test |
| Invitation flow (RPC + API) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| `pigem_bind_invitation` security (service_role only) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| Backward compatibility (REF- links) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| B-01 status updates | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |

### Known Gaps / Blockers
1. **No live Supabase DB connection** — All schema and RPC changes are syntax-verified and logic-reviewed only. Functional verification requires isolated local Supabase instance or Preview deployment (not performed per constraints).
2. **Invitation OTP flow** — Relies on `access.auth_request("otp", ...)` for signup and `access.auth_request("verify", {"type": "signup", ...})` for verification. Contract with Supabase Auth API assumed correct based on existing patterns in `applications.request_code()` and `verified_contacts.py`; not independently tested.
3. **F-11 Manager Agent Management tabs** — Backend endpoints ready; UI exists in `manager.js` / `manager.html` (Referral Links, Registration Links tabs) but requires backend integration testing (Batch 1 item, tracked separately).
4. **Commission logic (B-02)** — Deferred; not in approved scope for B-02/B-03.

---

## Next Actions (Batch 2 — Continuing)

**B-04: CMS, ISP, Plans & Application Forms** — `website_content` atomic publish, form versioning, plans CRUD, lock/unlock RPC. Integration: F-13 CMS (all tabs), F-08 Public Website, F-09 Apply form versioning.
5. Weekly Reports frontend
6. Encoding Assistance frontend
7. Consolidated acceptance testing

---

## Checkpoint: B-04 CMS Schema & API — Provisionally Implemented (2026-12-14)

### Files Modified
- `schema.sql` — Added `public.jsonb_deep_merge(target jsonb, source jsonb)` immutable helper. Added three CMS RPCs:
  - `pigem_edit_website_draft(auth_user uuid, patch jsonb)` — Initializes draft from published `data` if empty; deep-merges partial edits; rejects if locked by another manager/admin
  - `pigem_lock_website(auth_user uuid, lock boolean)` — Locks/unlocks content; enforces ownership on unlock (only lock owner can unlock)
  - `pigem_publish_website(auth_user uuid)` — Atomic publish: moves `draft_data` → `data`, clears draft, releases lock, logs to `system_logs`; returns false if no draft or locked by another user
  - All RPCs: explicit null/missing actor rejection, role enforcement (manager/admin only), lock conflict raises `ERRCODE = '55P03'`
  - GRANT EXECUTE restricted to `service_role` only
  - Table-level `SELECT` on `website_content` revoked from `PUBLIC, anon, authenticated`; column-level `GRANT SELECT (data)` only — prevents public access to `draft_data`, `locked`, `locked_by`, `locked_at`
- `api/site_content.py` — New endpoints under `/api/content`:
  - `GET /website` — Returns full content row including draft_data, lock state (manager/admin only)
  - `POST /website/draft` — Accepts `{draft_data: {...}}`, calls `pigem_edit_website_draft`
  - `POST /website/lock` — Accepts `{lock: true|false}`, calls `pigem_lock_website`
  - `POST /website/publish` — Calls `pigem_publish_website`, returns `{published: true}`

### Verification Status

| Component | Syntax Check | Code Review | Functional Test |
|-----------|--------------|-------------|-----------------|
| `jsonb_deep_merge` helper | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| `pigem_edit_website_draft` RPC | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| `pigem_lock_website` RPC | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| `pigem_publish_website` RPC | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| API endpoints (4 new) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires integration test |
| RLS / column grants | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| API contract compatibility (`GET /public` unchanged) | ✅ PASS | ✅ Reviewed | ⬜ Unverified |

### Known Gaps / Blockers (B-04)
1. **No live Supabase DB connection** — All schema, RPC, and API changes are syntax-verified and logic-reviewed only. Functional verification requires isolated local Supabase instance or Preview deployment (not performed per constraints).
2. **Explicit null-role rejection & JSON payload validation** — RPCs reject null actors with `ERRCODE = '42501'`, but full payload validation (e.g., `patch` structure, `draft_data` object shape) not implemented; deferred to integration testing.
3. **Frontend integration** — F-13-A3 lock indicators (`c.cms_locked[tabId]`) and F-13-A4 "Publish Changes" button exist in frontend but are localStorage simulations; wiring to new `/api/content/website/*` endpoints pending.
4. **Discard functionality** — No API endpoint for discarding draft changes (reverting `draft_data` to `data`); frontend "Discard Drafts" currently localStorage-only.
5. **Draft privacy** — Column-level grant `SELECT (data)` prevents `draft_data`/`locked` exposure to public; however, legacy `manage_public_content` RLS policy grants `ALL` to authenticated managers, which includes `draft_data` — acceptable for managers, but verify no leakage via `GET /public` (uses `service_role`).
6. **Legacy write-path security** — Existing `manage_public_content` policy allows manager `UPDATE` on full row; ensure new lock/publish flow does not introduce race conditions with direct `UPDATE` (e.g., manager could bypass lock via direct Supabase client).
7. **SQL functional testing** — All RPCs untested against live PostgreSQL; parameter types, error codes, and transaction behavior need validation.

### Verification
- ✅ `python3 -m py_compile api/site_content.py` — PASS
- ✅ `node --check` on all `web/js/*.js` — PASS (14 modules)
- ✅ Schema syntax reviewed — helper function and three RPCs correctly defined with proper grants

---

## Checkpoint: B-04 CMS Security Corrections — Implemented (2026-12-17)

### Files Modified
- `schema.sql`:
  - Fixed null-role authorization bypass in three RPCs (`pigem_edit_website_draft`, `pigem_lock_website`, `pigem_publish_website`) — changed `actor->>'role' NOT IN (...)` to `COALESCE(actor->>'role', '') NOT IN (...)` at lines 1602, 1631, 1657
  - Strengthened `manage_public_content` RLS policy — added lock ownership enforcement to USING/WITH CHECK clauses: `(locked IS NOT TRUE OR locked_by = (SELECT public.pigem_current_profile_id()))`
  - Removed `website_content` from line 781 GRANT (now only `plans, system_settings`)
  - Added `pigem_discard_website_draft(auth_user uuid)` RPC with:
    - Null-safe authentication and role authorization
    - FOR UPDATE row lock for concurrency
    - Lock ownership enforcement (rejects if locked by another user, ERRCODE 55P03)
    - Case 1: No draft + lock owned by caller → releases lock, logs, returns true
    - Case 2: Draft exists → clears draft_data, releases lock, logs, returns true
    - Case 3: No draft, no lock owned → returns false
    - Audit logging to `system_logs` for both discard and lock-release actions
  - GRANT EXECUTE on `pigem_discard_website_draft` to `service_role` only
- `api/site_content.py`:
  - Added `POST /api/content/website/discard` endpoint — calls `pigem_discard_website_draft`, returns `{discarded: true}` or 409
- `web/js/manager.js`:
  - Rewired `discardAllCmsDrafts()` to call new API endpoint instead of localStorage simulation
  - On success: syncs localStorage draft version to live version, reloads editors, shows success message
  - On error: shows error message, does not modify localStorage

### Verification Status

| Component | Syntax Check | Code Review | Functional Test |
|-----------|--------------|-------------|-----------------|
| Null-role fixes (3 RPCs) | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| Strengthened RLS policy | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| `pigem_discard_website_draft` RPC | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires live DB |
| Discard API endpoint | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires integration test |
| Frontend discard wiring | ✅ PASS | ✅ Reviewed | ⬜ Unverified — requires integration test |

### Remaining Gaps / Blockers (B-04)
1. **No live Supabase DB connection** — All schema, RPC, and API changes are syntax-verified and logic-reviewed only. Functional verification requires isolated local Supabase instance or Preview deployment (not performed per constraints).
2. **Frontend integration (other CMS tabs)** — F-13-A3 lock indicators and F-13-A4 "Save All Drafts"/"Publish Changes" still use localStorage simulation; wiring to `/api/content/website/draft`, `/lock`, `/publish` pending.
3. **SQL functional testing** — All RPCs untested against live PostgreSQL; parameter types, error codes, and transaction behavior need validation.
4. **Concurrent edit semantics** — Deep-merge is last-write-wins; no optimistic locking (no `draft_version` column). Documented as known behavior.

### Verification
- ✅ `python3 -m py_compile api/site_content.py` — PASS
- ✅ `node --check web/js/manager.js` — PASS
- ✅ `grep -n "COALESCE(actor->>'role'" schema.sql` — 4 matches (3 CMS RPCs + discard RPC)
- ✅ `grep -A 12 "CREATE POLICY manage_public_content" schema.sql` — lock ownership in USING/WITH CHECK
- ✅ `grep -n "pigem_discard_website_draft" schema.sql` — 3 matches (CREATE, REVOKE, GRANT)
- ✅ `grep -n "discard_website_draft" api/site_content.py` — 1 match (endpoint)
- ✅ `git diff schema.sql api/site_content.py web/js/manager.js` — only intended changes