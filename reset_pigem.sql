-- Destructive. Use only after the owner and client approve and verify a restorable backup.
-- See RESET_AND_INSTALL.md before running this script.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  IF current_setting('pigem.confirm_reset', true) IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'Follow RESET_AND_INSTALL.md to authorize this reset.';
  END IF;
END $$;

-- On later rehearsals the application schema may already be absent.
CREATE SCHEMA IF NOT EXISTS pigem_private;

-- Remove only reviewed PIGEM hooks from Supabase-managed tables.
DROP POLICY IF EXISTS assets_delete ON storage.objects;
DROP POLICY IF EXISTS assets_insert ON storage.objects;
DROP POLICY IF EXISTS assets_select ON storage.objects;
DROP POLICY IF EXISTS assets_update ON storage.objects;
DROP POLICY IF EXISTS upload_own_private_photo ON storage.objects;
DROP TRIGGER IF EXISTS audit_pigem_password_change ON auth.users;
DROP TRIGGER IF EXISTS protect_guest_login_identity ON auth.users;
DROP TRIGGER IF EXISTS protect_pigem_recovery_phone ON auth.users;
DROP TRIGGER IF EXISTS protect_verified_pigem_gmail ON auth.users;
DROP TRIGGER IF EXISTS report_verified_phone_change ON auth.users;

-- Application tables own their constraints, indexes, policies and table-level triggers.
-- Drop in phases with RESTRICT so an unexpected external dependency aborts the transaction.
SET LOCAL search_path = pg_catalog, public;

DO $$ BEGIN IF to_regclass('public.applications') IS NOT NULL THEN DROP FUNCTION IF EXISTS pigem_private.application_revision(public.applications) RESTRICT; END IF; END $$;

DROP TABLE IF EXISTS
  pigem_private.account_bindings,
  pigem_private.active_phone_changes,
  pigem_private.admin_setup,
  pigem_private.application_phone_checks,
  pigem_private.application_receipts,
  pigem_private.contact_reminders,
  pigem_private.customer_contact_details,
  pigem_private.document_bindings,
  pigem_private.email_challenges,
  pigem_private.guest_claim_attempts,
  pigem_private.guest_intakes,
  pigem_private.guest_uploads,
  pigem_private.notification_deliveries,
  pigem_private.notification_outbox,
  pigem_private.notification_preferences,
  pigem_private.phone_recovery_limits,
  pigem_private.screening_jobs,
  pigem_private.sms_diagnostics,
  pigem_private.sms_hook_events,
  pigem_private.textbee_attempts,
  pigem_private.textbee_monitor_cache,
  pigem_private.worker_activity,
  public.agent_links,
  public.application_form_versions,
  public.applications,
  public.corrections,
  public.documents,
  public.login_history,
  public.notifications,
  public.plans,
  public.provider_updates,
  public.screenings,
  public.site_announcements,
  public.site_promotions,
  public.system_logs,
  public.system_settings,
  public.users,
  public.website_content;

