# PIGEM Acceptance Test Checklist

Run this on the production site **https://pigem-seven.vercel.app** after all batches are pushed and the database is reset with the newest schema.
Mark each line `[x]` when it passes. If a line fails, write the reason after it and take a screenshot (F12 → Console too).

**What you need:** laptop (Chrome), phone, 2 Gmail accounts for customers (Customer A, Customer B), 1 Gmail for an invited agent, the Admin account, ID photos: a good ID, a blurry ID, a specimen ID, an ATM card, and a photo that is not a card (e.g. a mouse).

Tester: ______________________  Date: ______________

---

## 0. Setup (Supabase and Vercel)
- [ ] 1. Supabase SQL Editor: `reset_database.sql` → Success.
- [ ] 2. Schema parts 1, 2, 3 run in order → each Success.
- [ ] 3. `workers.sql` → Success; `select count(*) from cron.job` shows 2.
- [ ] 4. Website images uploaded to the `website-assets` bucket.
- [ ] 5. Admin account created; Admin can sign in.
- [ ] 6. Self-test command shows Supabase, both OpenAI models, Azure, Dynamsoft, Gmail, reCAPTCHA, LocationIQ = true.
- [ ] 7. Vercel Deployments: latest `main` deployment is Ready; no preview deployments exist.

## 1. Public website
- [ ] 8. Home page loads with banners, plans and footer; no red empty blocks.
- [ ] 9. F12 Console on Home shows no red errors.
- [ ] 10. Top bar shows "PIGEM Combined Facilities Support Services" as one name on desktop.
- [ ] 11. Top bar and menu work on a phone (360px wide).
- [ ] 12. About page loads with content.
- [ ] 13. Privacy page loads.
- [ ] 14. FAQ "Help from PIGEM" opens the contact pop-up (hotline, Facebook, email).
- [ ] 15. Logo auto-scroll loops smoothly without growing forever.
- [ ] 16. Published announcement appears on the website.
- [ ] 17. Choosing a plan opens the Apply form with that plan selected.

## 2. Apply form (computer)
- [ ] 18. reCAPTCHA appears first; closing it goes back to Home.
- [ ] 19. No big "Apply for internet service" header and no Back button.
- [ ] 20. Leaving the form with data asks Save and leave / Leave without saving / Keep editing.
- [ ] 21. Required fields show clear errors when empty.
- [ ] 22. Section is called "Contact details".
- [ ] 23. Non-Gmail address is refused with a clear message.
- [ ] 24. "Send code" sends a Gmail with a **6-digit** code (Customer A).
- [ ] 25. Wrong code is refused; correct code shows "Email verified".
- [ ] 26. Resend code works and the timer resets.
- [ ] 27. Phone number verification works (when SMS is enabled) or is clearly marked unavailable.
- [ ] 28. Map pin and address search fill barangay / city / province.
- [ ] 29. Address outside the service area is refused politely.
- [ ] 30. ID type dropdown lists accepted IDs only.
- [ ] 31. Uploading the good ID shows a preview and passes the photo check.
- [ ] 32. Uploading the blurry ID warns about photo quality.
- [ ] 33. Submitting with the mouse photo: screening marks it "not an ID card" and rejects it (minor) with a polite reason.
- [ ] 34. Declaration step: agreements must be ticked before Submit works.
- [ ] 35. Submit shows the reference number and "We sent the details to your Gmail" only.
- [ ] 36. Customer A receives the confirmation Gmail saying there is no customer account yet and to register with the same Gmail.
- [ ] 37. Double-clicking Submit creates only one application.

## 3. Continue on another device (phone)
- [ ] 38. "Continue on another device" shows a QR code and link.
- [ ] 39. Scanning the QR opens the form on the phone with the details already filled.
- [ ] 40. Computer screen shows the phone's progress.
- [ ] 41. Phone can take/choose the ID photos with the camera.
- [ ] 42. Phone submit asks to verify the Gmail on the phone first (Send code → 6 digits).
- [ ] 43. After verifying, phone submit succeeds and shows the reference number.
- [ ] 44. No "permission denied" error appears anywhere.
- [ ] 45. "Back to desktop" returns the form to the computer with the latest changes.
- [ ] 46. An expired or reused QR link shows a clear message.

