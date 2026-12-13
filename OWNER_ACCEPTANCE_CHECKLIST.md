# PIGEM Batch 1 Frontend — Owner Acceptance Checklist

**Branch:** `batch1-frontend`  
**Baseline:** `6271f21`  
**Checkpoint:** Current working tree (uncommitted changes on top of `fb3b55b`)  
**Date:** 2026-12-13  
**Latest Update:** F-13-A2/A3/A4 completed (CMS Announcements CRUD, Lock states, Draft/Publish workflow), F-14 Customer Portal final items verified, all JS syntax PASS, documentation updated

---

## ✅ Completed Frontend Requirements (Static Verification)

| ID | Area | Status | Evidence |
|----|------|--------|----------|
| F-01 | Portal Shell | ✅ Implemented | Shared header, sidebar, search, notifications, account menu across all roles (Customer, Agent, Manager, Admin). `portal-shell.js` initialization. |
| F-02 | Admin Accounts & Roles | ✅ Implemented | Admin tab: user listing, role assignment, invite/create/disable/delete modals, audit log viewer. |
| F-03 | Admin Audit & Login Logs | ✅ Implemented | Admin tab: login history, action audit trail, pagination, search, export. |
| F-04 | Admin Screening UI | ✅ Implemented | Admin tab: screening job monitor, quality gates, AI remarks viewer, manual fallback controls. |
| F-05 | Admin APIs Panel | ✅ Implemented | Admin tab: API health checks, configuration status, endpoint testing, secret masking. |
| F-06 | Admin Reports & Export | ✅ Implemented | Admin tab: application reports, agent performance, date-range filters, CSV/PDF export. |
| F-07 | Encoding Preparation | ✅ Implemented | Agent workspace: modal with applicant details, document status, proof upload to `provider-evidence`, provider ref, quick actions. |
| F-11 | Manager Workspace | ✅ Implemented | Navigation restructure (Agent Management → 3 subnavs), Referral Links (REF-), Registration Links (INV-), Overview clickable headings, Report search/filter/reset, Calendar pagination |
| F-12 | Offers Management | ✅ Implemented (F-12-C3) | Draft/Published tabs, localStorage demo mode, search/filter/pagination, Select/Select All with live counts, bulk delete confirmations, preview (See Details), publish disabled with Batch 2 notice |
| F-13-A1 | CMS Restoration | ✅ Implemented | Banner upload/preview (Home tab), slide editors (Home/About), media assets (logos, clients, vehicles, permits), FAQ editor (Home tab), Preview Website tab, Manager maintenance controls removed |
| F-13-A2 | CMS Announcements & Maintenance CRUD | ✅ Implemented (UI + localStorage simulation) | Create/Edit/View modals, state transitions (draft→scheduled→published→ended→archived), Publish/Schedule/End/Archive/Preview actions labeled "Requires Batch 2 backend", toolbar with status filter & pagination, localStorage persistence |
| F-13-A3 | CMS Lock State UI Placeholders | ✅ Implemented | 🔒 lock indicators on CMS nav tabs when `cms_locked[tabId]` true, tooltip "Content locked for atomic publication (Batch 2)", `updateAllCmsLockIndicators()` on tab show |
| F-13-A4 | CMS Draft/Publish Workflow UI | ✅ Implemented (UI + localStorage simulation) | Global "Save All Drafts"/"Publish Changes"/"Discard Drafts" in Announcements tab — all labeled as localStorage simulations requiring Batch 2 (B-04), version tracking (`cms_draft_version`, `cms_live_version`), draft changes indicator, Publish disabled when locked |
| F-14 | Customer Portal | ✅ Complete | Navigation: Overview, My Applications, New Application, Notifications, Settings (no Calendar, no My Account). Overview: Quick Actions panel. Settings: Consolidated Contact Verification, Notifications & Appearance. Password: per-field toggles, mismatch hidden while confirm empty, validation on input, submit blocked on mismatch. Application history timeline in detail view. |
| F-08 | Public Website | ✅ Implemented (static) | index.html, about.html, privacy.html, login.html, activate.html — slider, plans grid, FAQ accordion, client/vehicle/permit strips, responsive mobile menu, conditional CMS sections |
| F-09 | Application Form | ✅ Implemented (static) | apply.html — 6 panels (Plan, Personal, Contact, Location, ID Photos, Declaration), map, ID quality checks, phone transfer QR, OTP, reCAPTCHA v2, guest flow |
| F-10 | Agent Workspace | ✅ Implemented (static) | agent.html — Overview, 7 queue tabs, Reports, Calendar, Settings; agent.js — workspace logic, encoding prep, weekly report validation |
| — | Weekly Reports — ISO Week Validation | ✅ Implemented | `hasIsoWeek53()`, `validateIsoWeek()`, `onWeekInputChange()` in Manager/Agent/Admin with inline errors |
| — | Documentation Fixes | ✅ Implemented | API_CONTRACTS.md corrected (status values, screening states, reCAPTCHA v2, document storage, contact vs verification); KI-010 through KI-013 documented |

