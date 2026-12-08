"""Optional notifications and verified Customer phone recovery."""
import re
from os import getenv
from hmac import compare_digest
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access
import textbee
import mailer
from site_content import rpc, table

router = APIRouter(prefix="/api/communication")
MESSAGES = {
    "Pending Review": ("New Application Received", "Your internet service application has been received. Sign in to check its status."),
    "Application Linked": ("Application Successfully Linked", "Your submitted application is now in My Applications."),
    "Account Created": ("Customer Account Created", "Your PIGEM Customer account is ready. Verify your contacts before using them for recovery."),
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
    value = getenv("PIGEM_SMS_MODE", "off").strip().lower()
    if value == "simulated" and getenv("VERCEL_ENV") != "production":
        return value
    return "textbee" if value == "textbee" else "off"


SMS_MESSAGES = {
    "Pending Review": "We received your application.",
    "Application Linked": "Your application is now in My Applications.",
    "Account Created": "Your Customer account is ready.",
    "Activation Required": "Set up your Customer account using the activation email.",
    "Needs Correction": "Sign in to see what needs correction.",
    "Resubmitted": "We received your updated application.",
    "Encoding": "Your application is with the provider.",
    "Approved": "Your application was approved. Sign in for next steps.",
    "Rejected": "A decision is available. Sign in for instructions.",
}


def sms_body(status, reference):
    return ("PIGEM " + reference if reference else "PIGEM") + ": " + SMS_MESSAGES[status]


def send_textbee(key, purpose, number, message, *, hook=False):
    _, _, _, daily, monthly = textbee.settings()
    if not rpc("pigem_textbee_reserve", attempt_key=key, purpose=purpose,
               masked="****" + number[-4:], daily_limit=daily, monthly_limit=monthly):
        raise textbee.GatewayError("local_limit_or_duplicate")
    try:
        response = textbee.send(number, message, send_key=key, hook=hook)
    except textbee.GatewayError as error:
        rpc("pigem_textbee_result", attempt_key=key, batch_key=None,
            outcome="unknown" if error.reason == "acceptance_unknown" else "failed", reason=error.reason)
        raise
    rpc("pigem_textbee_result", attempt_key=key, batch_key=response["batch"],
        outcome="accepted", reason=response["warning"])


def portal_url(page):
    base = (getenv("APP_BASE_URL", "").strip() or mailer._get_app_base_url()).rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme == "https" and parsed.hostname and not any(
        (parsed.username, parsed.password, parsed.query, parsed.fragment, parsed.path)
    ):
        return base + "/" + page
    return ""


def deliver_queued(app_id, status, note):
    result = {"sent": False, "sms": "skipped"}
    recipient = rpc("pigem_notification_recipient", app_id=app_id)
    if not recipient or status not in MESSAGES:
        return result
    channels = rpc("pigem_customer_channels", auth_user=recipient["auth_user"]) or {}
    title, message = MESSAGES[status]
    reference = recipient.get("reference") or ""
    needs_activation = status == "Pending Review" and not recipient["activated"]
    if needs_activation:
        title = "Activate Your Customer Account"
        message = "Your application was received. Use the account setup page to activate your Customer account."
    if reference:
        message += " Reference: " + ("PIGEM-••••-" + reference[-4:] if len(reference) > 10 else "••••") + "."
    link = portal_url("activate.html" if needs_activation else "login.html")
    body = message + (("\n" + link) if link else "")
    if recipient["email"] and (channels.get("email", True) or needs_activation):
        if rpc("pigem_delivery_record", note_id=note, medium="email", outcome="processing"):
            delivery_unknown = True
            try:
                email = mailer.send(
                    to=recipient["email"], subject="PIGEM - " + title, message=body,
                    payload={"portal_url": link, "cta_label": "Activate your account" if needs_activation else "Open Customer Portal"}
                )
                result["sent"] = email.get("sent") is True
                delivery_unknown = email.get("delivery_unknown") is True
            except Exception:
                result["sent"] = False
            if not delivery_unknown:
                rpc("pigem_delivery_record", note_id=note, medium="email",
                    outcome="accepted" if result["sent"] else "failed")
    mode = sms_mode()
    if status in ("Needs Correction", "Approved", "Rejected") and channels.get("sms") and channels.get("phone") and mode == "textbee":
        if rpc("pigem_delivery_record", note_id=note, medium="sms", outcome="processing"):
            outcome = "failed"
            try:
                number = phone_number(channels["phone"])
                message = sms_body(status, "")
                send_textbee("notice-" + str(note), "notification", number, message)
                outcome = "accepted"
            except textbee.GatewayError as error:
                if error.reason == "acceptance_unknown":
                    result["sms"] = "unknown"
                    return result
            except HTTPException:
                pass
            rpc("pigem_delivery_record", note_id=note, medium="sms", outcome=outcome)
            result["sms"] = outcome
    return result


def process_next_notification():
    if getenv("PIGEM_PAUSE_NOTIFICATION_API", "") == "1":
        return False
    work = rpc("pigem_claim_notification_outbox")
    if not work:
        return False
    deliver_queued(work["app_id"], work["status"], work["note_id"])
    return bool(rpc("pigem_finish_notification_outbox", note_id=work["note_id"], attempt=work["attempt"]))


@router.post("/resubmitted/{app_id}")
def notify_resubmission(app_id: str, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "customer" or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", app_id):
        raise HTTPException(403, "Customer sign-in required.")
    access.application_for(actor, app_id)
    return {"queued": True}


def phone_enabled():
    return (getenv("PIGEM_PHONE_AUTH_ENABLED", "").strip() == "1" and sms_mode() == "textbee"
            and textbee.configured() and bool(getenv("SUPABASE_SEND_SMS_HOOK_SECRET", "").strip()))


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


class Reminder(BaseModel):
    choice: str = Field(pattern=r"^(later|dismissed|never)$")


@router.get("/contact-status")
def contact_status(request: Request):
    user = current_customer(request)
    guest_contact = rpc("pigem_independent_email", target=user["id"])
    email = user.get("email") or ""
    verified_email = bool(guest_contact.get("verified")) if guest_contact else bool(
        email and not email.endswith("@customer.pigem.invalid") and user.get("email_confirmed_at"))
    verified_phone = bool((rpc("pigem_customer_channels", auth_user=user["id"]) or {}).get("phone"))
    return {"reminder": rpc("pigem_contact_reminder", account_id=user["id"]),
            "email": "verified" if verified_email else "verification pending" if
                     (guest_contact or {}).get("pending") or user.get("new_email") else
                     "unverified" if guest_contact or email else "not added",
            "phone": "verified" if verified_phone else "verification pending" if user.get("new_phone") else
                     "unverified" if user.get("phone") or guest_contact else "not added",
            "overall": ("Fully Verified" if verified_email and verified_phone else
                        "Partially Verified" if verified_email or verified_phone else "Unverified"),
            "phone_available": phone_enabled(),
            "independent_email": guest_contact is not None}


@router.post("/contact-reminder")
def contact_reminder(data: Reminder, request: Request):
    user = current_customer(request)
    return {"reminder": rpc("pigem_contact_reminder", account_id=user["id"], choice=data.choice)}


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
    if not data.password or len(data.password.encode()) > 72 or not re.fullmatch(
        r"(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,72}", data.password
    ):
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
    token = verified["access_token"]
    try:
        if not access.end_auth_sessions(token, "others"):
            raise HTTPException(503, "Could not end existing sessions. Request a new code.")
        if rpc("pigem_phone_account", number=phone) != owner:
            raise HTTPException(422, "The verification code could not be used.")
        access.change_auth_password(token, data.password)
    finally:
        access.end_auth_sessions(token, "global")
    try:
        rpc("pigem_account_security_notice", auth_user=owner, reason="phone_recovery")
    except HTTPException:
        pass
    return {"message": "Password updated. Sign in using your new password."}
