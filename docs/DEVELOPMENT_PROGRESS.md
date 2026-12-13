# PIGEM Development Progress

## Current State (2026-12-13)

**Branch:** `batch1-frontend`  
**Baseline:** `6271f21`  
**Current HEAD:** `fb3b55b` — checkpoint: preserve Batch 1 frontend WIP through F-13-A1  
**Working Tree:** 12 modified files (CSS, HTML, JS) on top of committed checkpoint; 11 frontend files committed at checkpoint (2468 insertions, 417 deletions)  
**Untracked:** `CLAUDE.md`, `GIT_STATUS.txt`, `docs/`, `OWNER_ACCEPTANCE_CHECKLIST.md`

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
| — | Consolidated Acceptance Testing | High | All above |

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
| (working tree) | 2026-12-13 | Documentation fixes: API_CONTRACTS.md corrected (status values, screening states, reCAPTCHA v2, document storage, contact vs verification); DEVELOPMENT_PROGRESS.md updated; KNOWN_ISSUES.md updated |
| (working tree) | 2026-12-13 | F-13-A2/A3/A4 completed: CMS Announcements CRUD modals, Lock state UI indicators, Draft/Publish workflow controls; F-14 Customer Portal final items verified (password rules, application history, contact verification); all JS syntax PASS; documentation updated |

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

## Next Actions

1. F-13-A1 static verification complete; **runtime validation NOT TESTED**
2. F-14 Customer Portal implementation — **Navigation, Overview, Settings consolidation complete; remaining: verify password rules, application history, contact verification display**
3. F-08 Public Website implementation
4. F-09 Application Form implementation
5. Consolidated acceptance testing (responsive, accessibility, regression)
6. F-13-A2, A3, A4 (CMS announcements CRUD, lock states, draft/publish workflow)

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
4. F-09 Application Form implementation
5. Weekly Reports frontend
6. Encoding Assistance frontend
7. Consolidated acceptance testing