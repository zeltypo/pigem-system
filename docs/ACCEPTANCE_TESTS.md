# PIGEM Final Acceptance Test

Run on the production site **https://pigem-seven.vercel.app**.
The tests follow one story from start to finish: customers apply, screening checks the IDs, an Agent handles the applications, the Manager runs the website, and the Admin watches everything.
Each section starts with **How it works**: one sentence that you can also use to explain the system at the defense.

**How to mark:** `[x]` = passed. If a line fails, write the reason after it and send the item number, a screenshot and the red line from F12 → Console.
**Before each section:** press **Ctrl+Shift+R** so the page loads the newest files.

**You need:**
- a laptop (Chrome) and a phone
- 3 Gmail accounts: Customer A, Customer B, and one for the invited agent
- the Admin and Manager accounts
- photos:
  - a good ID (government ID with a birth date)
  - a Student ID or Company ID
  - a blurry ID
  - an ATM card
  - a photo that is not a card (e.g. a mouse)

Testers: ______________________  Date: ______________

(The first run with its notes is saved in `archive/acceptance/`.)

---

## 0. Ready check (5 minutes)
- [ ] 1. Self-test command (TROUBLESHOOTING Step 0, new worker secret): every line `true` except Textbee.
- [ ] 2. SQL `SELECT status_code FROM net._http_response ORDER BY created DESC LIMIT 5;` shows 200.
- [ ] 3. Vercel → Deployments: the latest `main` deployment is Ready and marked Production.

## 1. Public website
> **How it works:** the pages are plain HTML/CSS/JS. Website text, plans and announcements come from the database through FastAPI (`/api/content/public`).

- [ ] 4. Home loads with banners, plans and footer; F12 Console has no red errors.
- [ ] 5. On a phone (360px wide), the top bar and menu work; the menu's close button is an icon, not an emoji.
- [ ] 6. The About and Privacy pages load.
- [ ] 7. FAQ "Help from PIGEM" shows the hotline, Facebook and pigem.support.info@gmail.com.
- [ ] 8. *(retest)* A published announcement shows as a card: type label, title, message, one time line, close button. The close button hides it.
- [ ] 9. Choosing a plan opens Apply with that plan selected.
- [ ] 10. *(retest)* No announcement card appears on the Apply page.

## 2. Customer A applies on the laptop (good ID)
> **How it works:** reCAPTCHA blocks bots. The Gmail is verified with a 6-digit code from Supabase Auth. The photos go to private storage, and FastAPI saves the application.

- [ ] 11. reCAPTCHA appears first; closing it returns to Home.
- [ ] 12. Empty required fields show clear errors; a non-Gmail address is refused.
- [ ] 13. "Send code" sends a 6-digit code to Customer A's Gmail; a wrong code is refused; the right code shows "Email verified".
- [ ] 14. Resend works and the timer restarts.
- [ ] 15. The map pin fills barangay / city / province; an address outside the service area is refused politely.
- [ ] 16. The ID type list has no credit card; Student ID and Company ID are there.
- [ ] 17. The good ID photo shows a preview; the blurry photo shows a quality warning.
- [ ] 18. Submit is blocked until both agreements are ticked.
- [ ] 19. Submit shows the reference number and "We sent the details to your Gmail". Double-clicking creates only one application.
- [ ] 20. Customer A gets the confirmation Gmail (PIGEM logo, working link, "register with the same Gmail").
- [ ] 21. Leaving a half-filled form asks: Save and leave / Leave without saving / Keep editing.

## 3. Customer B applies on the phone through a referral link (Student ID)
> **How it works:** an Agent's referral link sends the application straight to that Agent. "Continue on another device" copies the form to the phone through a one-time QR link. The Gmail must be verified again on the phone, because a login never moves between devices.

- [ ] 22. The Agent requests a referral link; the Manager approves it (Agents → Referral links); the Approve button is fully visible.
- [ ] 23. On the laptop, open the referral link and fill the form for Customer B with a Student ID; "Continue on another device" shows a QR code.
- [ ] 24. *(retest)* Scanning the QR opens the form on the phone with the details filled. Contact details says "Verify your Gmail on this device", and Send code is ready.
- [ ] 25. *(retest)* After verifying on the phone, Submit works and the application goes to **Customer B's** Gmail (check the confirmation Gmail).
- [ ] 26. The laptop shows the phone's progress; "Back to desktop" brings the latest changes back.
- [ ] 27. Opening the same QR link again shows a clear "expired or used" message.
- [ ] 28. *(retest)* In a browser that is signed in to Customer A, the Apply Gmail field is locked to Customer A and says "You are applying as ... Not you? Sign out". Sign out unlocks it.

