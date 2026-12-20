# Manuscript Finisher 01: Text Changes, Chapters 1 to 4

**For:** the PIGEM capstone team (Luke Andrei, Aljo, Denzel, Marion).
**Checked file:** `docs/FT(new)-CRD-190-00_IT_IS_Capstone_Project_Proposal_Manuscript.docx - Google Docs.pdf` (Dec 20, 2026).
**Reference:** `docs/Final_LMS_FOR_STI_ROSARIO-8pm_06_30_26-1.pdf`, the finished STI Rosario manuscript used for headings, appendix contents, screenshot style and source-code style.
**System:** what is running now on https://pigem-seven.vercel.app.
Only these two PDFs were analyzed.

**The three files:**

| File | What it covers |
|---|---|
| **01 (this file)** | Every sentence or word to change, from the front pages to the Conclusion. |
| **02** | Step-by-step screenshots, with the ready-to-paste descriptions for Appendix D and Appendix E. |
| **03** | The source code for Appendix B, the checklist for all appendices, and the final assembly order. |

**How to use this file:** open the Google Doc and press **Ctrl+F**. Search for the **Find** text, then paste the **Replace with** text.
Page numbers are the ones printed in the footer of the current PDF. They move a little after you edit, so search by text.

> The "four parts" below follow the main headings of the reference manuscript: Introduction, Methodology, Results and Discussion, Conclusion.
> Words that look joined in the PDF (for example `AIcanalsoserve`) come from the justified layout of the Google Docs PDF export. They are usually fine in the Google Doc itself. Check one paragraph; if the spaces are really missing, fix them there.

---

## 0. The biggest gaps (do these first)

