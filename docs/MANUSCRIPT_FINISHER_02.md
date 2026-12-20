# Manuscript Finisher 02: Screenshots for Appendix D and Appendix E

**For:** the PIGEM capstone team.

This file covers three things:
- how to take every screenshot of the system, step by step
- where each screenshot goes
- the description to paste under it

The style follows the reference manuscript (`Final_LMS_FOR_STI_ROSARIO`):
- **Appendix D. Sample Input/Output/Reports:** an **INPUT:** screenshot, then an **OUTPUT:** screenshot.
- **Appendix E. User's Guide:** a short **bold heading**, then one to three plain sentences that tell the user what to click and what the system shows, then the screenshot.

> **Save time: take the screenshots while you run the acceptance test.**
> Each screenshot below says **when** to take it, by the item number in `docs/ACCEPTANCE_TESTS.md`.
> One run of the 101 items gives you almost every picture.

---

## Part 1. Before you start

### 1.1 Set up the computer
1. Use **Google Chrome** on the laptop. Maximize the window. Set the zoom to **100%** (Ctrl+0).
2. Open **https://pigem-seven.vercel.app** and press **Ctrl+Shift+R** so the newest version loads.
3. Use the **light theme** (Settings and Theme): it prints better. Close the F12 panel.
4. Hide the bookmarks bar (Ctrl+Shift+B), so only the page shows.

### 1.2 Use test data, never real personal data
- Use the test accounts from the acceptance test (Customer A, Customer B, the test agent, the Manager, the Admin).
- **ID photos:** a team member's own ID is fine for the test. In the screenshot, **cover the ID number, birth date, address and signature** with a black box (Paint → Rectangle → Fill). Leave the name and photo only if that person agrees.
- Cover phone numbers and personal Gmail addresses the same way if the owner does not want them printed.
- Never screenshot the Vercel environment variables, Supabase keys, or the worker secret.

### 1.3 How to take and name the screenshots
- **Laptop:** press **Win+Shift+S** → **Window** mode → click the Chrome window. Paste in Paint and save as PNG.
  For a long page, use **F12 → Ctrl+Shift+P → type "Capture full size screenshot"**.
