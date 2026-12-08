"""Optional notifications and verified Customer phone recovery."""
import re
from os import getenv
from hmac import compare_digest
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access
import iprog
import mailer
from site_content import rpc, table

router = APIRouter(prefix="/api/communication")
MESSAGES = {
    "Pending Review": ("Application Received", "Your internet service application has been received. Sign in to check its status."),
    "Needs Correction": ("Application Needs Correction", "Some information or documents need correction. Sign in to review and update the requested requirements."),
    "Approved": ("Application Approved", "The provider approved your application. Sign in for the next instructions and keep your contact number available."),
    "Rejected": ("Application Status Update", "The provider did not approve your application. Sign in for any available reason or instructions."),
    "Resubmitted": ("Application Update Received", "We received your corrections. Sign in to check the progress of your application."),
    "Encoding": ("Application Status Update", "Your application is with the provider. Sign in to check for updates."),
}


def phone_number(value):
    number = re.sub(r"[ ()-]", "", value)
    if re.fullmatch(r"09[0-9]{9}", number):
        number = "+63" + number[1:]
    if re.fullmatch(r"639[0-9]{9}", number):
        number = "+" + number
    if not re.fullmatch(r"\+639[0-9]{9}", number):
        raise HTTPException(422, "Enter a Philippine mobile number.")
    return number


def sms_mode():
    return getenv("PIGEM_SMS_MODE", "off").strip().lower()


SMS_MESSAGES = {
    "Pending Review": "We received your application.",
    "Activation Required": "Set up your Customer account using the activation email.",
    "Needs Correction": "Sign in to see what needs correction.",
    "Resubmitted": "We received your updated application.",
    "Encoding": "Your application is with the provider.",
    "Approved": "Your application was approved. Sign in for next steps.",
    "Rejected": "A decision is available. Sign in for instructions.",
}


def sms_body(status, reference):
    return "PIGEM " + reference + ": " + SMS_MESSAGES[status]


def application_otp_available():
    from application_phone import available
    return available()


def portal_url(page):
    base = (getenv("APP_BASE_URL", "").strip() or mailer._get_app_base_url()).rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme == "https" and parsed.hostname and not any(
        (parsed.username, parsed.password, parsed.query, parsed.fragment, parsed.path)
    ):
        return base + "/" + page
    return ""


def deliver(app_id, status, *, received=False):
    result = {"sent": False, "sms": "skipped"}
    try:
        if getenv("PIGEM_PAUSE_NOTIFICATION_API", "") == "1":
            return result
        recipient = rpc("pigem_notification_recipient", app_id=app_id)
        if not recipient or status not in MESSAGES:
            return result
        notes = table("notifications", select="id", target_id="eq." + app_id,
                      event_key="like.application:" + app_id + ":" + status + ":*", order="id.desc", limit=1)
        if not notes:
            return result
        note = notes[0]["id"]
        channels = rpc("pigem_customer_channels", auth_user=recipient["auth_user"]) or {}
        title, message = MESSAGES[status]
        reference = recipient.get("reference") or ""
        needs_activation = received and not recipient["activated"]
        if needs_activation:
            title = "Activate Your Customer Account"
            message = "Your application was received. Use the account setup page to activate your Customer account."
        if reference:
            message += " Reference: " + reference + "."
        link = portal_url("activate.html" if needs_activation else "login.html")
        body = message + (("\n" + link) if link else "")
        if recipient["email"] and (channels.get("email", True) or needs_activation):
            if rpc("pigem_delivery_record", note_id=note, medium="email", outcome="processing"):
                try:
                    result["sent"] = mailer.send(
                        to=recipient["email"], subject="PIGEM - " + title, message=body,
                        payload={"portal_url": link, "cta_label": "Activate your account" if needs_activation else "Open Customer Portal"}
                    ).get("sent") is True
                except Exception:
                    result["sent"] = False
                finally:
                    rpc("pigem_delivery_record", note_id=note, medium="email",
                        outcome="accepted" if result["sent"] else "failed")
        mode = sms_mode()
        if channels.get("sms") and channels.get("phone") and mode in {"iprog", "simulated"}:
            if rpc("pigem_delivery_record", note_id=note, medium="sms", outcome="processing"):
                if mode == "simulated":
                    rpc("pigem_delivery_record", note_id=note, medium="sms", outcome="simulated")
                    result["sms"] = "simulated"
                    return result
                category = "Activation Required" if needs_activation else status
                text = sms_body(category, reference)
                if link and getenv("PIGEM_SMS_INCLUDE_LINK", "") == "1":
                    text += " " + link
                outcome, identifier = "failed", None
                masked = None
                try:
                    number = phone_number(channels["phone"])
                    masked = "••••" + number[-4:]
                    identifier = iprog.send(number, text)
                    outcome = "accepted"
                except (HTTPException, iprog.ProviderError):
                    pass
                result["sms"] = outcome
                rpc("pigem_record_sms_provider", note_id=note, outcome=outcome, message_key=identifier,
                    notice_type=category, masked=masked)
    except Exception:
        return result
    return result


