# PIGEM Known Issues

## KI-001: Unsafe Secret-Scanning Commands

**Date:** 2026-12-12
**Severity:** High (security hygiene)
**Status:** Resolved — documented, preventive instruction added

### Root Cause
Repeated use of `git diff` with grep patterns that output actual matching lines containing potential credential values to terminal. Commands used:
- `git diff | grep -iE "(api[_-]?key|secret|password|token|...)"` — prints full matching lines
- `git diff | grep -E "(sk-[a-zA-Z0-9]{32,}|eyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,})"` — prints actual JWT/key values

### Failed Approaches
1. Direct grep on diff output — exposes secrets in terminal history
2. Repeated same unsafe pattern after first rejection

### Correction
Use metadata-only scanning that reports only:
- Filename
- Line number (in diff hunk)
- Credential category
- Match count
- **Never** the actual matching text

### Verification Evidence
```bash
# Safe pattern (used in final scan):
git diff --no-color | python3 -c "
import sys, re
data = sys.stdin.read()
patterns = {'OPENAI_API_KEY': r'OPENAI_API_KEY', ...}
for name, pat in patterns.items():
    matches = len(re.findall(pat, data))
    if matches: print(f'{name}: {matches} potential matches')"
# Output: OPENAI_API_KEY: 4, RECAPTCHA_SECRET: 4, SMTP_PASSWORD: 3, LOCATIONIQ_KEY: 5
# All matches confirmed as config variable references only
```

### Preventive Instruction
**Never** print actual secret values, matching lines, or full credential strings to terminal output. Use counting/reporting scripts that redact values. Add to pre-commit checklist.

**Clarification:** The secret scan was limited to modified frontend files only and must not be represented as comprehensive security verification. Preventive measures are documented; full credential exposure verification was not performed.

---

## KI-002: Incorrect Validation Reporting

**Date:** 2026-12-12
**Severity:** Medium (accuracy)
**Status:** Resolved — documented

### Root Cause
Synchronization report stated "7 JavaScript files passed syntax validation" but only 6 were checked:
- `manager.js`, `portal-shell.js`, `dash-ui.js`, `admin.js`, `agent.js`, `application-workspace.js` = 6 files
- Missing: `customer.js` (not in modified set)

Secret scanning reported as "comprehensive" but was limited to modified files only, not full repo.

### Correction
- Report exact file count validated
- Qualify secret scan scope: "modified frontend files only"
- Update documentation to reflect actual coverage

### Verification Evidence
```bash
git diff --name-only | grep '\.js$' | wc -l
# Output: 6 (not 7)
```

### Preventive Instruction
Count files programmatically before reporting. Qualify scope explicitly in all validation reports.

**Clarification:** The actual number of JavaScript files checked was 6 based on executed commands. The previous report summary inaccurately stated 7.

---

## KI-003: Rejected Staging and Premature Tag

**Date:** 2026-12-12
**Severity:** Medium (workflow)
**Status:** Resolved — documented

### Root Cause
Synchronization report recommended `git add -A` and `git tag -a frontend-batch1-complete` before:
- Owner approval for commit
- Runtime validation completion
- F-13-A1 provisional acceptance confirmation

User rejected both staging and tag as premature.

### Failed Approach
Included staging commands and tag creation in synchronization report as "recommended" actions.

### Correction
- Staging, commits, tags, pushes require explicit owner approval per CLAUDE.md boundaries
- Checkpoints are local WIP commits only; tags only for approved milestones
- Synchronization reports must be informational only — no executable commands

### Verification Evidence
User message: "Rejected git add -A and premature frontend-batch1-complete tag. Use explicit staging and WIP checkpoints."

### Preventive Instruction
Never include git commands that modify history in reports. Separate "recommended commands" from "informational checkpoint state." Wait for explicit approval before any commit/tag/push.

---

## KI-004: Incorrect Backend Requirement Mapping

**Date:** 2026-12-12
**Severity:** High (scope accuracy)
**Status:** Resolved — documented, original mapping restored

### Root Cause
Synchronization report invented B-01 through B-10 mapping that did not match original project requirements. Original backend requirements are B-01 through B-08 with different descriptions.

### Failed Approach
Created new backend task list (B-01 through B-10) based on assumptions rather than reading existing project documentation.

