# PIGEM Troubleshooting

Simple steps for problems we may meet during testing or the defense.
Always start with **Step 0**.

---

## Step 0 — Check every service in one command

Run in PowerShell (replace `YOUR_SECRET` with the `SCREENING_WORKER_SECRET` you saved in your private note):

```powershell
Invoke-RestMethod -Uri "https://pigem-seven.vercel.app/api/selftest" -Headers @{ Authorization = "Bearer YOUR_SECRET" } | ConvertTo-Json -Depth 4
```

- `"all_ok": true` → every service works.
- Any `"ok": false` → read its `"detail"`, then go to the matching section below.

---

## 1. SMS stopped sending (Textbee)

**Why it happens:** the free Textbee plan allows **50 SMS per day and 300 per month**. The Admin gets an email when the daily count gets low.

**Quick checks on the gateway phone**
1. Textbee app is open and logged in.
2. Phone is charging and has Wi-Fi or mobile data.
3. SIM has load or an active unli-text promo.
4. Selftest line "Textbee SMS phone gateway" says `Phone online`.

**If the limit is used up — switch to a second Textbee account**
1. On a computer, go to textbee.dev and **register a new account** (use another Gmail).
2. On the gateway phone, open the Textbee app → **Log out** → log in with the new account.
3. In the new dashboard: **Generate API Key** (copy it) and copy the new **Device ID**.
4. Vercel → pigem → Settings → Environment Variables → edit:
   - `TEXTBEE_API_KEY` = new key
   - `TEXTBEE_DEVICE_ID` = new device ID
5. Vercel → Deployments → latest Production → **⋯ → Redeploy**.
6. Run Step 0 again. Textbee should say `Phone online`.

**Important:** SMS failing never blocks an application. Email and in-app notices still work.

---

## 2. Vercel limits reached ("function storage", usage, or build too big)

**Check:** Vercel → pigem → **Usage** tab. A red bar means a limit is reached.

**Fix — upgrade to Pro (same project, nothing to re-enter):**
1. Vercel → Settings → **Billing** → Upgrade to **Pro**.
2. Your environment variables, domain and deployments **stay the same**. You do not need your API keys again.
3. Deployments → latest Production → **Redeploy**.

**If the build fails with "Function size too large":** tell Claude Code the exact error text. Usually a file was added to the `api/` folder by mistake.

---

## 3. Screening is not running

1. Step 0: check **OpenAI**, **Azure** and **Dynamsoft** lines.
   - OpenAI `no credit or rate limit` → add credit at platform.openai.com → Billing.
   - Dynamsoft `License problem` → the trial expired. Screening still works (it skips the photo clean-up). Renew the trial at dynamsoft.com → Customer Portal, then update `DYNAMSOFT_SERVER_LICENSE` in Vercel and redeploy.
2. Supabase → SQL Editor → run:
   ```sql
   SELECT status, return_message, start_time FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;
   SELECT status_code, created FROM net._http_response ORDER BY created DESC LIMIT 5;
   ```
   `status_code` 200 = the worker answered. 401 = the Vault secret and the Vercel `SCREENING_WORKER_SECRET` are different → make them the same.

---

## 4. Emails are not arriving

1. Check the **Spam** folder first.
2. Step 0 line "Gmail SMTP": `ok: false` → the Gmail app password was removed. Create a new one at myaccount.google.com → Security → App passwords, update `SMTP_PASSWORD` in Vercel **and** in Supabase → Authentication → SMTP Settings, then redeploy.

---

## 5. Site shows errors after a few days unused

Supabase Free pauses a project after 7 days without activity.
Supabase dashboard → your project → **Restore project**. Wait 2–3 minutes, then run Step 0.

---

## 6. A change broke the live site

Vercel → Deployments → find the last deployment that worked → **⋯ → Promote to Production**. The old working version is live again in seconds.

---

## 7. Make a new worker secret

Do this if the worker secret was shown to someone (for example in a screenshot or a shared chat).
The same secret must be in **two places**: Vercel and the Supabase Vault.

