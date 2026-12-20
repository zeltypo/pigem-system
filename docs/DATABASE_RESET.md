# Fresh database: reset and set up PIGEM

Use this to start the database from zero before a full acceptance test or the defense.
It takes about 20 minutes. Follow the steps in order and do not skip the checks.

**Warning:** this deletes every application, notification, log and login account (customers, agents, manager and the Admin). It cannot be undone. Only test data should be in the database.

**What stays:** Supabase settings, Auth email templates, SMTP, the Send SMS hook, API keys, the storage buckets, and the worker secret saved in Vault. Nothing changes in Vercel or GitHub.

You need:
- the Supabase dashboard (project `pigem`) open in the browser
- these files from the repository on the laptop: `reset_database.sql`, `schema.sql` (or the 3 parts in `archive/schema_parts`), `workers.sql`
- the owner Gmail and a new strong password for the Admin

Note: after a reset you do **not** need to run any file in `archive/migrations`. `schema.sql` already contains every update, including the Dec 21 screening notices.

---

## Step 1. Empty the photo storage (optional, recommended)
Old ID photos stay in storage after the reset, but no application points to them anymore.

1. Supabase → **Storage** → bucket `documents` → select all folders → **Delete**.
2. Do the same for `pigem-phone-transfers` if it exists.
3. Do **not** delete the buckets themselves, and do not empty `website-assets` (it holds the website pictures and plan images).

## Step 2. Wipe the database
1. Supabase → **SQL Editor** → **New query**.
2. Open `reset_database.sql`, copy all of it, paste it, and press **Run**.
3. Expected result: `Success. No rows returned`.

What it does, in order:
1. stops the two worker schedules
2. removes PIGEM triggers from the Supabase users table
3. removes PIGEM storage rules
4. drops every PIGEM table and function
5. deletes all login accounts

If it shows an error, nothing was changed (it runs as one transaction). Send a screenshot of the red message.

## Step 3. Install the database
1. **New query** → paste all of `schema.sql` → **Run**.
2. Expected result: `Success. No rows returned`.
3. If the editor says the query is too large or times out, run the 3 parts instead, in order, each in a new query:
   1. `archive/schema_parts/schema_part1_of_3.sql`
   2. `archive/schema_parts/schema_part2_of_3.sql`
   3. `archive/schema_parts/schema_part3_of_3.sql`

   Each one must say `Success` before you run the next.

Check:
```sql
SELECT count(*) AS tables FROM information_schema.tables WHERE table_schema IN ('public','pigem_private');
```
Expected: `38`.

## Step 4. Turn the background workers on
1. First check that the worker secret is still in Vault:
   ```sql
   SELECT name FROM vault.secrets WHERE name = 'pigem_worker_secret';
   ```
   - One row: go on to step 2.
   - No row: run this one line with the same value as `SCREENING_WORKER_SECRET` in Vercel, then delete the value from the editor:
     ```sql
     SELECT vault.create_secret('PASTE_THE_SECRET_HERE', 'pigem_worker_secret');
     ```
2. **New query** → paste all of `workers.sql` → **Run**.

Checks:
```sql
SELECT jobname, schedule, active FROM cron.job;
```
Expected: `pigem-screening-worker` and `pigem-notification-worker`, both `* * * * *` and `true`.

Wait 2 minutes, then run:
```sql
SELECT status_code, created FROM net._http_response ORDER BY created DESC LIMIT 5;
```
Expected: `200` on the newest rows (the workers answered).

## Step 5. Create the Admin
Follow **TROUBLESHOOTING section 8A** ("First Admin (or after a database reset)"):
1. Authentication → Users → **Add user**: owner Gmail, password, **Auto Confirm User** ticked.
2. SQL Editor: `SELECT public.pigem_generate_admin_code('owner@gmail.com');` and copy the code (it works for 15 minutes).
3. `https://pigem-seven.vercel.app/admin-login.html` → **First Admin setup** → enter the Gmail, password, code, Admin username and full name → **Activate Admin**.
4. Sign in as the Admin.

The Admin then creates the Manager (Accounts → **+ Add Manager**). Agents join through **Invite agent by Gmail** or **+ Add Agent**.

## Step 6. Turn SMS on (needed for the mobile code)
If you have not done it yet, follow **TROUBLESHOOTING section 9** now. Without it, the customer's mobile verification code (acceptance item 43) and the SMS notices cannot work.

The Send SMS hook and the Vercel settings are not touched by the reset. If SMS worked before the reset, it still works.

## Step 7. Final checks
1. Run the self-test (TROUBLESHOOTING Step 0): `"all_ok": true`.
2. SQL check:
   ```sql
   SELECT to_regprocedure('public.pigem_finish_correction_email(text,text)') IS NOT NULL AS screening_notices;
   ```
   Expected: `true`.
3. Open `https://pigem-seven.vercel.app` with **Ctrl+Shift+R**: the home page loads.

   It shows the default website text until the Manager publishes content. Plans appear after the Manager registers an ISP and its plans.
4. Admin → **APIs**: every service is green.

Then start `docs/ACCEPTANCE_TESTS.md` at section 0.

---

## If something goes wrong
- **A step shows a red error:** stop, take a screenshot of the whole message, and do not run the next file.
- **Step 3 fails halfway (parts):** run Step 2 again, then Step 3 again from part 1.
- **Workers show no `200`:** check that the Vault secret matches `SCREENING_WORKER_SECRET` in Vercel (TROUBLESHOOTING section 7), and see section 3.
- **"Secure data service unavailable" or 503 during setup:** see TROUBLESHOOTING section 11.
