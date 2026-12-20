# Manuscript Finisher 04: Changes for the New Manuscript

**For:** the PIGEM capstone team, editing `docs/ournewmanuscript.pdf` (the Google Doc it was made from).
**Why:** the system changed on Dec 21, 2026:
- the screening now **decides** what to do with the photos before reading them
- only a photo that is **not an ID** is returned automatically
- rejections use fixed **reason lists**
- **Gmail** carries every notice; **SMS** is required and used for three things only
- the **credit-history consent** was removed

This file gives the exact text to replace, section by section. Page numbers are the printed numbers at the bottom of each page. Use **Ctrl+F** in Google Docs with the "Find" words.

**Rules for the whole manuscript**
- Never write that SMS is "optional". SMS is required for the mobile verification code, correction requests, and final results.
- Never write "clearly unreadable" for the automatic return. Only a photo that is **clearly not an ID** is returned automatically. An ID that cannot be read goes to the Agent.
- Remove every mention of credit history, credit bureau, or TransUnion consent. (Keep "bank or credit cards are not accepted": that is about IDs.)

---

## 1. Project Context (pages 4-5)

**Find:** `runs automatically in the background in five steps`
**Replace the whole paragraph** (from "After an application is submitted" to "for the Agent's reference.") with:

> After an application is submitted, it is saved first, and the screening runs automatically in the background in four steps. First, an AI model checks the whole application: the form details and what each uploaded photo shows, which side of the ID it is, and whether it can be read. Second, the system decides what to do with the photos. A photo that is clearly not an ID, such as an object, a bank card, a sample ID, or a screenshot, is returned to the Customer as a minor rejection with a polite reason, so that a new photo can be uploaded. A clear photo is read as it is. A photo that is sideways, tilted, dark, or slightly blurred is first enhanced by a document-processing tool. An ID photo that cannot be read, a wrong side, or the same photo used for both sides is not read, and the Agent is told to ask the Customer for a new photo. Third, a document-reading service extracts the details printed on the ID, and the system compares them with the application form and checks the applicant's age, the ID number format, and the expiry date. The comparison considers what the selected ID type normally shows. For example, Student and Company IDs usually do not print a birth date, so a missing birth date on these IDs is not treated as a problem. Fourth, a second AI model writes a short summary and recommendation for the Agent. The Agent makes every other decision. The original documents are always kept, and the screening findings are saved in the application record for the Agent's reference. When the Customer corrects the application, it is screened again from the first step.

---

## 2. Objectives (pages 6-8)

Keep the general objective. **Replace all the specific objectives and their paragraphs** (from "The following are the specific objectives:" to the end of the Notification objective, before "Scope and Limitations") with:

> The following are the specific objectives:
>
> 1. To develop a User Authentication Module that allows Customers, Agents, the Manager, and the Admin to register, log in, log out, and recover their accounts according to their roles, with the Customer's Gmail address and mobile number verified through one-time codes.
> 2. To develop an Application Form Module that collects the Customer's personal information, contact details, service location, selected internet plan, and photos of one accepted valid ID, verifies the Gmail address before submission, and gives each application a reference number.
> 3. To develop an Application Management Module that allows Agents and the Manager to claim, review, prepare for encoding, approve, and reject applications as minor or major with a listed reason, and to view, print, and export reports.
> 4. To develop a Technical Management Module with AI-assisted requirements screening that checks each application, decides whether the ID photos are returned, enhanced, or read as they are, compares the ID details with the form, and gives the Agent a recommendation, while allowing the Admin to manage accounts, maintenance, screening, and activity logs.
> 5. To develop a Notification Management Module that sends every account, application, and announcement notice in the system and by Gmail, and sends SMS to the verified mobile number only for the mobile verification code, correction requests, and the final result of an application.

(The objectives say **what** each module does. The details are in the Scope, section 3.)

---

## 3. Scope (pages 8-12)

### 3.1 Scope introduction (pages 8-9)
**Find:** `optional SMS communications`
**Replace the paragraph** (from "The general purpose of this project" to "assigned role of each user.") with:

