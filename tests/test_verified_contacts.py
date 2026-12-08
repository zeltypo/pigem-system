import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException, Response

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
import verified_contacts as contacts


class VerifiedContactsTests(unittest.TestCase):
    def test_gmail_aliases_share_an_address(self):
        self.assertEqual(contacts.gmail_address("Example.Name+signup@GMAIL.COM"), "examplename@gmail.com")
        self.assertIsNone(contacts.gmail_address("example@customer.pigem.invalid"))

    def test_verification_is_bound_to_account_address_and_code(self):
        with patch.dict(os.environ, {"SCREENING_WORKER_SECRET": "fixture-only"}):
            first = contacts.verification_digest("first", "fixture@gmail.com", "00012345")
            for args in [("second", "fixture@gmail.com", "00012345"),
                         ("first", "other@gmail.com", "00012345"),
                         ("first", "fixture@gmail.com", "00012346")]:
                self.assertNotEqual(first, contacts.verification_digest(*args))

    def test_captcha_failure_does_not_look_up_a_mailbox(self):
        with patch.object(contacts.access, "verify_recaptcha", return_value={"verified": False}), \
             patch.object(contacts, "rpc") as lookup, self.assertRaises(HTTPException) as error:
            contacts.request_recovery_for_verified_contact("fixture@gmail.com", "invalid")
        self.assertEqual(error.exception.status_code, 403)
        lookup.assert_not_called()

    def test_used_or_missing_recovery_proof_never_changes_auth(self):
        data = contacts.EmailReset(key="a" * 43, password="Fixture1!")
        for lookups in ([None], [{"account": "fixture", "address": "fixture@gmail.com"}, None]):
            with self.subTest(lookups=lookups), patch.object(contacts, "rpc", side_effect=lookups), \
                 patch.object(contacts.access, "service_json") as auth, self.assertRaises(HTTPException) as error:
                contacts.reset_password(data, Response())
            self.assertEqual(error.exception.status_code, 422)
            auth.assert_not_called()

    def test_reset_orders_session_revocation_before_password_update(self):
        account = {"account": "owner", "address": "fixture@gmail.com"}
        data = contacts.EmailReset(key="a" * 43, password="Fixture1!")
        operations = []
        verified = SimpleNamespace(is_success=True, json=lambda: {
            "user": {"id": "owner"}, "access_token": "fixture-token",
        })
        with patch.object(contacts, "rpc", side_effect=[account, "internal", "owner", None]), \
             patch.object(contacts.access, "service_json", return_value={"hashed_token": "fixture"}), \
             patch.object(contacts.access, "auth_request", return_value=verified), \
             patch.object(contacts.access, "end_auth_sessions", side_effect=lambda token, scope: operations.append(scope) or True), \
             patch.object(contacts.access, "change_auth_password", side_effect=lambda *args: operations.append("change")):
            self.assertEqual(contacts.reset_password(data, Response())["message"],
                             "Password updated. Sign in using your new password.")
        self.assertEqual(operations, ["others", "change", "global"])
