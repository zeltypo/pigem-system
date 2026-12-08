import os
import sys
import unittest
import base64
import json
from io import BytesIO
from urllib.parse import urlsplit
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException, Response
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
import guest_intake
import phone_transfer


class GuestIntakeTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {
            "APP_BASE_URL": "https://fixture.invalid", "PIGEM_GUEST_APPLICATIONS": "1",
            "SCREENING_WORKER_SECRET": "fixture-only",
        }))

    def request(self, token=None, origin="https://fixture.invalid"):
        return SimpleNamespace(headers={"origin": origin},
                               cookies={guest_intake.COOKIE: token} if token else {},
                               client=SimpleNamespace(host="127.0.0.1"))

    def test_cookie_uses_private_flags_and_stores_only_digest(self):
        response = Response()
        with patch.object(guest_intake.access, "verify_recaptcha", return_value={"verified": True}), \
             patch.object(guest_intake, "rpc", side_effect=[False, "fixture-id"]) as rpc:
            guest_intake.start(guest_intake.Captcha(captcha="fixture"), self.request(), response)
        cookie = response.headers["set-cookie"]
        for flag in ("HttpOnly", "Secure", "SameSite=strict", "Path=/"):
            self.assertIn(flag, cookie)
        stored = rpc.call_args.kwargs["digest_key"]
        self.assertEqual(len(stored), 64)
        self.assertNotIn(stored, cookie)

    def test_cross_origin_fails_before_database_lookup(self):
        with patch.object(guest_intake, "rpc") as rpc, self.assertRaises(HTTPException) as error:
            guest_intake.session(self.request("a" * 43, "https://other.invalid"))
        self.assertEqual(error.exception.status_code, 403)
        rpc.assert_not_called()

    def test_expired_session_fails_closed(self):
        with patch.object(guest_intake, "rpc", return_value=None), self.assertRaises(HTTPException) as error:
            guest_intake.session(self.request("a" * 43))
        self.assertEqual(error.exception.status_code, 403)

    def test_recovery_code_uses_only_a_digest_in_database(self):
        response = Response()
        with patch.object(guest_intake, "session", return_value={"submitted": True, "digest": "session-digest"}), \
             patch.object(guest_intake, "rpc", return_value=True) as rpc:
            issued = guest_intake.recovery_code(self.request(), response)
        self.assertEqual(len(issued["code"]), 43)
        self.assertEqual(response.headers["cache-control"], "no-store")
        rpc.assert_called_once_with("pigem_guest_issue_claim", digest_key="session-digest",
                                    claim_key=guest_intake.sha256(issued["code"].encode()).hexdigest())

    def test_recovery_failure_is_generic(self):
        with patch.object(guest_intake.access, "verified_auth_user", return_value={"id": "fixture"}), \
             patch.object(guest_intake.access, "actor_for_user", return_value=SimpleNamespace(role="customer")), \
             patch.object(guest_intake, "rpc", return_value=None) as rpc, self.assertRaises(HTTPException) as error:
            guest_intake.recover_claim(guest_intake.RecoveryClaim(reference="pigem-test"), self.request(), Response())
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(error.exception.detail, "Unable to link this application. Check your details or contact support.")
        rpc.assert_called_once_with("pigem_guest_recover_claim", app_reference="PIGEM-TEST", claim_key="", account_id="fixture")

    def test_guest_photo_receiver_checks_originating_session(self):
        with patch.object(phone_transfer, "_require_token", return_value=("stamp", "key", "guestreceive")), \
             patch.object(phone_transfer, "_read", return_value=SimpleNamespace(json=lambda: {"digest": "original"})), \
             patch.object(guest_intake, "session", return_value={"digest": "other", "submitted": False}) as session:
            with self.assertRaises(HTTPException) as error:
                phone_transfer._receiver_key(phone_transfer.PhoneToken(token="fixture"), self.request())
            self.assertEqual(error.exception.status_code, 403)
            session.return_value["digest"] = "original"
            self.assertEqual(phone_transfer._receiver_key(phone_transfer.PhoneToken(token="fixture"), self.request()), "key")

    def test_phone_photos_require_decodable_jpeg(self):
        with self.assertRaises(HTTPException) as error:
            phone_transfer._validate_transfer_photos("data:image/jpeg;base64,/9j/AAAA", "")
        self.assertEqual(error.exception.status_code, 400)
        with BytesIO() as data:
            Image.new("RGB", (10, 10), "white").save(data, format="JPEG")
            photo = "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode()
        phone_transfer._validate_transfer_photos(photo, photo)

    def test_guest_phone_link_opens_once_and_accepts_one_upload(self):
        objects = {}

        def write(key, data, message):
            if key in objects:
                raise HTTPException(409, message)
            objects[key] = data

        def read(key):
            if key not in objects:
                raise HTTPException(404, "Transfer unavailable.")
            return SimpleNamespace(json=lambda: json.loads(objects[key]))

        guest = {"digest": "origin-session", "submitted": False}
        with patch.object(guest_intake, "session", return_value=guest), \
             patch.object(guest_intake, "rpc", return_value=True), \
             patch.object(phone_transfer, "_ensure_bucket"), \
             patch.object(phone_transfer.secrets, "randbelow", return_value=1), \
             patch.object(phone_transfer.screening_queue, "enabled", return_value=True), \
             patch.object(phone_transfer, "_write", side_effect=write), \
             patch.object(phone_transfer, "_read", side_effect=read), \
             patch.object(phone_transfer, "_delete", side_effect=lambda key: objects.pop(key, None)):
            link = json.loads(phone_transfer.create_link(
                phone_transfer.PhoneLink(mode="guestphotos", credential=""), self.request()).body)
            token = phone_transfer.PhoneToken(token=urlsplit(link["url"]).fragment.removeprefix("phone="))
            transfer = json.loads(phone_transfer.open_link(token).body)
            with self.assertRaises(HTTPException):
                phone_transfer.open_link(token)
            with BytesIO() as data:
                Image.new("RGB", (10, 10)).save(data, format="JPEG")
                photo = "data:image/jpeg;base64," + base64.b64encode(data.getvalue()).decode()
            upload = phone_transfer.PhonePhotos(token=transfer["upload"], front=photo)
            phone_transfer.send_photos(upload)
            with self.assertRaises(HTTPException) as duplicate:
                phone_transfer.send_photos(upload)
            self.assertEqual(duplicate.exception.status_code, 409)
            receiver = phone_transfer.PhoneToken(token=link["receiver"])
            result = phone_transfer.receive_photos(receiver, self.request())
            self.assertEqual(json.loads(result.body), {"front": photo, "back": ""})
            with patch.object(phone_transfer.time, "time", return_value=int(receiver.token.split(".")[0]) + 901):
                with self.assertRaises(HTTPException) as expired:
                    phone_transfer.receive_photos(receiver, self.request())
                self.assertEqual(expired.exception.status_code, 410)