> The general purpose of this project is to develop a Web-Based Internet Service Application System with AI-Assisted Requirements Screening for PIGEM Combined Facilities Support Services. The system covers Customer application submission, AI-assisted requirements screening, Customer correction handling, Customer account creation, application monitoring, Agent handling and provider encoding preparation, management functions, technical administration, and notifications through the system, Gmail, and SMS. A person applies first with a verified Gmail address. To monitor the application, the applicant registers a Customer account with the same Gmail address, and every application submitted with that Gmail appears in the account, so a Customer can monitor and manage several applications, for example for different installation addresses. An applicant who has not registered yet still receives the confirmation email and any correction request by Gmail. The Manager oversees Customer accounts, applications, Agent activities, website information, promotional content, and operational reports, while the Admin focuses on the technical administration of the system. Access to authenticated functions is controlled according to the assigned role of each user.

### 3.2 User Authentication Module (page 9)
**Find:** `Mobile verification depends on the availability of the SMS service`
**Replace the module paragraph** with:

> The User Authentication Module provides registration, login, logout, and account recovery for Customers, Agents, the Manager, and the Admin. Supabase Auth manages user passwords and sessions. A Customer registers with the same Gmail address used in the application, verifies it with a six-digit code, chooses a username and password, and then verifies a mobile number with a six-digit code sent by SMS. Agents register through a one-time registration link sent by the Manager, and the Admin account is activated with a one-time setup code. Users can recover their accounts through their verified Gmail address or mobile number. Repeated wrong codes or passwords are slowed down or blocked. Each user can access only the functions of their assigned role.

### 3.3 Application Form Module (pages 9-10)
**Find:** `optionally provide permission to check the credit history`
**Replace the whole module paragraph** with the text below. Keep the ID list as a bulleted list in the manuscript.

> The Application Form Module collects the following information in steps:
>
> - **Plan:** the internet plan, chosen from the plans published by the Manager.
> - **Personal information:** first name, middle name (if any), last name, and birth date, entered exactly as printed on the ID.
> - **Contact details:** the Gmail address, verified with a six-digit code before submission; the mobile number; and an optional secondary mobile number.
> - **Installation location:** a pin placed on the map on the house or building, which fills in the barangay, city or municipality, and province. The Customer then completes the house or lot number, house suffix, unit or room number, unit type (residential house, apartment or townhouse, condominium, or commercial or office), floor number, building or apartment name, street name, subdivision or village, nearest landmark, and remarks or special instructions. "N/A" is entered when there is no building name or subdivision. An address outside the service area is not accepted.
> - **Valid ID:** the ID type, the ID number, a clear photo of the front of the ID, and a photo of the back when the back has printed details.
> - **Declaration:** the Customer reads the Subscriber Certification and Undertaking (truthfulness of information, terms of service, data privacy consent under Republic Act 10173, customer premises equipment, and billing) and ticks the box to accept it.
>
> The accepted valid IDs are:
> - Philippine Passport
> - SSS/GSIS ID with photo
> - Philippine Driver's License
> - Unified Multi-Purpose ID (UMID)
> - PRC/IBP/OFW/Diplomat ID
> - AFP ID
> - PNP ID
> - Philippine Air Force ID
> - Digitized Postal ID
> - Digitized PhilHealth ID
> - Digitized Voter's/COMELEC ID
> - Company ID (Top 1000 Corporations)
> - Firearms License ID (digitized or card type only)
> - Alien Certificate of Registration (Permanent Status)
> - Student ID (Top 228 Universities and Colleges)
> - Police Clearance (verifiable online)
> - National ID
> - Voter's ID
> - Senior Citizen's ID
> - Laminated Postal ID
> - Laminated PhilHealth ID
> - Barangay ID
> - TIN ID with photo
> - My.SSS ID
>
> Bank, ATM, debit, and credit cards, SPECIMEN or sample IDs, photocopies, and screenshots are not accepted.
>
> The application form is protected by Google reCAPTCHA. ID photos can be uploaded from files, taken with the camera, or sent from a mobile phone through a one-time QR link. When the form is continued on a phone, the applicant verifies the Gmail address again on that phone. A signed-in Customer applies with the Gmail address of their account. After submission, the system saves the application, gives a reference number, and sends a confirmation email. If the applicant does not yet have a Customer account, the email tells them to register with the same Gmail address to monitor the application. Screening runs separately after the application is saved.

### 3.4 Application Management Module (pages 10-11)
**Find:** `Clearly confirmed document defects may generate automatic correction requests`
**Replace these two sentences:**
- "Clearly confirmed document defects may generate automatic correction requests."
- "Uncertain findings will require Agent review before further action."

