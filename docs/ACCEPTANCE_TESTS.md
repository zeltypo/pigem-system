# PIGEM Final Acceptance Test

Run on the production site **https://pigem-seven.vercel.app**.
The tests follow one story from start to finish: customers apply, screening checks the IDs, an Agent handles the applications, the Manager runs the website, and the Admin watches everything.
Each section starts with **How it works**: a short explanation you can also use at the defense.

**How to mark:** `[x]` = passed. If a line fails, write the reason after it and send the item number, a screenshot and the red line from F12 → Console.
**Before each section:** press **Ctrl+Shift+R** so the page loads the newest files.

**You need:**
- a laptop (Chrome) and a phone
- 3 Gmail accounts: Customer A, Customer B, and one for the invited agent
- a mobile number that can receive SMS (for Customer A)
- the Admin and Manager accounts
- the Textbee gateway phone: on, charging, with load (TROUBLESHOOTING section 9)
- photos (keep them on the laptop, never in GitHub):
  - a good ID (government ID with a birth date)
  - the same good ID, photographed sideways or in dim light (still sharp)
  - a very blurry ID
  - a Student ID or Company ID
  - an ATM card
  - a photo that is not a card (e.g. a mouse)

Testers: ______________________  Date: ______________

(The first run with its notes is saved in `archive/acceptance/`.)

---

## 0. Ready check (10 minutes)
> **Do this first on the defense day too:** TROUBLESHOOTING section 10, "Defense-day screening check".

- [ ] 1. Self-test command (TROUBLESHOOTING Step 0): `"all_ok": true`, `settings` shows `PIGEM_SMS_MODE: textbee`, and the Textbee line says `Phone online`.
- [ ] 2. SQL `SELECT status_code FROM net._http_response ORDER BY created DESC LIMIT 5;` shows 200.
- [ ] 3. SQL `SELECT to_regprocedure('public.pigem_finish_correction_email(text,text)') IS NOT NULL AS screening_notices;` shows `true` (the Dec 21 screening and notice update is installed).
- [ ] 4. Vercel → Deployments: the latest `main` deployment is Ready and marked Production.

## 1. Public website
> **How it works:** the pages are plain HTML/CSS/JS. Website text, plans and announcements come from the database through FastAPI (`/api/content/public`).

- [ ] 5. Home loads with banners, plans and footer; F12 Console has no red errors.
- [ ] 6. On a phone (360px wide), the top bar and menu work; the menu's close button is an icon, not an emoji.
- [ ] 7. The About and Privacy pages load.
- [ ] 8. FAQ "Help from PIGEM" shows the hotline, Facebook and pigem.support.info@gmail.com.
- [ ] 9. A published announcement that has started shows at the top as a card: "Happening now", type, title, message, time line and a close button. The close button hides it.
- [ ] 10. Choosing a plan opens Apply with that plan selected.
- [ ] 11. No announcement card appears on the Apply page.

## 2. Customer A applies on the laptop (good ID)
> **How it works:** reCAPTCHA blocks bots. The Gmail is verified with a 6-digit code from Supabase Auth. The photos go to private storage, and FastAPI saves the application.

- [ ] 12. reCAPTCHA appears first; closing it returns to Home.
- [ ] 13. Empty required fields show clear errors; a non-Gmail address is refused.
- [ ] 14. "Send code" sends a 6-digit code to Customer A's Gmail; a wrong code is refused; the right code shows "Email verified".
- [ ] 15. Resend works and the timer restarts.
- [ ] 16. The map pin fills barangay / city / province; an address outside the service area is refused politely.
- [ ] 17. The ID type list shows the 24 accepted IDs, including Student ID and Company ID; there is no bank or credit card.
- [ ] 18. The good ID photo shows a preview; the blurry photo shows a quality warning.
- [ ] 19. The declaration has only one box, "I accept and agree to the Subscriber Certificate and Terms of Service". There is **no** credit bureau or TransUnion consent. Submit is blocked until the box is ticked.
- [ ] 20. Submit shows the reference number and "We sent the details to your Gmail". Double-clicking creates only one application.
- [ ] 21. Customer A gets the confirmation Gmail (PIGEM logo, working link, "register with the same Gmail").
- [ ] 22. Leaving a half-filled form asks: Save and leave / Leave without saving / Keep editing.

## 3. Customer B applies on the phone through a referral link (Student ID)
> **How it works:** an Agent's referral link sends the application straight to that Agent. "Continue on another device" copies the form to the phone through a one-time QR link. The Gmail must be verified again on the phone, because a login never moves between devices.