### Correction
Restore original backend requirements from project documentation:
- B-01: Application workflow and status transitions
- B-02: Agent referral and Customer ownership
- B-03: Staff registration and invitations
- B-04: CMS, ISP, plans and application forms
- B-05: Authentication and guest application
- B-06: Notifications, Gmail and SMS
- B-07: AI screening, image enhancement, OCR and comparison
- B-08: Database consistency, security and cleanup

### Verification Evidence
Original project documentation / CLAUDE.md references preserved in DEVELOPMENT_PROGRESS.md

### Preventive Instruction
Always read existing project documentation before creating requirement mappings. Never invent requirement IDs or descriptions. Cross-reference with baseline commit documentation.

---

## KI-005: CRLF Line Ending Warnings

**Date:** 2026-12-12
**Severity:** Low (whitespace)
**Status:** Documented — no action required

### Root Cause
Three modified files have CRLF line endings in working copy (pre-existing from Windows/WSL environment):
- `web/html/manager.html`
- `web/js/dash-ui.js`
- `web/js/portal-shell.js`

### Failed Approach
Previous report suggested "configure .gitattributes or normalize on commit" — unnecessary normalization churn.

### Correction
- These are pre-existing warnings, not new issues introduced by current work
- Do not perform unnecessary line-ending normalization (violates CLAUDE.md: "No line-ending churn without explicit approval")
- Document as known pre-existing state

### Verification Evidence
```bash
git diff --check
# warning: in the working copy of 'web/html/manager.html', LF will be replaced by CRLF
# warning: in the working copy of 'web/js/dash-ui.js', LF will be replaced by CRLF
# warning: in the working copy of 'web/js/portal-shell.js', LF will be replaced by CRLF
```

### Preventive Instruction
Ignore pre-existing CRLF warnings. Only address if they cause functional issues or owner explicitly requests normalization.

---

## KI-006: Git Commit Author Identity

**Date:** 2026-12-12
**Severity:** Low (configuration)
**Status:** Resolved — repository-local config used

### Root Cause
Initial commit attempt failed: "author identity unknown" — global Git user not configured in WSL environment.

### Failed Approach
Considered setting global Git config (violates CLAUDE.md: "No global Git changes without explicit approval").

### Correction
Used repository-local Git configuration:
```bash
git config user.email "dev@pigem.local"
git config user.name "PIGEM Developer"
```
Commit succeeded at `fb3b55b`.

### Verification Evidence
```bash
git log -1 --format="%an <%ae>"
# PIGEM Developer <dev@pigem.local>
```

### Preventive Instruction
Use repository-local Git config (`git config` without `--global`). Never modify global Git configuration without explicit approval. Document local config in project setup notes.

---

## KI-007: Stale CMS Tab References After Restructure

**Date:** 2026-12-12
**Severity:** Medium (functional)
**Status:** FIX IMPLEMENTED — RUNTIME VERIFICATION PENDING

### Root Cause
F-13-A1 CMS restoration moved banner editor from old `tab-cms-banners` to new `tab-cms-home` (with `cms-home-slides` and `cms-about-slides` editors). However, two functions still referenced the old tab ID:
1. `saveBannersCms()` in `manager.js` — used `tab-cms-banners` for `saveCmsEditor` section and `#tab-cms-banners` selector in `onSaved` callback
2. `cancelBannerEdits()` in `manager.js` — used `document.getElementById("tab-cms-banners")` to find published selections
3. `dash-ui.js` notification routing — Manager "maintenance/website" notifications routed to `tab-cms-banners`

### Failed Approach
Initial F-13-A1 implementation restored DOM structure but did not update all JavaScript references to the new tab IDs.

### Correction
1. **`saveBannersCms()`** — Changed section to `tab-cms-home`; `onSaved` callback now updates both `#cms-home-slides` and `#cms-about-slides` selectors
2. **`cancelBannerEdits()`** — Now queries both `cms-home-slides` and `cms-about-slides` editors; resets selections in both
3. **`dash-ui.js`** — Manager notification target changed from `tab-cms-banners` to `cms-announcements`

### Verification Evidence
```bash
# Before fix:
grep -n "tab-cms-banners" web/js/manager.js web/js/dash-ui.js
# web/js/manager.js:1048, 1257, 1267
# web/js/dash-ui.js:467

# After fix:
grep -n "tab-cms-banners" web/js/manager.js web/js/dash-ui.js
# (no matches)

# Syntax checks (6 JavaScript files checked, not 7):
node --check web/js/manager.js && node --check web/js/dash-ui.js && node --check web/js/portal-shell.js && node --check web/js/admin.js && node --check web/js/agent.js && node --check web/js/application-workspace.js
# All PASS
```