**with:**

> Only a photo that is clearly not an ID is returned to the Customer automatically by the screening; every other finding is decided by the Agent.

**Then add this paragraph after the sentence that ends "...the minor or major level, and a reason."** (the sentence "Every rejection records its source (screening, Agent, or provider), its level (minor or major), and a reason."):

> A minor rejection means that the Customer can fix the problem and resubmit the same application. A major rejection is final for that application, and the Customer may submit a new application or contact PIGEM. The Agent or the Manager chooses the reason from a fixed list, or chooses "Other" and types the reason. The minor reasons are:
> - unclear or unreadable ID photo
> - wrong side, or the same photo for front and back
> - photo is not an accepted ID
> - ID type does not match the selected ID type
> - expired ID
> - name, birth date, or ID number does not match the ID
> - incomplete address or wrong map pin
> - wrong or unreachable mobile number
> - email or mobile number already used with the provider
>
> The major reasons are:
> - applicant is under 18 years old
> - outstanding balance with the provider
> - unfinished lock-in contract with the provider
> - applicant already has an active account with the provider
> - no provider facilities in the installation area
> - suspected fake or altered ID
> - duplicate application
> - Customer cancelled the application
>
> The Customer sees the reason in the application and in the notice. A corrected application returns to the same Agent and is screened again.

### 3.5 Technical Management Module (page 11)
**Find:** `The screening process checks document readability`
**Replace** the sentences from "The screening process checks document readability" to "Original documents are always kept." with:

> The screening runs in four steps:
> 1. **Check:** an AI model (GPT-6.2 Sol) checks the whole application: the form details and what each ID photo shows, which side it is, and whether it can be read.
> 2. **Decide:** the system decides what to do with the photos.
>    - A photo that is clearly not an ID is returned to the Customer automatically as a minor rejection with a polite reason. This includes an object, a bank or ATM card, a SPECIMEN or sample ID, a screenshot, and a blank, very small, or damaged file.
>    - A clear photo is read as it is.
>    - A photo that is sideways, tilted, dark, low in contrast, or slightly blurred is first enhanced by Dynamsoft and Pillow. The tools straighten and crop it, turn it upright, brighten it, and sharpen it.
>    - Some photos are not read, and the Agent is told to ask the Customer for a new photo: an ID photo that cannot be read (very blurry, with glare, cut off, or covered), the wrong side of the ID, or the same photo used for both sides.
> 3. **Read and compare:** Microsoft Azure AI Document Intelligence reads the ID. Python compares the details with the form according to what the selected ID type normally shows, and checks the age, the ID number format, and the expiry date.
> 4. **Recommend:** a second AI model (GPT-5.4) writes a short summary and recommendation for the Agent.
>
> The results are stored for authorized personnel to review. A corrected application is screened again from the first step. Original documents are always kept.

### 3.6 Notification Management Module (pages 11-12)
**Replace the whole module paragraph** with the paragraph and the table below. In Google Docs, insert a table and give it a caption, e.g. "Table 1. Notification channels". Renumber the later tables if needed.

> The Notification Management Module sends in-system notices, Gmail messages, and SMS messages. Every notice about an account, an application, or an announcement is sent by Gmail. SMS is sent to the Customer's verified mobile number for three things only: the mobile verification code, correction requests, and the final result of an application. These are the moments when the Customer must act or must know the outcome, and the SMS gateway is limited to 50 messages a day and 300 a month. Neither Gmail nor SMS can be turned off by the Customer; the only choice is whether to receive offers and promos. Emails and SMS messages are sent only to verified contact details. The Admin receives an email alert when the daily SMS limit is almost reached. A failed message does not cancel or change the application.

| Event | Who receives it | In the system | Gmail | SMS |
|---|---|---|---|---|
| Gmail verification code (apply, register, recovery) | Applicant or user | | Yes | |
| Mobile verification code (registration, settings, recovery) | Customer | | | Yes |
| Application received; correction received | Customer | Yes | Yes | |
| Application received, no account yet | Applicant | | Yes, with the link to register | |
| Correction request (minor rejection by screening, Agent, or provider) | Customer | Yes | Yes, with the reason | Yes |
| Correction request by screening, no account yet | Applicant | | Yes, with the reason | |
| Approved | Customer | Yes | Yes | Yes |
| Not approved (major rejection) | Customer | Yes | Yes, with the reason | Yes |
| Announcements, including maintenance | All users | Yes | Yes | |
| Offers and promos | Customers who turned on "Send me PIGEM offers and promos" | Yes | Yes | |
| Password reset and account security | User | | Yes | |
| New, claimed, and resubmitted applications; referral and registration links | Agents and the Manager | Yes | | |
| SMS limit almost reached | Admin | Yes | Yes | |