- [ ] 23. The Agent requests a referral link; the Manager approves it (Agents → Referral links); the Approve button is fully visible.
- [ ] 24. On the laptop, open the referral link and fill the form for Customer B with a Student ID; "Continue on another device" shows a QR code.
- [ ] 25. Scanning the QR opens the form on the phone with the details filled. Contact details says "Verify your Gmail on this device", and Send code is ready.
- [ ] 26. After verifying on the phone, Submit works and the application goes to **Customer B's** Gmail (check the confirmation Gmail).
- [ ] 27. The laptop shows the phone's progress; "Back to desktop" brings the latest changes back.
- [ ] 28. Opening the same QR link again shows a clear "expired or used" message.
- [ ] 29. In a browser that is signed in to Customer A, the Apply Gmail field is locked to Customer A and says "You are applying as ... Not you? Sign out". Sign out unlocks it.

## 4. Screening: check, decide, read, recommend
> **How it works:** a database trigger wakes the Vercel worker (a cron job is the 1-minute safety net). In order:
> 1. **Check:** gpt-6.2-sol looks at the whole application: what each photo shows, which side it is, and whether it can be read.
> 2. **Decide:** Python picks one route for the photos.
>    - Not an ID (an object, a bank or ATM card, a SPECIMEN, a screenshot, a blank or broken file): the application goes back to the customer automatically as a **minor** rejection with a polite reason.
>    - Clear photo: read as it is, no cleanup.
>    - Sideways, tilted, dark or slightly blurry: Dynamsoft and Pillow make a cleaned copy (straighten, crop, turn upright, brighten, sharpen). The original is kept.
>    - An ID that cannot be read (very blurry, glare, cut off), the wrong side, or the same photo twice: no reading; the Agent is told to ask for a new photo.
> 3. **Read and compare:** Azure reads the ID; Python compares it with the form using the ID-type profile (age 18+, ID number format, expiry).
> 4. **Recommend:** gpt-5.4 writes the summary and what the Agent should do.
>
> A human Agent always decides. A customer's correction is screened again from step 1.

Submit the extra applications below with **Customer A's Gmail** while Customer A has **no account yet**.

- [ ] 30. Customer A's good-ID application finishes screening within a few minutes without anyone pressing a button.
- [ ] 31. The Agent sees the colored screening card: verdict bar (green / amber / red), What to do, Findings, Form compared with the ID, Checks. No emojis anywhere on the Agent page.
- [ ] 32. Good ID: "Photo decision and cleanup" says "Decision: Photos are clear: read as they are, no cleanup needed".
- [ ] 33. Sideways or dim ID: "Decision: Photos enhanced before reading", followed by what was done (for example turned upright, cropped, brightened, sharpened). The ID details are still read and compared.
- [ ] 34. Very blurry ID: **not** rejected automatically. It waits for an Agent, the card says "Decision: New photo needed: ask the customer for a clear photo (minor rejection)", and What to do tells the Agent to ask for a new photo.
- [ ] 35. The same photo uploaded as front and back: **not** rejected automatically; the card says "New photo needed" and the Agent decides.
- [ ] 36. Customer B's Student ID shows Birth Date "Not on this ID type", not a mismatch, and the age check uses the form.
- [ ] 37. A wrong name or birth date on a government ID is shown as "Different".
- [ ] 38. Mouse photo: Rejected (minor) by screening automatically with a polite "Hello! ..." reason; the card says "Decision: Returned to the customer: a photo is not an ID".
- [ ] 39. Within about 2 minutes, Customer A's Gmail receives "PIGEM - Your application needs a correction" with the reason and "Register or sign in ... Correct and resubmit" (the applicant has no account yet).
- [ ] 40. ATM card: Rejected (minor) by screening automatically with a polite reason.
- [ ] 41. Admin turns screening OFF → new applications are not screened and show "AI screening is unavailable. Please review the ID photos and details manually."; turning it ON resumes.

## 5. Customer account and mobile verification
> **How it works:** a customer account is the Gmail that applied. Registering connects every application with that Gmail. After the account is made, the customer verifies a mobile number with an SMS code; that number gets SMS for correction requests and final results. Customers only see Processing, Approved or Rejected.