1. Make a new secret in PowerShell. It prints 64 letters and numbers:
   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
   ```
   Copy it into your private note.
2. Vercel → pigem → Settings → Environment Variables → edit `SCREENING_WORKER_SECRET` → paste the new value → Save.
3. Vercel → Deployments → latest Production → **⋯ → Redeploy**.
4. Supabase → SQL Editor → run this ONE line with the new value, then delete the value from the editor:
   ```sql
   SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name = 'pigem_worker_secret'), 'PASTE_THE_NEW_SECRET_HERE');
   ```
5. Run Step 0 with the new secret. Then check section 3: `status_code` should be 200, not 401.
6. Make sure only the two PIGEM schedules exist. In SQL Editor run:
   ```sql
   SELECT jobid, jobname, schedule FROM cron.job;
   ```
   You should see exactly `pigem-screening-worker` and `pigem-notification-worker`. Remove any other worker schedule left from an older setup with `SELECT cron.unschedule(<jobid>);` (use its number). An old schedule keeps calling the workers with an old secret, and Vercel shows those calls as 401.

**Step 0 answers "Sign in to continue."** The secret you typed is not the `SCREENING_WORKER_SECRET` saved in Vercel. Do this section to set one new secret in both places.

---

## 8. Create a new Admin

There is only **one** Admin. The Admin signs in with a username, and their Gmail is the "owner" login.

**A. First Admin (or after a database reset)**
1. Supabase → Authentication → Users → **Add user** → **Create new user**: the owner Gmail and a strong password, tick **Auto Confirm User**.
2. Supabase → SQL Editor → run (use the same Gmail):
   ```sql
   SELECT public.pigem_generate_admin_code('owner@gmail.com');
   ```
   Copy the code it returns. It works for **15 minutes**.
3. Open `https://pigem-seven.vercel.app/admin-login.html` → **First Admin setup**: enter the owner Gmail, its password, the code, an Admin username and the full name → **Activate Admin**.
4. Sign in on the Admin login with the new username and the owner password.

**B. Replace the Admin (the old Admin login is lost)**
1. Supabase → SQL Editor → run this. The old Admin stays in the records (logs, offers) but can no longer sign in:
   ```sql
   UPDATE public.users SET role = 'manager', active = false, username = left(username, 26) || '_old' WHERE role = 'admin';
   ```
2. Do steps A1 to A4 for the new owner Gmail.

**C. The Admin only forgot the password**
Supabase → Authentication → Users → find the owner Gmail → **⋯ → Send password recovery** (or set a new password there). No SQL needed.

---

## 9. Turn SMS on (needed for the mobile code, correction requests and final results)

SMS is not optional: the customer verifies a mobile number when registering, and the system texts that number for correction requests and final results. It works only when all of these are set.

1. **Gateway phone:** the Textbee app is open and logged in, the phone is charging, has signal and data, and the SIM has load.
2. **Vercel → pigem → Settings → Environment Variables (Production):**
   - `PIGEM_SMS_MODE` = `textbee`
   - `PIGEM_PHONE_AUTH_ENABLED` = `1`
   - `TEXTBEE_API_KEY` and `TEXTBEE_DEVICE_ID` from the Textbee dashboard
   - `SUPABASE_SEND_SMS_HOOK_SECRET` = the secret from step 3 (starts with `v1,whsec_`)
3. **Supabase → Authentication → Hooks → Send SMS hook:** type HTTPS, URL `https://pigem-seven.vercel.app/api/auth/send-sms`, generate the secret, copy it into Vercel (step 2), and enable the hook. Do this **before** step 4: with the hook on, Supabase sends every SMS code through PIGEM and Textbee, not through Twilio or another provider.
4. **Supabase → Authentication → Sign In / Providers → Phone:** turn it on and save.
   - Set **SMS OTP Expiry** to `300` (5 minutes) so the customer has time to type the code. Keep the OTP length at 6.
   - If the page still asks for SMS provider details even though the hook is on, choose any provider, type `pigem` in its fields and save. The hook is used instead, so these values are never used.
5. Vercel → Deployments → latest Production → **⋯ → Redeploy** (new environment variables only work after a redeploy).
6. Run Step 0: the Textbee line says `Phone online`.
7. Quick test: sign in as a customer → Settings → enter a mobile → **Send SMS code**. The code arrives within about a minute and **Verify** accepts it. Admin → APIs → SMS panel shows the message in today's count.

**Good to know:** the gateway phone does not need to be on the screen. Textbee wakes it with a push message. The app reports its status (heartbeat) only every so often, so "last seen" can be up to about an hour old; PIGEM warns only after 2 hours without a report.

**If the code does not arrive:** check section 1 (limit, load, signal). Admin → APIs → SMS panel shows the count for today and the gateway status. A customer who cannot get the code during registration sees the PIGEM hotline and support Gmail, and can finish later in Settings.

---

## 10. Defense-day screening check

Do this on the day of the defense so the screening works in front of the panel.

**The night before**
1. Run Step 0. `"all_ok": true`, and `settings` shows `PIGEM_SMS_MODE: textbee`. The two OpenAI lines, Azure, Dynamsoft, Gmail SMTP and Textbee must each be `ok: true`.
   Then in Supabase → SQL Editor: `SELECT status_code FROM net._http_response ORDER BY created DESC LIMIT 5;` shows 200 (the workers answer).
