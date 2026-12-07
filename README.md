# PIGEM

PIGEM receives fiber applications and helps staff review the submitted requirements. Staff record the external provider's decision. Screening gives preliminary findings for Agent review.

## Setup

1. Install Python 3.11 and run `python -m pip install -r api/requirements.txt`.
2. Apply `schema.sql` once to a new Supabase project. Keep customer documents in the private `documents` bucket and public graphics in `website-assets`.
3. Set the variables in `.env.example` in the application environment. Keep private keys on the server. Configure Supabase Auth email delivery. The sign-in email template must include the one-time code `{{ .Token }}`. The recovery template must link to `PIGEM_RECOVERY_CALLBACK` with `?type=recovery&token_hash={{ .TokenHash }}`. Allow that callback URL in Supabase Auth.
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
