"""Verify the intake contact number without enrolling an Auth recovery phone."""
import base64
import binascii
import json
import re
from os import getenv
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access
from communications import phone_number
from site_content import rpc

router = APIRouter(prefix="/api/applications/phone")


def required():
    return getenv("PIGEM_APPLICATION_PHONE_VERIFY", "0").strip() == "1"


def credentials():
    account, token, service = (getenv(key, "").strip() for key in
        ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_APPLICATION_VERIFY_SERVICE_SID"))
    if not re.fullmatch(r"AC[0-9A-Fa-f]{32}", account) or not token or not re.fullmatch(r"VA[0-9A-Fa-f]{32}", service):
        return None
    return account, token, service


def code_length():
    value = getenv("TWILIO_APPLICATION_VERIFY_CODE_LENGTH", "6").strip()
    return int(value) if re.fullmatch(r"[4-9]|10", value) else None


def available():
    return bool(required() and credentials() and code_length())


def verified_intake(request):
    authorization = request.headers.get("authorization", "")
    user = access.verified_auth_user(authorization)
    from applications import applicant_email
    applicant_email(user.get("email"))
    if not user.get("email_confirmed_at"):
        raise HTTPException(403, "Verify your Gmail address first.")
    # Auth has already checked this bearer token before its session claim is read.
    try:
        payload = authorization.split()[1].split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        session_id = str(UUID(claims["session_id"]))
        if claims["sub"] != user["id"]:
            raise ValueError()
    except (KeyError, ValueError, IndexError, TypeError, binascii.Error):
        raise HTTPException(401, "Verify your Gmail address again.") from None
    return user, session_id


def submission_proof(user, session, challenge, phone):
    try:
        check_id = str(UUID(challenge or ""))
    except (ValueError, TypeError):
        raise HTTPException(422, "Verify your mobile number before submitting.") from None
    return {"phone_auth_user": user["id"], "phone_session_id": session,
            "phone_challenge": check_id, "phone_e164": phone_number(phone if isinstance(phone, str) else "")}


def verify_request(resource, data):
    config = credentials()
    if not available() or not config:
        raise HTTPException(503, "Mobile verification is temporarily unavailable.")
    account, token, service = config
    try:
        response = httpx.post(f"https://verify.twilio.com/v2/Services/{service}/{resource}",
                              auth=(account, token), data=data, timeout=8)
        if response.status_code == 429:
            raise HTTPException(429, "Wait before requesting another code.")
        if resource == "VerificationCheck" and response.status_code in (400, 404):
            raise HTTPException(422, "The mobile code is invalid, expired, or already used.")
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Mobile verification is temporarily unavailable.") from None


class StartCheck(BaseModel):
    phone: str = Field(max_length=40)
    ticket: str = Field(max_length=200)


class ConfirmCheck(BaseModel):
    phone: str = Field(max_length=40)
    challenge: UUID
    code: str = Field(pattern=r"^[0-9]{4,10}$")


@router.post("/send")
def send_code(data: StartCheck, request: Request):
    if not available():
        raise HTTPException(503, "Mobile verification is not available.")
    user, session = verified_intake(request)
    from screening_queue import valid_ticket
    if not valid_ticket(data.ticket):
        raise HTTPException(403, "Complete the security check before sending a mobile code.")
    number = phone_number(data.phone)
    challenge = rpc("pigem_begin_application_phone", account_id=user["id"], session_key=session, number=number)
    if not challenge:
        raise HTTPException(429, "Wait before requesting another mobile code.")
    result = verify_request("Verifications", {"To": number, "Channel": "sms"})
    sid = result.get("sid") or ""
    if result.get("status") != "pending" or not re.fullmatch(r"VE[0-9A-Fa-f]{32}", sid):
        raise HTTPException(503, "The mobile code could not be sent.")
    rpc("pigem_set_application_phone_provider", check_id=challenge, provider_key=sid)
    return {"challenge": challenge, "resend_seconds": 45}


@router.post("/verify")
def confirm_code(data: ConfirmCheck, request: Request):
    if not available():
        raise HTTPException(503, "Mobile verification is not available.")
    if len(data.code) != code_length():
        raise HTTPException(422, "Enter the full mobile verification code.")
    user, session = verified_intake(request)
    keys = {"account_id": user["id"], "session_key": session, "check_id": str(data.challenge),
            "number": phone_number(data.phone)}
    sid = rpc("pigem_check_application_phone", **keys)
    if not sid:
        raise HTTPException(422, "Request a fresh mobile code.")
    result = verify_request("VerificationCheck", {"VerificationSid": sid, "Code": data.code})
    if result.get("status") != "approved" or result.get("to") != keys["number"]:
        raise HTTPException(422, "The mobile code could not be verified.")
    if not rpc("pigem_confirm_application_phone", **keys):
        raise HTTPException(409, "Request a fresh mobile code.")
    return {"verified": True}
