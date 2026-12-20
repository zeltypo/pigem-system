# Manuscript Finisher 04: Changes for the New Manuscript

**For:** the PIGEM capstone team, editing the Google Doc of `docs/ournewmanuscript.pdf`.

**How to use this file:** each change says where it is (the printed page number at the bottom of the page), what to **FIND** with Ctrl+F in Google Docs, and what to **PASTE**. Copy only the text under PASTE THIS. After pasting, set the font and spacing to match the manuscript.

**Why the changes:** the system changed on Dec 21, 2026. The screening now decides what to do with the photos before reading them, only a photo that is not an ID is returned automatically, rejections use fixed reason lists, Gmail carries every notice, SMS is required and used for three things only, and the credit-history consent was removed.

**Rules for the whole manuscript:** never write that SMS is optional. Never write "clearly unreadable" for the automatic return: only a photo that is clearly not an ID is returned automatically. Remove every mention of credit history, credit bureau, or TransUnion consent (keep "bank or credit cards are not accepted", which is about IDs).

---

## 1. Project Context (pages 4-5)

**FIND:** `runs automatically in the background in five steps`

**WHAT TO DO:** Replace the whole paragraph, from "After an application is submitted" to "for the Agent's reference."

**PASTE THIS:**

After an application is submitted, it is saved first, and the screening runs automatically in the background in four steps. First, an AI model checks the whole application: the form details and what each uploaded photo shows, which side of the ID it is, and whether it can be read. Second, the system decides what to do with the photos. A photo that is clearly not an ID, such as an object, a bank card, a sample ID, or a screenshot, is returned to the Customer as a minor rejection with a polite reason, so that a new photo can be uploaded. A clear photo is read as it is. A photo that is sideways, tilted, dark, or slightly blurred is first enhanced by a document-processing tool. An ID photo that cannot be read, a wrong side, or the same photo used for both sides is not read, and the Agent is told to ask the Customer for a new photo. Third, a document-reading service extracts the details printed on the ID, and the system compares them with the application form and checks the applicant's age, the ID number format, and the expiry date. The comparison considers what the selected ID type normally shows. For example, Student and Company IDs usually do not print a birth date, so a missing birth date on these IDs is not treated as a problem. Fourth, a second AI model writes a short summary and recommendation for the Agent. The Agent makes every other decision. The original documents are always kept, and the screening findings are saved in the application record for the Agent's reference. When the Customer corrects the application, it is screened again from the first step.

---

## 2. Objectives (pages 6-8)

**WHAT TO DO:** Keep the general objective. Replace everything from "The following are the specific objectives:" up to the heading "Scope and Limitations". Each objective is one strong sentence, followed by its short description.

**PASTE THIS:**

The following are the specific objectives:

**1. To develop a User Authentication Module that gives every user secure access to the functions of their role.**

The module will allow Customers, Agents, the Manager, and the Admin to register, log in, log out, and recover their accounts. Customers will register with the same Gmail address used in their application and verify it with a six-digit code. After registering, Customers will verify their mobile number with a six-digit code sent by SMS. Agents will register through a one-time link sent by the Manager, and the Admin account will be activated with a one-time setup code. Each user will see and use only the functions of their assigned role.

**2. To develop an Application Form Module that allows Customers to submit a complete internet service application online.**

The module will collect the Customer's personal information, contact details, installation address with a map pin, selected internet plan, and the photos of one accepted valid ID. It will verify the applicant's Gmail address with a six-digit code before the application is submitted. It will accept only the listed valid IDs and will not accept bank cards, sample IDs, photocopies, or screenshots. ID photos can be uploaded directly or sent from a mobile phone through a QR code. After submission, the module will give the application a reference number and send a confirmation email.

**3. To develop an Application Management Module that helps Agents and the Manager handle every application from submission to the provider's result.**

Agents will claim applications from a public queue or receive them through their referral links, and review the details, ID photos, and screening results. They will move each application from Under Agent Review to Encoding, and then to Approved or Rejected based on the provider's result. Every rejection will be either minor, which the Customer can correct and resubmit, or major, which is final, and will use a reason from a fixed list. The Manager will oversee the applications, Agent accounts, referral and registration links, website content, announcements, and offers. Agents and the Manager will view, print, and export reports for their roles.

