"""Customer notifications (Gmail and SMS) and verified Customer phone recovery."""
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

# Channel rules (one place):
#   In-app notice: every event (rows in public.notifications, written by the database).
#   Gmail: every notice - application received, screening correction requests, status changes,
#          announcements, offers, account and password recovery.
#   SMS:   only the mobile verification code, correction requests (minor rejection) and the final
#          result (Approved, or a major rejection). Always sent to the verified mobile; Textbee allows
#          50 SMS a day and 300 a month.
# Status emails and SMS go to applications that have an owner (a Customer account). An application
# without an owner gets its emails from the ownership queue (received, reminders, screening correction).
# The customer sees three statuses: Processing, Approved and Rejected.
SMS_MESSAGES = {
    "Approved": "PIGEM: Your application was approved. Sign in for the next steps.",
    "Correction": "PIGEM: Your application needs a correction. Sign in, open it and choose Correct and resubmit.",
    "Rejected": "PIGEM: Your application was not approved and cannot be corrected. Sign in to see the reason.",
}


def sms_message(status, recipient):
    """SMS text for a status notice, or "" when this event has no SMS."""
    if status == "Rejected":
        return SMS_MESSAGES["Correction" if recipient.get("rejection_level") == "minor" else "Rejected"]
    return SMS_MESSAGES.get(status, "")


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


def masked_reference(reference):
    """Show only the last 4 characters of a reference number."""
    return "PIGEM-••••-" + reference[-4:] if len(reference or "") > 10 else "••••"


def safe_text(text):
    """Hide long digit runs (such as an ID number) in staff-written text; keep the last 4 digits."""
    return re.sub(r"[0-9]{6,}", lambda match: "••••" + match.group()[-4:], str(text or "")).strip()


def status_email(status, recipient):
    """Return (title, message) for an application status email."""
    reference = masked_reference(recipient.get("reference") or "")
    name = recipient.get("first_name") or "Customer"
    greeting = "Hello " + name + ","
    if status == "Pending Review":
        return ("Application received",
                greeting + "\nWe received your internet application " + reference + ". It is now Processing."
                "\nSign in to your PIGEM account to follow its progress.")
    if status == "Resubmitted":
        return ("Corrections received",
                greeting + "\nThank you. We received the corrections for application " + reference + "."
                "\nIt is Processing again. Sign in to follow its progress.")
    if status == "Approved":
        return ("Application approved",
                greeting + "\nGood news! Your application " + reference + " was approved by the provider."
                "\nSign in to see the next steps, and please keep your phone available for the installation schedule.")
    reason = safe_text(recipient.get("rejection_reason")) or "Please sign in to see the reason."
    if recipient.get("rejection_level") == "minor":
        return ("Your application needs a correction",
                greeting + "\nYour application " + reference + " needs a correction before it can continue."
                "\nReason: " + reason +
                "\nPlease sign in, open the application and choose Correct and resubmit.")
    return ("Application not approved",
            greeting + "\nWe are sorry. Your application " + reference + " was not approved."
            "\nReason: " + reason +
            "\nThis application cannot be corrected. You are welcome to send a new application.")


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


def send_recorded_email(note, **email):
    """Send one email for an outbox notice and record the result, so it is never sent twice."""
    if not rpc("pigem_delivery_record", note_id=note, medium="email", outcome="processing"):
        return False
    sent, delivery_unknown = False, True
    try:
        result = mailer.send(**email)
        sent = result.get("sent") is True
        delivery_unknown = result.get("delivery_unknown") is True
    except Exception:
        delivery_unknown = False
    if not delivery_unknown:
        rpc("pigem_delivery_record", note_id=note, medium="email", outcome="accepted" if sent else "failed")
    return sent


def deliver_queued(app_id, status, note):
    """Gmail for every status notice; SMS for correction requests and final results (always on)."""
    result = {"sent": False, "sms": "skipped"}
    recipient = rpc("pigem_notification_recipient", app_id=app_id)
    if not recipient or status not in ("Pending Review", "Resubmitted", "Approved", "Rejected"):
        return result
    channels = rpc("pigem_customer_channels", auth_user=recipient["auth_user"]) or {}
    if recipient["email"]:  # Gmail is always on for application notices
        title, message = status_email(status, recipient)
        result["sent"] = send_recorded_email(note, to=recipient["email"], subject="PIGEM - " + title,
                                             message=message, button_label="Open my PIGEM account",
                                             button_url=portal_url("login.html"))
    text = sms_message(status, recipient)
    if text and channels.get("phone") and sms_mode() == "textbee":
        if rpc("pigem_delivery_record", note_id=note, medium="sms", outcome="processing"):
            outcome = "failed"
            try:
                send_textbee("notice-" + str(note), "notification", phone_number(channels["phone"]), text)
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


