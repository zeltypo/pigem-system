"""IPROG compatibility tests. Every provider response is simulated."""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
import iprog
import sms_admin


class IprogResponseTests(unittest.TestCase):
    def setUp(self):
        self.requests = []
        self.response = None
        self.enterContext(patch.dict(os.environ, {
            "IPROG_API_TOKEN": "fixture-token",
            "IPROG_API_BASE_URL": iprog.BASE,
            "IPROG_SMS_PROVIDER": "0",
        }))
        self.transport = self.enterContext(patch.object(
            iprog.httpx, "HTTPTransport", return_value=httpx.MockTransport(self.respond)
        ))

    def respond(self, request):
        self.requests.append(request)
        if isinstance(self.response, Exception):
            raise self.response
        return self.response

    def set_balance(self, value):
        self.response = httpx.Response(200, json={"status": "success", "data": {"load_balance": value}})

    def test_numeric_balances(self):
        for value, expected in [("5.0", 5.0), ("0", 0.0), (5, 5.0), (2.75, 2.75), (" 1e2 ", 100.0)]:
            with self.subTest(value=value):
                self.set_balance(value)
                amount = iprog.credits()
                self.assertEqual(amount, expected)
                self.assertIs(type(amount), float)

    def test_invalid_balances(self):
        values = (None, True, False, "", "five", "1_000", "5,0", "-1", -1, "-1e-999", "NaN", "Inf", "1e999")
        for value in values:
            with self.subTest(value=value):
                self.set_balance(value)
                with self.assertRaises(iprog.ProviderError):
                    iprog.credits()
        for value in (float("inf"), float("-inf"), float("nan")):
            self.assertIsNone(iprog.credit_amount(value))

    def test_missing_balance(self):
        self.response = httpx.Response(200, json={"status": "success", "data": {}})
        with self.assertRaises(iprog.ProviderError):
            iprog.credits()

    def test_recent_activity_normalizes_credits_without_returning_preview(self):
        values = ("1.25", "0", 2, True, "-1", "NaN", "1001", None)
        self.response = httpx.Response(200, json={"status": "success", "data": [
            {"message_id": f"iSms-test{index}", "status": "completed", "credits_used": value, "message_preview": "private"}
            for index, value in enumerate(values)
        ]})
        rows = iprog.recent_sms()
        self.assertEqual([row["credits_used"] for row in rows], [1.25, 0.0, 2.0, None, None, None, None, None])
        self.assertTrue(all("message_preview" not in row for row in rows))

    def test_provider_and_http_errors(self):
        for status, body, reason in [
            (200, {"status": "failure", "data": {"load_balance": "5.0"}}, "unavailable"),
            (200, {"status": 402}, "insufficient_credits"),
            (429, None, "rate_limited"),
            (402, None, "insufficient_credits"),
            (503, {"status": "success", "data": {"load_balance": 5}}, "unavailable"),
        ]:
            with self.subTest(status=status, reason=reason):
                self.response = httpx.Response(status, json=body) if body else httpx.Response(status, text="Offline")
                with self.assertRaises(iprog.ProviderError) as result:
                    iprog.credits()
                self.assertEqual(result.exception.reason, reason)

    def test_timeouts_are_reported_without_retries(self):
        for error in (httpx.ConnectTimeout("private URL"), httpx.ReadTimeout("private URL")):
            self.requests.clear()
            self.response = error
            with self.assertRaisesRegex(iprog.ProviderError, "^timeout$"):
                iprog.credits()
            self.assertEqual(len(self.requests), 1)
            self.assertEqual(self.requests[0].extensions["timeout"]["read"], 5.0)
        self.transport.assert_called_with(retries=0)

    def test_hook_sms_uses_tighter_timeouts_on_both_calls(self):
        replies = iter([
            httpx.Response(200, json={"status": "success", "data": {"network": "DITO", "is_smart_tnt": False}}),
            httpx.ReadTimeout("private URL"),
        ])

        def respond(request):
            self.response = next(replies)
            return self.respond(request)

        self.transport.return_value = httpx.MockTransport(respond)
        with self.assertRaisesRegex(iprog.ProviderError, "^timeout$"):
            iprog.send("+639000000000", "Fixture", timeout=iprog.HOOK_TIMEOUT)
        self.assertEqual([request.url.path for request in self.requests],
                         ["/api/v1/phone_numbers/detect", "/api/v1/sms_messages"])
        for request in self.requests:
            self.assertEqual(request.extensions["timeout"], iprog.HOOK_TIMEOUT.as_dict())

    def test_otp_send_timeout_is_not_retried(self):
        replies = iter([
            httpx.Response(200, json={"status": "success", "data": {"network": "DITO", "is_smart_tnt": False}}),
            httpx.ReadTimeout("private URL"),
        ])

        def respond(request):
            self.response = next(replies)
            return self.respond(request)

        self.transport.return_value = httpx.MockTransport(respond)
        with self.assertRaisesRegex(iprog.ProviderError, "^timeout$"):
            iprog.send_otp("+639000000000")
        self.assertEqual([request.url.path for request in self.requests],
                         ["/api/v1/phone_numbers/detect", "/api/v1/otp/send_otp"])


class AdminRefreshTests(unittest.TestCase):
    def test_refresh_clears_stale_credit_warning_even_if_activity_fails(self):
        for activity_error, warning in [(None, None), (iprog.ProviderError("timeout"), "activity_timeout")]:
            with self.subTest(warning=warning):
                cache = {"credits": None, "warning": "insufficient_credits"}

                def rpc(name, **fields):
                    if name == "pigem_sms_overview":
                        return dict(cache)
                    if name == "pigem_claim_sms_diagnostic":
                        return True
                    if name == "pigem_save_sms_credits":
                        cache["credits"] = fields["balance"]
                    if name == "pigem_save_sms_warning":
                        cache["warning"] = fields["reason"]

                with (patch.object(sms_admin, "admin_actor"),
                      patch.object(sms_admin, "configuration", return_value={"configured": True}),
                      patch.object(sms_admin, "rpc", side_effect=rpc),
                      patch.object(iprog, "credits", return_value=5.0),
                      patch.object(iprog, "recent_sms", return_value=[], side_effect=activity_error)):
                    result = sms_admin.diagnostics(sms_admin.Diagnostics(action="refresh"), None)
                self.assertEqual(result["credits"], 5.0)
                self.assertEqual(result["warning"], warning)