**4. To develop a Technical Management Module with AI-assisted requirements screening that checks every application before an Agent reviews it.**

The screening will check the whole application and decide what to do with the ID photos before reading them. A photo that is clearly not an ID will be returned to the Customer automatically, a clear photo will be read as it is, a fixable photo will be enhanced first, and an ID photo that cannot be read will be sent to the Agent with a request for a new photo. The screening will read the ID, compare its details with the form, and give the Agent a short recommendation, while the Agent makes every other decision. The Admin will manage user accounts, maintenance mode, the screening, the status of the outside services, and the activity logs. The Admin will also view and export technical reports.

**5. To develop a Notification Management Module that keeps every user informed through the system, Gmail, and SMS.**

Every account, application, and announcement notice will be shown in the system and sent by Gmail. SMS will be sent to the Customer's verified mobile number only for the mobile verification code, correction requests, and the final result of an application. Offers and promos will be sent only to Customers who choose to receive them. Agents, the Manager, and the Admin will be notified about the work of their roles. A failed message will never cancel or change an application.

---

## 3. Scope (pages 8-12)

The objectives say **what** each module does. The Scope below explains **how**, in detail. Replace each part as shown.

### 3.1 Scope introduction (pages 8-9)

**FIND:** `optional SMS communications`

**WHAT TO DO:** Replace the paragraph from "The general purpose of this project" to "assigned role of each user."

**PASTE THIS:**

The general purpose of this project is to develop a Web-Based Internet Service Application System with AI-Assisted Requirements Screening for PIGEM Combined Facilities Support Services. The system covers Customer application submission, AI-assisted requirements screening, Customer correction handling, Customer account creation, application monitoring, Agent handling and provider encoding preparation, management functions, technical administration, and notifications through the system, Gmail, and SMS.

A person applies first with a verified Gmail address. To monitor the application, the applicant registers a Customer account with the same Gmail address, and every application submitted with that Gmail appears in the account. A Customer can therefore monitor and manage several applications, for example for different installation addresses. An applicant who has not registered yet still receives the confirmation email and any correction request by Gmail. After signing in, a Customer applies with the Gmail address of the account.

The Manager oversees Customer accounts, applications, Agent activities, website information, promotional content, and operational reports, while the Admin focuses on the technical administration of the system. Access to every authenticated function is controlled according to the assigned role of each user. The features of the proposed system are as follows.

### 3.2 User Authentication Module (page 9)

**FIND:** `Mobile verification depends on the availability of the SMS service`

**WHAT TO DO:** Replace the whole module paragraph.

**PASTE THIS:**

The User Authentication Module provides registration, login, logout, and account recovery for Customers, Agents, the Manager, and the Admin. Supabase Auth manages user passwords and sessions. A Customer registers with the same Gmail address used in the application, verifies it with a six-digit code, and chooses a username and password. Right after the account is created, the Customer verifies a mobile number with a six-digit code sent by SMS. This verified number receives the SMS messages of the system and can be used to recover the account.

Agents register through a one-time registration link sent by the Manager to the Agent's Gmail address, and the link cannot be used again. The Admin account is activated once with a one-time setup code. Customers log in on the Customer login page with their username or Gmail address, Agents and the Manager log in on the Staff login page, and the Admin logs in on a separate Admin login page.

A Customer who forgets the password can receive a reset link at the verified Gmail address or a code at the verified mobile number. Staff password problems are handled by the Admin. Repeated wrong codes or passwords are slowed down or blocked. Each user can open only the pages and functions of their assigned role, and signing out of one portal does not affect the others.

### 3.3 Application Form Module (pages 9-10)

**FIND:** `optionally provide permission to check the credit history`

**WHAT TO DO:** Replace the whole module paragraph.

**PASTE THIS:**

The Application Form Module guides the Customer through the application in steps. The Customer first selects an internet plan from the plans published by the Manager. The personal information step asks for the first name, middle name if any, last name, and birth date, entered exactly as printed on the ID. The contact details step asks for the Gmail address, which is verified with a six-digit code before submission, the mobile number, and an optional secondary mobile number.

In the installation location step, the Customer places a pin on the map on the house or building where the internet will be installed, and the system fills in the barangay, city or municipality, and province. The Customer then completes the house or lot number, house suffix, unit or room number, unit type (residential house, apartment or townhouse, condominium, or commercial or office), floor number, building or apartment name, street name, subdivision or village, nearest landmark, and any remarks or special instructions. "N/A" is entered when there is no building name or subdivision, and an address outside the service area is not accepted.