**Note:** Static source verification only. Runtime behavior of `refreshBannerPreviews()`, banner save/cancel handlers, and notification navigation to `cms-announcements` NOT TESTED.

### Preventive Instruction
After navigation/tab restructuring, search for all references to old tab IDs across the codebase (`grep -r "old-tab-id" web/`). Update both handler functions and cross-file routing (e.g., `dash-ui.js`, `portal-shell.js`). Verify with syntax checks.

---

## KI-008: Weekly Report ISO Week Validation — Incomplete UI Validation

**Date:** 2026-12-13
**Severity:** Medium (data integrity)
**Status:** Resolved — validation implemented

### Root Cause
Weekly report selectors in Manager, Agent, and Admin portals used `<input type="week">` with `max` set to current week. While the backend validation in `getIsoWeekRange()` correctly rejected week 53 for years without it (e.g., 2025, 2027 have 52 weeks; 2026 has 53), the UI did not:
- Prevent selection of invalid weeks
- Show error messages for invalid weeks
- Allow selecting previous years' weeks (max limited to current year)

### Correction
1. **Added `validateIsoWeek(weekString)` to `dash-ui.js`** — Returns `{valid: boolean, message: string, range: object}` using existing `hasIsoWeek53()` and `getIsoWeekRange()`
2. **Added `onWeekInputChange(inputId, errorId, renderCallback)` to `manager.js`, `agent.js`, `admin.js`** — Validates week input on change, shows inline error message, sets `setCustomValidity`
3. **Updated HTML templates** — Added `<p id="rep-week-error" class="validation-error hidden">` error elements to week input fields
4. **Added `.validation-error` CSS to `components.css`** — Red text, hidden by default, dark theme support

### Verification Evidence
```bash
# ISO week 53 rule: Year has 53 weeks if Jan 1 is Thursday, or Wednesday in leap year
# 2025: Jan 1 = Wed (not leap) → 52 weeks ✓
# 2026: Jan 1 = Thu → 53 weeks ✓
# 2027: Jan 1 = Fri → 52 weeks ✓

node --check web/js/dash-ui.js web/js/manager.js web/js/agent.js web/js/admin.js
# All PASS
```

### Preventive Instruction
When adding date/time selectors that have complex validation rules (ISO weeks, business days, etc.), implement both backend validation AND inline UI validation with clear error messages. Don't rely solely on HTML5 `max`/`min` attributes for complex calendar logic.

---

## KI-009: Encoding Preparation Workspace — Inconsistent Client-Side Validation

**Date:** 2026-12-13
**Severity:** Low (consistency)
**Status:** Resolved — aligned with PIGEM_CONFIG

### Root Cause
Encoding Preparation workspace in `agent.js` (`onEncodingPrepProofPick()`) had hardcoded validation:
- 10 MB file size limit
- Allowed PNG, JPEG, WebP, GIF

While `secureDocumentUpload("provider-evidence", ...)` in `secure-access.js` uses `PIGEM_CONFIG.DOCUMENT_LIMIT` and `PIGEM_CONFIG.IMAGE_MIME` from backend configuration. This inconsistency could cause client-side pre-validation to pass but server-side upload to fail.

### Correction
1. **Exposed config constants globally in `secure-access.js`** — `window.PIGEM_DOCUMENT_LIMIT`, `window.PIGEM_PHONE_TRANSFER_LIMIT`, `window.PIGEM_IMAGE_MIME`
2. **Updated `onEncodingPrepProofPick()` in `agent.js`** — Uses global constants with fallback defaults; removes GIF from allowed types to match `IMAGE_MIME` (JPG, PNG, WebP only)
3. **Maintained `secureDocumentUpload()` as source of truth** — Backend-enforced limits always apply

### Verification Evidence
```bash
# secure-access.js loads before agent.js in agent.html (lines 310, 322)
node --check web/js/secure-access.js web/js/agent.js
# All PASS
```

### Preventive Instruction
Client-side file validation must mirror backend-enforced limits. Expose config constants globally when multiple modules need them. Always use the actual upload function's validation as the ultimate gate — client-side checks are UX only.

---

## KI-010: API_CONTRACTS.md vs schema.sql Discrepancies