---

## 🧪 Static Verification Results

| Check | Result | Details |
|-------|--------|---------|
| JS Syntax (14 files) | ✅ PASS | `node --check` on dash-ui.js, manager.js, agent.js, admin.js, secure-access.js, customer.js, portal-shell.js, application-workspace.js, home.js, site-content.js, config.js, apply.js, guest-application.js, phone-transfer.js |
| HTML Structure | ✅ PASS | All tab IDs present, no duplicate IDs, proper form associations across all pages |
| CSS Additions | ✅ PASS | `.validation-error` class added to components.css with dark theme support |
| ISO Week Logic | ✅ PASS | `hasIsoWeek53(2025)=false`, `hasIsoWeek53(2026)=true`, `hasIsoWeek53(2027)=false` |
| Encoding Upload Path | ✅ PASS | `secureDocumentUpload("provider-evidence", ...)` → private Supabase storage |
| Config Alignment | ✅ PASS | Encoding prep uses `window.PIGEM_DOCUMENT_LIMIT` and `window.PIGEM_IMAGE_MIME` |
| Documentation Accuracy | ✅ PASS | API_CONTRACTS.md matches schema.sql; reCAPTCHA v2 documented; bucket vs category clarified; contact vs verification separated |

---

## ⚠️ Runtime Testing NOT PERFORMED

The following require a running application and **have not been tested**:

| Area | What Needs Runtime Testing |
|------|---------------------------|
| F-11 Manager Workspace | All tab navigation, agent management CRUD, referral/registration link filtering, overview drill-downs, report exports, calendar interaction |
| F-12 Offers | Draft/Published tab rendering, offer editor modal, preview, publish confirmation dialog, bulk actions (disabled), localStorage persistence |
| F-13-A1 CMS | Banner upload/preview, slide editors, media asset management, FAQ editor, preview website iframe, save draft/cancel |
| F-14 Customer Portal | Quick Actions links, settings panel toggles, password validation, contact verification display, application history |
| F-08 Public Website | Slider, plans grid, FAQ accordion, contact footer, responsive layout, theme switching, CMS-driven conditional sections |
| F-09 Application Form | All 6 panels, validation, map integration, ID upload, OTP flow, phone transfer QR, captcha, submission, guest flow |
| F-10 Agent Workspace | Queue tabs (7), overview metrics/charts, reports/exports, encoding prep modal, calendar, settings |
| Weekly Reports | Week selector validation UI, date range filters, CSV/PDF export, search/filter, pagination |
| Encoding Preparation | Modal open, document status display, proof upload, provider ref save, quick actions |
| Responsive/Accessibility | 360/390/768/1024/1280/1440px, light/dark themes, keyboard nav (Tab/Escape/Enter), ARIA labels, touch targets ≥44px |

---

## 📋 Acceptance Criteria by Requirement

### F-01 Portal Shell (Shared Across All Roles)
- [ ] Header: logo, role badge, search, notifications bell, account avatar/menu
- [ ] Sidebar: collapsible navigation groups per role, active tab highlighting
- [ ] Search: global application search with keyboard navigation
- [ ] Notifications: bell with unread count, preview dropdown, mark-as-read, pagination
- [ ] Account drawer: profile summary, personal info, password change, settings (theme, notifications)
- [ ] Responsive: mobile sidebar drawer, touch-friendly targets, 360px+ support