In the valid ID step, the Customer selects the ID type, enters the ID number, and uploads a clear photo of the front of the ID, plus a photo of the back when the back has printed details. The accepted valid IDs are the Philippine Passport, SSS/GSIS ID with photo, Philippine Driver's License, Unified Multi-Purpose ID (UMID), PRC/IBP/OFW/Diplomat ID, AFP ID, PNP ID, Philippine Air Force ID, Digitized Postal ID, Digitized PhilHealth ID, Digitized Voter's/COMELEC ID, Company ID (Top 1000 Corporations), Firearms License ID (digitized or card type only), Alien Certificate of Registration (Permanent Status), Student ID (Top 228 Universities and Colleges), Police Clearance (verifiable online), National ID, Voter's ID, Senior Citizen's ID, Laminated Postal ID, Laminated PhilHealth ID, Barangay ID, TIN ID with photo, and My.SSS ID. Bank, ATM, debit, and credit cards, SPECIMEN or sample IDs, photocopies, and screenshots are not accepted.

In the last step, the Customer reads the Subscriber Certification and Undertaking, which covers the truthfulness of the information, the terms of service, the data privacy consent under Republic Act 10173, the customer premises equipment, and billing, and ticks the box to accept it. The form is protected by Google reCAPTCHA. ID photos can be uploaded from files, taken with the camera, or sent from a mobile phone through a one-time QR link, and when the form is continued on a phone, the Gmail address is verified again on that phone.

After submission, the system saves the application, gives it a reference number, and sends a confirmation email. If the applicant does not yet have a Customer account, the email tells them to register with the same Gmail address to monitor the application. A half-filled form can be saved as a draft. The screening runs separately after the application is saved.

### 3.4 Application Management Module (pages 10-11)

**WHAT TO DO:** Replace the whole module text, from "The Application Management Module provides" to the end of the reports paragraph ("...exported as CSV.").

**PASTE THIS:**

The Application Management Module gives Agents and the Manager one place to handle, organize, and monitor Customer applications. New applications appear in the Public Queue, where an Agent claims an application to handle it. An application submitted through an Agent's referral link goes directly to that Agent. The Agent reviews the Customer's details, the ID photos, and the screening card, which shows the screening decision, the comparison of the form with the ID, the checks on age, ID number, and expiry, and the recommendation.

Applications move through five statuses: Pending Review, Under Agent Review, Encoding, Approved, and Rejected. The Customer sees these as Processing, Approved, and Rejected. When the application is ready, the Agent moves it to Encoding and opens the Encoding Preparation page, which shows the details to encode in the provider's portal. The Agent records the provider reference number and a screenshot of the encoded entry as encoding proof, and then records the provider's result as Approved or Rejected. An Agent can also release an application back to the Public Queue or hand it over to another Agent.

Every rejection records its source (screening, Agent, or provider), its level, and its reason. A minor rejection means that the Customer can fix the problem and resubmit the same application. A major rejection is final for that application, and the Customer may send a new application or contact PIGEM. The reason is chosen from a fixed list, or "Other" is chosen and the reason is typed. The minor reasons are an unclear or unreadable ID photo; a wrong side, or the same photo for front and back; a photo that is not an accepted ID; an ID type that does not match the selected type; an expired ID; a name, birth date, or ID number that does not match the ID; an incomplete address or wrong map pin; a wrong or unreachable mobile number; and an email or mobile number already used with the provider. The major reasons are an applicant under 18 years old; an outstanding balance with the provider; an unfinished lock-in contract with the provider; an applicant who already has an active account with the provider; no provider facilities in the installation area; a suspected fake or altered ID; a duplicate application; and an application cancelled by the Customer.

The Customer sees the reason in the application and in the notice. After a minor rejection, the Customer selects Correct and resubmit, changes only what was requested, and submits again. The corrected application returns to the same Agent and is screened again. Customers monitor their applications through the dashboard and the application details and timeline.

