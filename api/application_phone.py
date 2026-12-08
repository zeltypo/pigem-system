"""Verify the intake contact number without enrolling an Auth recovery phone."""
import base64
import binascii
import json
import re
from os import getenv
from uuid import UUID

import hmac
import iprog
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access
from communications import phone_number, sms_mode
from site_content import rpc

router = APIRouter(prefix="/api/applications/phone")


def required():
    return getenv("PIGEM_APPLICATION_PHONE_VERIFY", "0").strip() == "1"


def code_length():
    return 6


def available():
    return (required() and sms_mode() == "iprog" and iprog.configured()
            and getenv("IPROG_OTP_EXPIRY_MINUTES", "5").strip() == "5"
            and bool(getenv("SCREENING_WORKER_SECRET", "").strip()))


def code_digest(challenge, number, code):
    key = getenv("SCREENING_WORKER_SECRET").encode()
    return hmac.digest(key, f"iprog-intake:{challenge}:{number}:{code}".encode(), "sha256").hex()


def provider_error(error):
    messages = {
        "unsupported_network": (422, "This SMS route does not support Smart/TNT. Email verification and recovery remain available."),
        "unknown_network": (422, "We could not confirm that this network supports SMS. Use email recovery where available."),
        "invalid_code": (422, "The mobile code is invalid, expired, or already used."),
        "rate_limited": (429, "Wait before requesting another code."),
    }
    return HTTPException(*messages.get(error.reason, (503, "Mobile verification is temporarily unavailable.")))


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


class StartCheck(BaseModel):
    phone: str = Field(max_length=40)
    ticket: str = Field(max_length=200)


class ConfirmCheck(BaseModel):
    phone: str = Field(max_length=40)
    challenge: UUID
    code: str = Field(pattern=r"^[0-9]{6}$")


class CancelCheck(BaseModel):
    challenge: UUID


@router.post("/cancel", status_code=204)
def cancel_code(data: CancelCheck, request: Request):
    user, session = verified_intake(request)
    rpc("pigem_cancel_application_phone", account_id=user["id"], session_key=session, check_id=str(data.challenge))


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
    try:
        code = iprog.send_otp(number)
    except iprog.ProviderError as error:
        raise provider_error(error) from None
    rpc("pigem_set_application_phone_provider", check_id=challenge,
        provider_key=code_digest(challenge, number, code))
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
    digest = rpc("pigem_check_application_phone", **keys)
    if not digest or not hmac.compare_digest(digest, code_digest(data.challenge, keys["number"], data.code)):
        raise HTTPException(422, "The mobile code is invalid, expired, or already used.")
    try:
        iprog.verify_otp(keys["number"], data.code)
    except iprog.ProviderError as error:
        raise provider_error(error) from None
    if not rpc("pigem_confirm_application_phone", **keys):
        raise HTTPException(409, "Request a fresh mobile code.")
    return {"verified": True}