### F-02 Admin Accounts & Roles
- [ ] User table: pagination, search (name/email/role), status filter
- [ ] Add user modal: email, role, initial password, invite send (UI only)
- [ ] Edit user modal: role change, status toggle, password reset
- [ ] Disable/Delete with confirmation dialogs
- [ ] Role-based access: only Admin sees this tab

### F-03 Admin Audit & Login Logs
- [ ] Log table: timestamp, user, action, resource, IP, pagination
- [ ] Search/filter by date range, user, action type
- [ ] Export to CSV
- [ ] Read-only (no edit/delete actions)

### F-04 Admin Screening UI
- [ ] Screening job list: status badges (queued/running/completed/failed/manual_fallback)
- [ ] Quality gate results: browser check, image quality, OCR confidence
- [ ] AI remarks viewer with triage color coding (green/yellow/red)
- [ ] Manual fallback trigger with confirmation
- [ ] Real-time status polling (8s interval)

### F-05 Admin APIs Panel
- [ ] Service health cards: OpenAI, Azure DI, Dynamsoft, SMS, Email, CAPTCHA, Storage
- [ ] Status indicators: online/offline/degraded with detail tooltips
- [ ] Configuration validation: missing keys highlighted
- [ ] Test endpoints: dry-run buttons for each provider
- [ ] Secret masking: values never displayed in UI

### F-06 Admin Reports & Export
- [ ] Application reports: daily/weekly/monthly/yearly with status breakdown
- [ ] Agent performance: workload, approval rate, correction rate
- [ ] Date range picker with validation (no future dates)
- [ ] Search/filter by status, agent, plan
- [ ] CSV/PDF export with proper headers

### F-07 Encoding Preparation (Agent Workspace)
- [ ] Modal opens from Encoding queue (🛠️ Encoding Prep button)
- [ ] Applicant details table with copy-to-clipboard buttons
- [ ] Document status badges: front/back ID, screening triage, PDF download/print
- [ ] Encoding proof upload: file picker, preview, save → `secureDocumentUpload("provider-evidence")`
- [ ] Provider reference field: auto-saves on change
- [ ] Quick actions: Review Documents, Save Encoding Proof, Download PDF, Set Status: Encoding

### F-11 Manager Workspace
- [ ] Sidebar "Agent Management" expands to 3 subnavs: Manage Agents, Referral Links, Registration Links
- [ ] Manage Agents: search (name/email), status filter, pagination, add/edit/disable/delete modals
- [ ] Referral Links: shows only REF- codes, correct agent owner, application counts, copy link works
- [ ] Registration Links: shows only INV- codes, status badges (pending/accepted/declined/expired/revoked), resend/revoke/copy (UI only)
- [ ] Overview: trend charts render, "Agent Workload" heading → agent-manage tab, "Recent Activity" → calendar
- [ ] Reports: daily/weekly/monthly/yearly filters, search, status filter, reset, CSV/PDF export
- [ ] Calendar: paginated activity, date navigation
- [ ] Settings: profile, password, appearance, notifications work

### F-12 Offers Management
- [ ] Sidebar "Offers" with Draft Offers / Published Offers tabs
- [ ] Draft tab: list with search, scope filter, pagination, Create Offer button
- [ ] Published tab: list with sent date, scope, sent count, status
- [ ] Editor modal: headline, target (all/website_only/test), test recipient, body, preview panel
- [ ] Save Draft button works, Publish button shows confirmation with recipient count
- [ ] See Details (preview) on both tabs — no auto-send
- [ ] Select/Select All with live count, bulk delete with confirmation
- [ ] Bulk publish/archive disabled with "Requires Batch 2 backend" tooltip