The Manager oversees all applications and can reject or reassign them. The Manager manages Agent accounts, sends one-time registration links, approves the referral links requested by Agents, and monitors Agent workload. The Manager also manages the public website: the Home page, About Us, the footer, the internet plans, the application form, announcements, and offers. Website content can be edited only while an announcement is active, so that Customers are informed of the change. Edits are saved as drafts and become public only after the Manager selects Publish changes. Offers are sent only to Customers who turned on "Send me PIGEM offers and promos".

Reports can be filtered by date range, searched, printed, downloaded as PDF, and exported as CSV. Agents can view the My Handled Applications Report, the Applications Queue Report, and the Referral Links Report. The Manager can view the Applications Pipeline Report, which counts applications by status, and the Agent Workload Report, which shows the applications assigned, approved, and rejected as minor or major for each Agent.

### 3.5 Technical Management Module (page 11)

**WHAT TO DO:** Replace the whole module paragraph, from "The Technical Management Module allows" to "provider application outcomes."

**PASTE THIS:**

The Technical Management Module allows the Admin to manage the technical side of the system and runs the AI-assisted requirements screening. After submission, the application is saved and becomes available for handling, while the screening runs separately in the background.

The screening runs in four steps. In the first step, an AI model (GPT-6.2 Sol) checks the whole application: the form details and what each ID photo shows, which side it is, and whether it can be read. In the second step, the system decides what to do with the photos. A photo that is clearly not an ID, such as an object, a bank or ATM card, a SPECIMEN or sample ID, a screenshot, or a blank, very small, or damaged file, is returned to the Customer automatically as a minor rejection with a polite reason. A clear photo is read as it is. A photo that is sideways, tilted, dark, low in contrast, or slightly blurred is first enhanced by Dynamsoft and Pillow, which straighten and crop it, turn it upright, brighten it, and sharpen it. An ID photo that cannot be read because it is very blurry, has glare, or is cut off or covered, the wrong side of the ID, or the same photo used for both sides is not read, and the Agent is told to ask the Customer for a new photo.

In the third step, Microsoft Azure AI Document Intelligence reads the ID, and Python compares the details with the form according to what the selected ID type normally shows, and checks the age, the ID number format, and the expiry date. In the fourth step, a second AI model (GPT-5.4) writes a short summary and recommendation for the Agent. The screening never approves an application, and apart from a photo that is not an ID, every decision is made by the Agent. A corrected application is screened again from the first step. Original documents are always kept, and the results are stored for authorized personnel to review.

The Admin can turn the screening on or off and sees the screening Queue, Completed, and Incomplete lists. When the screening is off, unavailable, or meets an error, Agents still review the applications manually and no application is lost. The APIs page shows whether each outside service is online, with a test button for each, and the SMS panel shows the number of SMS sent against the daily and monthly limits and the status of the gateway phone.

The Admin manages all accounts: the Admin can add Agent and Manager accounts, disable and enable them, reset staff passwords, delete accounts, and handle staff password reset requests. Important activities such as logins, assignments, and status changes are recorded in the activity logs. During an announced maintenance, the Admin can pause new application submissions while existing accounts and applications stay accessible; maintenance mode can be turned on only by the Admin and only with an active maintenance announcement, and the Manager and Agents are notified when it starts. The Admin can view and export the Applications Report, the Accounts Report, and the API Health Report. The Admin manages the technical operations but does not decide Customer corrections or provider outcomes.

### 3.6 Notification Management Module (pages 11-12)

**WHAT TO DO:** Replace the whole module paragraph.

**PASTE THIS:**

The Notification Management Module sends in-system notices, Gmail messages, and SMS messages. Every notice about an account, an application, or an announcement is shown in the system and sent by Gmail. The Customer receives a notice when the application is received, when a correction is received, when a correction is requested, when the application is approved, and when it is not approved. A rejection notice always states the reason. An applicant who has not registered yet receives the confirmation email and any correction request from the screening at the Gmail address used in the application.

SMS is sent to the Customer's verified mobile number for three things only: the mobile verification code, correction requests, and the final result of an application, either approved or not approved. These are the moments when the Customer must act or must know the outcome, and the SMS gateway is limited to 50 messages a day and 300 a month. Neither Gmail nor SMS can be turned off by the Customer; the only choice is whether to receive offers and promos.