- [ ] 42. Register Customer A (6-digit Gmail code, username, password). The next screen is "Verify your mobile number".
- [ ] 43. Enter Customer A's mobile → "Send SMS code" → the SMS arrives → enter it → "Verify mobile number" opens My Account. A wrong code is refused.
- [ ] 44. Every application with Customer A's Gmail is in the dashboard (good ID, sideways, blurry, same photo twice, mouse, ATM card).
- [ ] 45. Register with a Gmail that never applied shows "We found no application with this Gmail. Apply first, then register with the same Gmail."
- [ ] 46. Login with username or Gmail works; a wrong password is refused and counted.
- [ ] 47. Forgot password sends a reset Gmail and the reset works.
- [ ] 48. Overview shows Processing / Approved / Rejected cards; details show the reference, plan, address and timeline.
- [ ] 49. The mouse application shows Rejected with its reason and **Correct and resubmit**. Upload the good ID and resubmit → it shows Processing, and a new screening result appears for the Agent (screened again).
- [ ] 50. Settings shows the verified mobile and a **Notifications** part: "Gmail: every notice ..." and "SMS to your verified mobile: verification codes, correction requests, and the final result of an application". There is no switch to turn Gmail or SMS off.
- [ ] 51. Settings → "Send me PIGEM offers and promos" saves and is still ticked after reloading.
- [ ] 52. Applying again from the dashboard works without typing everything again.
- [ ] 53. The notification bell shows status updates; Mark as read works.
- [ ] 54. The customer cannot open the Agent, Manager or Admin pages.
- [ ] 55. The dashboard works on a phone.

## 6. Agent
> **How it works:** the Public Queue holds unclaimed applications. Claiming moves one to the Agent: Under Agent Review → Encoding (sent to the provider) → Approved or Rejected. Every rejection has a source (screening, agent or provider), a level and a reason from a fixed list:
> - **Minor** = the customer can fix it (for example an unclear photo, wrong details, wrong map pin).
> - **Major** = final (for example under 18, outstanding balance or lock-in with the provider, no facilities in the area, fake ID).
> - **Other** = any reason not on the list; the Agent must type it.

- [ ] 56. The Manager sends a registration link to the agent Gmail; the agent registers; the link cannot be used again.
- [ ] 57. A second invite can be declined with a reason; the Manager sees the reason.
- [ ] 58. The Manager adds an agent with **Add agent** (no "Secure data service unavailable"; if it fails, the message names the reason).
- [ ] 59. The agent signs in on the Staff login; Public Queue lists new applications; Search, Refresh and "?" work.
- [ ] 60. The selected tab is underlined (not a red box); "Provider review:" sits on the same line as the tabs.
- [ ] 61. Claim (green) moves the application to My Queue. A second agent cannot claim the same one.
- [ ] 62. Customer B's referral application is already in the referral Agent's queue.
- [ ] 63. Reject window: **Minor** shows its explanation and the minor reasons (Unclear or unreadable ID photo ... Other); **Major** shows its explanation and the major reasons (Applicant is under 18 years old ... Other).
- [ ] 64. Choosing **Other** without typing shows "Type the reason when you choose Other."; with a typed reason it saves, and the customer sees exactly that reason.
- [ ] 65. Reject the blurry application as Minor → "Unclear or unreadable ID photo" → Customer A sees the reason and **Correct and resubmit**, gets the Gmail ("Correction needed: ...") and the SMS "PIGEM: Your application needs a correction ...". Resubmitting returns it to the same agent and it is screened again.
- [ ] 66. Move the good-ID application to Encoding → Open Encoding Preparation: the two cards fit the window (side by side when there is room, one under the other on a phone), every value is readable in full, screening shown in words ("No issues found", "Needs review" or "Clear problem"), icons and no emojis. Save the encoding proof.
- [ ] 67. Approve → Customer A gets the in-app notice, the Gmail and the SMS "PIGEM: Your application was approved ...".
- [ ] 68. Another application in Encoding → Record Provider Rejection → Major → "Outstanding balance with the provider". The source is "provider". The customer sees the reason and "This cannot be corrected ...", the notice reads "Not approved: Outstanding balance with the provider ...", and the Gmail and the SMS "PIGEM: Your application was not approved ..." arrive.
- [ ] 69. The Rejected tab filters by source and minor/major.
- [ ] 70. Release to the public queue and Hand over to another agent both work.
- [ ] 71. Overview chart and Calendar show data; no red errors in the Console.

## 7. Manager
> **How it works:** website editing is locked until an announcement tells customers about the change. Edits are drafts until "Publish changes". Announcements reach every customer by Gmail; offers go only to customers who said yes.