---

## 4. Limitations (pages 12-13)

### 4.1 Radius Portal (first limitation)
**Find:** `because the provider does not allow outside systems to access its portal`
**Replace only the first sentence** with:

> The system does not connect to, read from, or write to Red Fiber's Radius Portal or its customer records. A direct connection is technically possible, but it requires a formal legal and data-sharing agreement with Red Fiber, which is beyond the scope and authority of this project, so it is left as a recommendation.

Keep the rest of the paragraph (manual encoding, provider decisions, provider-side concerns).

### 4.2 Screening limitation
**Find:** `only when a photo is clearly not an ID or is clearly unreadable, and every other`
**Replace** "It returns an application to the Customer automatically only when a photo is clearly not an ID or is clearly unreadable, and every other decision is made by the assigned Agent," with:

> It returns an application to the Customer automatically only when a photo is clearly not an ID; an ID photo that cannot be read is sent to the Agent, who asks the Customer for a new photo, and every other decision is made by the assigned Agent,

**Also find:** `the photo cleanup can straighten, crop, turn, and brighten a photo`
**Replace with:**

> the photo enhancement, used only for photos that need it, can straighten, crop, turn, brighten, and sharpen a photo

### 4.3 SMS limitation
**Find:** `so SMS is used only for verification codes, correction requests, and final provider outcomes`
**Replace with:**

> so SMS is used only for the mobile verification code, correction requests, and the final result of an application, while every other notice is sent by Gmail. If the gateway phone is offline, the SMS is delayed or not sent, but the same notice still arrives by Gmail and in the system.

---

## 5. Synthesis / Conceptual framework (page 24)
**Find:** `Limited automatic correction may be used for clearly confirmed document defects under defined rules`
**Replace that sentence** (up to "remain subject to Agent review.") with:

> Automatic correction is limited to photos that are clearly not an ID, while every other finding remains subject to Agent review.

---

## 6. Technical Background

### 6.1 Supabase and Textbee (page 22)
- **Find:** `for delivery when the mobile service is enabled`. **Replace with:** `for delivery`.
- **Find:** `PIGEM uses this approach for eligible transactional notices and optional mobile authentication.` **Replace with:**

> PIGEM uses this approach for the mobile verification code, correction requests, and the final result of an application.

### 6.2 Dynamsoft and Azure (page 26)
**Find:** `prepare a separate reading copy of every readable ID photo`
**Replace the paragraph** with:

> Dynamsoft Capture Vision (Document Normalizer) and Pillow prepare a separate reading copy only of an ID photo that the quality check marks as fixable: sideways, tilted, dark, low in contrast, or slightly blurred. They straighten and crop the card, turn it upright, adjust brightness and contrast, and sharpen a slightly blurred photo. Clear photos are read as they are. Azure AI Document Intelligence, through its prebuilt ID document model, extracts the readable document information, which Python compares with selected application fields. The comparison uses a table of ID-type profiles that lists what each accepted ID normally shows, such as whether it prints a birth date or an expiry date. Images that are clearly not an ID skip these steps and go directly to a correction request. ID photos that cannot be read also skip these steps, and the Agent asks the Customer for a new photo. Original documents remain preserved.

### 6.3 Gmail SMTP (page 27)
**Replace the paragraph** with:

> Gmail SMTP is used to send every email of the system: verification codes, application confirmations, correction requests with their reasons, status updates, announcements, offers, and account security emails. Emails are sent only to verified email addresses.

### 6.4 Textbee SMS (page 27)
**Find:** `including mobile verification codes and important application updates`
**Replace with:**

> only for mobile verification codes, correction requests, and the final result of an application (approved or not approved)