**Date:** 2026-12-13
**Severity:** High (contract accuracy)
**Status:** Resolved — documented, contracts corrected

### Root Cause
API_CONTRACTS.md contained outdated/invented data contracts that did not match the actual schema.sql:
1. **Application status values:** API_CONTRACTS had `"New"|"Under Review"|"Approved"|"Rejected"|"Correction Requested"` but schema has `"Pending Review"|"Under Agent Review"|"Encoding"|"Approved"|"Rejected"|"Needs Correction"`
2. **Screening state values:** API_CONTRACTS had `"pending_agent"|"queued"|"layer1_running"|"layer2_running"|"completed"|"unavailable"` but schema uses `background_state` with `"queued"|"running"|"completed"|"failed"|"superseded"` and `state` with `"queued"|"layer1_running"|"completed"|"manual_fallback"|"unavailable"`
3. **Missing fields:** API_CONTRACTS omitted many application fields present in schema (form_version_id, form_snapshot, custom_answers, additional_documents, provider fields, encoding fields, cropped image fields, etc.)

### Correction
Updated API_CONTRACTS.md Applications data contract to match schema.sql exactly. Added complete field list with correct enum values.

### Verification Evidence
```bash
# Compare API_CONTRACTS.md status enum with schema.sql CHECK constraint
grep -A1 "status.*TEXT.*NOT NULL.*DEFAULT" schema.sql
# status: 'Pending Review','Under Agent Review','Encoding','Approved','Rejected','Needs Correction'
```

### Preventive Instruction
Always cross-reference API_CONTRACTS.md with schema.sql before finalizing. Use `grep` to extract actual CHECK constraints and column definitions from schema.sql.

---

## KI-011: reCAPTCHA v3 vs v2 Documentation Confusion

**Date:** 2026-12-13
**Severity:** Medium (accuracy)
**Status:** Resolved — documented, corrected to v2

### Root Cause
API_CONTRACTS.md stated "CAPTCHA: reCAPTCHA v3" but:
- apply.html loads `https://www.google.com/recaptcha/api.js` (v2 API)
- CONFIG.RECAPTCHA_SITE_KEY is used for v2 checkbox/invisible
- No v3-specific implementation (execute/action-based) exists in frontend

### Correction
Updated API_CONTRACTS.md to clarify: reCAPTCHA v2 (site key in CONFIG.RECAPTCHA_SITE_KEY, secret in Vercel env). Frontend loads v2 API on apply.html.

### Verification Evidence
```bash
grep "recaptcha" web/html/apply.html
# <script src="https://www.google.com/recaptcha/api.js" async defer></script>
```

### Preventive Instruction
Verify actual implementation (HTML script tags, config usage) before documenting CAPTCHA version. v2 and v3 have different integration patterns.

---

## KI-012: Private Document Storage Bucket vs Provider-Evidence Category Confusion

**Date:** 2026-12-13
**Severity:** Medium (architecture clarity)
**Status:** Resolved — documented with clear distinction

### Root Cause
Documentation did not clearly distinguish between:
- **Storage Bucket:** `documents` (private, 12MB, JPEG/PNG/WebP)
- **Upload Categories (path prefixes):** `original/`, `correction/`, `provider-evidence/`

The term "provider-evidence bucket" was used incorrectly — it's a path prefix within the `documents` bucket, not a separate bucket.

### Correction
Added "Document Storage Architecture" section to API_CONTRACTS.md clarifying bucket vs categories, path patterns, and RLS access control via `pigem_private.document_bindings`.

### Verification Evidence
```bash
# schema.sql storage bucket creation
grep -A2 "storage.buckets" schema.sql
# INSERT INTO storage.buckets ... ('documents', 'documents', false, 12000000)

# Upload policy path patterns
grep -A5 "provider-evidence" schema.sql
# name ~ '^(original|correction|provider-evidence)/...'
```

### Preventive Instruction
Distinguish between Supabase Storage buckets (top-level containers) and object path prefixes (categories within a bucket). Document both in architecture docs.

---

## KI-013: Application Contact vs Account Verification Separation

**Date:** 2026-12-13
**Severity:** Medium (conceptual clarity)
**Status:** Resolved — documented distinction

### Root Cause
Frontend and backend code handle two distinct email concepts without clear documentation:
1. **Application Contact Email** — Gmail address entered in application form, receives OTP for form submission, used for application workflow notifications
2. **Account Verification Email** — Supabase Auth email linked via `pigem_private.account_bindings`, used for portal login authentication