Announcements, including maintenance notices, are sent to all users in the system and by Gmail as soon as they are scheduled or published. Agents and the Manager are notified in the system about new, claimed, and resubmitted applications and about referral and registration links. The Admin receives an email alert when the daily SMS limit is almost reached. Emails and SMS messages are sent only to verified contact details, and a failed message never cancels or changes an application.

---

## 4. Limitations (pages 12-13)

### 4.1 Radius Portal (first limitation)

**FIND:** `because the provider does not allow outside systems to access its portal`

**WHAT TO DO:** Replace only the first sentence. Keep the rest of the paragraph.

**PASTE THIS:**

The system does not connect to, read from, or write to Red Fiber's Radius Portal or its customer records. A direct connection is technically possible, but it requires a formal legal and data-sharing agreement with Red Fiber, which is beyond the scope and authority of this project, so it is left as a recommendation.

### 4.2 Screening limitation

**FIND:** `only when a photo is clearly not an ID or is clearly unreadable, and every other`

**WHAT TO DO:** Replace the sentence part from "It returns an application" to "by the assigned Agent,".

**PASTE THIS:**

It returns an application to the Customer automatically only when a photo is clearly not an ID; an ID photo that cannot be read is sent to the Agent, who asks the Customer for a new photo, and every other decision is made by the assigned Agent,

**FIND:** `the photo cleanup can straighten, crop, turn, and brighten a photo`

**PASTE THIS:**

the photo enhancement, used only for photos that need it, can straighten, crop, turn, brighten, and sharpen a photo

### 4.3 SMS limitation

**FIND:** `so SMS is used only for verification codes, correction requests, and final provider outcomes`

**PASTE THIS:**

so SMS is used only for the mobile verification code, correction requests, and the final result of an application, while every other notice is sent by Gmail. If the gateway phone is offline, the SMS is delayed or not sent, but the same notice still arrives by Gmail and in the system.

---

## 5. Synthesis / Conceptual framework (page 24)

**FIND:** `Limited automatic correction may be used for clearly confirmed document defects under defined rules`

**WHAT TO DO:** Replace that sentence, up to "remain subject to Agent review."

**PASTE THIS:**

Automatic correction is limited to photos that are clearly not an ID, while every other finding remains subject to Agent review.

---

## 6. Technical Background

### 6.1 Supabase and Textbee (page 22)

**FIND:** `for delivery when the mobile service is enabled`

**PASTE THIS:**

for delivery

**FIND:** `PIGEM uses this approach for eligible transactional notices and optional mobile authentication.`

**PASTE THIS:**

PIGEM uses this approach for the mobile verification code, correction requests, and the final result of an application.

### 6.2 Dynamsoft and Azure (page 26)

**FIND:** `prepare a separate reading copy of every readable ID photo`

**WHAT TO DO:** Replace the whole paragraph.

**PASTE THIS:**

Dynamsoft Capture Vision (Document Normalizer) and Pillow prepare a separate reading copy only of an ID photo that the quality check marks as fixable: sideways, tilted, dark, low in contrast, or slightly blurred. They straighten and crop the card, turn it upright, adjust brightness and contrast, and sharpen a slightly blurred photo. Clear photos are read as they are. Azure AI Document Intelligence, through its prebuilt ID document model, extracts the readable document information, which Python compares with selected application fields. The comparison uses a table of ID-type profiles that lists what each accepted ID normally shows, such as whether it prints a birth date or an expiry date. Images that are clearly not an ID skip these steps and go directly to a correction request. ID photos that cannot be read also skip these steps, and the Agent asks the Customer for a new photo. Original documents remain preserved.

### 6.3 Gmail SMTP (page 27)

**WHAT TO DO:** Replace the whole paragraph under the heading Gmail SMTP.

**PASTE THIS:**

Gmail SMTP is used to send every email of the system: verification codes, application confirmations, correction requests with their reasons, status updates, announcements, offers, and account security emails. Emails are sent only to verified email addresses.

### 6.4 Textbee SMS (page 27)

**FIND:** `including mobile verification codes and important application updates`

**PASTE THIS:**

only for mobile verification codes, correction requests, and the final result of an application (approved or not approved)

### 6.5 Hardware: mobile device and SMS gateway (page 31)

**FIND:** `SMS when mobile OTP or SMS notifications are enabled.`

**WHAT TO DO:** Replace the whole line "Mobile Network Requirement: ...".

