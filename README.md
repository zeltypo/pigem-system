# PIGEM

PIGEM receives fiber applications and helps staff review the submitted requirements. Staff record the external provider's decision. Screening gives preliminary findings for Agent review.

## Setup

1. Install Python 3.11 and run `python -m pip install -r api/requirements.txt`.
2. Apply `schema.sql` once to a new Supabase project. Keep customer documents in the private `documents` bucket and public graphics in `website-assets`.
3. Set the variables in `.env.example` in the application environment. Keep private keys on the server. Configure Supabase Auth email delivery. Use the configured eight-digit email OTP length. The sign-in email template must include the one-time code `{{ .Token }}`. The recovery template must link to `PIGEM_RECOVERY_CALLBACK` with `?type=recovery&token_hash={{ .TokenHash }}`. Allow that callback URL in Supabase Auth.
4. Use the existing web and API routes with `vercel dev` in an isolated environment. Run the API separately with `python -m uvicorn api.index:app` if Uvicorn is installed.
5. Invite the project owner in Supabase Auth. After they verify their address and set a password, run the command below in SQL Editor. Open Admin Login, expand **First Admin setup**, and enter the verified owner email, password, setup code, username and full name. The code expires after 15 minutes or when used. Generating a new code replaces the previous one.
6. Schedule an authenticated POST to `/api/screen/worker` using `SCREENING_WORKER_SECRET` for background screening.


```sql
select public.pigem_generate_admin_code('owner@example.com');
```

Use the exact verified owner email from Supabase Auth. Keep the returned code private.

## Fresh project configuration

- In Supabase Auth, enable email sign-in and email confirmation. Set the Site URL to the app origin. In Vercel, keep the existing repository root, `main` Production branch and `vercel.json`. Enable automatic exposure of Vercel system environment variables. Set `APP_BASE_URL=https://pigem-seven.vercel.app` and `PIGEM_RECOVERY_CALLBACK=https://pigem-seven.vercel.app/login.html` for Production. For isolated hosted tests, replace the origin in both values with the isolated HTTPS origin. Add the exact recovery page URL to Redirect URLs. For example, allow `http://localhost:3000/login.html` for local testing and assign that same value to `PIGEM_RECOVERY_CALLBACK`.
- In the Auth **Magic Link** and **Confirm signup** templates, show `{{ .Token }}` as the email verification code. In **Reset Password**, use `<a href="{{ .RedirectTo }}?type=recovery&amp;token_hash={{ .TokenHash }}">Reset password</a>` as the HTML link. Configure SMTP in Supabase Auth for its email delivery. Configure the application SMTP separately for application references and status emails.
- In the app environment, set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_BASE_URL`, `PIGEM_RECOVERY_CALLBACK`, `RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY`. Allow the app hostname in the reCAPTCHA v2 configuration. Keep the service role key server-side.
- Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM_NAME`. Keep `PIGEM_PAUSE_NOTIFICATION_API=0` while testing application status emails.
- Set `OPENAI_API_KEY`, `OPENAI_QUALITY_MODEL`, `OPENAI_MODEL`, `AZURE_DI_ENDPOINT`, `AZURE_DI_KEY` and `DYNAMSOFT_SERVER_LICENSE` using credentials and model IDs your accounts support. Schedule `POST /api/screen/worker` with `Authorization: Bearer <SCREENING_WORKER_SECRET>` and set the same secret in the app environment.
- Original and corrected photos and provider evidence upload directly to private Storage. The maximum is 12 MB per photo. The API validates uploaded content before linking photos to records. The optional phone transfer uses its existing smaller limit. Start with a fictional submission and check activation, staff review, correction, status email, and all exports before release.

## Source

- `web/html` contains public pages and portals. `web/css/main.css` loads the styles in order. `web/js` contains page behavior and API calls.
- `api/index.py` defines API routes. `api/access.py` checks identity, role and document permissions. `api/applications.py` handles public intake.
- `api/screening_queue.py` processes saved applications. `quality.py` sends form checks and ID photos to OpenAI. `enhancement.py` uses Dynamsoft and Pillow when a reading copy is needed. `extraction.py` reads the ID with Azure Document Intelligence. `comparison.py` compares fields and `screening.py` builds the preliminary recommendation.
- `schema.sql` defines profiles, applications, supporting records, private ownership bindings, worker jobs and permissions.

