# Manuscript Finisher 02: Screenshots for Appendix D and Appendix E

**For:** the PIGEM capstone team.

Only the screenshots the manuscript needs: **22 for the User's Guide** and **3 INPUT/OUTPUT pairs** that reuse them. The style follows the reference manuscript (`Final_LMS_FOR_STI_ROSARIO`):
- **Appendix E. User's Guide:** a short **bold heading**, one to three plain sentences, then the screenshot.
- **Appendix D. Sample Input/Output/Reports:** **INPUT:**, the screenshot, then **OUTPUT:**, the screenshot.

> **Take the screenshots while you run the acceptance test.** Each one says **when**, by the item number in `docs/ACCEPTANCE_TESTS.md`.

---

## Part 1. Before you start

1. Use **Google Chrome** on the laptop, maximized, zoom **100%** (Ctrl+0), **light theme**. Open https://pigem-seven.vercel.app and press **Ctrl+Shift+R**.
2. **Cover private data** with a black box (Paint → Rectangle → Fill): ID number, birth date, address, signature, and phone numbers. Never capture keys or Vercel or Supabase settings.
3. **Laptop:** Win+Shift+S → Window. **Phone:** Power + Volume Down.
4. Save the pictures in `Documents\PIGEM_screenshots\`, **not** in the project folder. Name them by number, for example `06_valid_id.png`.
5. In the Google Doc: type the heading and description, then Insert → Image. Set it **In line**, centered, **6 inches** wide (phone: 3 inches). No "Figure" caption, as in the reference.

---

## Part 2. Appendix E. User's Guide (22 screenshots)

**01. When: item 5.** The Home page, top part with the menu.
> **Home Page**
> Open the PIGEM website in any updated web browser. The Home page shows the available internet plans and the Apply button.

**02. When: item 10.**
> **Step 1: Select Your Plan**
> Choose the internet plan that you want, then click Next.

**03. When: item 13.**
> **Step 2: Personal Information**
> Enter your first name, middle name, last name, and birth date exactly as they appear on your valid ID.

**04. When: item 14.** After Send code, with the code box showing.
> **Step 3: Contact Details**
> Enter your mobile number and your Gmail address, then click Send code. Enter the 6-digit code sent to your Gmail to verify it. Only Gmail addresses are accepted.

**05. When: item 16.** The map with the pin and the filled address.
> **Step 4: Installation Location**
> Drag the pin on the map to the exact location of your house. The barangay, city, and province are filled in automatically.

**06. When: items 17-18.** Both photo previews. **Cover the ID details.**
> **Step 5: Valid ID Photos**
> Select your ID type, enter the ID number, and upload a clear photo of the front of the ID, and of the back if it has printed details. Bank cards and credit cards are not accepted.

**07. When: item 19.** The box ticked.
> **Step 6: Declaration and Consent**
> Read the subscriber terms and tick the agreement box, then click Submit.

**08. When: item 20.** The success screen with the reference number.
> **Application Submitted**
> After you submit, the system shows your reference number and sends the details to your Gmail.

**09. When: items 42-43.** The "Verify your mobile number" step. **Cover the mobile number.**
> **Registering a Customer Account**
> Click Register and enter the same Gmail address you used in your application. Enter the 6-digit code sent to your Gmail, then choose a username and password. Next, enter your mobile number, click Send SMS code, and enter the code to verify it. PIGEM sends SMS to this number for correction requests and the final result.

**10. When: item 48.**
> **Customer Dashboard**
> The dashboard shows your applications as Processing, Approved, or Rejected. Open an application to see its details and updates.

**11. When: item 49.**
> **Correcting an Application**
> When an application has a minor problem, it shows the reason and the Correct and resubmit button. Change only the requested details or upload a new ID photo, then submit again.

**12. When: item 59.**
> **Public Queue**
> Agents see new applications in the Public Queue. Click Claim to handle an application. It moves to My Queue.

**13. When: items 31-33.** The colored screening card. **Cover the ID details.**
> **Screening Result**
> Open an application to see the screening result. Green means no issues found, amber means the Agent should check something, and red means a clear problem. The Decision line says whether the photos were read as they are, enhanced first, need a new photo, or were returned because a photo is not an ID. The card compares the form with the ID and checks the age, expiry, and ID number.

**14. When: items 63-64.** The reject window with the reason list open.
> **Rejecting an Application**
> Choose Minor if the Customer can correct the application, or Major if it cannot be corrected. Pick the reason from the list, or choose Other and type the reason, then click Reject. The Customer is notified right away by Gmail, and by SMS for a correction request or a final result.

**15. When: item 66.**
> **Encoding Preparation**
> Click Open Encoding Preparation to see the details to encode in the provider's portal. Attach a screenshot of the encoded entry and click Save Encoding Proof. Record the provider's result when it arrives.

**16. When: items 58 and 72.**
> **Managing Agents**
> Manage Agents lists all Agents with their workload. Click Add agent to create an Agent account, or send a one-time link from Registration Links.

**17. When: item 74.**
> **Announcements**
> Click New announcement, choose the type, and enter the title, message, start time, and end time. Click Publish.

**18. When: item 82.** The publish window with "N of M customers".
> **Offers**
> Create an offer, then click Publish. It is sent only to Customers who turned on "Send me PIGEM offers and promos".

**19. When: items 41 and 95.**
> **Screening Settings**
> The Admin turns the automatic screening on or off and sees the Queue, Completed, and Incomplete lists. When screening is off, Agents review the applications manually.

**20. When: item 93.**
> **Maintenance Mode**
> Choose an active maintenance announcement and turn maintenance mode on. New applications are paused, and the Manager and Agents are notified.

**21. When: item 21.** The email in the Gmail inbox.
> **Application Received Email**
> Sent right after an application is submitted. It shows the reference number and the link to register.

**22. When: item 67.**
> **Application Approved Email**
> Sent when the provider approves the application.

---

## Part 3. Appendix D. Sample Input/Output/Reports (3 pairs)

Type **INPUT:**, paste the screenshot, then type **OUTPUT:** and paste the screenshot. One line of description under each pair.

| Pair | INPUT | OUTPUT | Description |
|---|---|---|---|
| 1 | Screenshot 07 (completed form) | Screenshots 08 and 21 | The Customer submits the application. The system gives a reference number and sends a confirmation email. |
| 2 | Screenshot 06 (ID photos, covered) | Screenshot 13 (screening card) | The ID photos are screened and the details are compared with the form. |
| 3 | Manager Reports page with the period and filters (item 84) | Page 1 of the downloaded **PDF report** | The Manager's report for the selected period is downloaded as a PDF. |

---

## Part 4. Check before you paste

- [ ] All ID numbers, birth dates, addresses, signatures and phone numbers are covered.
- [ ] No keys or settings appear in any screenshot.
- [ ] Each User's Guide screenshot has its bold heading and description.

Next: **MANUSCRIPT_FINISHER_03.md** (source code and the final assembly).

> [!CAUTION]
> <span style="color:red"><b>Most screenshots are taken during the 111-item acceptance test. The test must be performed before Appendix D and E are complete.</b></span>
