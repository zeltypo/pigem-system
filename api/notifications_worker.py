"""Notification outbox worker. Processes queued notifications via Gmail SMTP and Textbee SMS."""
import os
import time
import traceback
import httpx
import access
import communications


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
    # Shared connection pool; a connection that fails before the request is sent is tried again.
    response = access.supabase_request(
        "POST", os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/" + name,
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

        # Emails for applications with no owner yet: confirmation, a screening correction request,
        # then reminders after 1 and 3 days.
        while processed_count < self.MAX_PROCESSED_PER_RUN:
            work = rpc("pigem_claim_ownership_email")
            if not work:
                break
            try:
                sent = communications.send_ownership_email(work)
            except Exception as error:
                print(f"ownership email app={work.get('app_id')} failed={type(error).__name__}", flush=True)
                sent = False
            if sent and work.get("kind") == "correction":
                rpc("pigem_finish_correction_email", {"app_id": work["app_id"], "revision": work["revision"]})
            elif sent:
                rpc("pigem_finish_ownership_email", {"app_id": work["app_id"], "step": work["step"]})
            # A failed email stays claimed for 10 minutes and is then tried again.
            processed_any = True
            processed_count += 1

        if processed_count > 0:
            print(f"notification worker processed={processed_count}", flush=True)

        return processed_any

    def _deliver_notification(self, work):
        """Send the Gmail/SMS for one queued in-app notice. The database decides which notices are queued."""
        event_type = work["status"]
        if event_type in self.APPLICATION_EVENT_TYPES:
            result = communications.deliver_queued(app_id=work.get("app_id"), status=event_type, note=work["note_id"])
            return result.get("sent", False)
        if event_type == "SMS Low":
            return communications.deliver_admin_alert(work["note_id"])
        if event_type == "Announcement":
            return communications.deliver_customer_notice(work["note_id"], "Visit PIGEM", "index.html")
        if event_type == "Offer":
            return communications.deliver_customer_notice(work["note_id"], "Open my PIGEM account", "login.html")
        print(f"notification job={work['note_id']} event={event_type} no_external_channel", flush=True)
        return False


def run_one():
    """Entry point for cron/worker invocation. Returns True if any job was processed."""
    return NotificationWorker().run()
