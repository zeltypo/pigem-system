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

### IPROG SMS and Admin monitoring

- Keep `PIGEM_SMS_MODE=off`, `PIGEM_PHONE_AUTH_ENABLED=0`, `PIGEM_APPLICATION_PHONE_VERIFY=0` and `PIGEM_SMS_INCLUDE_LINK=0` for Production until isolated delivery tests pass. `simulated` sends no external SMS. Open the offline practice site to simulate OTP and inboxes.
- In the approved test environment, store `IPROG_API_TOKEN` on the server. Set `IPROG_API_BASE_URL=https://www.iprogsms.com/api/v1`, `IPROG_SMS_PROVIDER=0`, and `IPROG_OTP_EXPIRY_MINUTES=5`. Keep `PIGEM_RECOVERY_CALLBACK`, `PIGEM_PAUSE_NOTIFICATION_API`, Gmail SMTP, CAPTCHA and rate limits configured. Use the public HTTPS origin in `APP_BASE_URL` for activation and portal links.
- In Admin → Technical Management, use **SMS Service** to fetch credits, track known transactional messages, validate approved template samples and check a network. The last successful balance is cached. The provider refresh is shared by Admins and limited to once per minute, other checks once per five seconds per action. Low credits means 10 or fewer. Recent activity shows masked numbers and excludes OTP, message previews and messages outside the PIGEM transactional ledger. Accepted/queued/completed describe provider processing.
- [IPROG documentation](https://www.iprogsms.com/api/v1/documentation) specifies phone-based OTP verification. PIGEM first checks a server-keyed digest of the six-digit code bound to an authenticated intake session, number and challenge. The database prevents another session from reusing an active number challenge. The code expires after five minutes. There is a 45-second resend cooldown and five confirmation attempts. PIGEM consumes a confirmed proof when saving the application. Editing the phone invalidates the proof. Email remains available, including for Smart/TNT recipients who cannot use the shared sender.

### Configure the Supabase Send SMS Auth Hook

1. In the isolated environment, apply the migrations below, configure IPROG, and deploy the matching API on an HTTPS test origin you approve.
2. In Supabase Dashboard → Authentication → Hooks, select **Send SMS**, choose **HTTPS**, and set `https://<approved-app-host>/api/auth/send-sms`. Generate its signing secret. Copy the full secret into server-only `SUPABASE_SEND_SMS_HOOK_SECRET` and deploy that environment configuration. Enable the hook there. See the [Supabase instructions](https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook).
3. Keep CAPTCHA and existing Auth limits. Keep email confirmation and recovery enabled. Use existing verified fictional Customer accounts. PIGEM never starts a public phone signup. Keep the phone ownership trigger and the current-password check for enrollment. The hook forwards the exact Supabase OTP after verifying the raw webhook signature, timestamp, replay claim and eligible number. Confirm in the hosted Auth payload that phone enrollment targets the reserved number. If it fails, leave mobile recovery disabled and use email.
4. Only for the authorized isolated delivery test, set `PIGEM_SMS_MODE=iprog`, then enable one OTP flag at a time. Confirm actual handset delivery, repeated webhook handling, wrong and expired code handling, changing contact numbers, one-use application proof, approved and denied recipients, and email fallback. An HTTP success or completed status alone cannot confirm handset delivery.

### Database and release order

1. Back up the target database and test first in an isolated project. For an existing install apply pending migrations in order: `20261207_customer_communications.sql`, `20261208_application_phone_verification.sql`, `20261208_application_agreement_validation.sql`, `20261208_iprog_sms.sql`, then `20261208_workflow_stabilization.sql`. Skip files already applied. Fresh installations run `schema.sql` alone. The IPROG migration preserves applications and adds private event and diagnostics records, a masked transactional delivery ledger and the resubmission notice.
2. Deploy the matching code with live SMS and both mobile-verification flags off. Smoke-test existing email OTP, recovery, activation using the complete application reference, privacy, queue and internal notifications. After authorization, verify isolated provider delivery before enabling further options.
3. Application and status saves remain committed when optional email or SMS fails. A delivery is claimed once per channel per event. If provider acceptance is uncertain, review the provider dashboard before allowing any manual resend to avoid duplicates.

### Offline practice

Run `python -m http.server 8080 --bind 127.0.0.1 --directory duplicate` from the repository. Open `http://127.0.0.1:8080/practice/`. The practice site uses local assets and fictional data with an offline content security policy. Use **Reset Practice Data** to clear its browser state. The `duplicate` directory is excluded from Git and Vercel.

## Workflow stabilization update

Apply only the new workflow stabilization migration on a database that already has the four earlier communication, agreement and phone migrations. It adds private retry receipts, corrects stale application-phone verification, and replaces the affected correction and screening functions. Back up the database, rehearse on a copy, run the migration, then deploy the matching application. On rollback, restore the previous Vercel deployment and leave the additive migration in place while checking any failures. Keep live SMS and phone features off until hosted enrollment, provider balance and authorized handset delivery have passed.

A retried submission with the same request key and account returns the original reference. Resubmission is limited to requested corrections, with photo alternatives supported for identity fields. Closing a Customer's own correction creates an internal closure notice and appears as Closed in the Customer portal.