DROP FUNCTION IF EXISTS
  pigem_private.application_event(),
  pigem_private.audit_application_workflow(),
  pigem_private.audit_auth_password_change(),
  pigem_private.audit_provider_and_referral(),
  pigem_private.clear_changed_application_phone_verification(),
  pigem_private.consume_application_phone(),
  pigem_private.contact_notice(uuid, text, text),
  pigem_private.label_new_customer_application(),
  pigem_private.notify_announcement(),
  pigem_private.notify_assigned_agent_of_ownership(),
  pigem_private.prevent_verified_gmail_collision(),
  pigem_private.protect_guest_login_identity(),
  pigem_private.protect_recovery_phone(),
  pigem_private.queue_application(),
  pigem_private.queue_external_notification(),
  pigem_private.record_application_job(),
  pigem_private.record_outbox_completion(),
  pigem_private.report_verified_phone_change(),
  pigem_private.skip_legacy_correction_notice(),
  pigem_private.snapshot_application_form(),
  public.pigem_account_security_notice(uuid, text),
  public.pigem_activate_admin(text, text, text),
  public.pigem_activate_customer(uuid, text),
  public.pigem_actor(uuid),
  public.pigem_approve_referral(text),
  public.pigem_assign_referral(),
  public.pigem_begin_application_phone(uuid, uuid, text),
  public.pigem_bind_staff(uuid, text, text, text),
  public.pigem_bind_stored_document(text, text),
  public.pigem_can_read_application(text, text, text),
  public.pigem_can_upload_original(),
  public.pigem_cancel_application_phone(uuid, uuid, uuid),
  public.pigem_change_profile(text, jsonb),
  public.pigem_check_application_phone(uuid, uuid, uuid, text),
  public.pigem_claim_application(text),
  public.pigem_claim_notification_outbox(),
  public.pigem_claim_screening(),
  public.pigem_claim_sms_diagnostic(text, integer),
  public.pigem_claim_sms_hook(text, uuid, text),
  public.pigem_confirm_application_phone(uuid, uuid, uuid, text),
  public.pigem_consume_email_challenge(uuid, text, text, text),
  public.pigem_contact_reminder(uuid, text),
  public.pigem_current_profile_id(),
  public.pigem_current_role(),
  public.pigem_customer_channels(uuid, jsonb),
  public.pigem_customer_registration_contact(uuid),
  public.pigem_decline_correction(text, text),
  public.pigem_delivery_record(bigint, text, text),
  public.pigem_document_application(text),
  public.pigem_edit_draft(text, bigint, jsonb),
  public.pigem_email_recovery_owner(text),
  public.pigem_enqueue_screening(text, text),
  public.pigem_finish_notification_outbox(bigint, integer),
  public.pigem_finish_screening(uuid, integer, jsonb),
  public.pigem_finish_sms_hook(text),
  public.pigem_generate_admin_code(text),
  public.pigem_guest_abandoned_identities(),
  public.pigem_guest_claim(text, uuid, jsonb, boolean),
  public.pigem_guest_cleanup(),
  public.pigem_guest_cleanup_done(text),
  public.pigem_guest_issue_claim(text, text),
  public.pigem_guest_owns_uploads(text, text[]),
  public.pigem_guest_prune_sessions(),
  public.pigem_guest_recover_claim(text, text, uuid),
  public.pigem_guest_reserve_registration(text, text),
  public.pigem_guest_reserve_upload(text, text),
  public.pigem_guest_start(text, text),
  public.pigem_guest_state(text),
  public.pigem_guest_submit(text, jsonb, text, text),
  public.pigem_independent_email(uuid),
  public.pigem_is_tracked_sms(text),
  public.pigem_issue_email_challenge(uuid, text, text, text),
  public.pigem_maintenance_active(),
  public.pigem_notification_recipient(text),
  public.pigem_phone_account(text),
  public.pigem_phone_recovery_attempt(text, text),
  public.pigem_promotion_image_exists(text),
  public.pigem_publish_due_announcements(),
  public.pigem_record_activity(text, text),
  public.pigem_record_email_recovery(uuid, text),
  public.pigem_record_login(uuid),
  public.pigem_record_sms_provider(bigint, text, text, text, text),
  public.pigem_record_worker_activity(text, text),
  public.pigem_register_document(text, text),
  public.pigem_release_claim(text),
  public.pigem_remove_staff_access(text),
  public.pigem_request_referral(),
  public.pigem_reserve_guest_qr(text),
  public.pigem_reserve_phone(uuid, text),
  public.pigem_resolve_referral(text),
  public.pigem_resubmit(text, jsonb, timestamp with time zone),
  public.pigem_save_sms_credits(numeric),
  public.pigem_save_sms_status(text, text, numeric),
  public.pigem_save_sms_warning(text),
  public.pigem_screening_progress(uuid, integer, text),
  public.pigem_set_application_phone_provider(uuid, text),
  public.pigem_set_control(uuid, text, bigint),
  public.pigem_sign_in_identity(text, text[]),
  public.pigem_site_transition(uuid, text, bigint, text),
  public.pigem_sms_overview(),
  public.pigem_staff_auth_id(text),
  public.pigem_staff_customer_association(text),
  public.pigem_staff_recovery_request(text, text),
  public.pigem_submit_application(uuid, jsonb, text, text),
  public.pigem_textbee_has_batch(text),
  public.pigem_textbee_monitor_cache(text, jsonb),
  public.pigem_textbee_overview(),
  public.pigem_textbee_reserve(text, text, text, integer, integer),
  public.pigem_textbee_result(text, text, text, text),
  public.pigem_textbee_track(text, text, text, timestamp with time zone, timestamp with time zone),
  public.pigem_validate_status(),
  public.pigem_verified_email_owner(text),
  public.pigem_worker_diagnostics();

DROP SCHEMA pigem_private RESTRICT;
COMMIT;