- [ ] 72. Overview trend and recent activity load; Agents → Manage agents lists the agents with workload.
- [ ] 73. With no active announcement, the sections show a lock icon and the note says why (e.g. "The last one ended ...").
- [ ] 74. Create an announcement → Publish → the sections unlock, customers get the in-app notice and the Gmail.
- [ ] 75. An announcement with a future start time shows "Scheduled" for the Manager, "Upcoming" on the public website, and Customer A gets its Gmail right away.
- [ ] 76. The editor help pop-up shows once.
- [ ] 77. Edit Home / About / Footer → "Save this draft?" → Preview shows the draft while the public site still shows the old text.
- [ ] 78. "Publish changes" makes the drafts live.
- [ ] 79. Register a new ISP and add its plan → it shows on the website.
- [ ] 80. An Application form edit (label or field) shows on Apply after publishing.
- [ ] 81. After the end time passes, the announcement shows "Ended" by itself and the sections lock again.
- [ ] 82. Offers: create a draft → Publish asks "send ... to N of M customers" → Customer A (opted in) gets the Gmail and the in-app notice; Customer B (not opted in) does not. No SMS is sent for offers.
- [ ] 83. Offers: Select all → Delete works on drafts.
- [ ] 84. Reports: a date range (no future end date) → PDF and CSV download.
- [ ] 85. The Manager's reject window has the same minor and major reason lists; reassigning works.

## 8. Admin
> **How it works:** there is one Admin. The Admin sees every account and log, controls maintenance and screening, and the APIs page tests each outside service.

- [ ] 86. Admin login → Overview loads; maintenance shows ON in red, OFF in green.
- [ ] 87. Accounts shows all accounts (customers, agents, manager) in grid and list views.
- [ ] 88. Add Agent and Add Manager create accounts; the role cannot be changed later.
- [ ] 89. Disable an agent → they cannot sign in; enabling them again works.
- [ ] 90. Reset an agent's password → the agent signs in with the new password.
- [ ] 91. Delete an agent → it appears in Deleted accounts.
- [ ] 92. Staff password reset requests can be handled.
- [ ] 93. Turn maintenance ON with a maintenance announcement → the public site shows the paused note; Apply shows "New applications are paused"; the Manager and agents get a notification (also the second time today).
- [ ] 94. Maintenance OFF → applying works again.
- [ ] 95. Screening page: Queue / Completed / Incomplete; opening one shows the same colored screening card with its "Decision" line.
- [ ] 96. APIs page: each service is green or red with a reason; Test buttons answer; the Gmail tester sends a test email that matches the preview.
- [ ] 97. The SMS panel shows usage against 50/day and 300/month and the gateway heartbeat. Today's count matches the SMS sent in this test (codes, correction, approval, final rejection).
- [ ] 98. Activity Logs (paged), Reports (print, PDF, CSV) and Applications filters all work.
- [ ] 99. Pop-ups have no duplicate X and Cancel; the avatar menu has Edit profile, Change password, Go to public website, Log out.

## 9. Notifications: Gmail and SMS
> **How it works:** every status change saves an in-app notice. A database trigger puts the Gmail/SMS copy in an outbox, and the notification worker sends it within about a minute.
> - **Gmail** carries every notice: account, applications, corrections, results, announcements, offers (offers only when the customer said yes).
> - **SMS** (Textbee, 50 a day, 300 a month) is only for the mobile verification code, correction requests (minor rejection) and final results (Approved, or major Rejected), always to the verified mobile.

- [ ] 100. Every status change gives the customer an in-app notice and a Gmail (one clean layout, PIGEM logo, working link). A rejection notice states the reason.
- [ ] 101. Claiming, moving to Encoding, announcements and offers send **no** SMS.
- [ ] 102. Agents are notified when their own customer submits or resubmits.
- [ ] 103. Notices arrive within about a minute without anyone pressing a button.

## 10. Security and roles
> **How it works:** Supabase Row Level Security limits what each signed-in role can read. Every change goes through FastAPI, which checks the role first. ID photos open only through short-lived private links.

- [ ] 104. Signed out: no application data can be loaded (Console shows no data).
- [ ] 105. A customer sees only their own applications; an agent sees the public queue and their own.
- [ ] 106. The Agent and Manager cannot open the Admin page.
- [ ] 107. An ID photo link stops working after it expires.
- [ ] 108. Too many wrong codes or passwords are slowed down or blocked.
- [ ] 109. The page source shows only public keys (Supabase anon, reCAPTCHA site, LocationIQ).
- [ ] 110. Signing out of one portal does not break the others.

## 11. Recovery (read, no clicking needed)
- [ ] 111. The team knows TROUBLESHOOTING sections 1–10: SMS outage, Vercel limits, screening stuck, email, paused Supabase, rollback (Promote to Production), new worker secret, new Admin, turning SMS on, and the defense-day screening check.

---
**Result:** ____ / 111 passed.
**Blocking failures:** ______________________