## 4. Screening (AI)
- [ ] 47. Good ID application: screening finishes within a few minutes (Admin → Screening shows it).
- [ ] 48. Remarks and recommendation are written in plain sentences by the model.
- [ ] 49. Name/birth date mismatch is reported as a mismatch.
- [ ] 50. Specimen ID → rejected by screening (minor) with a polite reason.
- [ ] 51. ATM card → rejected by screening (minor) with a polite reason.
- [ ] 52. Enhanced (Dynamsoft) image is used when the photo is slightly skewed.
- [ ] 53. If AI is unavailable, the application shows "AI screening is unavailable. Please review the ID photos and details manually." and still reaches the agent.
- [ ] 54. Screening runs automatically without anyone pressing a button (worker).
- [ ] 55. Admin turning screening OFF stops new screenings; turning ON resumes.

## 5. Customer account
- [ ] 56. Register page: register with Customer A's Gmail (6-digit code) and choose a username/password.
- [ ] 57. After registering, the earlier application(s) appear in the dashboard automatically.
- [ ] 58. Customer A receives no more "register" reminders after registering.
- [ ] 59. Unregistered Customer B gets a reminder email after 1 day (check later).
- [ ] 60. Login with Gmail/username and password works; wrong password is refused.
- [ ] 61. Forgot password sends a reset Gmail and the reset works.
- [ ] 62. Overview shows status cards Processing / Approved / Rejected; no calendar.
- [ ] 63. Application details show the reference, plan, address and status timeline.
- [ ] 64. Minor rejection shows "Correct and resubmit"; resubmitting sends it back to the same agent.
- [ ] 65. Major rejection shows "cannot be corrected, contact PIGEM or submit a new application".
- [ ] 66. Applying again from the dashboard works without re-entering everything.
- [ ] 67. Settings: My profile, Change password, Personal preferences, Help and Support.
- [ ] 68. Notification bell shows status updates; marking as read works.
- [ ] 69. Customer receives offers by Gmail and in the dashboard (if opted in).
- [ ] 70. Avatar menu: Edit profile, Change password, Go to public website, Log out.
- [ ] 71. Customer cannot open the Agent, Manager or Admin pages (redirected to login).
- [ ] 72. Dashboard works on a phone.

## 6. Agent
- [ ] 73. Manager sends a registration link to the invited agent's Gmail.
- [ ] 74. Agent registers from the link; the link cannot be used again.
- [ ] 75. A second invite can be declined with a reason; Manager sees the reason.
- [ ] 76. Agent signs in on the Staff login.
- [ ] 77. Public queue lists new Pending Review applications; Search works; Refresh works.
- [ ] 78. "?" next to the filters opens the queue guide.
- [ ] 79. Claim button is green; claiming moves the application to My queue (Under Agent Review).
- [ ] 80. Two agents cannot claim the same application.
- [ ] 81. Application details show ID photos, enhanced photo, extracted details, AI remarks and recommendation.
- [ ] 82. Agent moves an application to Encoding.
- [ ] 83. Agent rejects (minor) with a common reason + remark; customer is notified.
- [ ] 84. Agent rejects (major); customer sees the cannot-correct message.
- [ ] 85. During Encoding, provider rejection is recorded as source "provider".
- [ ] 86. Agent approves after encoding; customer gets in-app + Gmail + SMS (if enabled).
- [ ] 87. Rejected tab filters by source and minor/major, with pagination.
- [ ] 88. Agent can release an application to the public queue or hand it to another agent.
- [ ] 89. Agent creates a referral link.
- [ ] 90. Customer B applies through that referral link → goes straight to that agent.
- [ ] 91. After Customer B registers, a new application from the dashboard also goes to that agent.
- [ ] 92. Overview graph "Assigned applications by date" shows data; headings are clickable.
- [ ] 93. Calendar shows activities with pagination.
- [ ] 94. Agent pages work on a phone; no red errors in the Console.

