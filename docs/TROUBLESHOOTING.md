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

## Keep your keys safe from now on

Vercel hides secret values after saving. Whenever you create or change a key, also save it in a private note (or a password manager) on your phone. Never put keys in GitHub.