## 4. Screening (AI)
> **How it works:** a database trigger wakes the Vercel worker (a cron job is the 1-minute safety net). In order:
> 1. gpt-6.2-sol checks what each photo shows.
> 2. Dynamsoft straightens and cleans the photo.
> 3. Azure reads the ID text.
> 4. Python compares it with the form and picks the route.
> 5. gpt-5.4 writes the remarks.
>
> A human Agent always decides.

- [ ] 29. Customer A's application finishes screening within a few minutes without anyone pressing a button.
- [ ] 30. *(retest)* The Agent sees the colored screening card: verdict bar (green / amber / red), What to do, Findings, Form compared with the ID, Checks. No emojis anywhere on the Agent page.
- [ ] 31. *(retest)* The Photo cleanup line says what was done (straightened and cropped, turned upright, brightened, or no cleanup needed).
- [ ] 32. *(retest)* Customer B's Student ID shows Birth Date "Not on this ID type", not a mismatch, and the age check uses the form.
- [ ] 33. A wrong name or birth date on a government ID is shown as "Different".
- [ ] 34. A mouse photo → rejected by screening (minor) with a polite "Hello! ..." reason.
- [ ] 35. An ATM card → rejected by screening (minor) with a polite reason.
- [ ] 36. Admin turns screening OFF → new applications are not screened and show "AI screening is unavailable. Please review the ID photos and details manually."; turning it ON resumes.

## 5. Customer account
> **How it works:** a customer account is the Gmail that applied. Registering connects every application with that Gmail. Customers only see Processing, Approved or Rejected.

- [ ] 37. Register Customer A (6-digit code, username, password); the earlier application appears in the dashboard.
- [ ] 38. *(retest)* Register with a Gmail that never applied shows "We found no application with this Gmail. Apply first, then register with the same Gmail."
- [ ] 39. Login with username or Gmail works; a wrong password is refused and counted.
- [ ] 40. Forgot password sends a reset Gmail and the reset works.
- [ ] 41. Overview shows Processing / Approved / Rejected cards; details show the reference, plan, address and timeline.
- [ ] 42. *(retest)* Settings → Personal preferences → "Send me PIGEM offers and promos" saves and is still ticked after reloading.
- [ ] 43. Applying again from the dashboard works without typing everything again.
- [ ] 44. The notification bell shows status updates; Mark as read works.
- [ ] 45. The customer cannot open the Agent, Manager or Admin pages.
- [ ] 46. The dashboard works on a phone.

## 6. Agent
> **How it works:** the Public Queue holds unclaimed applications. Claiming moves one to the Agent: Under Agent Review → Encoding (sent to the provider) → Approved or Rejected (minor = the customer can fix it; major = cannot).

- [ ] 47. The Manager sends a registration link to the agent Gmail; the agent registers; the link cannot be used again.
- [ ] 48. A second invite can be declined with a reason; the Manager sees the reason.
- [ ] 49. *(retest)* The Manager adds an agent with **Add agent** (no "Secure data service unavailable"; if it fails, the message names the reason).
- [ ] 50. The agent signs in on the Staff login; Public Queue lists new applications; Search, Refresh and "?" work.
- [ ] 51. *(retest)* The selected tab is underlined (not a red box); "Provider review:" sits on the same line as the tabs.
- [ ] 52. Claim (green) moves the application to My Queue. A second agent cannot claim the same one.
- [ ] 53. Customer B's referral application is already in the referral Agent's queue.
- [ ] 54. Move to Encoding; the Encoding Preparation panel uses icons, not emojis; save the encoding proof.
- [ ] 55. Approve → the customer gets in-app + Gmail.
- [ ] 56. Reject (minor) with a reason → the customer sees "Correct and resubmit"; resubmitting returns it to the same agent.
- [ ] 57. Reject (major) → the customer sees "This cannot be corrected. Contact PIGEM or submit a new application".
- [ ] 58. A provider rejection during Encoding is recorded as source "provider"; the Rejected tab filters by source and minor/major.
- [ ] 59. Release to the public queue and Hand over to another agent both work.
- [ ] 60. Overview chart and Calendar show data; no red errors in the Console.

## 7. Manager
> **How it works:** website editing is locked until an announcement tells customers about the change. Edits are drafts until "Publish changes". Offers go only to customers who said yes.

