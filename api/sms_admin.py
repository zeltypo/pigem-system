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
import textbee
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
    payload = None
    try:
        import json
        from uuid import UUID
        payload = json.loads(body)
        account = str(UUID(payload["user"]["id"]))
        code = payload["sms"]["otp"]
        # A new mobile (registration or Settings) is in sms.phone and user.new_phone;
        # user.phone still holds the old number (empty for a new customer) until it is verified.
        user = payload["user"]
        number = communications.phone_number(
            (payload.get("sms") or {}).get("phone") or user.get("new_phone") or user.get("phone") or "")
        if not isinstance(code, str) or not re.fullmatch(r"[0-9]{6,10}", code):
            raise ValueError()
    except (ValueError, TypeError, KeyError, HTTPException) as error:
        # Log only the field names (never the number or code) so a refusal can be diagnosed.
        sms = payload.get("sms") if isinstance(payload, dict) else None
        print(f"sms_hook rejected: {type(error).__name__}; sms fields: "
              f"{sorted(sms) if isinstance(sms, dict) else '-'}")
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
        try:
            communications.send_textbee("otp-" + key, "otp", number,
                "PIGEM: Your verification code is " + code + ". Do not share it.", hook=True)
        except textbee.GatewayError as error:
            # Textbee answered too slowly: the SMS was most likely accepted, so the customer waits
            # for it (and can press Send again) instead of seeing an error.
            if error.reason != "acceptance_unknown":
                raise
        rpc("pigem_finish_sms_hook", event_key=key)
    except (textbee.GatewayError, HTTPException) as error:
        print(f"sms_hook not sent: {getattr(error, 'reason', None) or getattr(error, 'detail', type(error).__name__)}")
        return hook_error(503, "Mobile authentication is unavailable. Use email recovery where available.")
    return {}


def admin_actor(request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "admin":
        raise HTTPException(403, "Admin sign-in required.")


class Diagnostics(BaseModel):
    action: str = Field(pattern=r"^(refresh|status)$")
    value: str = Field(default="", max_length=128)


def configuration():
    return {"provider": "Textbee", "plan": "Free", "configured": textbee.configured(),
            "mode": communications.sms_mode(), "recovery_enabled": communications.phone_enabled(),
            "daily_limit": int(getenv("TEXTBEE_DAILY_LIMIT", "50")) if textbee.configured() else 50,
            "monthly_limit": int(getenv("TEXTBEE_MONTHLY_LIMIT", "300")) if textbee.configured() else 300}


@router.get("/api/admin/sms")
def overview(request: Request):
    admin_actor(request)
    return monitor_overview()


def monitor_overview():
    config = configuration()
    cache = {}
    if config["configured"]:
        cache = rpc("pigem_textbee_monitor_cache", cache_key=textbee.settings()[1]) or {}
    return {**(rpc("pigem_textbee_overview") or {}), **cache, "configuration": config}


@router.post("/api/admin/sms")
def diagnostics(data: Diagnostics, request: Request):
    admin_actor(request)
    if data.action == "status" and not rpc("pigem_textbee_has_batch", batch_key=data.value):
        raise HTTPException(404, "Message unavailable.")
    if not rpc("pigem_claim_sms_diagnostic", action_key="textbee-" + data.action,
               cooldown_seconds=60 if data.action == "refresh" else 5):
        raise HTTPException(429, "Wait before trying again.")
    try:
        if data.action == "refresh":
            key = textbee.settings()[1]
            snapshot = {"device": textbee.device()}
            try:
                snapshot["provider_history"] = textbee.outbound_history()
            except textbee.GatewayError as error:
                snapshot["history_warning"] = error.reason
            rpc("pigem_textbee_monitor_cache", cache_key=key, sanitized=snapshot)
            return monitor_overview()
        delivery = textbee.track(data.value)
        rpc("pigem_textbee_track", batch_key=data.value, outcome=delivery["status"],
            provider_id=delivery.get("message_id"), sent_time=delivery.get("sent_at"),
            delivered_time=delivery.get("delivered_at"))
        return delivery
    except textbee.GatewayError as error:
        raise HTTPException(503, "Textbee check: " + error.reason.replace("_", " ") + ".") from None