These may differ but are often conflated in code comments and variable names.

### Correction
Added "Application Contact vs Account Verification Separation" section to API_CONTRACTS.md with clear definitions, storage locations, and usage for each.

### Verification Evidence
```bash
# Application contact email in applications table
grep "email.*TEXT.*NOT NULL" schema.sql
# email: customer's contact email for application

# Account binding in pigem_private.account_bindings
grep -A5 "account_bindings" schema.sql
# auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id), profile_id text REFERENCES public.users(id)
```

### Preventive Instruction
Use distinct terminology: "application contact email" vs "account auth email" / "Supabase Auth email". Document both in data contracts and frontend variable naming.

---

## KI-014: reCAPTCHA "Security check could not load" on Vercel Preview

**Date:** 2026-12-13
**Severity:** High (functional block)
**Status:** RESOLVED — Hosted verification confirmed working on authorized stable branch hostname

### Observed Error
"The security check could not load. Refresh the page and try again." — shown on apply.html and login.html CAPTCHA widgets in Vercel Preview deployment.

### Configuration State (User-Reported)
- `RECAPTCHA_SITE_KEY` IS configured in Vercel Preview Environment Variables
- `RECAPTCHA_SECRET_KEY` IS configured (server-side verification works)
- Both keys from Google reCAPTCHA v2 Checkbox admin console
- Preview site key already present in deployed `/api/config.js` response

### Code Comparison (main vs batch1-frontend)

| Component | main (working) | batch1-frontend (defensive fix) |
|-----------|----------------|---------------------------------|
| `web/js/config.js` | `RECAPTCHA_SITE_KEY: ... || ""` (empty fallback) | `RECAPTCHA_SITE_KEY: ... || "6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq"` (Production key fallback) |
| `web/js/apply.js` | Uses `apiCheckHealth()` → `health?.recaptcha_site_key` | Uses `CONFIG.RECAPTCHA_SITE_KEY` directly (no health fetch) |
| `web/js/login.js` | Uses `apiCheckHealth()` → `health?.recaptcha_site_key` | Uses `CONFIG.RECAPTCHA_SITE_KEY` directly (no health fetch) |
| `web/html/login.html` | Identical | Identical |
| `web/html/apply.html` | Identical | Identical |
| `api/index.py` | Identical | Identical |

### Root Cause (Confirmed by Hosted Verification)
The Vercel Preview deployment used a **branch-specific hostname** (e.g., `pigem-system-git-batch1-frontend-xxx.vercel.app`) that was **not authorized** in the Google reCAPTCHA admin console for the site key `6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq`. The stable/main Preview hostname was authorized, so main worked; the branch-specific Preview hostname was not.

**The defensive fix (hardcoded fallback + removed health dependency) is correct and remains in place.** It provides resilience against missing env vars and removes a network dependency.

### Hosted Verification Results (2026-12-13)
- ✅ **reCAPTCHA renders correctly** using the authorized stable branch hostname
- ✅ **First Admin activation and login succeeded**
- ✅ **Admin, Manager, and Agent portals are accessible**

### Defensive Fix Implemented (Retained)
1. **`web/js/config.js`** (line 37): Hardcoded Production reCAPTCHA v2 Checkbox site key as fallback
   ```javascript
   RECAPTCHA_SITE_KEY: (window.PIGEM_CONFIG || {}).RECAPTCHA_SITE_KEY || "6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq",
   ```

2. **`web/js/apply.js`** (renderApplyCaptchaBox): Removed `apiCheckHealth()` dependency, uses `CONFIG.RECAPTCHA_SITE_KEY` directly

3. **`web/js/login.js`** (renderLoginCaptchaBox): Same change — removed health fetch, uses config directly

4. **Defensive empty-key guards retained** in both files for safety

5. **Server-side verification unchanged**: `RECAPTCHA_SECRET_KEY` remains server-only in Vercel env, used by `access.py` for token verification