### 6.5 Hardware: mobile device and SMS gateway (page 31)
- **Find:** `SMS when mobile OTP or SMS notifications are enabled.` **Replace the line** with: `Mobile Number Requirement: A Philippine mobile number that can receive SMS, for the verification code, correction requests, and final results.`
- **Find:** `Purpose: Optional transactional SMS and authorized mobile authentication delivery`. **Replace with:** `Purpose: Sends the mobile verification codes, correction requests, and final application results.`

---

## 7. DFD Level 0 and Level 1 (pages 39-41)

The processes stay the same. Only some data flows are renamed, added, or moved. Edit the diagrams in the drawing tool you used (draw.io or Figma), export again, and replace the images.

### 7.1 Figure 3. DFD Level 0 - Context Diagram (Proposed), page 39
**Diagram changes (Customer side):**
1. Rename `Correction Notice` to `Correction Notice (Gmail, SMS)`.
2. Rename `Status Notification` to `Status Notice (Gmail, SMS)`.
3. Add an arrow from the system to the Customer: `Announcement Notice (Gmail)`.
4. Rename `Contact Verification Data` to `Gmail and Mobile Verification Data`.

**Paragraph:** find `respond to correction requests through the system.` and replace it with:

> verify their Gmail address and mobile number, respond to correction requests through the system, and receive notices by Gmail and, for correction requests and final results, by SMS.

Also find `including configuration, maintenance, logs, and AI-assisted screening.` and replace it with:

> including configuration, maintenance, logs, and the AI-assisted screening, which returns only photos that are clearly not an ID and sends every other finding to the Agent.

### 7.2 Figure 4. Level 1 - Proposed System, page 40
**Diagram changes:**
1. **Move** `Mobile Verification Data` and `Mobile OTP Response` from **2.0 Application Form** to **1.0 User Authentication**, because the mobile number is verified when the Customer registers. Rename `Mobile OTP Response` to `Mobile Verification Code`.
2. Add `Screening Decision` from **4.0 Technical Management** to **D3 Screening DB**.
3. Add `Automatic Correction (Not an ID)` from **4.0 Technical Management** to **D2 Application DB**.
4. From **5.0 Notification Management** to **Customer**:
   - rename `Correction Notice` to `Correction Notice (Gmail, SMS)`
   - rename `Status Notification` to `Status Notice (Gmail, SMS)`
   - add `Announcement Email`
5. Rename `Notification Preferences` (from **D6 System DB**) to `Offer Preference`, because the Customer can only choose whether to receive offers.

**Paragraph (page 41):** find `stores screening results in the Screening DB` and replace the sentence "It receives the required application information and documents, stores screening results in the Screening DB, and records system information in the System DB." with:

> It receives the required application information and documents, decides whether each photo is returned, enhanced, or read as it is, stores the screening decision and results in the Screening DB, records an automatic correction in the Application DB only when a photo is clearly not an ID, and records system information in the System DB.

Then find `sends the required account, application, task, management, and technical messages to the appropriate users.` and replace with:

> sends the required account, application, task, management, and technical messages to the appropriate users: every notice in the system and by Gmail, and SMS only for the mobile verification code, correction requests, and final results.

---

## 8. Development (page 51)
**Find:** `one for each step: photo quality checking, photo preparation, document reading`
**Replace** "one for each step: photo quality checking, photo preparation, document reading, field comparison with the ID-type profiles, and the final recommendation." with:

> one for each step: photo quality checking, the photo decision, photo enhancement, document reading, field comparison with the ID-type profiles, and the final recommendation.

---

## 9. Testing (pages 52-53)
**Find:** `101-item final acceptance test`
**Replace the sentences** from "Before the final defense" to "presented in the Implementation Results." with:

> Before the final defense, the developers performed a 111-item final acceptance test on the production site. The test follows one complete story. Customers apply on a laptop and on a phone. The AI-assisted screening checks a clear government ID, a sideways or dim ID, a blurry ID, the same photo used twice, a Student ID, a bank card, and a non-ID photo. An Agent handles the applications until approval or rejection. The Manager updates the website and sends announcements and offers. The Admin manages accounts, screening, and maintenance. The test also confirms that Gmail and SMS notices arrive. The results are summarized in Appendix C.

---

## 10. Conclusion (pages 75-76)
- **Find:** `it returns an application to the Customer automatically only when a photo is clearly not an ID or is clearly unreadable.` **Replace with:**

> it returns an application to the Customer automatically only when a photo is clearly not an ID, and it sends every other finding to the Agent.