- **Phone:** press **Power + Volume Down**, then send the picture to the laptop.
- Save every file in one folder, for example `Documents\PIGEM_screenshots\`. **Do not put it in the project folder**, because ID photos must not go to GitHub.
- Name each file with its code from this list, for example `E2-04_contact_gmail_code.png`. The code shows where it goes.

### 1.4 How to put a screenshot in the Google Doc
1. Type the bold heading and the description from this file.
2. Insert → Image → Upload from computer.
3. Click the image → **In line**, then center it. Width: **6 inches** for laptop screenshots, **3 inches** for phone screenshots.
4. The reference manuscript does **not** number the User's Guide screenshots as figures. Do the same: no "Figure" caption, so the List of Figures does not change.
5. The codes (E2-04 and so on) are only for the team. Do not print them.

---

## Part 2. Appendix E. User's Guide

The Appendix E pages follow the order below, from E1 to E7.

### E1. Public Website

**E1-01 Home Page.** When: test item 4. Open the Home page; capture the top part with the menu and banner.
> **Home Page**
> Open the PIGEM website in any updated web browser. The Home page shows the company banner, the navigation menu, and the Apply button. Scroll down to see the available internet plans and the Frequently Asked Questions.

**E1-02 Internet Plans.** When: item 9. Scroll to "Choose Your Plan".
> **Internet Plans**
> The Choose Your Plan section lists the available internet plans with their speed and monthly price. Click the Apply button of a plan to open the application form with that plan already selected.

**E1-03 Announcement.** When: item 8 (needs a published announcement from item 63). Capture the announcement card on Home.
> **Announcements**
> Announcements from PIGEM, such as advisories or scheduled maintenance, appear as a card on the Home page with the type, title, message, and time. Click the close button to hide an announcement you have already read.

**E1-04 FAQ Assistant.** When: item 7. Open the FAQ "Help from PIGEM".
> **Frequently Asked Questions**
> Click a question in the Frequently Asked Questions section to read its answer. Select Help from PIGEM to see the PIGEM hotline, Facebook page, and support email.

**E1-05 About Us.** When: item 6.
> **About Us**
> Click About Us in the menu to read PIGEM's mission, vision, core values, clients and partners, service vehicles, and government permits.

**E1-06 Mobile View (phone).** When: item 5. Open the menu on the phone.
> **Using a Mobile Phone**
> The website adjusts to mobile screens. Tap the menu button at the top to open the navigation menu, and tap the close button to hide it.

### E2. Applying for Internet Service

**E2-01 Security Check.** When: item 11.
> **Security Check**
> When the application form opens, complete the reCAPTCHA check to continue. This protects the form from automated submissions.

**E2-02 Step 1: Select Your Plan.** When: item 9.
> **Step 1: Select Your Plan**
> Choose the internet plan that you want. The plan selected on the Home page is already chosen. Click Next to continue.

**E2-03 Step 2: Personal Information.** When: item 12. Show one red error message too.
> **Step 2: Personal Information**
> Enter your first name, middle name, last name, and birth date exactly as they appear on your valid ID. Required fields that are empty show a red message under the field.

**E2-04 Step 3: Contact Details and Gmail Code.** When: item 13. Capture after "Send code", with the code box visible.
> **Step 3: Contact Details**
> Enter your mobile number and your Gmail address, then click Send code. A 6-digit code is sent to your Gmail. Enter the code to verify your Gmail address. Only Gmail addresses are accepted.

**E2-05 Gmail Verified.** When: item 13. Capture the "Email verified" message.
> After the correct code is entered, the system shows that your Gmail address is verified. If the code does not arrive, click Resend after the timer ends.

**E2-06 Verification Code Email.** When: item 13. Capture the email in the Gmail inbox (cover the code).
> **Verification Code Email**
> The 6-digit verification code arrives in your Gmail inbox from PIGEM. The code can be used only once.

**E2-07 Step 4: Installation Location.** When: item 15. Capture the map with the pin and the filled barangay, city, and province.
> **Step 4: Installation Location**
> Drag the pin on the map to the exact location of your house. The barangay, city, and province are filled in automatically. Complete the house number, street, and landmark.

**E2-08 Step 5: Valid ID Photos.** When: items 16-17. Capture with the ID type list open or with both previews. **Cover the ID details.**
> **Step 5: Valid ID Photos**
> Select your ID type from the list, enter the ID number, and upload clear photos of the front and back of the same ID. Bank cards and credit cards are not accepted. A preview appears after each upload.

**E2-09 Photo Quality Warning.** When: item 17 (blurry photo).
> When a photo is blurry or too dark, the system shows a warning so you can take a clearer photo before submitting.

**E2-10 Continue on Another Device.** When: item 23. Capture the QR code window.
> **Uploading Photos with a Phone**
> Click Continue on another device to show a QR code. Scan the QR code with your phone to continue the same form on the phone and take the ID photos with its camera.

**E2-11 Phone: Verify Gmail on This Device (phone).** When: item 24.
> On the phone, the form opens with your details already filled in. Verify your Gmail again on the phone: select Send code and enter the 6-digit code. This keeps your application safe.

**E2-12 Step 6: Declaration and Consent.** When: item 18.
> **Step 6: Subscriber Declaration and Consent**
> Read the subscriber terms and tick the agreement boxes. The Submit button works only after the required agreements are ticked.

**E2-13 Application Submitted.** When: item 19. Capture the success screen with the reference number.
> **Application Submitted**
> After you submit, the system shows your application reference number and sends the details to your Gmail. Keep the reference number for your records.

**E2-14 Confirmation Email.** When: item 20.
> **Confirmation Email**
> The confirmation email shows your reference number and a link to register. Register using the same Gmail address so that the application appears in your Customer account.

**E2-15 Applying While Signed In.** When: item 28.
> **Applying While Signed In**
> When you are signed in to your Customer account, the form uses the Gmail address of your account and shows "You are applying as ...". Click Sign out if this is not your account.

### E3. Customer Account

**E3-01 Register Your Customer Account.** When: item 37.
> **Registering a Customer Account**
> Click Register and enter the same Gmail address you used in your application. Enter the 6-digit code sent to your Gmail, then choose a username and password. You may tick "Send me PIGEM offers and promos" to receive promotions.

**E3-02 Gmail With No Application.** When: item 38.
> If the Gmail address has no application yet, the system shows "We found no application with this Gmail. Apply first, then register with the same Gmail."

**E3-03 Customer Login.** When: item 39.
> **Logging In**
> Enter your username or Gmail address and your password, then click Sign In. Click Sign-in problems? if you cannot remember your password.

**E3-04 Forgot Password.** When: item 40.
> **Resetting Your Password**
> Click Sign-in problems? and enter your Gmail address to receive a password reset email. Open the link in the email and enter a new password.

**E3-05 Customer Overview.** When: item 41.
> **Customer Dashboard**
> The dashboard shows how many of your applications are Processing, Approved, or Rejected. Click a card to open the applications with that status.

**E3-06 Application Details.** When: item 41. Open one application.
> **Application Details**
> Open an application to see its reference number, plan, address, current status, and timeline of updates.

**E3-07 Minor Rejection: Correct and Resubmit.** When: item 56.
> **Correcting an Application**
> When an application has a minor problem, it shows the reason and the Correct and resubmit button. Click the button to change only the requested details or upload a new ID photo.

**E3-08 Correction Form.** When: item 56. Capture the correction form.
> Update the requested information or upload the new photos, then click Submit. Your application returns to Processing and goes back to the same Agent.

**E3-09 Major Rejection.** When: item 57.
> When an application has a major problem, it cannot be corrected. The system shows "This cannot be corrected. Contact PIGEM or submit a new application."

**E3-10 Notifications.** When: item 44. Open the bell.
> **Notifications**
> Click the bell icon to see updates about your applications. Click Mark as read after reading them.

**E3-11 Settings.** When: item 42. Open Settings → Personal preferences.
> **Settings**
> In Settings, choose how you receive notices (email or SMS), turn "Send me PIGEM offers and promos" on or off, and change the theme, your profile, or your password.

**E3-12 Apply Again.** When: item 43.
> **Applying Again**
> Click New Application under Quick Actions to submit another application. Your saved details are filled in automatically.

### E4. Agent Portal

**E4-01 Agent Registration.** When: item 47. Open the registration link from the invitation email.
> **Agent Registration**
> Open the registration link sent by the Manager to your Gmail. Enter your full name, username, and password, then click Complete Agent Registration. The link can be used only once.

**E4-02 Staff Login.** When: item 50.
> **Staff Login**
> Agents and the Manager log in through the Internal Login page with their username and password.

**E4-03 Agent Overview.** When: item 60.
> **Agent Dashboard**
> The Overview shows the number of applications in each stage, a chart of recent applications, and your latest activities.

**E4-04 Public Queue.** When: item 50.
> **Public Queue**
> The Public Queue lists new applications that no Agent has claimed yet. Click Claim on an application to handle it. It moves to My Queue.

**E4-05 My Queue.** When: item 52.
> **My Queue**
> My Queue lists the applications you have claimed, including applications that came from your referral links.

**E4-06 Application Review: ID Photos.** When: item 31. Open an application with the original and the cleaned copy. **Cover the ID details.**
> **Reviewing an Application**
> Open an application to see the Customer's details and ID photos. The cleaned copy shows the photo after it was straightened, cropped, or brightened for reading. The original photo is always kept.

**E4-07 Screening Result: No Issues.** When: item 30 (Customer A's good ID).
> **Screening Result**
> The screening card shows the verdict in color: green for no issues found, amber when the Agent should check something, and red for a clear problem. It also shows what to do, the findings, the form compared with the ID, the age, expiry, and ID number checks, and the photo cleanup that was done.

**E4-08 Screening Result: Student ID.** When: item 32.
> For IDs that do not print a birth date, such as Student and Company IDs, the Birth Date shows "Not on this ID type". This is not a problem; the age is checked from the form.

**E4-09 Screening Result: Not an ID.** When: item 34 (mouse photo).
> When a photo is clearly not an ID, the screening returns the application to the Customer as a minor rejection with a polite reason, so the Customer can upload a new photo.

**E4-10 Rejecting an Application.** When: items 56-57. Capture the reject window.
> **Rejecting an Application**
> To reject an application, choose Minor if the Customer can correct it, or Major if it cannot be corrected. Write the reason and select the fields to correct. The Customer is notified right away.

**E4-11 Encoding Preparation.** When: item 54.
> **Encoding Preparation**
> Move the application to Encoding, then click Open Encoding Preparation to see the details to encode in the provider's portal. Attach a screenshot of the encoded entry and click Save Encoding Proof.

**E4-12 Provider Result.** When: items 55 and 58.
> **Recording the Provider Result**
> When the provider approves or rejects the application, record the result. Approved applications move to Approved Applications. Provider rejections are saved with the source "provider".

**E4-13 Rejected Applications.** When: item 58.
> **Rejected Applications**
> The Rejected list can be filtered by source (screening, Agent, or provider) and by level (minor or major).

**E4-14 Referral Link.** When: item 22.
> **Referral Link**
> Request your personal referral link. After the Manager approves it, share the link or its QR code with Customers. Applications from your link go directly to your queue.

**E4-15 Calendar.** When: item 60.
> **Calendar**
> The Calendar shows application activities by date. Click a date to see the applications for that day.

**E4-16 Reports.** When: item 60.
> **Reports**
> Choose the report period (daily, weekly, monthly, or yearly) and the status, then click Print Report, Download PDF, or Export CSV.

### E5. Manager Portal

**E5-01 Manager Overview.** When: item 61.
> **Manager Dashboard**
> The Overview shows the application trend, the applications in each stage, and recent activities of all Agents.

**E5-02 All Applications.** When: item 73.
> **All Applications**
> All Applications lists every application with its status and assigned Agent. The Manager can reassign, reject, or open any application.

**E5-03 Manage Agents.** When: items 49 and 61.
> **Managing Agents**
> Manage Agents lists all Agents with their workload and performance. Click Add agent to create an Agent account directly.

**E5-04 Registration Links.** When: item 47.
> **Inviting an Agent**
> Open Registration Links and enter the new Agent's Gmail address to send a one-time registration link. You can resend or revoke a link, and you can see the reason if an invitation is declined.

**E5-05 Referral Links.** When: item 22.
> **Approving Referral Links**
> Referral Links lists the links requested by Agents. Click Approve to activate a link.

**E5-06 Website Content: Locked.** When: item 62.
> **Website Content**
> Website editing is locked when no announcement is active. The note explains why. Publish an announcement first to inform Customers before changing the website.

**E5-07 Announcements.** When: item 63.
> **Announcements**
> Click New announcement, choose the type, and enter the title, message, start time, and end time. Click Publish. An announcement with a future start time is marked Scheduled.

**E5-08 Editing and Previewing the Website.** When: items 65-66.
> **Editing the Website**
> Edit the Home, About Us, Plans, or Footer content and save it as a draft. Open Preview to check the changes, then click Publish changes to make them public.

**E5-09 Internet Plans and Providers.** When: item 67.
> **Plans**
> Register an internet service provider and add or edit its plans. Published plans appear on the website.

**E5-10 Application Form.** When: item 68.
> **Application Form Settings**
> Change the labels or fields of the application form and publish a new form version. Earlier applications keep the version they were submitted with.

**E5-11 Offers.** When: item 70. Capture the publish window with "N of M customers".
> **Offers**
> Create an offer in Draft Offers, then click Publish. The system sends it only to Customers who turned on "Send me PIGEM offers and promos" and shows how many Customers will receive it.

**E5-12 Reports and Analytics.** When: item 72.
> **Reports and Analytics**
> Choose a date range and filters to see consolidated application, status, and Agent reports. Click Print, Download PDF, or Export CSV.

### E6. Admin Portal

**E6-01 Admin Login and First Setup.** Use the Admin login page; capture the login form. Do **not** capture a setup code.
> **Admin Login**
> The Admin logs in through the Admin Login page. The first Admin account is activated once with a setup code that expires after 15 minutes.

**E6-02 Admin Overview.** When: item 74.
> **Admin Dashboard**
> The Overview shows the system status, the number of accounts and applications, and whether maintenance mode is on (red) or off (green).

**E6-03 Account Management.** When: items 75-79.
> **Account Management**
> Account Management lists all Customer, Agent, and Manager accounts in grid or list view. The Admin can add, disable, enable, or delete staff accounts and reset their passwords.

**E6-04 Applications.** When: item 86.
> **Applications**
> The Applications page lists all applications with filters for status, date, and Agent.

**E6-05 Screening.** When: items 36 and 83.
> **Screening**
> The Screening page shows the applications in the Queue, Completed, and Incomplete lists. The Admin can turn the automatic screening on or off. When it is off, Agents review the applications manually.

**E6-06 Screening Details.** When: item 83. Open one completed screening.
> Open a screening to see the same colored screening card that the Agent sees.

**E6-07 APIs.** When: item 84.
> **Application Programming Interfaces (APIs)**
> The APIs page shows each outside service (screening, application form, notifications, workers) in green or red with the reason. Use the Test buttons and the Gmail test email to check them.

**E6-08 SMS and Workers.** When: item 85.
> **SMS and Background Workers**
> The SMS panel shows the messages sent today and this month against the limits of 50 per day and 300 per month, and the status of the gateway phone. The Workers panel shows the last runs of the screening and notification workers.

**E6-09 Maintenance Mode.** When: item 81. Capture the Admin page and the public "paused" note.
> **Maintenance Mode**
> To start maintenance, choose an active maintenance announcement and turn maintenance mode on. New applications are paused, the website shows the notice, and the Manager and Agents are notified. Turn it off to accept applications again.

**E6-10 Activity Logs.** When: item 86.
> **Activity Logs**
> Activity Logs record important actions such as logins, claims, status changes, and setting changes, with the user and time.

**E6-11 Reports and Analysis.** When: item 86.
> **Reports and Analysis**
> Technical reports show screening results, errors, notifications, and SMS delivery for the selected period. Click Print, Download PDF, or Export CSV.

**E6-12 Profile Menu.** When: item 87.
> **Profile Menu**
> Click your avatar to edit your profile, change your password, go to the public website, or log out.

### E7. Emails

Capture each email in the Gmail inbox of the test Customer. Cover any personal data.

| Code | Heading | Description to paste | When |
|---|---|---|---|
| E7-01 | **Application Received Email** | Sent right after an application is submitted. It shows the reference number and the link to register. | item 20 |
| E7-02 | **Correction Request Email** | Sent when an application has a minor rejection. It shows the reason and how to correct it. | item 56 |
| E7-03 | **Application Approved Email** | Sent when the provider approves the application. | item 55 |
| E7-04 | **Application Rejected Email** | Sent when an application has a major rejection. | item 57 |
| E7-05 | **New Offer Email** | Sent only to Customers who agreed to receive offers. | item 70 |

---

## Part 3. Appendix D. Sample Input/Output/Reports

Use the same layout as the reference: the word **INPUT:**, the screenshot, then **OUTPUT:**, then the screenshot. Most pictures are the same files as in Part 2. Put one line of description under each pair.

| # | INPUT (screenshot) | OUTPUT (screenshot) | Description to paste |
|---|---|---|---|
| D1 | E2-12: completed form at Step 6 | E2-13 success screen **and** E7-01 email | The Customer submits the completed application form. The system saves it, gives a reference number, and sends a confirmation email. |
| D2 | E2-08: government ID photos (covered) | E4-07: green screening card | A clear government ID is screened. The details match the form and the verdict is No issues found. |
| D3 | Student ID photos (covered) | E4-08: card with "Not on this ID type" | A Student ID without a birth date is screened. The birth date is marked as not on this ID type, and the age is checked from the form. |
| D4 | A photo that is not an ID (mouse) | E4-09 and the Customer's notice | A photo that is not an ID is returned to the Customer as a minor rejection with a polite reason. |
| D5 | E4-10: Agent's minor rejection with a reason | E3-07 and E7-02 | The Agent's minor rejection appears in the Customer account with the Correct and resubmit button, and a correction email is sent. |
| D6 | E4-12: provider result "Approved" | E7-03 email and the Approved card in E3-05 | The recorded provider approval changes the Customer's status to Approved and sends an email. |
| D7 | E5-11: offer publish window | E7-05 email | A published offer is sent only to Customers who agreed to receive offers. |
| D8 | E5-12: report filters | the downloaded **PDF report** (open it, screenshot page 1) and the **CSV** opened in Excel | The Manager's report for the selected period is downloaded as PDF and CSV. |
| D9 | E6-09: maintenance turned on | the Apply page showing "New applications are paused" and the staff notification | Maintenance mode pauses new applications and notifies the Manager and Agents. |
| D10 | Agent claims an application (E4-04) | E6-10: Activity Logs showing the claim | Important actions are recorded in the activity logs with the user and time. |

**Reports to attach as samples:** one Agent report (PDF), one Manager report (PDF), one Admin technical report (PDF). Print page 1 of each into Appendix D as **OUTPUT:**.

---

## Part 4. Check before you paste

- [ ] Every ID number, birth date, address, signature and private phone number is covered.
- [ ] No keys, secrets or Vercel or Supabase settings appear in any screenshot.
- [ ] All screenshots use the light theme and 100% zoom.
- [ ] Each Appendix E screenshot has a bold heading and its description.
- [ ] Each Appendix D pair is labeled INPUT: and OUTPUT:.
- [ ] Phone screenshots are 3 inches wide; laptop screenshots are 6 inches wide.

Next: **MANUSCRIPT_FINISHER_03.md** (source code and the final assembly).

> [!CAUTION]
> <span style="color:red"><b>Most screenshots are taken during the 101-item acceptance test. The test must be performed before Appendix D and E are complete.</b></span>