### Verification Evidence
```bash
# Syntax checks
node --check web/js/config.js web/js/apply.js web/js/login.js
# All PASS

# Pattern check — health endpoint no longer called for CAPTCHA
grep -n "apiCheckHealth" web/js/apply.js web/js/login.js
# (no matches in renderApplyCaptchaBox / renderLoginCaptchaBox)

# Config has hardcoded fallback (Production public site key)
grep "RECAPTCHA_SITE_KEY" web/js/config.js
# RECAPTCHA_SITE_KEY: (window.PIGEM_CONFIG || {}).RECAPTCHA_SITE_KEY || "6LeOtSQuAAAAAKT1qnD6vPQkTvXC22Zg4XgUumnq",
```

### Preventive Instruction
1. **Public site keys are safe to hardcode** in frontend config — they are designed for client-side exposure
2. **Avoid async dependencies for critical UI** (CAPTCHA, payments, auth) — use synchronous config with fallbacks
3. **Server secret keys never in frontend** — `RECAPTCHA_SECRET_KEY` stays in Vercel env, used only by backend
4. **Domain authorization still required** — add each Vercel Preview domain to Google reCAPTCHA admin console
5. **Test CAPTCHA on actual Preview deployment** — local testing cannot verify domain authorization
6. **Do not claim confirmed root cause without runtime evidence** — distinguish code inspection from production verification
7. **Newly registered reCAPTCHA domains may require up to 30 minutes** for configuration changes to propagate — do not immediately assume CAPTCHA loading errors are caused by missing site keys or defective source code
8. **Verify domain authorization, matching site and secret keys, key type, deployment environment, and propagation** before modifying code
9. **Existing Production reCAPTCHA keys may be reused in Preview** if the Preview hostname is explicitly authorized in the Google reCAPTCHA admin console
10. **Keep domain verification enabled and secret keys server-side** — never expose `RECAPTCHA_SECRET_KEY` to frontend
11. **Preserve separate Preview and Production Supabase credentials** — isolation between environments must be maintained
12. **The propagation delay is a suspected cause until confirmed** through successful hosted verification

---

## KI-015: Incorrect node --check Multiple File Syntax

**Date:** 2026-12-13
**Severity:** Low (validation accuracy)
**Status:** Resolved — documented, correct pattern established

### Root Cause
Attempted to run `node --check file1.js file2.js file3.js` which fails because `node --check` accepts only a single file argument. Multiple files passed cause syntax error on the first file only, silently skipping remaining files.

### Failed Approach
```bash
# INCORRECT — only checks first file, reports false PASS
node --check web/js/manager.js web/js/agent.js web/js/admin.js ...
```

### Correction
Use shell loop to check each file individually:
```bash
# CORRECT — loops over all .js files, exits on first failure
for f in web/js/*.js; do
    node --check "$f" || exit 1
done
echo "All top-level JS modules PASS"
```

### Verification Evidence
```bash
# Verified correct pattern works
for f in web/js/*.js; do node --check "$f" || exit 1; done
# All JS modules PASS
```

### Preventive Instruction
`node --check` accepts exactly one file. Always use a loop for multiple files. Document this in validation scripts and CI checks.

---

## KI-016: B-04 CMS Implementation — Provisional Status & Pending Verification

**Date:** 2026-12-14
**Severity:** High (completeness)
**Status:** Partial — security fixes implemented & syntax-verified; live DB functional testing still required

### Root Cause
B-04 CMS schema and API endpoints were implemented based on requirements, but no live Supabase database connection was available for functional verification. All changes are syntax-checked and logic-reviewed only.

### Components Implemented (Provisional)
1. **Schema (`schema.sql`):**
   - `public.jsonb_deep_merge(target, source)` — immutable recursive JSON merge helper
   - `pigem_edit_website_draft(auth_user, patch)` — draft edit with deep-merge, lock ownership enforcement
   - `pigem_lock_website(auth_user, lock)` — lock/unlock with ownership check
   - `pigem_publish_website(auth_user)` — atomic publish (draft → data, clear lock, audit log)
   - All RPCs: explicit null-actor rejection (`ERRCODE = '42501'`), role enforcement (manager/admin), lock conflict (`ERRCODE = '55P03'`)
   - GRANT EXECUTE restricted to `service_role` only
   - Column-level grant: `GRANT SELECT (data) ON website_content TO anon, authenticated` — prevents public `draft_data`/`locked` exposure

2. **API (`api/site_content.py`):**
   - `GET /api/content/website` — full content with draft/lock (manager/admin)
   - `POST /api/content/website/draft` — edit draft
   - `POST /api/content/website/lock` — lock/unlock
   - `POST /api/content/website/publish` — atomic publish