Use fictional accounts and sample documents until the full workflow passes with Auth, Storage, email and screening providers. Configure OpenAI model IDs that your API account supports.

## Customer communications and website publishing

For an existing installation, test the additive [migration](migrations/20261207_customer_communications.sql) on an isolated copy of the existing database. The migration is included in `schema.sql` for new projects. Review the Auth phone trigger against the project's managed Auth schema before enabling mobile recovery. Deploy the matching API and frontend together after migration. Existing application rows retain their data and may have no form version.

Managers and Admins use Website Content Management to save drafts, preview, publish and archive. Announcements can be scheduled in Philippine time. The worker and public-content requests publish announcements once their start time arrives. Only Admin can pause new application submissions, and only during a published maintenance announcement. Its end time stops enforcement automatically. Login, recovery, activation and existing applications stay accessible.

Form versions are immutable after publishing. The editor supports labels, section headings, instructions, optional or required additional fields, and additional private JPEG, PNG or WebP requirements. The core fields and current ID capture rules are retained. Staff review additional documents separately from automated ID screening. Review required additions with the client before publishing. Promotions can reference an active plan and a previously uploaded Website Assets image.

### Textbee SMS

Textbee sends through the registered Android gateway and SIM. The SIM number appears as the sender. Keep the gateway online, powered, in coverage and authorized to send SMS, and check the carrier allowance on the device. The Free plan is configured for up to 50 messages daily and 300 monthly. PIGEM counts its own attempts conservatively, including uncertain sends. Local counts exclude other usage and do not report carrier load or remaining provider allowance.

Apply the new migration file migrations/20261208_textbee.sql only after the previous migrations are present. Continue using schema.sql for an empty project. Keep PIGEM_SMS_MODE=off, PIGEM_PHONE_AUTH_ENABLED=0 and PIGEM_GUEST_APPLICATIONS=0 while checking the release. Historical provider records remain in place.

Configure TEXTBEE_API_KEY and TEXTBEE_DEVICE_ID as server-only values. Use TEXTBEE_BASE_URL=https://api.textbee.dev/api/v1, TEXTBEE_DAILY_LIMIT=50, TEXTBEE_MONTHLY_LIMIT=300 and TEXTBEE_SIM_SLOT_INDEX=0. Validate the read-only gateway check in Admin. Confirm current permissions and disabled incoming forwarding on the device.

The Supabase HTTPS Send SMS hook remains /api/auth/send-sms with SUPABASE_SEND_SMS_HOOK_SECRET. After approved isolated delivery, ownership and enrollment checks, the proposed settings are Phone enabled, phone confirmations enabled, six digits and 300 seconds. Keep the existing hook secret and email recovery callback. Hook acceptance does not confirm delivery.

Signed-in Customers can open New Application and supply application-specific Gmail and mobile details. Those details do not change account identity or recovery eligibility. With guest intake disabled, the public form uses the legacy verified-email setup path. Neither intake path requires mobile OTP. Password recovery without a verified contact remains an authorized support matter.

### Offline practice

Run `python -m http.server 8080 --bind 127.0.0.1 --directory duplicate` from the repository. Open `http://127.0.0.1:8080/practice/`. The practice site uses local assets and fictional data with an offline content security policy. Use **Reset Practice Data** to clear its browser state. The `duplicate` directory is excluded from Git and Vercel.

## Workflow stabilization update

Apply only the new workflow stabilization migration on a database that already has the four earlier communication, agreement and phone migrations. It adds private retry receipts, corrects stale application-phone verification, and replaces the affected correction and screening functions. Back up the database, rehearse on a copy, run the migration, then deploy the matching application. On rollback, restore the previous Vercel deployment and leave the additive migration in place while checking any failures. Keep live SMS and phone features off until hosted enrollment, gateway diagnostics and authorized handset delivery have passed.

A retried submission with the same request key and account returns the original reference. Resubmission is limited to requested corrections, with photo alternatives supported for identity fields. Closing a Customer's own correction creates an internal closure notice and appears as Closed in the Customer portal.

### Transactional notification worker

