"""Admin-only diagnostics and the signed Supabase Auth SMS hook."""
import base64
import binascii
import hmac
import re
from os import getenv
from time import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import access
import communications
import iprog
from site_content import rpc

router = APIRouter()


def verified_webhook(headers, body, secret, now):
    event = headers.get("webhook-id", "")
    stamp = headers.get("webhook-timestamp", "")
    signatures = headers.get("webhook-signature", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,150}", event) or not re.fullmatch(r"[0-9]{1,12}", stamp):
        return None
    if abs(now - int(stamp)) > 300 or not secret.startswith(("v1,whsec_", "whsec_")):
        return None
    try:
        key = base64.b64decode(secret.split("whsec_", 1)[1], validate=True)
    except (ValueError, binascii.Error):
        return None
    if not key:
        return None
    signed = event.encode() + b"." + stamp.encode() + b"." + body
    expected = base64.b64encode(hmac.digest(key, signed, "sha256")).decode()
    if any(hmac.compare_digest(expected, part[3:]) for part in signatures.split()
           if re.fullmatch(r"v1,[A-Za-z0-9+/]{43}=", part)):
        return event
    return None


def hook_error(status, reason):
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=status, content={"error": {"http_code": status, "message": reason}})


@router.post("/api/auth/send-sms")
async def send_auth_sms(request: Request):
    if not communications.phone_enabled():
        return hook_error(503, "Mobile authentication is unavailable.")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 32768:
            return hook_error(413, "Invalid SMS hook request.")
    event = verified_webhook(request.headers, body, getenv("SUPABASE_SEND_SMS_HOOK_SECRET", ""), time())
    if not event:
        return hook_error(401, "Invalid SMS hook signature.")
    try:
        import json
        from uuid import UUID
        payload = json.loads(body)
        account = str(UUID(payload["user"]["id"]))
        code = payload["sms"]["otp"]
        number = communications.phone_number(payload["user"]["phone"])
        if not isinstance(code, str) or not re.fullmatch(r"[0-9]{6,10}", code):
            raise ValueError()
    except (ValueError, TypeError, KeyError, HTTPException):
        return hook_error(422, "Invalid SMS hook request.")
    return await run_in_threadpool(deliver_auth_code, event, account, number, code)


def deliver_auth_code(event, account, number, code):
    from hashlib import sha256
    key = sha256(event.encode()).hexdigest()
    try:
        claim = rpc("pigem_claim_sms_hook", event_key=key, account_id=account, number=number)
        if claim == "sent":
            return {}
        if claim != "claimed":
            return hook_error(409, "Mobile authentication request could not be used.")
        iprog.send(number, "PIGEM verification code: " + code + ". Do not share this code.", timeout=iprog.HOOK_TIMEOUT)
        rpc("pigem_finish_sms_hook", event_key=key)
    except (iprog.ProviderError, HTTPException):
        return hook_error(503, "Mobile authentication is unavailable. Use email recovery where available.")
    return {}


def admin_actor(request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "admin":
        raise HTTPException(403, "Admin sign-in required.")


class Diagnostics(BaseModel):
    action: str = Field(pattern=r"^(refresh|status|content|network)$")
    value: str = Field(default="", max_length=100)


@router.get("/api/admin/sms")
def overview(request: Request):
    admin_actor(request)
    return {**(rpc("pigem_sms_overview") or {}), "configuration": configuration()}


def configuration():
    return {"configured": iprog.configured(), "mode": communications.sms_mode(),
              "recovery_enabled": getenv("PIGEM_PHONE_AUTH_ENABLED", "").strip() == "1",
              "application_otp_enabled": getenv("PIGEM_APPLICATION_PHONE_VERIFY", "").strip() == "1",
              "hook_secret_configured": bool(getenv("SUPABASE_SEND_SMS_HOOK_SECRET", "").strip()),
              "application_otp_configured": communications.application_otp_available(),
              "notifications_paused": getenv("PIGEM_PAUSE_NOTIFICATION_API", "").strip() == "1"}


@router.post("/api/admin/sms")
def diagnostics(data: Diagnostics, request: Request):
    admin_actor(request)
    config = configuration()
    if data.action == "refresh":
        last = rpc("pigem_sms_overview") or {}
        if config["configured"] and rpc("pigem_claim_sms_diagnostic", action_key="refresh", cooldown_seconds=60):
            try:
                balance = iprog.credits()
            except iprog.ProviderError as error:
                rpc("pigem_save_sms_warning", reason=error.reason)
            else:
                rpc("pigem_save_sms_credits", balance=balance)
                rpc("pigem_save_sms_warning", reason=None)
                tracked = {row["message_id"] for row in last.get("activity", []) if row.get("message_id")}
                try:
                    activity = iprog.recent_sms()
                except iprog.ProviderError as error:
                    rpc("pigem_save_sms_warning", reason="activity_" + error.reason)
                else:
                    for row in activity:
                        if row["message_id"] in tracked:
                            rpc("pigem_save_sms_status", message_key=row["message_id"],
                                current_status=row["status"], credits=row.get("credits_used"))
            last = rpc("pigem_sms_overview") or {}
        return {**last, "configuration": config}
    if data.action == "status" and not rpc("pigem_is_tracked_sms", message_key=data.value):
        raise HTTPException(404, "Message unavailable.")
    if data.action == "content" and data.value not in communications.SMS_MESSAGES:
        raise HTTPException(422, "Choose an approved notification template.")
    if not rpc("pigem_claim_sms_diagnostic", action_key=data.action, cooldown_seconds=5):
        raise HTTPException(429, "Wait before trying again.")
    try:
        if data.action == "status":
            status = iprog.status(data.value)
            rpc("pigem_save_sms_status", message_key=data.value, current_status=status, credits=None)
            return {"status": status}
        if data.action == "network":
            unsupported = iprog.network(communications.phone_number(data.value))
            return {"unsupported": unsupported}
        sample = communications.sms_body(data.value, "PIGEM-DEMO-001")
        return {"passed": iprog.validate_message(sample)}
    except iprog.ProviderError as error:
        raise HTTPException(422 if error.reason == "content_rejected" else 503,
                            "Provider check: " + error.reason.replace("_", " ") + ".") from None
