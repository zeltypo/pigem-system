# PIGEM Setup Guide

How PIGEM is set up from nothing, in order. Use it to rebuild the system or to explain the setup during the defense.

Live site: https://pigem-seven.vercel.app (Vercel Production, `main` branch only; no Preview or Development environments)

---

## What is in this folder

| File | Use it for |
|---|---|
| `PIGEM_Final_Defense_Updated_ERDs.pptx` | The defense presentation (matches the final manuscript) |
| `ourfinalfinalmanuscript.pdf` | The final manuscript |
| `PIGEM_GABAY_TAGALOG.md` / `.pdf` | Study guide in Tagalog for the Q&A |
| `SETUP_GUIDE.md` | This file: setup from nothing |
| `DATABASE_RESET.md` | Wipe and reinstall the database step by step |
| `schema_parts/` | `schema.sql` split into 3 parts, for when the SQL Editor refuses the whole file |
| `TROUBLESHOOTING.md` | Fixes, SMS setup (section 9), defense-day checks (sections 10 and 12) |
| `ACCEPTANCE_TESTS.md` | The final acceptance test |

The files the system itself runs on stay in the repository root: `api/`, `web/`, `schema.sql`, `workers.sql`, `reset_database.sql`, `vercel.json`.

---

## How the parts fit together

| Part | Service | What it does |
|---|---|---|
| Website | Vercel (static files from `web/`) | Public pages and the Customer, Agent, Manager and Admin portals |
| Backend | Vercel Python function (`api/index.py`, FastAPI) | Every request goes through it; it checks the user's role |
| Database, accounts, photos | Supabase (PostgreSQL, Auth, private Storage) | Data, sign-in, row-level security, background jobs |
| Background workers | Supabase `pg_cron` calling the backend every minute | Screening and the Gmail/SMS notices |
| Screening | OpenAI (GPT-6.2 Sol photo and form check, GPT-5.4 summary), Azure AI Document Intelligence (reads the ID), Dynamsoft and Pillow (reading copy) | Preliminary findings for the Agent |
| Gmail | Gmail SMTP | Every notice |
| SMS | Textbee (Android phone with a SIM) | Mobile verification code, correction requests, final results |
| Bot check | Google reCAPTCHA v2 | Public forms |
| Map | Leaflet, OpenStreetMap, LocationIQ | Service address pin |

---

## Step 1. Accounts you need

Supabase, Vercel (linked to the GitHub repository), OpenAI (with access to both models), Microsoft Azure (Document Intelligence resource), Dynamsoft (server license), Google reCAPTCHA v2, a Gmail account with an App Password, Textbee (with the Android gateway phone), and LocationIQ.

Save every key in a private note on your phone as you create it. Vercel hides values after saving. Keys never go to GitHub.

## Step 2. Database (Supabase)

1. Create the Supabase project.
2. Follow `DATABASE_RESET.md` from Step 3: install `schema.sql` (or the 3 parts in `schema_parts/`), then `workers.sql` with the worker secret in Vault.
3. Storage: the private `documents` bucket is for ID photos and the public `website-assets` bucket is for website images.
4. Auth:
   - Turn on email sign-in and email confirmation.
   - Set the Site URL to `https://pigem-seven.vercel.app` and add `https://pigem-seven.vercel.app/login.html` to Redirect URLs.
   - Set up SMTP with the Gmail account.
   - Email templates: **Magic Link** and **Confirm signup** show the code `{{ .Token }}`. **Reset Password** links to `{{ .RedirectTo }}?type=recovery&token_hash={{ .TokenHash }}`.

## Step 3. Website and backend (Vercel)

1. Import the GitHub repository. Production branch: `main`. Keep the repository root and `vercel.json` as they are.
2. Add the variables below under **Settings → Environment Variables**, for **Production** only. Their names are also in `.env.example`.
3. Redeploy after adding or changing a variable, so the new value is used.

| Group | Variables | Notes |
|---|---|---|
| Supabase | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API. The service role key is secret. |
| Site | `APP_BASE_URL`, `PIGEM_RECOVERY_CALLBACK` | `https://pigem-seven.vercel.app` and `https://pigem-seven.vercel.app/login.html` |
| Workers | `SCREENING_WORKER_SECRET` | Same value as the Vault secret in `workers.sql` (TROUBLESHOOTING section 7) |
| OpenAI | `OPENAI_API_KEY`, `OPENAI_QUALITY_MODEL` (GPT-6.2 Sol), `OPENAI_MODEL` (GPT-5.4), `OPENAI_QUALITY_EFFORT`, `OPENAI_REASONING_EFFORT`, `OPENAI_TIMEOUT_SECONDS` | Effort defaults: medium (photo check), low (summary). Timeout default: 45 seconds |
| Azure | `AZURE_DI_ENDPOINT`, `AZURE_DI_KEY` | Document Intelligence resource → Keys and Endpoint |
| Dynamsoft | `DYNAMSOFT_SERVER_LICENSE` | Server license key |
| Gmail | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_NAME` | `smtp.gmail.com`, `465`, the Gmail address, its App Password, `PIGEM` |
| reCAPTCHA | `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` | v2 checkbox; add `pigem-seven.vercel.app` to its domains |
| Map | `LOCATIONIQ_API_KEY` | Address search on the map |
| SMS | `PIGEM_SMS_MODE=textbee`, `PIGEM_PHONE_AUTH_ENABLED=1`, `TEXTBEE_API_KEY`, `TEXTBEE_DEVICE_ID`, `TEXTBEE_BASE_URL=https://api.textbee.dev/api/v1`, `TEXTBEE_DAILY_LIMIT=50`, `TEXTBEE_MONTHLY_LIMIT=300`, `TEXTBEE_SIM_SLOT_INDEX=0`, `SUPABASE_SEND_SMS_HOOK_SECRET` | Full steps in TROUBLESHOOTING section 9 |

## Step 4. First Admin

Follow TROUBLESHOOTING section 8. The Admin then invites Agents by Gmail (Admin → Accounts) and creates the Manager.

## Step 5. SMS

Follow TROUBLESHOOTING section 9: Send SMS hook first, then the Phone provider, OTP expiry 300 seconds, then the quick test.

## Step 6. Check everything

1. Run the one-command self-check in TROUBLESHOOTING Step 0. It should return `"all_ok": true`.
2. Do DATABASE_RESET Step 7 (final checks).
3. Submit one application with a good ID and watch it reach the Agent with a screening recommendation.

## Updating the live site

Every change is committed and pushed to `main`; Vercel deploys it to Production by itself. If a change breaks the site, see TROUBLESHOOTING section 6.