## 7. Manager
- [ ] 95. Manager signs in on the Staff login.
- [ ] 96. Overview trend graph and recent activity (paginated, View more).
- [ ] 97. Agents → Manage agents: workload and performance; add agent.
- [ ] 98. Agents → Referral links: who requested which link and who applied through it.
- [ ] 99. Agents → Registration links: sent / registered / declined (reason) / expired.
- [ ] 100. Manager can reject (minor/major) and reassign applications.
- [ ] 101. Website content sections show a lock icon and cannot be edited without an active announcement.
- [ ] 102. Publishing an announcement (preset or custom) unlocks the sections; customers get the notice.
- [ ] 103. First visit shows the one-time editor help pop-up.
- [ ] 104. Editing Home / About Us / Footer saves as a draft (asks "Save this draft?").
- [ ] 105. Preview website shows the draft; the public site still shows the old content.
- [ ] 106. "Publish changes" makes all drafts live on the public website.
- [ ] 107. When the announcement ends, the sections lock again.
- [ ] 108. Registering a new ISP creates its slot; adding its plan shows it on the website.
- [ ] 109. Application form edits (fields, labels) show on the Apply page after publishing.
- [ ] 110. Offers: create a draft offer; it appears in Draft.
- [ ] 111. Publishing asks "send to all N customer accounts?"; customers receive it by Gmail and in-app.
- [ ] 112. Select all → delete works in Offers.
- [ ] 113. Reports: custom date range; end date cannot be in the future; PDF/CSV download.
- [ ] 114. Manager turning maintenance on notifies Admin and agents.

## 8. Admin
- [ ] 115. Admin signs in on the Admin login; Overview loads with no red errors in the Console.
- [ ] 116. Maintenance ON shows red, OFF shows green.
- [ ] 117. Service checks card opens the APIs page; pie chart shows online/offline.
- [ ] 118. Maintenance page: section buttons, Save draft (asks first), preview panel at the bottom.
- [ ] 119. Maintenance mode ON: public site shows the maintenance notice; Admin/Manager can still preview.
- [ ] 120. Screening page: Queue / Completed / Incomplete; Submitted and Resubmitted panels.
- [ ] 121. Screening "?" opens the screening architecture pop-up.
- [ ] 122. APIs page: Screening / Application form / Notifications / Workers panels, each technology green or red with a reason.
- [ ] 123. Test buttons show "working" or "not working: reason".
- [ ] 124. Gmail tester sends a test email; the preview matches what arrives.
- [ ] 125. SMS panel shows today's and this month's usage against 50/300 and the gateway heartbeat.
- [ ] 126. SMS-low alert: at 40/50 used, Admin gets one email that day and a red banner.
- [ ] 127. Workers panel shows the last run of the screening and notification workers.
- [ ] 128. Account Management: grid with big photos, green/red active dot, card opens Edit / Reset password / Disable / Delete.
- [ ] 129. Add Agent and Add Manager create accounts; role cannot be changed afterwards.
- [ ] 130. Disabled account cannot sign in; enabling it again works.
- [ ] 131. Deleted accounts list shows deleted accounts.
- [ ] 132. Staff password reset requests can be handled.
- [ ] 133. Activity Logs show sign-ins and actions with pagination.
- [ ] 134. Reports and Analysis: date range, print, PDF and CSV.
- [ ] 135. Applications list filters by every status and rejection level.
- [ ] 136. Pop-ups have no duplicate X and Cancel.
- [ ] 137. Avatar menu: Edit profile, Change password, Go to public website, Log out.
- [ ] 138. Settings has no Help and Support for staff; no leftover blue border from Calendar.

## 9. Notifications
- [ ] 139. Every status change creates an in-app notification for the customer.
- [ ] 140. Gmail is sent for confirmation, reminders, status changes, rejection, approval and offers.
- [ ] 141. SMS is sent only for the final result (Approved / Rejected) and phone codes.
- [ ] 142. All Gmail messages share one clean layout with the PIGEM logo and a correct link.
- [ ] 143. Notifications are sent within about a minute (worker), without anyone pressing a button.
- [ ] 144. Agents get a notification when a customer they own submits or resubmits.

## 10. Security and roles
- [ ] 145. Signed-out visitor cannot see any application data (Console shows no data leaks).
- [ ] 146. Customer sees only their own applications.
- [ ] 147. Agent sees only the public queue and their own applications.
- [ ] 148. Agent and Manager cannot open the Admin page.
- [ ] 149. ID photos open only for staff and the owning customer (private links expire).
- [ ] 150. Too many wrong codes or passwords are slowed down or blocked.
- [ ] 151. No API keys are visible in the page source except the public ones (Supabase anon, reCAPTCHA site, LocationIQ).
- [ ] 152. Signing out on one portal does not break the others.

## 11. Production and recovery
- [ ] 153. `docs/TROUBLESHOOTING.md` steps are understood (SMS outage, Vercel limits, rollback).
- [ ] 154. Vercel "Promote to Production" rollback is known.
- [ ] 155. Supabase project is not paused; backups noted.

---
**Result:** ____ / 155 passed.  Blocking failures: ______________________