**PASTE THIS:**

Mobile Number Requirement: A Philippine mobile number that can receive SMS, for the verification code, correction requests, and final results.

**FIND:** `Purpose: Optional transactional SMS and authorized mobile authentication delivery`

**PASTE THIS:**

Purpose: Sends the mobile verification codes, correction requests, and final application results.

---

## 7. DFD Level 0 and Level 1 (pages 39-41)

The processes stay the same. Only some data flows are renamed, added, or moved. Edit the diagrams in the drawing tool you used, export them again, and replace the images.

### 7.1 Figure 3. DFD Level 0 - Context Diagram (Proposed), page 39

- Rename **Correction Notice** to **Correction Notice (Gmail, SMS)**.
- Rename **Status Notification** to **Status Notice (Gmail, SMS)**.
- Add an arrow from the system to the Customer: **Announcement Notice (Gmail)**.
- Rename **Contact Verification Data** to **Gmail and Mobile Verification Data**.

**FIND:** `respond to correction requests through the system.`

**PASTE THIS:**

verify their Gmail address and mobile number, respond to correction requests through the system, and receive notices by Gmail and, for correction requests and final results, by SMS.

**FIND:** `including configuration, maintenance, logs, and AI-assisted screening.`

**PASTE THIS:**

including configuration, maintenance, logs, and the AI-assisted screening, which returns only photos that are clearly not an ID and sends every other finding to the Agent.

### 7.2 Figure 4. Level 1 - Proposed System, page 40

- **Move** Mobile Verification Data and Mobile OTP Response from **2.0 Application Form** to **1.0 User Authentication**, because the mobile number is verified when the Customer registers. Rename Mobile OTP Response to **Mobile Verification Code**.
- Add **Screening Decision** from 4.0 Technical Management to D3 Screening DB.
- Add **Automatic Correction (Not an ID)** from 4.0 Technical Management to D2 Application DB.
- From 5.0 Notification Management to the Customer: rename Correction Notice to **Correction Notice (Gmail, SMS)**, rename Status Notification to **Status Notice (Gmail, SMS)**, and add **Announcement Email**.
- Rename **Notification Preferences** (from D6 System DB) to **Offer Preference**, because the Customer can only choose whether to receive offers.

**FIND:** `stores screening results in the Screening DB`

**WHAT TO DO:** Replace the sentence "It receives the required application information and documents, stores screening results in the Screening DB, and records system information in the System DB." (page 41).

**PASTE THIS:**

It receives the required application information and documents, decides whether each photo is returned, enhanced, or read as it is, stores the screening decision and results in the Screening DB, records an automatic correction in the Application DB only when a photo is clearly not an ID, and records system information in the System DB.

**FIND:** `sends the required account, application, task, management, and technical messages to the appropriate users.`

**PASTE THIS:**

sends the required account, application, task, management, and technical messages to the appropriate users: every notice in the system and by Gmail, and SMS only for the mobile verification code, correction requests, and final results.

---

## 8. Development (page 51)

**FIND:** `one for each step: photo quality checking, photo preparation, document reading`

**WHAT TO DO:** Replace from "one for each step:" to "the final recommendation."

**PASTE THIS:**

one for each step: photo quality checking, the photo decision, photo enhancement, document reading, field comparison with the ID-type profiles, and the final recommendation.

---

## 9. Testing (pages 52-53)

**FIND:** `101-item final acceptance test`

**WHAT TO DO:** Replace the sentences from "Before the final defense" to "presented in the Implementation Results."

**PASTE THIS:**

Before the final defense, the developers performed a 111-item final acceptance test on the production site. The test follows one complete story. Customers apply on a laptop and on a phone. The AI-assisted screening checks a clear government ID, a sideways or dim ID, a blurry ID, the same photo used twice, a Student ID, a bank card, and a non-ID photo. An Agent handles the applications until approval or rejection. The Manager updates the website and sends announcements and offers. The Admin manages accounts, screening, and maintenance. The test also confirms that Gmail and SMS notices arrive. The results are summarized in Appendix C.

---

## 10. Conclusion (pages 75-76)

**FIND:** `it returns an application to the Customer automatically only when a photo is clearly not an ID or is clearly unreadable.`

**PASTE THIS:**

it returns an application to the Customer automatically only when a photo is clearly not an ID, and it sends every other finding to the Agent.