2. Check the balances:
   - OpenAI: platform.openai.com → Settings → Billing. Keep at least USD 5.
   - Azure: portal.azure.com → your Document Intelligence resource → Overview (pricing tier and usage) and Cost Management.
   - Dynamsoft: dynamsoft.com → Customer Portal → Licenses. The trial must not expire before the defense.
3. Optional, on the laptop: put sample photos in a folder outside the repository (for example `C:/pigem-samples`) and run
   `python archive/tools/screening_smoke.py C:/pigem-samples`.
   Each photo prints its decision: good ID → `read_original` or `enhance`, mouse or ATM card → `auto_correction`, blurry ID → `new_photo_needed` or `enhance`.

**30 minutes before**
1. Admin → Screening: the switch at the top right shows ON. Admin → APIs: every service is green.
2. Warm-up run on the production site: submit one application with a good ID and one with a mouse photo.
   - Each finishes in about 1 to 2 minutes without anyone pressing a button.
   - Good ID: the Agent sees the screening card ("Photos are clear" or "Photos enhanced").
   - Mouse photo: the application is Rejected (minor) by screening with a polite reason, and the applicant's Gmail gets the correction email.
3. If a run stays in the Queue for more than 3 minutes, check section 3.

**If a service fails during the defense**
1. Admin → Screening → switch screening **OFF**. New applications go straight to the Agent with "AI screening is unavailable. Please review the ID photos and details manually."
2. Say to the panel: "The screening only assists the Agent. When an outside AI service is down, the Agent reviews the same photos manually, and no application is lost."
3. After the defense, fix the service (section 3) and turn screening ON again.

## 11. "Secure data service unavailable" or a 503 error

**What it means.** The website asked the database (Supabase) for data and did not get an answer in time. The Vercel log shows `supabase route=/rest/v1/... error=unreachable kind=ReadTimeout` (or `ConnectTimeout`). The database was busy, not deleted. The free Supabase plan has a small database, and every open portal tab asks it for updates.

**What the system already does.**
- The server keeps its database connections open and tries again twice when a connection fails or a read takes too long.
- The browser tries a failed read once more after 1.5 seconds.
- Portal pages refresh every 15 seconds (every 5 seconds only while a screening runs) and stop refreshing while the tab is hidden.

**What to do.**
1. Wait 10 seconds and refresh the page. Most cases end here.
2. Close portal tabs you are not using, on every device. Each open tab adds load.
3. Supabase → your project → Reports → Database: if CPU or memory stays near 100% for several minutes, wait for running screenings to finish.
4. Supabase → Logs → Postgres: look for errors at the same time as the Vercel log line.
5. If it keeps happening with normal use, upgrade Supabase to Pro (a stronger database). Upgrading Vercel does not help, because Vercel is not the part that is slow.

**Not the same as a real error.** When the message names a reason (for example "Enter a valid Gmail address"), the database answered and the problem is the input, not the connection.

## 12. Demo setup for the defense

The free database is the slow part, and every open PIGEM tab asks it for updates. What matters is how many tabs are open, not how many devices you use.

**Devices**
1. **Laptop 1 (presenter):** one browser window with one tab per portal you show (Admin, Manager, Agent). Use a separate **incognito window** for each role, so signing in as one role does not sign out another. Close any tab you are not using.
2. **Phone:** only for the customer steps (QR upload, SMS code, customer view).
3. **Everyone else closes PIGEM** on their own laptops and phones during the demo. Ten teammates with the dashboard open add as much load as the demo itself.

**30 minutes before**
1. Do section 10 ("Defense-day screening check").
2. Open each portal once and submit one good-ID application. Make sure screening finishes, so the database and Vercel are awake.
3. Keep the phone's mobile hotspot ready as a second internet connection.

**If something happens during the demo**
- **One page shows "Secure data service unavailable":** wait about 10 seconds and refresh. The server and the browser already try again by themselves (section 11).
- **The whole site shows a Vercel error page** ("A server error has occurred", `INTERNAL_UNEXPECTED_ERROR`): this is Vercel's network, not PIGEM. Switch the laptop to the phone's hotspot and refresh; a different network often reaches Vercel through another route.
- **Screening is stuck:** Admin → Screening → turn it **OFF**, and use the line from section 10: "The Agent reviews the same photos manually; no application is lost."
- **A button seems slow:** keep talking for 10 seconds while it finishes. Do not click the same button again and again.

**If it keeps happening even with one laptop:** upgrade Supabase to Pro (about USD 25 a month), even for just the month of the defense. Upgrading Vercel does not help.

---

## Keep your keys safe from now on

Vercel hides secret values after saving. Whenever you create or change a key, also save it in a private note (or a password manager) on your phone. Never put keys in GitHub.
