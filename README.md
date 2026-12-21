# PIGEM

Web-Based Internet Service Application System with AI-Assisted Requirements Screening for PIGEM Combined Facilities Support Services.

Customers apply online with a verified Gmail address. AI-assisted screening checks every application and gives the Agent a preliminary recommendation. Agents prepare the encoding, and Red Fiber keeps the final validation, approval and rejection.

Live site: https://pigem-seven.vercel.app (Vercel Production from the `main` branch only)

## Documents

Everything for the defense and for setup is in [docs/](docs/):

- [PIGEM_Final_Defense_Updated_ERDs.pptx](docs/PIGEM_Final_Defense_Updated_ERDs.pptx): the defense presentation
- [ourfinalfinalmanuscript.pdf](docs/ourfinalfinalmanuscript.pdf): the final manuscript
- [SETUP_GUIDE.md](docs/SETUP_GUIDE.md): setup from nothing (accounts, database, Vercel variables, first Admin, SMS)
- [DATABASE_RESET.md](docs/DATABASE_RESET.md): wipe and reinstall the database
- [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md): fixes, SMS setup, defense-day checks
- [ACCEPTANCE_TESTS.md](docs/ACCEPTANCE_TESTS.md): the final acceptance test
- [PIGEM_GABAY_TAGALOG.md](docs/PIGEM_GABAY_TAGALOG.md): study guide in Tagalog

## Business rules

- A Customer applies first, then registers with the same verified Gmail address. One account may own several applications.
- Statuses: Pending Review → Under Agent Review → Encoding → Approved or Rejected.
- Screening never approves. It rejects automatically only a photo that is clearly not an ID; the Agent makes every other decision.
- Gmail carries every notice. SMS (Textbee) is required and is used for the mobile verification code, correction requests and final results.
- Mobile verification is required at registration. Maintenance mode is Admin-only.

## Source

| Path | What it is |
|---|---|
| `web/html`, `web/css`, `web/js` | Public pages and the Customer, Agent, Manager and Admin portals |
| `api/index.py` | All API routes (FastAPI on one Vercel function) |
| `api/access.py` | Sign-in, roles and the database connection |
| `api/applications.py` | Public application intake |
| `api/screening_queue.py`, `quality.py`, `enhancement.py`, `extraction.py`, `comparison.py`, `screening.py` | Screening: OpenAI photo and form check, Dynamsoft/Pillow reading copy, Azure ID reading, comparison, recommendation |
| `api/notifications_worker.py`, `mailer.py`, `textbee.py`, `sms_admin.py` | Gmail and SMS notices, the Supabase Send SMS hook |
| `api/selftest.py` | One-request check of every service (TROUBLESHOOTING Step 0) |
| `schema.sql` | The whole database: tables, security rules, triggers and functions |
| `workers.sql` | Schedules the two background workers every minute |
| `reset_database.sql` | Wipes the database before a fresh install |
| `vercel.json` | Routes and function settings |

Keys stay in Vercel environment variables (names in `.env.example`). Never commit keys.