**FIND:** `using available email, SMS and in-system channels`

**PASTE THIS:**

in the system and by Gmail for every update, and by SMS for the mobile verification code, correction requests, and final results

---

## 11. Recommendation (page 77)

**FIND:** `Future integration with internet service providers should depend on proper authorization and the availability of official integration services.`

**PASTE THIS:**

Future work may connect the system directly to Red Fiber's Radius Portal, so that applications are encoded and their results are received without manual entry, once a formal legal and data-sharing agreement with the provider is in place. The researchers also recommend an account-first flow, where the Customer registers and verifies the Gmail address and mobile number before applying and can keep only one active application at a time, to make the link between a Customer and their applications simpler.

---

## 12. Appendix E. User's Guide (pages 122-132)

Use the updated texts in MANUSCRIPT_FINISHER_02.md, Part 2. These five entries changed:

- **06 Valid ID Photos:** the back photo is needed only when the back has printed details.
- **07 Declaration and Consent:** one agreement box (no credit consent).
- **09 Registering a Customer Account:** adds the mobile verification step. Retake the screenshot with the "Verify your mobile number" step, and cover the number.
- **13 Screening Result:** adds the Decision line.
- **14 Rejecting an Application:** reason list and Other. Retake the screenshot with the reason list open.

---

## 13. Appendix F: vitae fixes (pages 134-140)

- **Denzel:** the education rows are shifted. "Senior High School" shows "2026 - present, STI College Rosario". Fix the table so each level has its own dates and school.
- **Aljo:** Senior High School "2021 - 2003" should be "2021 - 2023".
- **Luke Andrei:** the SKILLS table repeats "SKILLS" as a row, and the competency levels are shifted by one row.
- **Marion:** check the education and SKILLS rows for the same shift.
- Use the same layout for all four.

---

## 14. Panel questions: short answers (for the team, do not paste)

**Why can one Customer have several applications?**
One person may apply for different addresses, for example a home and a small business, or apply again after a major rejection. Every application belongs to the account with the same verified Gmail, and the Agent handles each one separately. An account-first flow with one active application is in the Recommendations.

**How are the customer account and the applications connected?**
By the verified Gmail. The person applies first with a verified Gmail. Registering with the same Gmail shows every application with that Gmail. After signing in, new applications use the account's Gmail automatically.

**What happens after a minor or a major rejection?**
Minor: the Customer sees the reason and the Correct and resubmit button, fixes only what was asked, and resubmits; it returns to the same Agent and is screened again. Major: final for that application; the Customer may send a new one or contact PIGEM. The reason always comes from a fixed list, or from Other with a typed reason.

**When does the screening reject by itself?**
Only when a photo is clearly not an ID: an object, a bank or ATM card, a sample ID, a screenshot, or a blank or broken file. It is a minor rejection, so the Customer can upload a real ID. A blurry ID is still an ID, so the Agent decides, and the screening tells the Agent to ask for a new photo.

**Why is not every photo enhanced?**
Enhancement changes the picture. A clear photo is read best as it is. Only a photo that is sideways, tilted, dark, or slightly blurred is enhanced first. The original is always kept.

**Why does SMS carry only three kinds of messages?**
The gateway sends at most 50 SMS a day and 300 a month. SMS is kept for the moments when the Customer must act or must know the result. Gmail carries every notice.

**What if SMS fails during the defense?**
The same notice still arrives by Gmail and in the system, and the application is not affected. The Admin follows TROUBLESHOOTING sections 1 and 9.

**Why no connection to the Radius Portal?**
It is technically possible, but it needs a formal legal and data-sharing agreement with Red Fiber. Until then, Agents encode manually and record the provider's reference number and result. The connection is in the Recommendations.

**What if OpenAI, Azure, or Dynamsoft is down during the defense?**
The Admin turns the screening off. Applications go to the Agent for manual review, and nothing is lost (TROUBLESHOOTING section 10).

---

**NOT YET DONE: PERFORM THE 111-ITEM FINAL ACCEPTANCE TEST (docs/ACCEPTANCE_TESTS.md) ON THE PRODUCTION SITE. Write the result in the Testing section and in Appendix C (MANUSCRIPT_FINISHER_03.md, Part 2), and take the Appendix D and E screenshots during the test.**