- [ ] 61. Overview trend and recent activity load; Agents → Manage agents lists the agents with workload.
- [ ] 62. *(retest)* With no active announcement, the sections show a lock icon and the note says why (e.g. "The last one ended ...").
- [ ] 63. *(retest)* Create an announcement → Publish → the sections unlock and customers get the notice. A future start time shows "Scheduled".
- [ ] 64. The editor help pop-up shows once.
- [ ] 65. *(retest)* Edit Home / About / Footer → "Save this draft?" → Preview shows the draft while the public site still shows the old text.
- [ ] 66. *(retest)* "Publish changes" makes the drafts live.
- [ ] 67. *(retest)* Register a new ISP and add its plan → it shows on the website.
- [ ] 68. *(retest)* An Application form edit (label or field) shows on Apply after publishing.
- [ ] 69. *(retest)* After the end time passes, the announcement shows "Ended" by itself and the sections lock again.
- [ ] 70. *(retest)* Offers: create a draft → Publish asks "send ... to N of M customers" → Customer A (opted in) gets the Gmail and the in-app notice; Customer B (not opted in) does not.
- [ ] 71. Offers: Select all → Delete works on drafts.
- [ ] 72. Reports: a date range (no future end date) → PDF and CSV download.
- [ ] 73. The Manager can reject (minor/major) and reassign applications.

## 8. Admin
> **How it works:** there is one Admin. The Admin sees every account and log, controls maintenance and screening, and the APIs page tests each outside service.

- [ ] 74. Admin login → Overview loads; maintenance shows ON in red, OFF in green.
- [ ] 75. *(retest)* Accounts shows all accounts (customers, agents, manager) in grid and list views.
- [ ] 76. Add Agent and Add Manager create accounts; the role cannot be changed later.
- [ ] 77. *(retest)* Disable an agent → they cannot sign in; enabling them again works.
- [ ] 78. *(retest)* Reset an agent's password → the agent signs in with the new password.
- [ ] 79. *(retest)* Delete an agent → it appears in Deleted accounts.
- [ ] 80. *(retest)* Staff password reset requests can be handled.
- [ ] 81. *(retest)* Turn maintenance ON with a maintenance announcement → the public site shows the paused note; Apply shows "New applications are paused"; the Manager and agents get a notification (also the second time today).
- [ ] 82. Maintenance OFF → applying works again.
- [ ] 83. Screening page: Queue / Completed / Incomplete; opening one shows the same colored screening card.
- [ ] 84. APIs page: each service is green or red with a reason; Test buttons answer; the Gmail tester sends a test email that matches the preview.
- [ ] 85. The SMS panel shows usage against 50/day and 300/month and the gateway heartbeat; the Workers panel shows the last runs.
- [ ] 86. Activity Logs (paged), Reports (print, PDF, CSV) and Applications filters all work.
- [ ] 87. Pop-ups have no duplicate X and Cancel; the avatar menu has Edit profile, Change password, Go to public website, Log out.

## 9. Notifications
> **How it works:** every status change saves an in-app notice. A database trigger puts the email/SMS copy in an outbox, and the notification worker sends it within about a minute.

- [ ] 88. Every status change gives the customer an in-app notice and a Gmail (one clean layout, PIGEM logo, working link).
- [ ] 89. Agents are notified when their own customer submits or resubmits.
- [ ] 90. Notices arrive within about a minute without anyone pressing a button.

## 10. Security and roles
> **How it works:** Supabase Row Level Security limits what each signed-in role can read. Every change goes through FastAPI, which checks the role first. ID photos open only through short-lived private links.

- [ ] 91. Signed out: no application data can be loaded (Console shows no data).
- [ ] 92. A customer sees only their own applications; an agent sees the public queue and their own.
- [ ] 93. The Agent and Manager cannot open the Admin page.
- [ ] 94. An ID photo link stops working after it expires.
- [ ] 95. Too many wrong codes or passwords are slowed down or blocked.
- [ ] 96. The page source shows only public keys (Supabase anon, reCAPTCHA site, LocationIQ).
- [ ] 97. Signing out of one portal does not break the others.

## 11. Recovery (read, no clicking needed)
- [ ] 98. The team knows TROUBLESHOOTING sections 1–8: SMS outage, Vercel limits, screening stuck, email, paused Supabase, rollback (Promote to Production), new worker secret, new Admin.

## 12. SMS (only when the gateway phone is available)
> **How it works:** Textbee turns an Android phone into the SMS gateway: 50 per day, 300 per month, with an Admin alert at 40.

- [ ] 99. Set `PIGEM_SMS_MODE=textbee` in Vercel and redeploy; Self-test shows Textbee "Phone online".
- [ ] 100. Phone number verification on Apply sends an SMS code.
- [ ] 101. Approve and Reject send one SMS each; other updates send no SMS.

---
**Result:** ____ / 101 passed (____ / 98 without the SMS section).
**Blocking failures:** ______________________
