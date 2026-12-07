# PIGEM

PIGEM receives fiber applications and helps staff review ID photos. Customers submit and track applications, Agents review and encode them, Managers handle operations and website content, and the Admin manages accounts and system settings. Staff record the external provider's decision in PIGEM after encoding.

## Local setup

1. Use Python 3.11 and an isolated Supabase instance with fictional data. Install the API packages with `python -m pip install -r api/requirements.txt`.
2. Set the server variables from `.env.example`. Keep credentials outside Git. The browser receives only public settings from `/api/config.js`.
3. Apply `schema.sql` once to the empty Supabase instance. It creates the tables, public catalog, private document bucket and role policies. Store public graphics in `website-assets`. The schema refuses to run on an existing PIGEM database. Existing installations use reviewed migrations.
4. Run the API from the project root with `python -m uvicorn api.index:app --reload` if Uvicorn is installed. To use the existing web and API routes together, run `vercel dev` if the Vercel CLI is already set up. Use the commands only with isolated configuration.
5. For the first test Admin, invite the owner through Supabase Auth and let them finish verification and set their own password. Run `python scripts/setup_admin.py`, enter the exact Auth user ID, and confirm the email and chosen username. The script uses the owner-only service credential. Turn on `PIGEM_S5_CUTOVER=1` **only in the isolated environment** to exercise the verified username login.

## Folder structure

```text
web/html/      Public and portal pages
web/css/       main.css imports layout, components and page styles in order
web/js/        Page behavior, secure account and document calls, Supabase queries
api/           FastAPI, email, the screening pipeline and its worker
scripts/       Guided first Admin setup
migrations/    Preserved SQL patches and the guarded security upgrade
tests/         Fictional screening, access and PostgreSQL fixtures
schema.sql     Fresh Supabase database
vercel.json    Existing page and API routes
```

## How screening works

- The Python worker reads the submitted photos from private Supabase Storage. OpenAI assesses the application checks and ID photos together. It identifies suspected non-ID uploads, wrong sides and quality problems.
- Dynamsoft and Pillow prepare a separate reading copy when a photo is judged fixable. Azure Document Intelligence reads the ID fields, and Python compares them against the form.
- OpenAI generates a preliminary recommendation from the comparison. Staff see a short queue summary and detailed findings. Confirmed physical defects can request a photo replacement. Staff review uncertain cases and make the decisions.
- Gmail SMTP is the email provider. The notification API checks the signed-in staff role and application and uses the recipient from the application record. Existing in-app history stays available for the workflows that use it.

## Checks and release

Run Python checks with `python -m unittest discover -s tests`. The database fixtures use the optional Node package `@electric-sql/pglite`. After installing it in a local test environment, run `node tests/test_fresh_schema.cjs` and `node tests/test_s5_policies.cjs` from the project root. Python tests stub external services. The database fixtures use embedded PostgreSQL.

Before release, finish server-owned intake and email activation, protected portal writes, and complete document mapping. Rehearse Auth, PostgreSQL, Storage and provider calls together in isolation. Keep real document collection paused until the owner has verified Production containment. Preserve the database and original objects, and review the upgrade and recovery plan in `PIGEM_S5_R2_RELEASE_CHECKPOINT.md` and `PIGEM_S5_R2_CONTAINMENT.md`. Set up the existing worker schedule from `migrations/schedule-background-screening.sql` only after the verified release is ready.