- **Find:** `using available email, SMS and in-system channels` **Replace with:**

> in the system and by Gmail for every update, and by SMS for the mobile verification code, correction requests, and final results

---

## 11. Recommendation (page 77)
**Find:** `Future integration with internet service providers should depend on proper authorization and the availability of official integration services.`
**Replace with:**

> Future work may connect the system directly to Red Fiber's Radius Portal, so that applications are encoded and their results are received without manual entry, once a formal legal and data-sharing agreement with the provider is in place. The researchers also recommend an account-first flow, where the Customer registers and verifies the Gmail address and mobile number before applying and can keep only one active application at a time, to make the link between a Customer and their applications simpler.

---

## 12. Appendix E. User's Guide (pages 122-132)
Use the updated texts in **MANUSCRIPT_FINISHER_02.md**, Part 2. These five entries changed:
- **06 Valid ID Photos:** the back photo is needed only when the back has printed details.
- **07 Declaration and Consent:** one agreement box (no credit consent).
- **09 Registering a Customer Account:** adds the mobile verification step. Retake the screenshot with the "Verify your mobile number" step, and cover the number.
- **13 Screening Result:** adds the Decision line.
- **14 Rejecting an Application:** reason list and Other. Retake the screenshot with the reason list open.

---

## 13. Appendix F: vitae fixes (pages 134-140)
- **Denzel:** the education rows are shifted. "Senior High School" shows "2026 - present, STI College Rosario". Fix the table so each level has its own dates and school.
- **Aljo:** Senior High School `2021 - 2003` should be `2021 - 2023`.
- **Luke Andrei:** the SKILLS table repeats "SKILLS" as a row, and the competency levels are shifted by one row.
- **Marion:** check the education and SKILLS rows for the same shift.
- Use the same layout for all four.

---

## 14. Panel questions: short answers (for the team, do not paste)

**Why can one Customer have several applications?**
One person may apply for different addresses, for example a home and a small business, or apply again after a major rejection. Every application belongs to the account with the same verified Gmail, and the Agent handles each one separately. An account-first flow with one active application is in the Recommendations.

**How are the customer account and the applications connected?**
The verified Gmail connects them. The person applies first with a verified Gmail. Registering with the same Gmail shows every application with that Gmail. After signing in, new applications use the account's Gmail automatically.

**What happens after a minor or a major rejection?**
- **Minor:** the Customer sees the reason and the "Correct and resubmit" button, fixes only what was asked, and resubmits. The application goes back to the same Agent and is screened again.
- **Major:** final for that application. The Customer may send a new application or contact PIGEM.

The reason always comes from a fixed list, or from "Other" with a typed reason.

**When does the screening reject by itself?**
Only when a photo is clearly not an ID: an object, a bank or ATM card, a sample ID, a screenshot, or a blank or broken file. This is a minor rejection, so the Customer can upload a real ID. A blurry ID is still an ID, so the Agent decides, and the screening tells the Agent to ask for a new photo.

**Why is not every photo enhanced?**
Enhancement changes the picture. A clear photo is read best as it is. Only a photo that is sideways, tilted, dark, or slightly blurred is enhanced first. The original is always kept.

**Why does SMS carry only three kinds of messages?**
The gateway sends at most 50 SMS a day and 300 a month. SMS is kept for the moments when the Customer must act or must know the result. Gmail carries every notice.

**What if SMS fails during the defense?**
The same notice still arrives by Gmail and in the system, and the application is not affected. The Admin follows TROUBLESHOOTING sections 1 and 9.

**Why no connection to the Radius Portal?**
It is technically possible, but it needs a formal legal and data-sharing agreement with Red Fiber. Until then, Agents encode manually and record the provider's reference number and result. The connection is in the Recommendations.

**What if OpenAI, Azure, or Dynamsoft is down during the defense?**
The Admin turns screening off. Applications go to the Agent for manual review, and nothing is lost (TROUBLESHOOTING section 10).

---

> [!CAUTION]
> <span style="color:red"><b>NOT YET DONE: PERFORM THE 111-ITEM FINAL ACCEPTANCE TEST (docs/ACCEPTANCE_TESTS.md) ON THE PRODUCTION SITE. Write the result in the Testing section and in Appendix C (MANUSCRIPT_FINISHER_03.md, Part 2), and take the Appendix D and E screenshots during the test.</b></span>