### F-13-A1 CMS Restoration
- [ ] 7 CMS tabs navigate: Announcements & Maintenance, Home Page, About Us, Footer, Application Forms, Marketing Plans, Preview Website
- [ ] Announcements & Maintenance: maintenance badge, announcements list with state badges, edit/preview/save draft/publish/end/archive actions
- [ ] Home Page: hero banner editor (upload, preview, slide count), promotions editor, featured content editor, FAQ editor, Save Draft
- [ ] About Us: hero banner editor (about slides), company text (lead, story 1/2), contact details, media strips (clients, vehicles, permits), Save Draft
- [ ] Footer: navigation links, social media, legal links, copyright, Save Draft
- [ ] Application Forms: form editor (section headings, core fields, additional fields), Preview
- [ ] Marketing Plans: plans editor, Save Draft
- [ ] Preview Website: iframe loads `index.html?preview_cms=1`, draft/live toggle, validation errors display
- [ ] Lock indicators: 🔒 icon with tooltip on locked tabs, draft content not visible on public site

### F-13-A2 CMS Announcements & Maintenance CRUD
- [ ] "Create Announcement" button in Announcements tab toolbar
- [ ] Editor modal: title, type (general/maintenance_scheduled/maintenance_urgent/promotion/system_update), description, link URL, publish date, end date
- [ ] State badges: Draft (gray), Scheduled (blue), Published (green), Ended (yellow), Archived (gray)
- [ ] Actions per state (all labeled "Requires Batch 2 backend" / localStorage simulation):
  - Draft: Edit, Save Draft, Publish Now, Schedule
  - Scheduled: Edit, Save Draft, Publish Now, End
  - Published: End, Preview, Archive
  - Ended: Archive, Preview
  - Archived: (view only)
- [ ] Toolbar: status filter dropdown, rows per page selector
- [ ] All changes persisted to localStorage via `saveSiteContent()` — backend persistence requires B-04
- [ ] Success messages include "(localStorage simulation — requires Batch 2 backend for production)"

### F-13-A3 CMS Lock State UI Placeholders
- [ ] 🔒 lock indicator appears on CMS nav buttons when `cms_locked[tabId]` is true
- [ ] Tooltip: "Content locked for atomic publication (Batch 2)"
- [ ] Lock indicators update automatically when switching CMS tabs (`updateAllCmsLockIndicators()`)
- [ ] Dark theme support for lock indicator

### F-13-A4 CMS Draft/Publish Workflow UI
- [ ] Publish controls panel in Announcements tab (`#cms-publish-controls`)
- [ ] Shows draft version and live version numbers
- [ ] "Save All Drafts" button — calls all tab save functions with error handling, increments draft version, labeled as localStorage simulation
- [ ] "Publish Changes" button — sets live version = draft version, records timestamp, disabled when locked, labeled "localStorage version bump — atomic publication requires Batch 2 (B-04)"
- [ ] "Discard Drafts" button — reverts draft version to live, reloads editors, disabled when locked, labeled as localStorage simulation
- [ ] Draft changes notice when draft ≠ live version
- [ ] Lock badge shown when any `cms_locked` tab is true, Publish/Draft buttons disabled
- [ ] All actions include try/catch error handling and clarify backend dependency

### F-14 Customer Portal
- [ ] Navigation: Overview, My Applications, New Application, Notifications, Settings (no Calendar, no My Account button)
- [ ] Overview: Quick Actions panel (New Application, View All Applications, Help & Support)
- [ ] Settings panel: "Contact Verification, Notifications & Appearance" single consolidated section
- [ ] Password change: per-field visibility toggles, mismatch warning hidden while confirm empty, validation on input, submit blocked on mismatch
- [ ] Application history: timeline in detail modal showing "Application submitted" and "Last recorded update" with dates; correction workflow access via "Correct" button on Needs Correction status
- [ ] Contact verification display: Account email and recovery mobile shown in Settings panel with verification status, email/phone verification flows, notification preferences (email/SMS updates)

### F-08 Public Website
- [ ] Home: slider (hero banners from CMS), plans grid (3 plans), Why Choose section, FAQ accordion
- [ ] About: mission/vision/values, client logos strip, vehicles strip, permits strip
- [ ] Footer: contact info, reach channels, links (Home, About, Apply, Privacy)
- [ ] Responsive: mobile menu toggle, grid stacking, readable text at all viewports
- [ ] Conditional sections: hidden when CMS content empty (promotions, announcements)
- [ ] No CMS drafts visible publicly (only `?preview_cms=1`)

