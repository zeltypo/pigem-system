"""Notification outbox worker. Processes queued notifications via Gmail SMTP and Textbee SMS."""
import os
import time
import traceback
import httpx
import communications
import mailer


def enabled():
    """Check if notification worker is configured."""
    return all(os.getenv(key, "").strip() for key in (
        "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SCREENING_WORKER_SECRET"
    ))


def _rest_headers():
    """Headers for Supabase REST API with service role."""
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    return {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}


def rpc(name, data=None):
    """Call a Supabase RPC via REST API."""
    response = httpx.post(
        os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/" + name,
        headers=_rest_headers(), json=data or {}, timeout=15,
    )
    response.raise_for_status()
    return response.json()


class NotificationWorker:
    """Processes notifications from the outbox queue."""

    MAX_PROCESSED_PER_RUN = 50  # Safety limit per worker invocation

    # Event types that are application status notifications (from queue_external_notification trigger)
    APPLICATION_EVENT_TYPES = {"Pending Review", "Approved", "Rejected", "Resubmitted"}

    def run(self):
        """Process notifications until queue is empty or limit reached."""
        if not enabled():
            return False

        processed_any = False
        processed_count = 0

        while processed_count < self.MAX_PROCESSED_PER_RUN:
            work = rpc("pigem_claim_notification_outbox")
            if not work:
                break

            note_id = work.get("note_id")
            attempt = work.get("attempt")
            event_type = work.get("status")
            app_id = work.get("app_id")

            print(f"notification job={note_id} event={event_type} attempt={attempt} app={app_id}", flush=True)

            try:
                # Determine delivery strategy based on event type
                delivered = self._deliver_notification(work)
            except Exception as error:
                frame = traceback.extract_tb(error.__traceback__)[-1]
                location = f"{os.path.basename(frame.filename)}:{frame.lineno}"
                print(f"notification job={note_id} failed={type(error).__name__} location={location}", flush=True)
                delivered = False

            # Finish the job (releases lease, records completion)
            try:
                finished = bool(rpc("pigem_finish_notification_outbox", {
                    "note_id": note_id,
                    "attempt": attempt
                }))
                if not finished:
                    print(f"notification job={note_id} finish_failed=lease_conflict_or_already_done", flush=True)
            except httpx.HTTPError as e:
                print(f"notification job={note_id} finish_error={e}", flush=True)

            processed_any = True
            processed_count += 1

            # Small delay to avoid tight loop
            time.sleep(0.1)

        # Emails for applications with no owner yet: confirmation, then reminders after 1 and 3 days.
        while processed_count < self.MAX_PROCESSED_PER_RUN:
            work = rpc("pigem_claim_ownership_email")
            if not work:
                break
            try:
                sent = communications.send_ownership_email(work)
            except Exception as error:
                print(f"ownership email app={work.get('app_id')} failed={type(error).__name__}", flush=True)
                sent = False
            if sent:
                rpc("pigem_finish_ownership_email", {"app_id": work["app_id"], "step": work["step"]})
            # A failed email stays claimed for 10 minutes and is then tried again.
            processed_any = True
            processed_count += 1

        if processed_count > 0:
            print(f"notification worker processed={processed_count}", flush=True)

        return processed_any

    def _deliver_notification(self, work):
        """Deliver a single notification based on its event type."""
        note_id = work["note_id"]
        event_type = work["status"]
        app_id = work.get("app_id")

        # Get recipient info from the notification
        recipient = rpc("pigem_notification_recipient", {"app_id": app_id}) if app_id else None
        if not recipient:
            print(f"notification job={note_id} no_recipient_found app_id={app_id}", flush=True)
            return False

        # Get customer communication preferences
        channels = rpc("pigem_customer_channels", {"auth_user": recipient.get("auth_user")}) or {}

        # Route to appropriate delivery method
        if event_type in self.APPLICATION_EVENT_TYPES:
            return self._deliver_application_notification(note_id, event_type, app_id)
        else:
            # For broadcast/other notifications, fetch content and deliver generically
            return self._deliver_content_notification(note_id, event_type, recipient, channels)

    def _deliver_application_notification(self, note_id, event_type, app_id):
        """Deliver application status notifications (email + optional SMS via communications.deliver_queued)."""
        # communications.deliver_queued handles the full logic: email template, SMS routing, delivery recording.
        result = communications.deliver_queued(
            app_id=app_id,
            status=event_type,
            note=note_id
        )
        return result.get("sent", False)

    def _deliver_content_notification(self, note_id, event_type, recipient, channels):
        """Deliver notifications that have custom title/message content (broadcast, promos, etc.)."""
        # Fetch the notification content
        try:
            notification = rpc("pigem_get_notification_content", {"note_id": note_id})
        except httpx.HTTPError:
            # RPC might not exist in older schema versions
            notification = None

        if not notification:
            print(f"notification job={note_id} content_not_found", flush=True)
            return False

        title = notification.get("title", "PIGEM Notification")
        message = notification.get("message", "")
        email = recipient.get("email")

        sent = False
        if email and channels.get("email", True):
            if rpc("pigem_delivery_record", {"note_id": note_id, "medium": "email", "outcome": "processing"}):
                try:
                    # Choose template type based on event
                    template_type = "promo" if event_type in ("promo", "offer_published") else "general"
                    payload = {
                        "cta_label": "Open Customer Portal",
                        "portal_url": f"{os.getenv('APP_BASE_URL', '')}/login.html"
                    }
                    if template_type == "promo":
                        payload["promo_title"] = title

                    result = mailer.send(
                        to=email,
                        subject="PIGEM - " + title,
                        message=message,
                        template_type=template_type,
                        payload=payload
                    )
                    sent = result.get("sent") is True
                    delivery_unknown = result.get("delivery_unknown", False)
                    if not delivery_unknown:
                        rpc("pigem_delivery_record", {"note_id": note_id, "medium": "email",
                                                      "outcome": "accepted" if sent else "failed"})
                except Exception as e:
                    print(f"notification job={note_id} email_error={e}", flush=True)
                    rpc("pigem_delivery_record", {"note_id": note_id, "medium": "email", "outcome": "failed"})
                    sent = False

        # SMS for content notifications - only if explicitly enabled and phone verified
        # Currently SMS is only sent for critical application status changes per communications.deliver_queued

        return sent


def run_one():
    """Entry point for cron/worker invocation. Returns True if any job was processed."""
    return NotificationWorker().run()