| # | Problem | Where | Fix |
|---|---|---|---|
| 1 | The Results chapter uses **Testing / Deployment / Review**. The reference manuscript uses **Testing / Description of Prototype / Implementation Plan / Implementation Results**. | p. 50-72 | Section 4 below gives the new text. |
| 2 | Methodology has no **Requirements Analysis** and no **Development** heading. Both are in the reference manuscript. | p. 33-36 | Sections 3.6 and 3.8 below give the text. |
| 3 | Appendix B (Source Code), D (Sample Input/Output) and E (User's Guide) are **empty**. | p. 87-108 | Files 02 and 03. |
| 4 | **Textbee (2026)** and **Supabase (n.d.)** are cited in the text but **missing from References**. The two Ilagan papers are named inconsistently. | p. 19-20, 76-78 | Section 6 below. |
| 5 | The manuscript never names the real application statuses or the minor/major rejection rule, the core of the business process. | Ch. 1 Purpose, Objectives, Scope | Sections 2.2, 2.3, 2.4. |
| 6 | Small typos break sentences: "by PIGEM initially provided", "supportin g", "AEmail", "assessthat", "RESULT AND DISCUSSION". | various | Section 2.1 and the table in 5.3. |
| 7 | The reference manuscript has an **Acknowledgements** page and an **Abstract**. Your manuscript has neither. | front pages | Section 1.5 below. |
| 8 | The Limitations are three short bullets with a typo and miss the real limits of the system now. | p. 11 | Section 2.5 below: three solid bullets. |

---

## 1. Front pages

### 1.1 Endorsement Form for Oral Defense (p. ii)
- The title is split across the two labels in the PDF (`TITLEOFRESEARCH: Web-Based Internet Service Application System` / `NAME OF DEVELOPERS: with AI-Assisted Requirements Screening`). Put the full title after **TITLE OF RESEARCH:**, then the four names after **NAME OF DEVELOPERS:**.
- The form is for the oral defense, but it says **"APPROVED FOR PROPOSAL DEFENSE:"**. Check the official coordinator form. It most likely must read **"APPROVED FOR ORAL DEFENSE:"** (or "FINAL DEFENSE").

### 1.2 Approval Sheet and page numbers
- The Endorsement Form and the Approval Sheet both show page **ii**. The Approval Sheet is **iii**, the Table of Contents **iv**, and so on.
- Check the panel member's name spelling: **"Mrs. Imelada S. Tolentino"** (maybe "Imelda"). Ask the coordinator or check a signed document.

### 1.3 Table of Contents (p. iv)
Make it follow the reference manuscript's table of contents, then use **Update table** in the Google Doc:
```
Acknowledgements                   (NEW, see 1.5)
Abstract                           (NEW, see 1.5)
List of Appendices                 (NEW)
Introduction
    Project Context
    Purpose and Description
    Objectives
    Scope and Limitations
    Review of Related Literature/Studies/Systems
    Synthesis                      (the heading in the text is "Synthesis"; TOC says "Synthesis of Literature": use one)
Methodology
    Technical Background
    Requirements Analysis          (NEW)
    Requirements Documentation
    Design of Software, System, Product, and/or Processes
    Development                    (NEW)
Results and Discussion
    Testing
    Description of Prototype       (NEW, replaces part of "Deployment")
    Implementation Plan            (NEW, replaces "Deployment")
    Implementation Results         (NEW, replaces "Review")
Conclusion
    Recommendation
References
Appendices
    A Resource Persons
    B Relevant Source Code
    C Evaluation Tool/Test Documents
    D Sample Input/Output/Reports  (missing in TOC)
    E User's Guide                 (missing in TOC)
    F Personal Technical Vitae     (missing in TOC)
```
The reference LMS manuscript also has a **LIST OF APPENDICES** page after the List of Tables. Add one with the same six lines.

### 1.4 List of Figures (p. vi)
- **Figure 5** and **Figure 6** have the same name. Rename them:
  - Figure 5: `Entity Relationship Data (User Account - Application: OWNS)`
  - Figure 6: `Entity Relationship Data (User Account - Application: HANDLES)`
- Make the same change in the captions on p. 40-41.
- Add a missing space: `Figure 17:Letter of Interview` becomes `Figure 17: Letter of Interview`. Do the same for Figure 18 and 19.

### 1.5 NEW: Acknowledgements and Abstract (after the Approval Sheet)
The reference manuscript has both pages before the Table of Contents. Your manuscript has neither.

**Acknowledgements:** write it yourselves, in your own words, one page. Thank:
- the capstone adviser (Mr. Randy B. Quibic, MIT) and the coordinator (Mr. Frendel Roy D. Asejo)
- the panel members
- the PIGEM Manager and staff who gave the interviews
- the 100 respondents
- your families

**Abstract:** copy the header block of the reference manuscript, then paste the three paragraphs below.
```
Title of research:  Web-Based Internet Service Application System with AI-Assisted Requirements Screening
Researchers:        Luke Andrei P. Dela Cruz
                    Aljo Desacula
                    Denzel G. Fortez
                    Marion Gianne G. Morga
Degree:             Bachelor of Science in Information Technology
Date of Completion: December, 2026
Keywords:           Internet Service Application, AI-Assisted Screening, ID Document Extraction,
                    Requirements Correction, Application Management
```
> PIGEM Combined Facilities Support Services prepares internet service applications for Red Fiber through house-to-house agents, booths, social media, and referrals. Incomplete requirements, mismatched customer details, and unclear identification documents are often found only after an application has been encoded in the provider's Radius Portal, so PIGEM personnel must contact the customer and encode the application again. To address this, the developers built a web-based system where customers apply online with a verified Gmail address, upload the front and back of one valid ID, and monitor their applications in their own account.
>
> The system has five modules: User Authentication, Application Form, Application Management, Technical Management with AI-assisted requirements screening, and Notification Management. After each submission, a background process checks the ID photos with GPT-6.2 Sol, prepares a straightened reading copy with Dynamsoft, reads the ID with Azure AI Document Intelligence, compares the details with the form according to what each ID type normally shows, and writes a recommendation for the Agent with GPT-5.4. The Agent makes every decision and moves each application through Under Agent Review, Encoding, and Approved or Rejected, where a minor rejection can be corrected by the customer. The system was built with HTML, CSS, JavaScript, Python FastAPI, and Supabase, and is deployed on Vercel.
>
> The system was evaluated by 100 respondents using a questionnaire based on ISO/IEC 25010 and obtained an overall weighted mean of 4.78, interpreted as Excellent. The developers also performed a 101-item final acceptance test on the production site. The results show that the system provides PIGEM with one organized platform for receiving, screening, correcting, and monitoring internet service applications before provider encoding, while the provider keeps the final decision.

(Replace the sentence about the acceptance test with the real result after the test, for example: "... a 101-item final acceptance test, in which ___ of 101 items passed.")

---

## 2. Introduction (Chapter 1)

### 2.1 Project Context (p. 2): broken sentence
**Find:**
> The company was established on December 28, 2021, by PIGEM initially provided temporary support for an existing telecommunications project and later expanded from three employees to approximately 40 trained installers and technicians.

**Replace with:**
> The company was established on December 28, 2021. PIGEM initially provided temporary support for an existing telecommunications project and later expanded from three employees to approximately 40 trained installers and technicians.

(If the word "by" was meant to be followed by the founder's name, write: "...established on December 28, 2021, by [founder's name]. PIGEM initially...")

### 2.2 Purpose and Description, paragraph 2 (p. 4-5)
Fix the split word **"supportin g"**, which should be **"supporting"** (p. 4, first paragraph).

**Find** the paragraph that starts:
> Customers will be able to submit their personal information and required supporting documents through an online application form, either through the company's website or through an application link provided by an Agent. ...

and ends with:
> ... the screening findings are saved in the application record for the Agent's reference.

**Replace the whole paragraph with these two paragraphs:**
> Customers will be able to submit their personal information and required supporting documents through an online application form, either through the company's website or through a referral link provided by an Agent. Before submitting, the applicant verifies their Gmail address using a six-digit one-time code. After submission, the application receives a unique reference number, and the system sends a confirmation email. Each application belongs to the Customer account that is registered with the same verified Gmail address. If the applicant does not yet have a Customer account, the email instructs them to register with the same Gmail address, and every earlier application under that Gmail address appears in the new account automatically. Customers see three simple statuses: Processing, Approved, and Rejected. A minor rejection can be corrected and resubmitted from the Customer account, while a major rejection cannot be corrected and requires a new application.
>
> An important part of the system is its AI-assisted requirements screening, which helps identify possible concerns in submitted information and supporting documents before provider encoding. After an application is submitted, it is saved first, and the screening runs automatically in the background in five steps. First, an AI model checks what each uploaded photo shows and whether it is readable. Second, a document-processing tool prepares a separate reading copy that is straightened, cropped, and turned upright when needed. Third, a document-reading service extracts the details printed on the ID. Fourth, the system compares these details with the application form and checks the applicant's age, the ID number format, and the expiry date. Fifth, a second AI model writes a short summary and recommendation for the Agent. The screening also considers what the selected ID type normally shows. For example, Student and Company IDs usually do not print a birth date, so a missing birth date on these IDs is not treated as a problem. When an uploaded image is clearly not an ID or is clearly unreadable, the system returns the application to the Customer as a minor rejection with a polite reason, so that a new photo can be uploaded. Uncertain results are left for the Agent to review. The original documents are always kept, and the screening findings are saved in the application record for the Agent's reference.

### 2.3 Objectives (p. 6-7)
Keep the general objective. **Replace the five specific objectives with:**

> **To develop a User Authentication Module.**
> The module will allow Customers, Agents, the Manager, and the Admin to log in and log out through login pages for their roles. Customers will register only with the Gmail address used in their application, Agents will register through a one-time registration link sent by the Manager, and the Admin account will be activated with a one-time setup code. It will allow users to recover their accounts through a verified email address or mobile number. It will verify contact details using six-digit one-time codes. It will give each user access only to the functions of their assigned role.
>
> **To develop an Application Form Module for Customer application submission.**
> The module will collect the Customer's personal information, contact details, service location, selected internet plan, and the front and back photos of one valid identification document. It will accept only the listed valid IDs, including Student and Company IDs, and will not accept bank or credit cards. It will verify the applicant's Gmail address with a one-time code before submission. It will allow ID photos to be uploaded directly or from a mobile phone using a QR code. After submission, it will give the application a unique reference number and send a confirmation email. The email will instruct applicants without a Customer account to register with the same Gmail address to monitor their application.
>
> **To develop an Application Management Module for Agents and the Manager.**
> The module will provide one place for Agents and the Manager to handle, organize, and monitor Customer applications. Agents will claim applications from a public queue, receive applications submitted through their own referral links, review the information, documents, and screening findings, and move each application from Under Agent Review to Encoding and then to Approved or Rejected. Each rejection will be marked as minor, which the Customer can correct and resubmit, or major, which cannot be corrected. Agents will prepare applications for manual encoding and record provider reference numbers, encoding proof, and provider results. The Manager will oversee applications, Agent accounts, registration and referral links, website content, announcements, and promotional offers. Agents and the Manager will be able to view, print, and export reports based on their roles.
>
> **To develop a Technical Management Module with AI-assisted requirements screening for the Admin.**
> The module will allow the Admin to manage user accounts, maintenance mode, activity logs, and the status of the external services. It will run AI-assisted screening that checks what each ID photo shows, prepares a clearer reading copy, reads the ID details, and compares them with the application form according to what the selected ID type normally shows. It will produce a short screening summary and recommendation for the Agent. It will never approve an application, and it will return an application to the Customer only when a photo is clearly not an ID or is clearly unreadable. It will allow the Admin to turn screening on or off, and Agents can still review applications manually when screening is off. It will provide the Admin with technical reports on screening, errors, notifications, and SMS delivery.
>
> **To develop a Notification Management Module.**
> The module will send in-system notices, emails, and SMS messages about new applications, corrections, resubmissions, provider outcomes, announcements, and maintenance. It will send messages only to verified contact details and will follow each Customer's notification preferences. Promotional offers will be sent only to Customers who turned on "Send me PIGEM offers and promos". It will notify Agents, the Manager, and the Admin about activities related to their roles. It will alert the Admin by email when the daily SMS limit is almost reached. A failed message will not cancel or change the application.

### 2.4 Scope (p. 8-10)

**First paragraph. Find:**
> Every application is connected to a Customer account, where the Customer can monitor and manage multiple applications.

**Replace with:**
> Every application is connected to the Customer account registered with the same verified Gmail address, where the Customer can monitor and manage multiple applications.

**User Authentication Module. Add at the end of the paragraph:**
> Customers can register only with a Gmail address that has already been used in an application. Agents register through a one-time registration link from the Manager, or are added by the Manager or the Admin. The Admin account is activated once with a setup code that expires after 15 minutes.

**Application Form Module. Find:**
> Direct uploads and temporary QR-assistedIDphototransfersupport document submission.

**Replace with:**
> Direct uploads and temporary QR-assisted ID photo transfer support document submission. When the form is continued on a phone through the QR link, the applicant verifies the Gmail address again on that phone. A signed-in Customer applies with the Gmail address of their account.

**Application Management Module. Add after "...prepare applications for manual encoding into the internet service provider's existing portal.":**
> Applications move through five statuses: Pending Review, Under Agent Review, Encoding, Approved, and Rejected. Every rejection records its source (screening, Agent, or provider), its level (minor or major), and a reason. The Customer sees these statuses as Processing, Approved, and Rejected.

**Application Management Module. Find:**
> The Manager will manage public website content, internet plans, announcements, promotions, and application form configurations.

**Replace with:**
> The Manager will manage public website content, internet plans, announcements, promotions, and application form configurations. Website content can be edited only while an announcement is active, so that Customers are informed of the change. Edits are saved as drafts and become public only after the Manager selects Publish changes. The Manager also approves the referral links requested by Agents and sends registration links to new Agents.

**Technical Management Module. Find:**
> Duringannouncedmaintenance,theAdminmay temporarily pause new application submissions while keeping existing account and application functions accessible.

**Replace with:**
> During announced maintenance, the Admin may temporarily pause new application submissions while keeping existing account and application functions accessible. Maintenance mode can be turned on only by the Admin and only with an active maintenance announcement, and the Manager and Agents are notified when it starts.

### 2.5 Limitations (p. 11): three solid bullets
**Delete the three current bullets and paste these three.** This also removes the typo "AEmail".

Each bullet joins related limits into one point, in seven direct sentences, and matches how the system works now:
1. the provider process
2. the AI-assisted screening
3. accounts, messages, and outside services

> - The system does not connect to, read from, or write to Red Fiber's Radius Portal or its customer records, because the provider does not allow outside systems to access its portal. Authorized PIGEM personnel must still encode every application in the Radius Portal manually and then record the provider reference number, the encoding proof, and the result in the system. Final validation, approval or rejection, customer verification, work orders, installation scheduling, and payment of the installation fee remain under the provider. The system cannot detect provider-side concerns, such as an outstanding balance, an unfinished lock-in contract, or a mobile number or email address that is already registered with the provider. These concerns appear only after provider validation, and the Agent records them in the system as a provider rejection, minor or major, with its reason. The location pinned on the map records only the address selected by the Customer and does not confirm that the provider has facilities in that area. The status that the Customer sees is therefore only as current as the latest update recorded by the Agent.
>
> - The AI-assisted screening reads and compares details only from the accepted Philippine identification documents listed in the application form; bank, ATM, debit, and credit cards, SPECIMEN or sample IDs, and screenshots of an ID are not accepted. Its results depend on the clarity, lighting, angle, and completeness of the uploaded front and back photos, and the photo cleanup can straighten, crop, turn, and brighten a photo but cannot restore details that are not visible. Because Student and Company IDs usually do not print a birth date, the age of these applicants is checked only from the birth date entered in the form, and IDs without an expiry date skip the expiry check. ID types outside the list and new card designs may not be recognized correctly until their ID-type profiles are updated. The document-reading service and the AI models may still misread or miss details, so every screening finding is only preliminary. The screening cannot confirm that an ID is genuine or check it against government records, and it never approves an application. It returns an application to the Customer automatically only when a photo is clearly not an ID or is clearly unreadable, and every other decision is made by the assigned Agent, who can also review applications manually when the screening is turned off or unavailable.
>
> - Every applicant needs a Gmail address, because the verification code, the application, and the Customer account all depend on the verified Gmail, and a Customer account can be registered only with a Gmail address that has already been used in an application. A Gmail verification is valid only on the device where it was done, so an applicant who continues the form on a phone through the QR link must verify the Gmail again on that phone. Emails are sent through one Gmail account within Gmail's daily sending limits and may be delayed or placed in the spam folder. SMS messages are sent through Textbee using one Android gateway phone, depend on its signal, prepaid load, and power, and are limited to 50 per day and 300 per month, so SMS is used only for verification codes, correction requests, and final provider outcomes.
>
>   The system also depends on cloud services, namely Vercel, Supabase, OpenAI, Microsoft Azure, Dynamsoft, Google reCAPTCHA, and LocationIQ, and must stay within their usage and time limits. When one of these services is unavailable, screening, messages, or address lookup may be delayed, but saved applications are not lost, a failed message never cancels or changes an application, and Agents can still review applications manually. All users need a stable internet connection and an updated web browser, because the system has no offline mode and no installable mobile application.

### 2.6 Review of Related Systems (p. 18-19): Azure paragraph
The system uses Azure's **prebuilt ID document model** (`prebuilt-idDocument`), not the general key-value model. **Find:**
> withMicrosoft's documentation describing theuseofitsLayoutmodelandoptionalkey-valueextraction features.

**Replace with:**
> including a prebuilt identification document model that reads names, birth dates, document numbers, and expiry dates from identity cards and passports (Microsoft, n.d.).

Then add the new Microsoft reference from Section 6.

### 2.7 Synthesis (p. 21): optional sentence
After the paragraph that ends "...reading copies are generated.", **add:**
> Because identification documents differ in layout, PIGEM also keeps a profile of what each accepted ID type normally shows, so that a missing birth date or expiry date is judged according to the selected ID type rather than treated as an error.

---

## 3. Methodology (Chapter 2)

### 3.1 Technologies to be Used: Supabase (p. 24)
**Find:**
> Supabase Cron starts the background screening and notification processes.

**Replace with:**
> A database trigger calls the background screening and notification workers right after a record is saved, and Supabase Cron runs them every minute as a safety net.

### 3.2 Technologies to be Used: Python (p. 24)
**Find:** `Python 3.11 will serve as the backend programming language`
**Replace with:** `Python 3 will serve as the backend programming language`
(The exact version is set by the Vercel Python runtime. If the panel asks, open Vercel → Deployments → latest → Build Logs and read the version there.)

**Find the paragraph:**
> Dynamsoft Document Normalizer and Pillow prepare a separate readable copy when appropriate. Azure AI Document Intelligence extracts readable document information, which Python compares with selected application fields. ...

**Replace with:**
> Dynamsoft Capture Vision (Document Normalizer) and Pillow prepare a separate reading copy of every readable ID photo by straightening, cropping, turning the photo upright, and adjusting brightness when needed. Azure AI Document Intelligence, through its prebuilt ID document model, extracts the readable document information, which Python compares with selected application fields. The comparison uses a table of ID-type profiles that lists what each accepted ID normally shows, such as whether it prints a birth date or an expiry date. Images that are clearly not an ID or are clearly unreadable skip these steps and go directly to a correction request. Original documents remain preserved.

### 3.3 Technologies to be Used: two small additions
- **JavaScript paragraph, after "Leaflet.js and OpenStreetMap support service-location pinning.", add:** `LocationIQ converts the pinned location into the barangay, city, and province.`
- **Textbee paragraph, last sentence. Find:** `the Admin receives an email alert when the daily limit is almost reached.` **Replace with:** `the Admin receives an email alert when 40 of the 50 daily messages have been used.`

### 3.4 Calendar of Activities (p. 26)
**Find:**
> The final iteration in December focused on correcting the issues found during manual testing and preparing the system for final deployment.

**Replace with:**
> The final iteration in December focused on correcting the issues found during the first run of the final acceptance test, adding ID-type-aware screening and a clearer screening result for Agents, and preparing the system for final deployment on the production site.

### 3.5 Resources: Hardware (p. 28)
"Operating System: Windows 10, 64-bit" is listed for the developer workstation. At least one development computer runs **Windows 11**. Write `Windows 10 or Windows 11, 64-bit`, or list the real specs of each member's laptop.

### 3.6 NEW section: Requirements Analysis
The reference manuscript has a **Requirements Analysis** heading in its Methodology. The text below answers **Who / What / Where / When / How** for PIGEM. Put this new heading right after the "Analysis → Researching" part and before "Design of Software, System, Product, and/or Processes":

> **Requirements Analysis**
>
> **Who.** The people involved are the Customers who apply for internet service; the Agents who look for Customers through house-to-house visits, booths, social media, and referral links and who handle the applications; the Manager, who monitors the applications, the Agents, and the website content; and the Admin, who maintains the technical side of the system. The Red Fiber validators who make the final decision remain outside the system.
>
> **What.** The business activity is the preparation of internet service applications before they are encoded in the provider's Radius Portal. This includes collecting the Customer's details and identification documents, checking the requirements, requesting corrections, encoding the application, and recording the provider's result.
>
> **Where.** Applications currently come from house-to-house visits, booth activities, social media, referrals, and online forms, and are handled through calls, messages, paper or electronic forms, and the Radius Portal. The proposed system is used online through a web browser on computers and mobile phones.
>
> **When.** An application starts when the Customer submits the details and the ID. Requirements are checked before encoding. Corrections are requested whenever a problem is found, either before encoding or after provider validation.
>
> **How.** In the current process, PIGEM personnel check the requirements manually, encode a complete application in about three to five minutes, and wait for the provider's validation. When a problem is found, they contact the Customer by call or message, and a rejected entry must be encoded again from the start. The proposed system collects complete requirements online, screens the ID before encoding, lets the Customer correct a minor problem from their account, and keeps every status update in one record.

### 3.7 Design (p. 35-36): merge the two "Later design revisions" paragraphs
There are two paragraphs in a row that both start with "Later design revisions". **Replace both with one:**
> Later design revisions addressed navigation, accessibility, queue organization, notification channels, maintenance announcements, and versioned application forms based on approved requirements and evaluation feedback. They also required every application to belong to the Customer account registered with the same verified Gmail address, added Gmail and mobile number verification, kept uploaded documents in private storage, separated the notification records from the application records, and introduced minor and major rejections. The design keeps role-based access and the manual provider decision process.

### 3.8 NEW section: Development
The reference manuscript has a **Development** heading after Design. Put it after Figure 16 (the last ERD) and before RESULTS AND DISCUSSION:

> **Development**
>
> The developers built the system in iterations following the Agile Model. The interface was written in plain HTML, CSS, and JavaScript, with separate script files for each portal and shared files for common functions, so that each part can be read and changed easily. The backend was written in Python with FastAPI and runs on Vercel as one serverless function that receives every request and checks the user's role before any change is made. The database was written as one SQL file for Supabase PostgreSQL. It contains the tables, the Row Level Security policies, and the database functions that enforce the business rules, such as the allowed status changes, the minor and major rejections, and the ownership of each application by its verified Gmail address.
>
> The AI-assisted screening was developed as separate Python files, one for each step: photo quality checking, photo preparation, document reading, field comparison with the ID-type profiles, and the final recommendation. A background worker runs these steps after each submission, and a second worker sends the emails and SMS messages from a notification outbox. The source code was managed with Git and GitHub. Every update was pushed to the main branch, which Vercel deploys directly to the production site. Before each release, the developers checked the Python and JavaScript files for errors and loaded the database file into an in-memory PostgreSQL test to confirm that the tables, functions, and security rules worked.

---

## 4. Results and Discussion (Chapter 3)

### 4.1 Heading
`RESULT AND DISCUSSION` (p. 50) becomes **`RESULTS AND DISCUSSION`**.

### 4.2 Testing (p. 50): add one paragraph
Keep the current Testing text and the Evaluation Tool, Table 2 and Tables 3-8 with their discussions. **Add this paragraph after the first paragraph of Testing:**
> Aside from the respondent evaluation, the developers tested the system during development and before deployment. Each Python and JavaScript file was checked for errors, and the complete database file was loaded into an in-memory PostgreSQL test to confirm the tables, the database functions, the status rules, and the role-based security. Before the final defense, the developers performed a 101-item final acceptance test on the production site. The test follows one complete story: Customers apply on a laptop and on a phone, the AI-assisted screening checks a government ID, a Student ID, a blurry photo, a bank card, and a non-ID photo, an Agent handles the applications until approval or rejection, the Manager updates the website and sends offers, and the Admin manages accounts, screening, and maintenance. The results are presented in the Implementation Results.

> **Important:** Tables 3 to 8 sit between "Deployment" and "Review" now. Move the **Deployment** paragraphs out (see 4.4), so that the tables stay under **Testing**.

### 4.3 NEW section: Description of Prototype
Put it after Table 8 and its discussion (p. 71):

> **Description of Prototype**
>
> The developed prototype is a web-based system that PIGEM Combined Facilities Support Services can open from any updated web browser on a computer or a mobile phone without installation. The public website presents the company profile, the internet plans, announcements, and a guided Frequently Asked Questions assistant. The application form guides the Customer through six steps: plan selection, personal information, contact details with Gmail verification, the installation location pinned on a map, the valid ID photos, and the subscriber declaration. The ID photos can also be taken with a mobile phone through a one-time QR link.
>
> The system has four portals. The Customer portal shows each application with one of three statuses (Processing, Approved, or Rejected), its timeline, and its notices, and it offers Correct and resubmit for minor rejections. The Agent portal contains the Public Queue, My Queue, the Encoding Queue, the Approved and Rejected lists, a colored screening card for each application, the encoding preparation panel, referral links, a calendar, and reports. The Manager portal adds the monitoring of all applications and Agents, registration and referral links, website content management that unlocks only while an announcement is active, promotional offers for Customers who agreed to receive them, and consolidated reports. The Admin portal provides account management, screening control and results, maintenance mode, the status of the external services, SMS usage, background worker activity, activity logs, and technical reports.
>
> Behind the pages, a FastAPI backend on Vercel receives every change and checks the user's role first. Supabase stores the records with Row Level Security, keeps the ID photos in private storage, and manages sign-in and one-time codes. After each submission, a background worker performs the AI-assisted screening: GPT-6.2 Sol checks what each photo shows, Dynamsoft prepares a straightened reading copy, Azure AI Document Intelligence reads the ID, Python compares the details with the form using the ID-type profiles, and GPT-5.4 writes the summary and recommendation for the Agent. A second worker sends the emails and SMS messages from a notification outbox.
>
> The prototype was evaluated by 100 respondents using a questionnaire based on ISO/IEC 25010, and it was checked by the developers using the 101-item final acceptance test.

### 4.4 Deployment (p. 53) becomes Implementation Plan
**Delete** the two "Deployment" paragraphs on p. 53 and put this new section after the Description of Prototype:

> **Implementation Plan**
>
> The Implementation Plan describes how the system is deployed and transitioned into operational use at PIGEM Combined Facilities Support Services. The system is deployed only on the production site; there are no separate preview or development deployments.
>
> **Preparation and Setup.** The developers create the Supabase project and run the database file and the worker setup file in the SQL Editor. They store the worker secret in Supabase Vault and set the environment variables in Vercel for Supabase, OpenAI, Azure AI Document Intelligence, Dynamsoft, Gmail, Google reCAPTCHA, LocationIQ, and Textbee. The first Admin account is activated with a one-time setup code.
>
> **Deployment.** The source code is stored on GitHub. Every update is pushed to the main branch, and Vercel deploys it automatically as the production version. A self-test confirms that every external service answers, and the Admin's APIs page shows each service in green or red with the reason.
>
> **Acceptance Testing.** The developers run the 101-item final acceptance test on the production site with test Customer, Agent, Manager, and Admin accounts and sample ID photos.
>
> **Training and Transition.** The Admin, the Manager, and the Agents are guided through the User's Guide in Appendix E. The Admin also receives the troubleshooting guide, which covers SMS outages, service limits, a stuck screening job, email problems, a paused database, rolling back to an earlier version, creating a new worker secret, and creating a new Admin.
>
> **Operation and Maintenance.** The Admin monitors the APIs page, the SMS usage, the background workers, and the activity logs. The worker secret is replaced when needed, and the database is backed up regularly.
>
> **Resources.** The system needs a computer or mobile phone with an updated browser and internet connection for each user, the Vercel, Supabase, OpenAI, Microsoft Azure, and Dynamsoft accounts, a Gmail account for sending emails, and an Android phone with an active SIM for the Textbee SMS gateway.

### 4.5 Review (p. 72) becomes Implementation Results
**Replace the "Review" heading and its two paragraphs with:**

> **Implementation Results**
>
> The developed system obtained an overall weighted mean of 4.78, interpreted as Excellent, from 100 respondents. The client respondents gave the highest group average of 4.92, while the IT experts gave the lowest of 4.27, mainly because of the consistency of submissions, screening, and management tasks, the accurate retention of records, and the clarity of screening results.
>
> The developers reviewed this feedback together with the client's comments and the project requirements. Approved revisions focused on interface organization, pagination, navigation, clearer instructions, document screening, and maintainability. In the final iteration, the screening was made aware of each ID type, so that Student and Company IDs without a birth date are no longer marked as mismatches, and the screening result for Agents was rebuilt as a colored card with a clear verdict, the recommended action, the field-by-field comparison, and the photo cleanup that was done. Suggestions outside the approved business scope, including payment processing and guaranteed identity authentication, were excluded.
>
> The final acceptance test was performed on **[date]** on the production site. **[___] of 101** items passed (**[___] of 98** without the SMS section, which depends on the gateway phone). **[List the failed items and how each was fixed, or write: "All items passed."]**

> Fill in the brackets **after** the team performs the 101-item acceptance test (`docs/ACCEPTANCE_TESTS.md`).

---

## 5. Conclusion (Chapter 4)

### 5.1 Conclusion: two small updates
**Find:**
> The screening findings serve as preliminary recommendations for human review, supporting Agent review and limited rule-based correctionforclearlyconfirmeddefects.

**Replace with:**
> The screening findings serve as preliminary recommendations for human review. The screening judges each ID according to what its type normally shows, and it returns an application to the Customer automatically only when a photo is clearly not an ID or is clearly unreadable.

**Find:**
> Together, these modules address the specific objectives of the project

**Replace with:**
> The final acceptance test on the production site further confirmed that the complete process, from the Customer's application to the Agent's decision, the Manager's updates, and the Admin's technical controls, works as one flow. Together, these modules address the specific objectives of the project

(If some acceptance items fail and are not fixed before the defense, do not add this sentence. Write the true result instead.)

### 5.2 Recommendation (p. 74-75): add three specific items
After "...availability of official integration services.", **add:**
> The researchers also recommend using a dedicated phone or a paid SMS provider for the Textbee gateway so that SMS codes and notices remain available, updating the ID-type profiles whenever new identification card designs are released, and measuring the actual processing time and correction frequency during the first months of operation.

### 5.3 Words to change everywhere (use Ctrl+F)

| Find | Replace with | Why |
|---|---|---|
| `application link provided by an Agent` | `referral link provided by an Agent` | The system calls it a referral link. |
| `RESULT AND DISCUSSION` | `RESULTS AND DISCUSSION` | Heading in the reference manuscript. |
| `assessthat the system followed PIGEM's identifiedneeds` | (replaced by 4.5) | Typo. |
| `AEmail` | `Email` | Typo. |
| `supportin g` | `supporting` | Split word. |
| `Python 3.11` | `Python 3` | See 3.2. |
| `Supabase Cron starts` | see 3.1 | The trigger starts the workers; cron is the safety net. |
| `Synthesis of Literature` (TOC) | `Synthesis` | Must match the heading. |

---

## 6. References (p. 76-78)

### 6.1 Add the missing entries (alphabetical order)
Open each link once to confirm that it works. If a page shows a date, use that year instead of (n.d.).
```
Dynamsoft. (n.d.). Dynamsoft Document Normalizer documentation. https://www.dynamsoft.com/document-normalizer/docs/

Microsoft. (n.d.). Document Intelligence ID document model. Microsoft Learn.
   https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/id-document

OpenAI. (n.d.). API reference. https://platform.openai.com/docs/api-reference

Supabase. (n.d.). Send SMS hook. Supabase Docs. https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook

Textbee. (2026). textbee.dev: Android SMS gateway. https://textbee.dev
```
Dynamsoft and OpenAI are not cited yet. If you add them, also cite them once in the Technical Background, for example "(Dynamsoft, n.d.)" after the Dynamsoft sentence and "(OpenAI, n.d.)" in the OpenAI paragraph. A reference that is never cited must be removed.

### 6.2 Fix the two Ilagan papers
- The reference list starts one entry with **"J. R. Ilagan et al. (2024)."** That is not APA. Write the authors like the other entries: `Ilagan, J. R., [other authors]. (2024).`
- The text calls this paper **"Ilagan and Ilagan (2024)"** (p. 17, 18). Use the same authors as the reference entry.
- Both papers are "Ilagan ... (2024)". If the first author and year are the same, APA uses **2024a** and **2024b**, in the text and in the list.

### 6.3 Check every citation once
- Cited in the text but not listed: **Textbee (2026)**, **Supabase (n.d.)**. Fixed by 6.1.
- **Microsoft (2025)** in the list is the general key-value page. After the change in 2.6, cite `Microsoft (n.d.)` for the ID document model. Keep the 2025 entry only if it is still cited somewhere.
- **Google Cloud (n.d.)** and **Amazon Web Services (n.d.)** are listed. Add `(Google Cloud, n.d.)` and `(Amazon Web Services, n.d.)` after their names in Foreign Systems (p. 18-19).

---

## 7. Personal Technical Vitae (Appendix F): quick fixes
- **Denzel:** the education rows are shifted. "Senior High School" shows "2026 - present, STI College Rosario". Fix the table so each level has its own dates and school.
- **Aljo:** Senior High School `2021 - 2003` should be `2021 - 2023`.
- **Luke Andrei:** the SKILLS table repeats "SKILLS" as a row, and the competency levels are shifted by one row.
- **Marion:** the education and SKILLS rows are shifted in the same way.
- Use the same layout for all four, like the vitae in the reference manuscript (Appendix F).

---

Next: **MANUSCRIPT_FINISHER_02.md** (screenshots).

> [!CAUTION]
> <span style="color:red"><b>Results are not final until the 101-item acceptance test (docs/ACCEPTANCE_TESTS.md) is performed on the production site. Section 4.5 stays blank until then.</b></span>