### F-09 Application Form
- [ ] Panel 0: Plan selection (3 plans, radio group)
- [ ] Panel 1: Personal info (first/middle/last name, birth date)
- [ ] Panel 2: Contact (Gmail + OTP verification, mobile)
- [ ] Panel 3: Location (address components, map pin, landmark, unit type)
- [ ] Panel 4: ID Photos (front/back upload, quality checks, phone transfer QR)
- [ ] Panel 5: Subscriber Declaration + Terms (checkbox required, credit consent optional), Submit
- [ ] Validation: per-panel required fields, email format, OTP format, file type/size, map pin required
- [ ] Phone transfer: QR modal generates transfer link, receives photos back
- [ ] Guest flow: receipt page, registration to customer account

### Weekly Reports — ISO Week Validation
- [ ] Week selector shows error for 2025-W53, 2027-W53 (invalid)
- [ ] Week selector accepts 2026-W53 (valid)
- [ ] Error message: "Invalid week. Year 2025 does not have week 53."
- [ ] Report renders empty (no crash) when invalid week selected
- [ ] Previous years' weeks selectable (not limited to current year)

### Encoding Assistance
- [ ] Encoding Preparation modal opens from Encoding queue (🛠️ Encoding Prep button)
- [ ] Applicant details table with copy buttons
- [ ] Document status badges (front/back ID, screening triage, PDF download/print)
- [ ] Encoding proof upload: file picker, preview, save → `secureDocumentUpload("provider-evidence")`
- [ ] Provider reference field: auto-saves on change
- [ ] Quick actions: Review Documents, Save Encoding Proof, Download PDF, Set Status: Encoding

### F-08 Public Website
- [ ] Home: slider (hero banners from CMS), plans grid (3 plans), Why Choose section, FAQ accordion
- [ ] About: mission/vision/values, client logos strip, vehicles strip, permits strip
- [ ] Footer: contact info, reach channels, links (Home, About, Apply, Privacy)
- [ ] Responsive: mobile menu toggle, grid stacking, readable text at all viewports
- [ ] Conditional sections: hidden when CMS content empty (promotions, announcements)
- [ ] No CMS drafts visible publicly (only `?preview_cms=1`)

### F-09 Application Form
- [ ] Panel 0: Plan selection (3 plans, radio group)
- [ ] Panel 1: Personal info (first/middle/last name, birth date)
- [ ] Panel 2: Contact (Gmail + OTP verification, mobile)
- [ ] Panel 3: Location (address components, map pin, landmark, unit type)
- [ ] Panel 4: ID Photos (front/back upload, quality checks, phone transfer QR)
- [ ] Panel 5: Subscriber Declaration + Terms (checkbox required, credit consent optional), Submit
- [ ] Validation: per-panel required fields, email format, OTP format, file type/size, map pin required
- [ ] Phone transfer: QR modal generates transfer link, receives photos back
- [ ] Guest flow: receipt page, registration to customer account

### F-10 Agent Workspace
- [ ] Overview: metrics cards (public queue, my queue, claimed, encoding, needs correction, approved, rejected), intake trend chart, queue distribution chart, recent activity list
- [ ] Application queues: 7 tabs (Public Queue, My Queue, Claimed, Needs Correction, ISP Encoding, ISP Approved, ISP Rejected) with search, status filter, pagination
- [ ] Application detail modal: verification tabs, screening results, correction workflow, encoding prep button
- [ ] Reports: Applications Report, My Handled Report, Referral Links Report with timeframe filters, search, CSV/PDF export
- [ ] Calendar: assigned applications by date, paginated
- [ ] Settings: profile, password, appearance, notifications
- [ ] Encoding Preparation: modal with applicant details, document status, proof upload to provider-evidence, provider ref, quick actions

---

## 📝 Known Issues (Documented in KNOWN_ISSUES.md)