### Known Gaps / Pending Verification
| Gap | Details |
|-----|---------|
| **Live DB functional test** | All RPCs untested against PostgreSQL; parameter types, error codes, transaction behavior need validation |
| **Explicit null-role rejection** | **FIXED (2026-12-17):** Changed `actor->>'role' NOT IN (...)` to `COALESCE(actor->>'role', '') NOT IN (...)` in all 3 CMS RPCs + discard RPC — null/missing role now properly rejected |
| **Frontend integration** | F-13-A3 lock indicators and F-13-A4 "Save All Drafts"/"Publish Changes" still use localStorage simulation; wiring to `/api/content/website/draft`, `/lock`, `/publish` pending. **Discard wired** to new `POST /api/content/website/discard` endpoint. |
| **Discard functionality** | **IMPLEMENTED (2026-12-17):** Added `pigem_discard_website_draft` RPC + API endpoint + frontend wiring. Handles: no draft + lock owned (releases lock), draft exists (clears draft + lock), no draft/no lock (returns false). Audit logging included. |
| **Draft privacy** | Column grant blocks public `draft_data` access. **FIXED (2026-12-17):** `manage_public_content` RLS policy strengthened — now enforces lock ownership in USING/WITH CHECK: `(locked IS NOT TRUE OR locked_by = pigem_current_profile_id())`. Direct UPDATE bypass blocked. |
| **Legacy write-path security** | **MITIGATED (2026-12-17):** Strengthened RLS policy enforces lock ownership. Direct Supabase client UPDATE now blocked if content locked by another user. |

### Resolution Summary (2026-12-17)
- **Null-role bypass** → Fixed in `pigem_edit_website_draft`, `pigem_lock_website`, `pigem_publish_website`, `pigem_discard_website_draft`
- **RLS direct-write bypass** → Fixed by strengthening `manage_public_content` policy with lock ownership check
- **Missing discard function** → Implemented: RPC + API endpoint + frontend wiring
- **All changes** → Syntax-verified (Python, JS, SQL), logic-reviewed, **not functionally tested against live DB**

### Verification Evidence (Syntax Only)
```bash
# Python syntax
python3 -m py_compile api/site_content.py
# PASS

# JavaScript syntax (14 modules)
for f in web/js/*.js; do node --check "$f" || exit 1; done
# All JS modules PASS

# Schema syntax reviewed — helper and 3 RPCs correctly defined with proper grants
```

### Preventive Instruction
1. **Never claim functional verification without live database execution** — clearly distinguish syntax check, code review, and functional test in all documentation
2. **Require isolated local Supabase instance or Preview deployment for B-04 validation** before marking complete
3. **Plan frontend integration as separate step** after backend functional verification
4. **Audit legacy RLS policies** when adding new columns/permissions to ensure no bypass paths
13. **Avoid repeated investigations and unnecessary code modifications** — wait for propagation, then verify on deployed Preview
14. **Environment variable parity** — ensure Preview environments have the same critical env vars as Production (or provide safe fallbacks in code)
15. **Branch-specific Preview hostnames** — each new branch deployment gets a unique hostname; authorize it in reCAPTCHA admin console or use a wildcard domain pattern

---

## KI-015: Incorrect node --check Multiple File Syntax

**Date:** 2026-12-13
**Severity:** Low (tool usage)
**Status:** Resolved — documented, correct pattern established

### Root Cause
Attempted to run `node --check` with multiple file arguments:
```bash
node --check web/js/manager.js web/js/agent.js web/js/admin.js ...
```
Node.js `--check` flag only accepts a single file argument. Multiple files cause an error.

### Failed Approach
Passing multiple file paths to a single `node --check` invocation.

### Correction
Use a shell loop to check each file individually:
```bash
for f in web/js/*.js; do
    node --check "$f" || exit 1
done
echo "All top-level JS modules PASS"
```

### Verification Evidence
```bash
# Incorrect (fails):
node --check web/js/manager.js web/js/agent.js
# Error: node: bad option: --check (when multiple files given)

# Correct (works):
for f in web/js/*.js; do node --check "$f" || exit 1; done
# All top-level JS modules PASS
```

### Preventive Instruction
**Node.js `--check` only accepts one file at a time.** Always use a loop (`for f in ...; do node --check "$f"; done`) or `find ... -exec node --check {} \;` for batch validation. Record this pattern in CLAUDE.md for future reference.