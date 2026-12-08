import os
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
import communications
import sms_admin
import textbee


class TextbeeTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {
            "TEXTBEE_API_KEY": "test-key", "TEXTBEE_DEVICE_ID": "device1",
            "TEXTBEE_SIM_SLOT_INDEX": "0", "TEXTBEE_DAILY_LIMIT": "50",
            "TEXTBEE_MONTHLY_LIMIT": "300", "TEXTBEE_BASE_URL": textbee.BASE
        }))
        self.phone = "+639000000000"
        self.ready = {"_id": "device1", "enabled": True,
                      "lastHeartbeat": datetime.now(timezone.utc).isoformat(),
                      "simInfo": {"sims": [{"simSlotIndex": 0}]}}
        self.calls = []

    def send_fixture(self, data):
        with patch.object(textbee, "request", side_effect=[self.ready, data]) as request:
            result = textbee.send(self.phone, "PIGEM: Test fixture", send_key="notice-1")
        self.assertEqual(request.call_args.kwargs["payload"]["recipients"], [self.phone])
        self.assertEqual(request.call_args.kwargs["idempotency_key"], "notice-1")
        self.assertEqual(request.call_args.kwargs["payload"]["simSlotIndex"], 0)
        return result

    def test_acceptance_and_sanitized_warning(self):
        result = self.send_fixture({"success": True, "smsBatchId": "batch-1", "recipientCount": 1,
                                    "warning": {"code": "SMS_PERMISSION_MISSING", "message": "private"}})
        self.assertEqual(result, {"batch": "batch-1", "warning": "sms_permission_missing"})

    def test_invalid_acceptance(self):
        for data in ({"success": True, "recipientCount": 2}, {"success": False}, "invalid"):
            with self.subTest(data=data), patch.object(textbee, "request", side_effect=[self.ready, data]):
                with self.assertRaises(textbee.GatewayError):
                    textbee.send(self.phone, "PIGEM: Test fixture", send_key="notice-1")

    def test_unavailable_gateway_prevents_send(self):
        for fields, reason in [
            ({"enabled": False}, "device_disabled"),
            ({"lastHeartbeat": "2000-01-01T00:00:00Z"}, "heartbeat_stale"),
            ({"simInfo": {"sims": []}}, "sim_slot_empty"),
            ({"networkInfo": {"networkType": "none"}}, "device_offline"),
        ]:
            with self.subTest(reason=reason), patch.object(textbee, "request", return_value=self.ready | fields) as request:
                with self.assertRaisesRegex(textbee.GatewayError, reason):
                    textbee.send(self.phone, "PIGEM: Test fixture", send_key="notice-1")
                request.assert_called_once()

    def test_http_errors_and_send_timeout_do_not_retry(self):
        for status, reason in [(401,"invalid_credentials"), (429,"quota_exhausted"),
                               (409,"acceptance_unknown"), (None,"acceptance_unknown")]:
            def response(request):
                self.calls.append(request)
                self.assertEqual(request.headers["Idempotency-Key"], "notice-1")
                if status is None:
                    raise httpx.ReadTimeout("timeout")
                return httpx.Response(status)
            with self.subTest(status=status), patch.object(httpx, "HTTPTransport", return_value=httpx.MockTransport(response)):
                self.calls.clear()
                with self.assertRaisesRegex(textbee.GatewayError, reason):
                    textbee.request("POST", "/gateway/send-sms", idempotency_key="notice-1")
                self.assertEqual(len(self.calls), 1)

    def test_tracking_does_not_promote_sent_to_delivered(self):
        with patch.object(textbee, "request", return_value={"messages": [{"_id": "message1", "status": "sent",
                                                                           "message": "private", "recipient": self.phone}]}):
            self.assertEqual(textbee.track("batch-1"), {"status": "sent", "message_id": "message1",
                                                       "sent_at": None, "delivered_at": None})

    def test_paginated_history_only_returns_aggregate_outbound_status(self):
        stamp = datetime.now(timezone.utc).isoformat()
        outbound = {"_id": "one", "direction": "sent", "status": "delivered", "createdAt": stamp,
                    "recipient": self.phone, "message": "private"}
        with patch.object(textbee, "request", side_effect=[
            ([outbound], {"hasMore": True, "nextCursor": "fixture"}),
            ([outbound, {**outbound, "_id": "two", "direction": "received"}], {"hasMore": False}),
        ]) as request:
            history = textbee.outbound_history()
        self.assertEqual(request.call_count, 2)
        self.assertEqual(list(history["days"].values()), [{"delivered": 1}])
        self.assertFalse(history["partial"])
        self.assertNotIn(self.phone, repr(history))

    def test_worker_does_not_finish_interrupted_delivery(self):
        work = {"note_id": 12, "app_id": "fixture", "status": "Approved", "attempt": 1}
        with patch.dict(os.environ, {"PIGEM_PAUSE_NOTIFICATION_API": "0"}), \
             patch.object(communications, "rpc", return_value=work) as rpc, \
             patch.object(communications, "deliver_queued", side_effect=RuntimeError("fixture")):
            with self.assertRaises(RuntimeError):
                communications.process_next_notification()
        rpc.assert_called_once_with("pigem_claim_notification_outbox")

    def test_local_duplicate_never_reaches_gateway(self):
        with patch.object(communications, "rpc", return_value=False), patch.object(textbee, "send") as send:
            with self.assertRaisesRegex(textbee.GatewayError, "local_limit_or_duplicate"):
                communications.send_textbee("notice-1", "notification", self.phone, "PIGEM: Fixture")
            send.assert_not_called()

    def test_auth_hook_forwards_exact_code_after_claim(self):
        with patch.object(sms_admin, "rpc", side_effect=["claimed", None]), \
             patch.object(communications, "send_textbee") as send:
            self.assertEqual(sms_admin.deliver_auth_code("test-event", "test-account", self.phone, "001234"), {})
        key, purpose, recipient, body = send.call_args.args
        self.assertTrue(key.startswith("otp-"))
        self.assertEqual((purpose, recipient), ("otp", self.phone))
        self.assertIn("001234", body)
        self.assertTrue(send.call_args.kwargs["hook"])

    def test_production_simulation_fails_closed(self):
        with patch.dict(os.environ, {"VERCEL_ENV": "production", "PIGEM_SMS_MODE": "simulated"}):
            self.assertEqual(communications.sms_mode(), "off")

    def test_only_actionable_notices_send_sms(self):
        recipient = {"auth_user": "demo", "email": None, "activated": True, "reference": "PIGEM-FICTIONAL"}
        channels = {"sms": True, "phone": self.phone}
        with patch.object(communications, "sms_mode", return_value="textbee"), \
             patch.object(communications, "rpc", side_effect=[recipient, channels,
                                                               recipient, channels, True, True]), \
             patch.object(communications, "send_textbee") as send:
            self.assertEqual(communications.deliver_queued("sample", "Pending Review", 1)["sms"], "skipped")
            send.assert_not_called()
            self.assertEqual(communications.deliver_queued("sample", "Needs Correction", 2)["sms"], "accepted")
            send.assert_called_once_with("notice-2", "notification", self.phone,
                                         "PIGEM: Sign in to see what needs correction.")


if __name__ == "__main__":
    unittest.main()
