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

- In Supabase Auth, enable email sign-in and email confirmation. Set the Site URL to the app origin. Add the exact recovery page URL to Redirect URLs. For example, allow `http://localhost:3000/login.html` for local testing and assign that same value to `PIGEM_RECOVERY_CALLBACK`.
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

### Phone verification and SMS

- Leave `PIGEM_PHONE_AUTH_ENABLED=0` and `PIGEM_SMS_MODE=off` until the isolated integration passes. Email remains the default account method.
- Use `PIGEM_SMS_MODE=simulated` for offline delivery tests. Stub SMTP too. This mode does not simulate Supabase OTP verification.
- For a separate approved test configuration, choose Twilio as the provider. Configure the supported Twilio phone provider in Supabase Auth, keep CAPTCHA and Auth rate limits enabled, disable any automatic confirmation of phone changes, and verify number normalization, ownership, expired codes, concurrent enrollment, drops, and SMS delivery before setting `PIGEM_PHONE_AUTH_ENABLED=1`. Use the configured phone OTP length supported by the app (6–10 digits).
- For approved application status SMS, set `PIGEM_SMS_MODE=twilio` and provide `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_MESSAGING_SERVICE_SID` on the server. Configure the Messaging Service with a sender approved for Philippine traffic. Provider registration, pricing and sender approval are external requirements. Keep `PIGEM_SMS_INCLUDE_LINK=0` unless the approved sender permits URLs. `APP_BASE_URL` supplies portal links when enabled.
- In-app notices remain available if optional email or SMS is disabled. The system records one external send attempt per channel per event. Provider acceptance is distinct from confirmed delivery. Alerts for phone enrollment and mobile password recovery remain in-app independently of preferences. Supabase sends account OTPs.

### Application contact OTP

Leave `PIGEM_APPLICATION_PHONE_VERIFY=0` until Twilio Verify and the isolated project pass. For an approved test, use a Twilio Verify Service dedicated to application intake. Set `TWILIO_APPLICATION_VERIFY_SERVICE_SID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_APPLICATION_VERIFY_CODE_LENGTH` to the service's actual 4–10 digit setting. Enable `PIGEM_APPLICATION_PHONE_VERIFY=1` in that environment. The application contact is verified after Gmail and CAPTCHA and never enrolls an Auth recovery number. The server checks the Auth session and consumes the proof when saving the application. Recovery OTP and application status SMS are configured separately.

### Release order and provider verification

1. In an isolated Supabase project restored from a backup, apply `migrations/20261207_customer_communications.sql`, then `migrations/20261208_application_phone_verification.sql`. Skip migrations already applied. For a fresh project, use `schema.sql` alone.
2. Run the matching API and frontend with SMS, phone recovery, and application phone OTP off. Check existing sign-in, eight-digit email verification, activation, application reference, private document access, role permissions, form versions and maintenance expiry using fictional data.
3. After approval for provider testing, verify Twilio Verify with a dedicated test number. Check wrong, expired, used and correct codes, resend cooldown, changed number, session mismatch and submit-once behavior. Confirm Auth recovery and the Messaging Service separately. Confirm no private findings enter external notices.
4. Verify Azure Document Intelligence, Dynamsoft and OpenAI using marked synthetic samples and account-approved models. Compare original and reading-copy quality, review the queue and details, then test correction, rescreening, Read Aloud and provider decisions. Confirm the actual model IDs in provider logs.
5. For an authorized production release, back up database and storage, schedule a brief intake pause during cutover, apply pending migrations in order and deploy the matching frontend and API to the existing project. Smoke-test the same flows with approved synthetic data and verify worker schedule and ownership. Enable verified provider options only after the isolated checks pass.