def deliver_admin_alert(note):
    """Email the Admin the text of an in-app alert (used for the daily SMS-low warning)."""
    notice = rpc("pigem_get_notification_content", note_id=note)
    address = rpc("pigem_admin_alert_email")
    if not notice or not address:
        return False
    return send_recorded_email(note, to=address, subject="PIGEM - " + notice["title"], message=notice["message"],
                               button_label="Open SMS settings", button_url=portal_url("admin.html"),
                               internal=True)


def deliver_customer_notice(note, button_label, page):
    """Email a customer the text of an in-app announcement or offer."""
    notice = rpc("pigem_customer_notice_email", note_id=note)
    if not notice or not notice.get("email"):
        return False
    return send_recorded_email(note, to=notice["email"], subject="PIGEM - " + notice["title"],
                               message=notice["message"], button_label=button_label,
                               button_url=portal_url(page))


def send_ownership_email(work):
    """Email for an application with no owner yet: step 1 = received, steps 2-3 = reminders,
    kind "correction" = the screening found that a photo is not an ID."""
    reference = masked_reference(work.get("reference") or "")
    if work.get("kind") == "correction":
        reason = safe_text(work.get("reason")) or "A photo you uploaded does not show an accepted ID."
        message = ("Your PIGEM internet application " + reference + " needs a new ID photo."
                   "\nReason: " + reason +
                   "\nRegister or sign in with this same Gmail address, open the application, choose Correct and resubmit,"
                   " and upload a clear photo of an accepted ID.")
        result = mailer.send(to=work.get("email") or "", subject="PIGEM - Your application needs a correction",
                             message=message, button_label="Register or sign in", button_url=portal_url("login.html"))
        return result.get("sent") is True
    if work.get("step") == 1:
        title = "Application received"
        message = "Thank you for applying. We received your PIGEM internet application " + reference + "."
    else:
        title = "Reminder: connect your application"
        message = "Your PIGEM internet application " + reference + " is still waiting for you."
    message += ("\nThis application is not yet connected to a PIGEM customer account."
                "\nRegister or sign in with this same Gmail address to follow its progress.")
    result = mailer.send(to=work.get("email") or "", subject="PIGEM - " + title, message=message,
                         button_label="Register or sign in", button_url=portal_url("login.html"))
    return result.get("sent") is True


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
    offers: bool | None = None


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


def _offers_choice(user, value=None):
    """Read or change users.agree_offers ("Send me PIGEM offers") for this customer."""
    profile_id = access.actor_for_user(user).profile_id
    if value is not None:
        access.service_json("PATCH", "/rest/v1/users", params={"id": "eq." + profile_id},
                            json={"agree_offers": value})
    rows = access.service_json("GET", "/rest/v1/users", params={"select": "agree_offers", "id": "eq." + profile_id})
    return bool(rows and rows[0].get("agree_offers"))


@router.get("/preferences")
def preferences(request: Request):
    user = current_customer(request)
    result = rpc("pigem_customer_channels", auth_user=user["id"])
    return {**(result or {}), "offers": _offers_choice(user)}


@router.post("/preferences")
def change_preferences(data: Preferences, request: Request):
    user = current_customer(request)
    result = rpc("pigem_customer_channels", auth_user=user["id"], prefs={"email": data.email, "sms": data.sms})
    offers = _offers_choice(user, data.offers)
    return {**(result or {}), "offers": offers}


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
        raise HTTPException(403, "Wrong password. Enter the password you use to sign in to PIGEM.")
    if not rpc("pigem_reserve_phone", auth_user=user["id"], number=phone):
        raise HTTPException(409, "This mobile number is used by another account or is being verified there. "
                                 "Use a different number, or try again after 10 minutes.")
    base, _ = access.service_settings()
    headers = {"apikey": getenv("SUPABASE_ANON_KEY", ""), "Authorization": request.headers["authorization"]}
    try:
        response = httpx.put(base + "/auth/v1/user", json={"phone": phone}, headers=headers, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(503, "Phone verification is unavailable. Try again in a minute.") from None
    if response.status_code == 429:
        raise HTTPException(429, "A code was sent a moment ago. Wait 1 minute before asking for a new one.")
    if not response.is_success:
        print(f"phone_change send failed status={response.status_code}")
        raise HTTPException(422, "The SMS code could not be sent. Check the number and try again in a minute.")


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
