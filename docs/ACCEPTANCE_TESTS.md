# PIGEM Final Acceptance Test

Run on the production site **https://pigem-seven.vercel.app**.
The tests follow one story from start to finish: customers apply, screening checks the IDs, an Agent handles the applications, the Manager runs the website, and the Admin watches everything.
Each section starts with **How it works**: a short explanation you can also use at the defense.

**How to mark:** `[x]` = passed. If a line fails, write the reason after it and send the item number, a screenshot and the red line from F12 → Console.
**Before each section:** press **Ctrl+Shift+R** so the page loads the newest files (on the phone: close the tab and open the site again).

**You need:**
- a laptop (Chrome) and a phone
- Customer A's Gmail, and a new Gmail for the invited agent (one that has never applied or registered)
- a mobile number that can receive SMS (for Customer A)
- the Admin and Manager accounts, and Agent 1
- the Textbee gateway phone (only for the SMS part): on, charging, with load (TROUBLESHOOTING section 9)

Testers: ______________________  Date: ______________

Earlier runs with their notes are saved in `archive/acceptance/` (run 1: Dec 20, run 2 and run 3: Dec 21).

**This is the shorter run 4.** Items that passed are removed; the remaining items keep their old numbers so the manuscript references stay correct.
- Passed in run 2: 5–17, 19–32 and 42.
- Passed in run 3: 18, 33–41, 44–55, 57–69, 71–88, 90–96, 98–110, 112 and 114.

**No database reset is needed for run 4.** The Dec 21 (evening) fixes changed only the website and the server, not the database. Keep the accounts and applications from run 3.

---

## 0. Ready check (10 minutes)
> **Do this first on the defense day too:** TROUBLESHOOTING section 10, "Defense-day screening check".

- [ ] 1. Self-test command (TROUBLESHOOTING Step 0): `"all_ok": true`, `settings` shows `PIGEM_SMS_MODE: textbee`, and the Textbee line says `Phone online`. (If SMS is not set up yet, only the Textbee line may fail.)
- [ ] 2. SQL `SELECT status_code FROM net._http_response ORDER BY created DESC LIMIT 5;` shows 200.
- [ ] 3. SQL `SELECT to_regprocedure('public.pigem_finish_correction_email(text,text)') IS NOT NULL AS screening_notices;` shows `true`.
- [ ] 4. Vercel → Deployments: the latest `main` deployment is Ready and marked Production.

## Fixes to check again (changed on Dec 21, evening)
> **How it works:**
> - **Same Gmail, any device:** the verified Gmail is the customer's account. A new application with that Gmail is added to the same account, from any phone or laptop, signed in or not.
> - **Agent invitation:** the link in the invitation email is a long one-time code sent only to the invited Gmail. The registration page asks the server to check it, then the invited person picks a username and password. The name comes from the invitation.
> - **Unassign:** when the Manager sets an application to "Unassigned", the server puts it back in the Public Queue as Pending Review, so any agent can claim it and it shows in every agent's calendar.
> - **Disabled account:** an agent who is disabled and types the right password is told the account is disabled, instead of "Invalid sign-in details".

- [ ] 115. On a **different device** from the one where Customer A is signed in (and not signed in there), apply with Customer A's Gmail → "Send code" → verify → **Next** works (no "already in the system" message) → submit. Customer A's dashboard then lists this new application with the others.
- [ ] 56. The Manager (or Admin → Accounts → Invite agent by Gmail) invites the new agent Gmail. Open the link in that Gmail (on the phone): the page shows "INVITATION VERIFIED" and "Welcome, <name>"; choose a username and password → "Agent Account Created" → sign in on the Staff login with that username. Opening the same link again says "This registration link was already used." The Manager's Registration links show it as registered.
- [ ] 70. Manager → All Applications → open an application in **Under Agent Review** → Assign: **- Unassigned -** → Save → "Released ... back in the Public Queue". The agents see it in **Public Queue** and can claim it again. (Also open the application left unassigned in run 3, Axcel Jordan, and save it as Unassigned once: it moves to the Public Queue.) Hand over to another agent still works.
- [ ] 116. After item 70, every agent's **Calendar** (and the calendar on the Overview) shows the released application on the date it was submitted. An application the Manager assigns to the new agent from item 56 shows in that agent's calendar.
- [ ] 89. Admin disables an agent → the agent signs in with the right password → the message says "This account is disabled. Contact the System Administrator ..." (not counted as a failed attempt). A wrong password still says "Invalid sign-in details". Enabling the agent again lets them sign in.
- [ ] 113. Overview line charts (Agent "Assigned applications by date", Manager "Assigned applications"): the chart stays inside its white box (the last date is not cut by the box edge), and no number or date has the line running through it. Check on the laptop and on the phone.

## 11. Recovery (read, no clicking needed)
- [ ] 111. The team knows TROUBLESHOOTING sections 1–12: SMS outage, Vercel limits, screening stuck, email, paused Supabase, rollback (Promote to Production), new worker secret, new Admin, turning SMS on, the defense-day screening check, 503 / "Secure data service unavailable", and the demo setup for the defense; and the fresh-database steps in `docs/DATABASE_RESET.md`.

## Last: SMS (after TROUBLESHOOTING section 9)
> **How it works:** SMS (Textbee, 50 a day, 300 a month) is only for the mobile verification code, correction requests (minor rejection) and final results (Approved, or major Rejected), always to the verified mobile. Gmail carries every notice.

- [ ] 43. Sign in as Customer A again. Enter Customer A's mobile → "Send SMS code" → the SMS arrives → enter it → "Verify mobile number" opens My Account. A wrong code is refused.
- [ ] 50. Settings shows the verified mobile and the **Notifications** part: "Gmail: every notice ..." and "SMS to your verified mobile: verification codes, correction requests, and the final result of an application". There is no switch to turn Gmail or SMS off.
- [ ] 117. With SMS on, repeat the SMS part of 65 (minor rejection: "PIGEM: Your application needs a correction ..."), 67 (approval: "PIGEM: Your application was approved ...") and 68 (provider major rejection: "PIGEM: Your application was not approved ..."). Each SMS arrives on Customer A's verified mobile.
- [ ] 97. The SMS panel (Admin → APIs) shows usage against 50/day and 300/month and the gateway heartbeat. Today's count matches the SMS sent in this test.

---
**Result:** ____ / 15 passed (run 4).
**Blocking failures:** ______________________