For the coordinated local candidate, apply migrations/20261208_textbee.sql followed by migrations/20261208_notification_outbox.sql in a test database first. New application events automatically enqueue an external notification. Existing notices are not backfilled. Keep the existing screening schedule. Configure a separate scheduler to POST to https://pigem-seven.vercel.app/api/notifications/worker with Authorization: Bearer followed by a space and the existing SCREENING_WORKER_SECRET, once per minute, after release approval. Each call claims one event. If an email send was interrupted after a channel claim, the event is marked unknown and the channel is not automatically resent. Keep IPROG disabled when rolling back to the previous release.

The Admin cache displays last reported Textbee device data, heartbeat age and a bounded sample of outbound provider history. Provider counts are separate from local attempts and do not estimate remaining provider quota. The history excludes incoming messages. PIGEM stores only aggregated day and status counts from provider history.


### Guest application and account handoff

The new guest flow is disabled by default. Apply the earlier Textbee and notification-outbox migrations, then migrations/20261208_guest_registration.sql. Rehearse on an isolated HTTPS environment. Set APP_BASE_URL to its exact origin and set PIGEM_GUEST_APPLICATIONS=1 there only after the migration and protected Storage configuration are in place. Keep hosted email-confirmation settings and the legacy activation route. The notification worker also removes expired, unreferenced guest uploads.

Guest QR transfer sends ID photos back to the originating browser. The QR link expires after 15 minutes. Review the photos on the desktop before submitting. The transfer uses a private temporary bucket and the phone transfer limit shown on the page. Direct uploads remain available for original files.

The notification worker sends ordinary SMS only for correction requests and final provider outcomes, and only for verified destinations with SMS enabled. Apply `migrations/20261208_release_audit.sql` after guest registration on the upgrade path. It records changes to application ownership, assignment and status in the existing Admin system logs. For a fresh installation or an approved reset, see [Reset and install](RESET_AND_INSTALL.md).

Guest intake requires CAPTCHA. A Secure HttpOnly cookie expires after 90 minutes. Each session may reserve up to 18 single-path private uploads and five QR transfers. Storage signed-upload tokens have their own two-hour lifetime and unreferenced paths become eligible for cleanup after the token expires. The application is saved and queued before account setup. The same browser can register using a username or sign in to an existing Customer account and attach the application.

New accounts use an internal non-deliverable Supabase Auth address and username-based login. Under My Account, a Customer can reenter their current password and verify a Gmail address using an eight-digit code. The challenge lasts ten minutes, with five guesses and at least 60 seconds between requests. Changing this address removes the verification and pending recovery authorization for the old address. Application contact information remains separate. Verified Gmail receives a ten-minute single-use reset link. The server uses Supabase Auth to update the password and end sessions. A customer without a verified recovery method should contact PIGEM support for identity review. Support should verify the account independently and document the case. Application references and application contacts do not authorize a reset.

Apply `migrations/20261208_verified_contacts.sql` after `migrations/20261208_release_audit.sql`. The migration adds Gmail verification, limits QR creation, allows private original uploads for signed-in Customers and adds read-only Admin worker diagnostics. It introduces no environment variables. It uses the existing Gmail SMTP configuration and `SCREENING_WORKER_SECRET`. Keep mobile verification off until hosted testing verifies Supabase Auth and the signed Textbee hook.


After submission, the guest receipt offers a private seven-day recovery code. It is shown only when issued and cannot be retrieved later. Save it privately before leaving setup. A signed-in Customer can use Link an Application in My Applications, with the reference and recovery code, or link from the originating browser while its 90-minute session remains valid. Immediate linking consumes the recovery code. An expired or lost authorization requires authorized support identity review. Masking is a display feature and the reference alone never grants access. External notifications use a masked reference or omit it and direct Customers to sign in.

## Local testing

1. Fill in the blank values in `.env.local` (copy them from Vercel > Settings > Environment Variables). The file is git-ignored.
2. One time only: `py -V:3.11 -m venv .venv` then `.venv\Scripts\python -m pip install -r api\requirements.txt uvicorn`
3. Run `.venv\Scripts\python archive\tools\local_dev.py` and open http://localhost:3000

Local testing uses the production database, and its reCAPTCHA uses Google's test keys. Test the phone ("continue on another device") flow on the production site, because a phone cannot open `localhost`.
