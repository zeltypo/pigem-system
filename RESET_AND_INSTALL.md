# Reset and install PIGEM

Use this procedure only after the project owner and client approve permanent data removal and the maintenance window. Rehearse on an isolated project first. A Git commit or Vercel rollback cannot restore a database.

## Before the reset

1. Inventory the hosted database, Auth accounts, Storage buckets and scheduled jobs. Compare the inventory with the explicit allowlist in `reset_pigem.sql`. Stop if the project contains unreviewed legacy objects or another app uses any of these objects.
2. Save a verified database backup including the app schemas, account mappings, grants, policies and Auth data required to restore. Export actual Storage files separately with their bucket, paths, sizes and checksums. Store both backups securely. Record Auth, SMTP, CAPTCHA, redirect, worker and deployment settings separately. Rehearse a restore and confirm sign-in, ownership and access to sample restored objects before an approved reset.
3. Put the site behind an approved write barrier covering the old deployment and direct Supabase application writes. Pause the app's scheduled workers and external notification processing. Verify these controls with fictional records before changing data.

Use a maintenance window with the old application API unavailable to public traffic. In the separately approved database containment step, revoke direct write grants from both `anon` and `authenticated` on the reviewed PIGEM tables, revoke execution of writable PIGEM RPCs from applicable client roles and `PUBLIC`, and disable the relevant Storage write policies. Record the original grants and policies. Stop outstanding signed-upload issuance and wait out already-issued upload authorizations before removing buckets. Confirm writes are blocked through the old site, Data API, RPCs and Storage with fictional accounts. The existing maintenance notice only pauses new app submissions.

## Reset and fresh install

1. In Supabase Storage, empty and delete the reviewed PIGEM buckets using the Dashboard or Storage API. Current buckets are `documents`, `website-assets` and the optional `pigem-phone-transfers`. Preserve unrelated buckets. The initializer recreates the first two and the transfer API provisions its private bucket when needed.
2. In SQL Editor, paste `reset_pigem.sql` and insert `SET LOCAL pigem.confirm_reset = 'approved';` immediately after its `BEGIN;` once authorization is recorded. Run the full script as one transaction. It removes the listed app tables, policies, triggers and functions. It leaves Supabase-managed schemas, Auth users, buckets, extensions and schedules intact. Stop on an unexpected dependency.
3. In Authentication → Users, remove only separately approved PIGEM Auth accounts after confirming they own no remaining objects. Keep the verified owner and unrelated accounts. Deletion revokes refresh access. Allow previously issued access tokens to expire before reopening access. Pause or remove old PIGEM scheduled jobs through the scheduler that owns them. Keep the screening schedule definition for reinstatement.
4. Run the complete `schema.sql` once. Follow the README for email authentication and First Admin setup. Verify private Storage, CAPTCHA, role access and denied operations before opening intake. Use only fictional records.
5. Deploy matching code only after the release blockers are resolved. Keep guest intake, phone Auth and live SMS disabled during initial checks. Resume the existing screening schedule unchanged. Schedule the notification worker separately as described in the README.

## Recovery

Keep writes paused. If the reset transaction fails, confirm it rolled back and review the dependency. After a committed reset, restore the compatible database and Storage backup, restore required Auth and configuration, and pair it with the matching application version. Verify role access and object integrity before reopening. Keep private-data policies enforced throughout recovery.

## Non-destructive upgrade

On the recorded baseline with preceding migrations already applied, apply the Textbee, notification outbox, guest registration, release audit and verified contacts migrations in that order. Rehearse and deploy the matching web and API changes together. Existing applications and documents stay in place.

## Controlled QR test

On an isolated HTTPS installation, open a fictional application on a desktop and complete CAPTCHA. Scan the generated QR from a second device. Send synthetic front and back photos and verify that only the originating desktop can receive them. Repeat with a second desktop session, an expired link, a second scan, a second upload and a non-image file. Verify that closing the transfer leaves the desktop draft intact and that the submitted files remain private and viewable by the owner after linking.

## Notification worker schedule

Keep the existing screening job and its schedule. It posts to `/api/screen/worker`. Create one separate notification job only after release approval. In Supabase Vault, store the approved HTTPS application origin as `pigem_app_origin` and the value of `SCREENING_WORKER_SECRET` as `pigem_worker_secret`. Use the Cron dashboard to run this SQL command on `* * * * *` with the name `pigem-notifications-worker`. Restrict access to Vault, cron configuration and pg_net's request queue to trusted database roles.

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'pigem_app_origin')
    || '/api/notifications/worker',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'pigem_worker_secret')
  ),
  body := '{}'::jsonb,
  timeout_milliseconds := 60000
);
```

Check one authorized run in Admin worker diagnostics and confirm an uncredentialed call is denied. A successful cron invocation only records that the request was queued. Use the worker record to check whether PIGEM processed work. See [Supabase scheduling guidance](https://supabase.com/docs/guides/functions/schedule-functions).