@router.post("/resubmitted/{app_id}")
def notify_resubmission(app_id: str, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "customer" or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", app_id):
        raise HTTPException(403, "Customer sign-in required.")
    application = access.application_for(actor, app_id)
    return deliver(application["id"], "Resubmitted")


def phone_enabled():
    return (getenv("PIGEM_PHONE_AUTH_ENABLED", "").strip() == "1" and sms_mode() == "iprog"
            and iprog.configured() and bool(getenv("SUPABASE_SEND_SMS_HOOK_SECRET", "").strip()))


def require_phone_enabled():
    if not phone_enabled():
        raise HTTPException(503, "Mobile recovery is currently unavailable.")


def current_customer(request):
    user = access.verified_auth_user(request.headers.get("authorization"))
    if access.actor_for_user(user).role != "customer":
        raise HTTPException(403, "Customer sign-in required.")
    return user


class Preferences(BaseModel):
    email: bool
    sms: bool


@router.get("/preferences")
def preferences(request: Request):
    user = current_customer(request)
    return rpc("pigem_customer_channels", auth_user=user["id"])


@router.post("/preferences")
def change_preferences(data: Preferences, request: Request):
    user = current_customer(request)
    return rpc("pigem_customer_channels", auth_user=user["id"], prefs=data.model_dump())


class PhoneChange(BaseModel):
    phone: str = Field(max_length=40)
    password: str = Field(max_length=250)


@router.post("/phone/change", status_code=204)
def start_phone_change(data: PhoneChange, request: Request):
    require_phone_enabled()
    user = current_customer(request)
    phone = phone_number(data.phone)
    response = access.auth_request("token", {"email": user["email"], "password": data.password},
                                   {"grant_type": "password"})
    if not response.is_success or response.json().get("user", {}).get("id") != user["id"]:
        raise HTTPException(403, "Your current password could not be verified.")
    if not rpc("pigem_reserve_phone", auth_user=user["id"], number=phone):
        raise HTTPException(409, "This number could not be registered. Try again later.")
    base, _ = access.service_settings()
    headers = {"apikey": getenv("SUPABASE_ANON_KEY", ""), "Authorization": request.headers["authorization"]}
    try:
        response = httpx.put(base + "/auth/v1/user", json={"phone": phone}, headers=headers, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(503, "Phone verification is unavailable.") from None
    if not response.is_success:
        raise HTTPException(429 if response.status_code == 429 else 422, "A verification code could not be sent.")


class PhoneRecovery(BaseModel):
    phone: str = Field(max_length=40)
    captcha: str = Field(max_length=8192)
    code: str | None = Field(default=None, pattern=r"^[0-9]{6,10}$")
    password: str | None = Field(default=None, max_length=250)


@router.post("/phone/recovery")
def phone_recovery(data: PhoneRecovery):
    require_phone_enabled()
    phone = phone_number(data.phone)
    if access.verify_recaptcha(data.captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check.")
    step = "send" if data.code is None else "verify"
    if not rpc("pigem_phone_recovery_attempt", number=phone, step=step):
        raise HTTPException(429, "Please wait before trying again.")
    owner = rpc("pigem_phone_account", number=phone)
    if data.code is None:
        if owner:
            try:
                access.auth_request("otp", {"phone": phone, "create_user": False, "channel": "sms"})
            except HTTPException:
                pass
        return {"message": "If eligible, this number will receive a code."}
    if not data.password or not re.fullmatch(r"(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,250}", data.password):
        raise HTTPException(422, "Check your verification code and password requirements.")
    if not owner:
        raise HTTPException(422, "The verification code could not be used.")
    response = access.auth_request("verify", {"phone": phone, "token": data.code, "type": "sms"})
    if not response.is_success:
        raise HTTPException(422, "The verification code could not be used.")
    verified = response.json()
    current = verified.get("user", {})
    if (not current.get("id") or not compare_digest(current["id"], owner)
            or not current.get("phone_confirmed_at") or rpc("pigem_phone_account", number=phone) != owner
            or not verified.get("access_token")):
        raise HTTPException(422, "The verification code could not be used.")
    base, _ = access.service_settings()
    headers = {"apikey": getenv("SUPABASE_ANON_KEY", ""), "Authorization": "Bearer " + verified["access_token"]}
    try:
        changed = httpx.put(base + "/auth/v1/user", json={"password": data.password}, headers=headers, timeout=10)
        if changed.is_success:
            try:
                httpx.post(base + "/auth/v1/logout", params={"scope": "global"}, headers=headers, timeout=8)
            except httpx.HTTPError:
                pass
    except httpx.HTTPError:
        raise HTTPException(503, "Password update is unavailable.") from None
    if not changed.is_success:
        raise HTTPException(422, "The password could not be updated. Use a new code and a different password.")
    try:
        rpc("pigem_account_security_notice", auth_user=owner, reason="phone_recovery")
    except HTTPException:
        pass
    return {"message": "Password updated. Sign in using your new password."}