| ID | Issue | Status |
|----|-------|--------|
| KI-001 | Unsafe secret-scanning commands | Resolved |
| KI-002 | Incorrect validation reporting (6 vs 7 JS files) | Resolved |
| KI-003 | Premature staging/tagging recommendation | Resolved |
| KI-004 | Incorrect backend requirement mapping (invented B-01–B-10) | Resolved |
| KI-005 | Pre-existing CRLF warnings (3 files) | Documented — no action |
| KI-006 | Git author identity | Resolved — repo-local config |
| KI-007 | Stale CMS tab references after restructure | Fix implemented, runtime pending |
| KI-008 | Weekly report ISO week validation incomplete | Resolved — UI validation added |
| KI-009 | Encoding prep inconsistent client validation | Resolved — aligned with PIGEM_CONFIG |
| KI-010 | API_CONTRACTS.md vs schema.sql discrepancies | Resolved — contracts corrected |
| KI-011 | reCAPTCHA v3 vs v2 documentation confusion | Resolved — corrected to v2 |
| KI-012 | Private document storage bucket vs provider-evidence category | Resolved — distinction documented |
| KI-013 | Application contact vs account verification separation | Resolved — distinction documented |

---

## 🚫 Out of Scope (Batch 2 / Backend)

| Area | Deferred To |
|------|-------------|
| F-13-A2 CMS Announcements CRUD (backend persistence, atomic publish) | B-04 (atomic publish/lock) |
| F-13-A3 CMS Lock state enforcement (server-side locks) | B-04 |
| F-13-A4 CMS Draft/Publish workflow (atomic publication RPC) | B-04 |
| Offer bulk send / consent tracking | B-02, B-03, B-06 |
| Registration link email delivery | B-03 |
| Referral link approval workflow | B-02 |
| Application form versioning | B-04, B-06 |
| AI screening / OCR / enhancement | B-07 |
| Database RLS / RPC grants / migrations | B-08 |

---

## ✅ Owner Acceptance

**Checklist completed by:** [Reviewer Name]  
**Date:** [Date]  
**Runtime testing performed:** ☐ Yes ☐ No  
**Environment:** [Local / Staging / Production]  

### Sign-off

- [ ] F-11 Manager Workspace — Accepted / Rejected / Needs Revision
- [ ] F-12 Offers Management — Accepted / Rejected / Needs Revision
- [ ] F-13-A1 CMS Restoration — Accepted / Rejected / Needs Revision
- [ ] F-14 Customer Portal (Navigation/Overview/Settings) — Accepted / Rejected / Needs Revision
- [ ] Weekly Reports ISO Week Validation — Accepted / Rejected / Needs Revision
- [ ] Encoding Assistance Frontend — Accepted / Rejected / Needs Revision

**Overall Batch 1 Frontend:** ☐ Accepted ☐ Rejected ☐ Conditional (see notes)

**Notes:**
```
[Any conditions, required revisions, or additional notes]
```

---

## 📁 Modified Files Summary

```
web/css/components.css          +5 lines (validation-error styling)
web/html/admin.html             +6 lines (week error element)
web/html/agent.html             +6 lines (week error element)
web/html/customer.html          +19/-2 lines (F-14 changes)
web/html/manager.html           +6 lines (week error element)
web/js/admin.js                 +37/-1 lines (onWeekInputChange)
web/js/agent.js                 +242/-1 lines (onWeekInputChange, encoding prep validation)
web/js/dash-ui.js               +130/-2 lines (validateIsoWeek, hasIsoWeek53, getMaxWeekString)
web/js/manager.js               +51/-2 lines (onWeekInputChange)
web/js/secure-access.js         +4 lines (global config constants)
```

**Total (committed at fb3b55b):** 10 files, 473 insertions, 33 deletions

**Additional working tree changes (documentation):**
```
docs/API_CONTRACTS.md           Updated: status enums, screening states, reCAPTCHA v2, document storage, contact vs verification
docs/DEVELOPMENT_PROGRESS.md    Updated: checkpoint, completed/pending tables, history
docs/KNOWN_ISSUES.md            Added: KI-010 through KI-013
OWNER_ACCEPTANCE_CHECKLIST.md   Updated: completed requirements, verification results, criteria, known issues
```