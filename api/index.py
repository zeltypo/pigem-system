from hmac import compare_digest
from uuid import UUID, uuid4
from os import getenv
from datetime import datetime, timezone
import json
import secrets
import re
from urllib.parse import quote, unquote
from pathlib import Path
import sys
from typing import Any, Dict, Optional

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, RedirectResponse, JSONResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

_API_DIRECTORY = str(Path(__file__).resolve().parent)
if _API_DIRECTORY not in sys.path:
    sys.path.insert(0, _API_DIRECTORY)

import screening
import extraction
import enhancement
import mailer
import openai_client
import screening_queue
import notifications_worker
import phone_transfer
import access
import applications
import communications
import site_content
import offers
import sms_admin
import verified_contacts
import selftest

app = FastAPI(title="PIGEM Cloud IDP Screening & Notification API")
app.include_router(phone_transfer.router)
app.include_router(site_content.router)
app.include_router(offers.router)
app.include_router(communications.router)
app.include_router(sms_admin.router)
app.include_router(verified_contacts.router)
app.include_router(selftest.router)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Check the information and try again."})


class StaffAccount(BaseModel):
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,30}$")
    name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=72)
    role: str


class StaffPassword(BaseModel):
    profile_id: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=8, max_length=72)


@app.post("/api/account/staff-password")
def reset_staff_password(data: StaffPassword, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"admin", "manager"}:
        raise HTTPException(403, "Admin or Manager sign-in required.")
    if len(data.password.encode()) > 72:
        raise HTTPException(422, "Password is too long.")
    if actor.role == "manager":
        # A Manager may reset Agent passwords only.
        target = access.service_json("GET", "/rest/v1/users", params={
            "select": "id", "id": "eq." + data.profile_id, "role": "eq.agent", "limit": "1"})
        if not target:
            raise HTTPException(403, "A Manager can reset Agent passwords only.")
    auth_id = access.service_json("POST", "/rest/v1/rpc/pigem_staff_auth_id",
                                  json={"profile_key": data.profile_id})
    if not auth_id:
        raise HTTPException(404, "Staff account unavailable.")
    base, headers = access.service_settings()
    try:
        response = httpx.put(base + f"/auth/v1/admin/users/{auth_id}", headers=headers, timeout=12,
                             json={"password": data.password})
    except httpx.HTTPError:
        raise HTTPException(503, "Supabase Auth could not be reached. Try again.") from None
    if response.status_code >= 400:
        print(f"auth update_password status={response.status_code} body={response.text[:300]}", flush=True)
        raise HTTPException(422, "Supabase refused this password. Choose a longer, less common password.")
    return {"updated": True}


def _strong_password(password):
    """At least 8 characters with a lowercase and uppercase letter, a number and a symbol."""
    return len(password) >= 8 and len(password.encode()) <= 72 and all(
        any(check(character) for character in password)
        for check in (str.islower, str.isupper, str.isdigit, lambda char: not char.isalnum() and not char.isspace()))


@app.post("/api/account/staff", status_code=201)
def create_staff(data: StaffAccount, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if not ((actor.role == "admin" and data.role in ("agent", "manager"))
            or (actor.role == "manager" and data.role == "agent")):
        raise HTTPException(403, "Staff provisioning is unavailable for this account.")
    if not data.name.strip() or not _strong_password(data.password):
        raise HTTPException(422, "Enter a name and a strong staff password.")
    if access.identity_for(data.username, "staff"):
        raise HTTPException(409, "That username is already in use.")
    # Staff sign in with a username, so their login email is a private placeholder.
    email = f"{uuid4().hex}@staff.pigem.invalid"
    user = _create_auth_user(email, data.password)
    try:
        return access.service_json("POST", "/rest/v1/rpc/pigem_bind_staff", json={
            "auth_user": user["id"], "staff_username": data.username,
            "staff_name": data.name.strip(), "staff_role": data.role,
        })
    except HTTPException as error:
        # Do not leave a login without a PIGEM account behind.
        try:
            access.service_json("DELETE", f"/auth/v1/admin/users/{user['id']}")
        except HTTPException:
            pass
        if error.status_code == 409:
            raise HTTPException(409, "That username is already in use.") from None
        raise


AUTH_MESSAGES = {
    "weak_password": "Supabase refused this password as too weak or too common. Choose a longer, less common password.",
    "email_address_invalid": "Supabase refused the staff login email. Tell the developer (see the Vercel log).",
    "email_exists": "That login already exists. Try again.",
    "over_request_rate_limit": "Too many accounts were created just now. Wait a minute and try again.",
}


def _create_auth_user(email, password, messages=None):
    """Create the Supabase Auth login and explain any refusal in plain words."""
    base, headers = access.service_settings()
    try:
        response = httpx.post(base + "/auth/v1/admin/users", headers=headers, timeout=12,
                              json={"email": email, "password": password, "email_confirm": True})
    except httpx.HTTPError:
        raise HTTPException(503, "Supabase Auth could not be reached. Try again.") from None
    if response.status_code < 400:
        return response.json()
    try:
        error = response.json()
    except ValueError:
        error = {}
    code = str(error.get("error_code") or error.get("code") or "")
    message = str(error.get("msg") or error.get("message") or "")[:300]
    print(f"auth create_user status={response.status_code} code={code} message={message}", flush=True)
    raise HTTPException(422, (messages or {}).get(code) or AUTH_MESSAGES.get(code) or ("Supabase Auth refused the account: " + message
                                                         if message else "Supabase Auth refused the account."))


class ReferralLinkRequest(BaseModel):
    pass


class ReferralApproveRequest(BaseModel):
    code: str = Field(pattern=r"^REF-[A-Z0-9]{10,}$")


class InvitationCreateRequest(BaseModel):
    email: str = Field(max_length=254)
    name: str = Field(max_length=200)


class InvitationActionRequest(BaseModel):
    code: str = Field(pattern=r"^INV-[A-Z0-9]{10,}$")


class InvitationRegisterRequest(BaseModel):
    code: str = Field(pattern=r"^INV-[A-Z0-9]{10,}$")
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,30}$")
    password: str = Field(min_length=8, max_length=72)


class InvitationDeclineRequest(BaseModel):
    code: str = Field(pattern=r"^INV-[A-Z0-9]{10,}$")
    reason: str = Field(max_length=60)
    remark: str = Field(default="", max_length=300)


DECLINE_REASONS = ["I am not interested", "Wrong person or email", "I already have an account", "Other"]
INVITE_STATES = {"pending": "sent", "accepted": "registered"}


def _email_invitation(code, email):
    """Email the one-time agent registration link. Returns True only when the email was sent."""
    page = communications.portal_url("agent-register.html")
    if not page or not email:
        return False
    try:
        result = mailer.send(
            to=email, subject="PIGEM - Agent registration invitation",
            message="You were invited to join PIGEM as an agent.\n"
                    "Open the link below to choose your username and finish registering. "
                    "The link works once and expires in 7 days.\n"
                    "If this invitation is not for you, you can decline it on the same page.",
            button_label="Register as a PIGEM agent", button_url=page + "?invite=" + code)
        return result.get("sent") is True
    except Exception:
        return False


@app.post("/api/agent/referral-link", status_code=201)
def create_referral_link(data: ReferralLinkRequest, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "agent":
        raise HTTPException(403, "Agent sign-in required.")
    result = access.user_rpc(request.headers.get("authorization"), "pigem_request_referral")
    if not result:
        raise HTTPException(409, "Could not create referral link.")
    return result


@app.post("/api/agent/referral-link/approve")
def approve_referral_link(data: ReferralApproveRequest, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    approved = access.user_rpc(request.headers.get("authorization"), "pigem_approve_referral", {"referral_code": data.code})
    if not approved:
        raise HTTPException(404, "Referral link not found or already approved.")
    return {"approved": True}


@app.get("/api/agent/referral-links")
def list_referral_links(request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"agent", "manager", "admin"}:
        raise HTTPException(403, "Staff sign-in required.")
    response.headers["Cache-Control"] = "no-store"
    if actor.role == "agent":
        params = {"link_type": "eq.referral", "agent_id": f"eq.{actor.profile_id}", "order": "created_at.desc"}
    else:
        params = {"link_type": "eq.referral", "order": "created_at.desc"}
    rows = access.service_json("GET", "/rest/v1/agent_links", params=params)
    return {"data": rows or []}


@app.post("/api/agent/registration-link", status_code=201)
def create_invitation_link(data: InvitationCreateRequest, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    email = data.email.strip().lower()
    if not re.fullmatch(r"[a-z0-9.]+@gmail\.com", email):
        raise HTTPException(422, "Enter a valid Gmail address.")
    name = data.name.strip()
    if not name:
        raise HTTPException(422, "Enter the invitee's name.")
    result = access.user_rpc(request.headers.get("authorization"), "pigem_create_invitation", {
        "invited_email": email, "invited_name": name,
    })
    if not result:
        raise HTTPException(409, "Could not create invitation link.")
    return {**result, "emailed": _email_invitation(result.get("code"), email)}


@app.post("/api/agent/registration-link/resend")
def resend_invitation_link(data: InvitationActionRequest, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    resent = access.user_rpc(request.headers.get("authorization"), "pigem_resend_invitation", {"invitation_code": data.code})
    if not resent:
        raise HTTPException(404, "Invitation link not found or not pending.")
    rows = access.service_json("GET", "/rest/v1/agent_links", params={
        "code": f"eq.{data.code}", "link_type": "eq.invitation", "select": "invited_email", "limit": 1})
    email = rows[0].get("invited_email") if rows else ""
    return {"resent": True, "emailed": _email_invitation(data.code, email)}


@app.post("/api/agent/registration-link/revoke")
def revoke_invitation_link(data: InvitationActionRequest, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    revoked = access.user_rpc(request.headers.get("authorization"), "pigem_revoke_invitation", {"invitation_code": data.code})
    if not revoked:
        raise HTTPException(404, "Invitation link not found or not pending.")
    return {"revoked": True}


INVITE_CLOSED = {
    "accepted": "This registration link was already used. Sign in on the Staff login with your username.",
    "declined": "This invitation was declined. Ask the Manager for a new link if this was a mistake.",
    "revoked": "This registration link was cancelled by the Manager. Ask the Manager for a new link.",
    "expired": "This registration link has expired. Ask the Manager to resend it.",
}


def _invitation(code):
    """The invitation behind a registration link, with its state: pending, accepted, declined, revoked or expired.
    The link is a long random code sent only to the invited Gmail, so holding it proves that Gmail."""
    if not re.fullmatch(r"INV-[A-Z0-9]{10,}", code or ""):
        raise HTTPException(404, "This registration link is not valid. Open the link from the invitation email.")
    rows = access.service_json("GET", "/rest/v1/agent_links", params={
        "code": f"eq.{code}", "link_type": "eq.invitation", "limit": 1,
        "select": "id,invited_email,invited_name,invite_status,expires_at"})
    if not rows:
        raise HTTPException(404, "This registration link is not valid. Open the link from the invitation email.")
    inv = rows[0]
    state = inv.get("invite_status") or "pending"
    expires = inv.get("expires_at")
    if state == "pending" and expires and datetime.fromisoformat(expires.replace("Z", "+00:00")) < datetime.now(timezone.utc):
        state = "expired"
    return inv, state


@app.get("/api/agent/invitation")
def check_invitation(code: str, response: Response):
    """Public: the registration page checks its link before showing the form."""
    response.headers["Cache-Control"] = "no-store"
    inv, state = _invitation(code.strip().upper())
    name, _, domain = (inv.get("invited_email") or "").partition("@")
    return {"state": state, "message": INVITE_CLOSED.get(state, ""), "name": inv.get("invited_name") or "",
            "email": (name[:2] + "***@" + domain) if domain else ""}


@app.post("/api/agent/invitation/register", status_code=201)
def register_from_invitation(data: InvitationRegisterRequest):
    """Public: the invited person picks a username and password; the account signs in with the username."""
    inv, state = _invitation(data.code)
    if state != "pending":
        raise HTTPException(409, INVITE_CLOSED.get(state, "This registration link can no longer be used."))
    if not _strong_password(data.password):
        raise HTTPException(422, "Use at least 8 characters with uppercase, lowercase, a number and a symbol.")
    if access.identity_for(data.username, "staff"):
        raise HTTPException(409, "That username is already in use.")
    user = _create_auth_user(inv["invited_email"], data.password, {
        "email_exists": "This Gmail already has a PIGEM sign-in. Ask the Manager to invite a different Gmail."})
    try:
        return access.service_json("POST", "/rest/v1/rpc/pigem_bind_invitation", json={
            "auth_user": user["id"], "invitation_id": inv["id"],
            "staff_username": data.username, "staff_name": inv.get("invited_name") or data.username,
        })
    except HTTPException:
        # Do not leave a login without a PIGEM account behind.
        try:
            access.service_json("DELETE", f"/auth/v1/admin/users/{user['id']}")
        except HTTPException:
            pass
        raise


@app.get("/api/agent/registration-links")
def list_invitation_links(request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    response.headers["Cache-Control"] = "no-store"
    params = {"link_type": "eq.invitation", "order": "created_at.desc"}
    rows = access.service_json("GET", "/rest/v1/agent_links", params=params) or []
    now = datetime.now(timezone.utc)
    for row in rows:
        # state for the screen: sent, registered, declined (+ decline_reason), expired or revoked
        status = row.get("invite_status") or "pending"
        expires = row.get("expires_at")
        if status == "pending" and expires and datetime.fromisoformat(expires.replace("Z", "+00:00")) < now:
            status = "expired"
        row["state"] = INVITE_STATES.get(status, status)
    return {"data": rows}


@app.post("/api/agent/invitation/decline")
def decline_invitation(data: InvitationDeclineRequest):
    """Public: the invited person declines the registration link, with a reason."""
    if data.reason not in DECLINE_REASONS:
        raise HTTPException(422, "Choose a reason from the list.")
    remark = site_content.clean_text(data.remark, 300)
    reason = data.reason + (": " + remark if remark else "")
    if not access.service_json("POST", "/rest/v1/rpc/pigem_decline_invitation",
                               json={"invitation_code": data.code, "reason": reason}):
        raise HTTPException(404, "Invitation not found or no longer pending.")
    return {"declined": True}


@app.get("/api/agent/referral-attribution")
def get_referral_attribution(request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"agent", "manager", "admin"}:
        raise HTTPException(403, "Staff sign-in required.")
    response.headers["Cache-Control"] = "no-store"
    if actor.role == "agent":
        agent_filter = f"agent_id=eq.{actor.profile_id}"
    else:
        agent_filter = ""
    referral_links = access.service_json("GET", "/rest/v1/agent_links", params={
        "link_type": "eq.referral",
        "order": "created_at.desc",
        **({"agent_id": f"eq.{actor.profile_id}"} if actor.role == "agent" else {})
    })
    applications_by_ref = access.service_json("GET", "/rest/v1/applications", params={
        "agent_link_code": "not.is.null",
        "agent_link_code": "like.REF-%",
        "select": "id,ref_no,agent_link_code,status,created_at,plan_name",
        "order": "created_at.desc",
        **({"agent_link_code": f"in.({','.join([l['code'] for l in referral_links])})"} if referral_links else {})
    }) if referral_links else []
    attribution = []
    for link in referral_links or []:
        link_apps = [a for a in applications_by_ref if a.get("agent_link_code") == link["code"]]
        attribution.append({
            "code": link["code"],
            "created_at": link["created_at"],
            "active": link["active"],
            "approved_at": link.get("approved_at"),
            "total_applications": len(link_apps),
            "by_status": {
                status: len([a for a in link_apps if a.get("status") == status])
                for status in ["Pending Review", "Under Agent Review", "Encoding", "Approved", "Rejected"]
            },
            "applications": link_apps[:20],
        })
    return {"attribution": attribution}


class ApplicationCodeRequest(BaseModel):
    email: str = Field(max_length=254)
    ticket: str = Field(max_length=200)


@app.post("/api/applications/code", status_code=204)
def send_application_code(data: ApplicationCodeRequest):
    applications.request_code(data.email, data.ticket)


class ApplicationSubmission(BaseModel):
    details: dict
    front: str = Field(max_length=150)
    back: Optional[str] = Field(default=None, max_length=150)
    form_version: int | None = Field(default=None, gt=0)
    custom_answers: dict = Field(default_factory=dict)
    additional_documents: dict[str, str] = Field(default_factory=dict)
    submission_key: UUID | None = None


@app.post("/api/applications")
def submit_application(request: Request, data: ApplicationSubmission):
    # The applicant is signed in either as a Customer or by the Gmail code from the Apply form.
    user = access.verified_auth_user(request.headers.get("authorization"))
    return applications.submit(user, data.details, data.front, data.back,
                               data.form_version, data.custom_answers, data.additional_documents,
                               submission_key=str(data.submission_key) if data.submission_key else None)


class ActivationRequest(BaseModel):
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,30}$")
    agree_offers: bool = False


class StaffRecoveryRequest(BaseModel):
    identifier: str = Field(min_length=1, max_length=200)
    note: str = Field(max_length=300)
    captcha: str = Field(max_length=8192)


@app.post("/api/account/staff-recovery", status_code=204)
def staff_recovery(data: StaffRecoveryRequest):
    if not access.verify_recaptcha(data.captcha).get("verified"):
        raise HTTPException(403, "Complete the security check.")
    access.service_json("POST", "/rest/v1/rpc/pigem_staff_recovery_request", json={
        "identifier": data.identifier.strip().lstrip("@"), "note": data.note.strip(),
    })


@app.post("/api/account/activate")
def activate_customer(data: ActivationRequest, request: Request):
    user = access.verified_auth_user(request.headers.get("authorization"))
    if not access.service_json("POST", "/rest/v1/rpc/pigem_activate_customer", json={
        "auth_user": user["id"], "chosen_username": data.username,
    }):
        raise HTTPException(409, "This Gmail address is already registered. Sign in instead.")
    # Connect every application that was submitted with this verified Gmail.
    attached = access.attach_applications(user["id"])
    if data.agree_offers:
        # The customer ticked "Send me PIGEM offers" on the Register page.
        profile = access.actor_for_user(user)
        access.service_json("PATCH", "/rest/v1/users", params={"id": "eq." + profile.profile_id},
                            json={"agree_offers": True})
    return {"activated": True, "attached": attached}


@app.get("/api/applications/{application_id}/customer-association")
def customer_association(application_id: str, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"agent", "manager"}:
        raise HTTPException(403, "Application access is unavailable.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id)
    response.headers["Cache-Control"] = "no-store"
    if not application["customer_id"]:
        return {"status": "Awaiting Account Setup"}
    return site_content.rpc("pigem_staff_customer_association", app_key=application_id) or {
        "status": "Account association unavailable",
    }


class ApplicationStatusUpdate(BaseModel):
    status: str
    assigned_agent: Optional[str] = None
    agent_remarks: Optional[str] = ""
    rejection_level: Optional[str] = None
    rejection_reason: Optional[str] = ""
    correction_fields: list = Field(default_factory=list)
    customer_instruction: Optional[str] = ""
    encoded: Optional[bool] = None
    provider_ref: Optional[str] = ""
    provider_remarks: Optional[str] = ""
    expected_updated_at: str


class StartEncodingRequest(BaseModel):
    pass


class ApproveApplicationRequest(BaseModel):
    provider_ref: str = Field(default="", max_length=200)
    provider_remarks: str = Field(default="", max_length=1000)


class RejectApplicationRequest(BaseModel):
    rejection_level: str = Field(pattern=r"^(minor|major)$")
    rejection_reason: str = Field(min_length=1, max_length=1000)
    correction_fields: list = Field(default_factory=list)


@app.get("/api/applications")
def list_applications(
    request: Request,
    response: Response,
    status: Optional[str] = None,
    search: Optional[str] = None,
    assigned_agent: Optional[str] = None,
    agent_id: Optional[str] = None,
    agent_link_code: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    page: int = 1,
    limit: int = 20,
):
    actor = access.verified_actor(request.headers.get("authorization"))
    response.headers["Cache-Control"] = "no-store"

    if limit < 1 or limit > 100:
        limit = 20
    if page < 1:
        page = 1
    offset = (page - 1) * limit

    select_fields = "id,ref_no,reference_no,customer_id,agent_id,agent_link_code,assigned_agent,plan,plan_id,plan_name,full_name,customer_name,first_name,middle_name,last_name,birth_date,phone,phone_alt,email,status,rejection_source,rejection_level,rejection_reason,created_at,updated_at,screening,correction_fields,correction_note,agent_remarks,provider_ref,provider_remarks,customer_instruction,encoded,encoding_proof_url,form_version_id,agree_tu,has_correction"

    params = {
        "select": select_fields,
        "limit": str(limit),
        "offset": str(offset),
        "order": "created_at.desc",
    }

    if status:
        params["status"] = f"eq.{status}"
    if assigned_agent:
        params["assigned_agent"] = f"eq.{assigned_agent}"
    if agent_id:
        params["agent_id"] = f"eq.{agent_id}"
    if agent_link_code:
        params["agent_link_code"] = f"eq.{agent_link_code}"
    if search:
        params["or"] = f"(full_name.ilike.%{search}%,email.ilike.%{search}%,ref_no.ilike.%{search}%,id_number.ilike.%{search}%)"
    if date_from:
        params["created_at"] = f"gte.{date_from}"
    if date_to:
        if "created_at" in params:
            params["created_at"] += f",lte.{date_to}"
        else:
            params["created_at"] = f"lte.{date_to}"

    if actor.role == "customer":
        params["customer_id"] = f"eq.{actor.profile_id}"
    elif actor.role == "agent":
        if not assigned_agent and not agent_id:
            params["status"] = "eq.Pending Review"
            params["assigned_agent"] = "is.null"
    elif actor.role in {"manager", "admin"}:
        pass
    else:
        raise HTTPException(403, "Application access is unavailable.")

    rows = site_content.table("applications", **params)
    total_params = {k: v for k, v in params.items() if k not in ("limit", "offset", "order", "select")}
    total_params["select"] = "id"
    total_rows = site_content.table("applications", **total_params)
    total = len(total_rows) if total_rows else 0

    return {"data": rows or [], "total": total, "page": page, "limit": limit}


@app.get("/api/applications/{application_id}")
def get_application(application_id: str, request: Request, response: Response, by_public_reference: bool = False):
    actor = access.verified_actor(request.headers.get("authorization"))
    response.headers["Cache-Control"] = "no-store"
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id, by_public_reference=by_public_reference)
    return application


@app.post("/api/applications/{application_id}/claim")
def claim_application(application_id: str, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "agent":
        raise HTTPException(403, "Agent sign-in required.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id)
    result = access.user_rpc(request.headers.get("authorization"), "pigem_claim_application", {"application_key": application_id})
    response.headers["Cache-Control"] = "no-store"
    if not result:
        raise HTTPException(409, "Could not claim this application.")
    return {"claimed": True, "application": result}


@app.post("/api/applications/{application_id}/release")
def release_application(application_id: str, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in {"agent", "manager", "admin"}:
        raise HTTPException(403, "Staff sign-in required.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    response.headers["Cache-Control"] = "no-store"
    if actor.role in {"manager", "admin"}:
        # The Manager unassigns: the application goes back to the Public Queue as Pending Review.
        # Only the server may move Under Agent Review back to Pending Review (pigem_validate_status),
        # and only from a non-NULL agent value, so a NULL one is first made empty.
        access.service_json("PATCH", "/rest/v1/applications", params={
            "id": f"eq.{application_id}", "status": "eq.Under Agent Review", "assigned_agent": "is.null",
        }, json={"assigned_agent": ""})
        rows = access.service_json("PATCH", "/rest/v1/applications", params={
            "id": f"eq.{application_id}", "status": 'in.("Pending Review","Under Agent Review")',
        }, headers_extra={"Prefer": "return=representation"}, json={
            "assigned_agent": None, "status": "Pending Review",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
        if not rows:
            raise HTTPException(409, "Only an application that is still in review can go back to the Public Queue.")
        return {"released": True}
    application = access.application_for(actor, application_id)
    result = access.user_rpc(request.headers.get("authorization"), "pigem_release_claim", {"app_id": application_id})
    if not result:
        raise HTTPException(409, "Could not release this application.")
    return {"released": True}


class HandOverRequest(BaseModel):
    username: str = Field(pattern=r"^@?[A-Za-z0-9_.]{3,30}$")


@app.post("/api/applications/{application_id}/hand-over")
def hand_over_application(application_id: str, data: HandOverRequest, request: Request, response: Response):
    """The assigned agent, or a Manager/Admin, gives the application to another active agent."""
    user = access.verified_auth_user(request.headers.get("authorization"))
    actor = access.actor_for_user(user)
    if actor.role not in {"agent", "manager", "admin"}:
        raise HTTPException(403, "Staff sign-in required.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    access.application_for(actor, application_id)
    handed = site_content.rpc("pigem_hand_over_application", auth_user=user["id"],
                              app_id=application_id, target_username=data.username)
    response.headers["Cache-Control"] = "no-store"
    if not handed:
        raise HTTPException(409, "This application cannot be handed over to that agent.")
    return {"handed_over": True}


@app.post("/api/applications/{application_id}/status")
def update_application_status(application_id: str, data: ApplicationStatusUpdate, request: Request, response: Response):
    user = access.verified_auth_user(request.headers.get("authorization"))
    actor = access.actor_for_user(user)
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Manager or Admin sign-in required.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id)

    allowed_statuses = {"Pending Review", "Under Agent Review", "Encoding", "Approved", "Rejected"}
    if data.status not in allowed_statuses:
        raise HTTPException(422, "Invalid status.")

    if data.status == "Rejected" and application["status"] != "Rejected":
        if data.rejection_level not in ("minor", "major") or not (data.rejection_reason or "").strip():
            raise HTTPException(422, "Choose minor or major and give a reason when rejecting an application.")

    # Use appropriate RPC based on target status
    try:
        if data.status == "Encoding" and application["status"] == "Under Agent Review":
            result = site_content.rpc("pigem_start_encoding", auth_user=user["id"], application_key=application_id)
        elif data.status == "Approved" and application["status"] == "Encoding":
            result = site_content.rpc("pigem_approve_application", auth_user=user["id"], application_key=application_id,
                                       provider_ref=data.provider_ref or "", provider_remarks=data.provider_remarks or "")
        elif data.status == "Rejected" and application["status"] in ("Under Agent Review", "Encoding"):
            # Before encoding = agent rejection; during encoding = provider rejection (decided in the database).
            result = site_content.rpc("pigem_reject_application", auth_user=user["id"], application_key=application_id,
                                       level_choice=data.rejection_level, reason_text=data.rejection_reason,
                                       fields=data.correction_fields or [])
        else:
            # For other transitions (e.g., manager assigning agent, reopening), fall back to direct update
            # but still use optimistic locking
            updates = {
                "status": data.status,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            if data.assigned_agent is not None:
                updates["assigned_agent"] = data.assigned_agent
            if data.agent_remarks is not None:
                updates["agent_remarks"] = data.agent_remarks
            if data.customer_instruction is not None:
                updates["customer_instruction"] = data.customer_instruction
            if data.encoded is not None:
                updates["encoded"] = data.encoded
            if data.provider_ref is not None:
                updates["provider_ref"] = data.provider_ref
            if data.provider_remarks is not None:
                updates["provider_remarks"] = data.provider_remarks

            try:
                expected_ts = datetime.fromisoformat(data.expected_updated_at.replace("Z", "+00:00"))
            except ValueError:
                raise HTTPException(422, "Invalid expected_updated_at format.")

            res = site_content.table("applications", select="*", id=f"eq.{application_id}", updated_at=f"eq.{expected_ts.isoformat()}")
            if not res:
                raise HTTPException(409, "This application changed while you were editing. Reopen it and try again.")

            update_res = access.service_json("PATCH", "/rest/v1/applications", params={"id": f"eq.{application_id}", "updated_at": f"eq.{expected_ts.isoformat()}"}, json=updates)
            if not update_res:
                raise HTTPException(409, "Could not update application status or application was modified concurrently.")

            updated_app = access.application_for(actor, application_id)
            response.headers["Cache-Control"] = "no-store"
            return updated_app

        if not result:
            raise HTTPException(409, "Could not update application status.")

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(409, f"Could not update application status: {str(e)}")

    updated_app = access.application_for(actor, application_id)
    response.headers["Cache-Control"] = "no-store"
    return updated_app


@app.get("/api/applications/{application_id}/history")
def get_application_history(application_id: str, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id)
    response.headers["Cache-Control"] = "no-store"

    history = []
    if application.get("original_submission"):
        history.append({"type": "submission", "at": application["created_at"], "data": application["original_submission"]})
    if application.get("corrected_copy"):
        history.append({"type": "correction", "at": application["updated_at"], "data": application["corrected_copy"]})
    if application.get("original_copy"):
        history.append({"type": "original", "at": application["created_at"], "data": application["original_copy"]})

    ai_log = application.get("ai_log") or []
    for entry in ai_log:
        history.append({"type": "ai_log", "at": entry.get("at"), "who": entry.get("who"), "text": entry.get("text")})

    provider_updates = site_content.table("provider_updates", select="*", application_id=f"eq.{application_id}", order="created_at.desc")
    if provider_updates:
        for pu in provider_updates:
            history.append({"type": "provider_update", "at": pu["created_at"], "provider_ref": pu.get("provider_ref"), "provider_status": pu.get("provider_status"), "provider_remark": pu.get("provider_remark"), "customer_instruction": pu.get("customer_instruction")})

    history.sort(key=lambda x: x.get("at") or "", reverse=True)
    return {"history": history}


class ResubmitRequest(BaseModel):
    changes: dict
    expected_updated_at: str


@app.post("/api/applications/{application_id}/resubmit")
def resubmit_application(application_id: str, data: ResubmitRequest, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role != "customer":
        raise HTTPException(403, "Customer sign-in required.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    application = access.application_for(actor, application_id)
    if application["status"] != "Rejected" or application.get("rejection_level") != "minor":
        raise HTTPException(409, "Only an application rejected with a minor issue can be corrected.")
    if application["customer_id"] != actor.profile_id:
        raise HTTPException(403, "Not your application.")

    try:
        expected_ts = datetime.fromisoformat(data.expected_updated_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(422, "Invalid expected_updated_at format.")

    result = access.user_rpc(request.headers.get("authorization"), "pigem_resubmit", {"application_key": application_id, "changes": data.changes, "expected_update": expected_ts.isoformat()})
    if not result:
        raise HTTPException(409, "Could not resubmit application.")

    response.headers["Cache-Control"] = "no-store"
    return result


@app.get("/api/applications/{application_id}/workflow")
def get_application_workflow(application_id: str, request: Request, response: Response):
    user = access.verified_auth_user(request.headers.get("authorization"))
    actor = access.actor_for_user(user)
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", application_id):
        raise HTTPException(404, "Application unavailable.")
    access.application_for(actor, application_id)
    response.headers["Cache-Control"] = "no-store"

    result = site_content.rpc("pigem_get_application_workflow", auth_user=user["id"], application_key=application_id)
    return {"transitions": result or []}


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


class CaptchaVerifyRequest(BaseModel):
    token: str
    application_intake: bool = False


class ScreeningIntake(BaseModel):
    application_id: str
    ticket: Optional[str] = ""
    resubmission: bool = False


class PoliteRemarkRequest(BaseModel):
    raw_remark: str
    chosen_field: Optional[str] = "auto"


class DocumentLinkRequest(BaseModel):
    path: str


class SecureRecoveryRequest(BaseModel):
    identifier: str = Field(min_length=1, max_length=320)
    captcha: str = Field(min_length=1, max_length=8192)


class SecureSignInRequest(SecureRecoveryRequest):
    portal: str = Field(max_length=12)
    password: str = Field(min_length=1, max_length=1024)


@app.post("/api/account/sign-in")
def secure_sign_in(data: SecureSignInRequest, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return access.sign_in(data.identifier, data.portal, data.password, data.captcha)


@app.post("/api/account/recover", status_code=204)
def secure_recovery(data: SecureRecoveryRequest):
    verified_contacts.request_recovery_for_verified_contact(data.identifier, data.captcha)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@app.get("/api/account/session")
def secure_session(request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization", ""))
    response.headers["Cache-Control"] = "no-store"
    return {"id": actor.profile_id, "role": actor.role, "username": actor.username,
            "email": actor.email, "full_name": actor.full_name or actor.username}


@app.post("/api/documents/link")
def document_link(data: DocumentLinkRequest, request: Request, response: Response):
    actor = access.verified_actor(request.headers.get("authorization", ""))
    response.headers["Cache-Control"] = "no-store"
    return {"url": access.sign_document(actor, data.path)}


class AttachmentRequest(BaseModel):
    application_id: str = Field(max_length=100)
    path: str = Field(max_length=150)


@app.post("/api/documents/{kind}")
def attach_document(request: Request, kind: str, data: AttachmentRequest):
    user = access.verified_auth_user(request.headers.get("authorization"))
    actor = access.actor_for_user(user)
    application = access.application_for(actor, data.application_id)
    return {"path": access.attach_uploaded_document(actor, application, kind, user["id"], data.path)}


@app.get("/api/config.js")
def browser_config():
    values = {key: (getenv(key) or "").strip() for key in (
        "SUPABASE_URL", "SUPABASE_ANON_KEY", "RECAPTCHA_SITE_KEY", "LOCATIONIQ_API_KEY"
    )}
    values.update(DOCUMENT_LIMIT=access.DOCUMENT_LIMIT, IMAGE_MIME=access.IMAGE_MIME,
                  PHONE_TRANSFER_LIMIT=phone_transfer.MAX_PHOTOS, PHONE_AUTH_ENABLED=communications.phone_enabled(),
                  SMS_UPDATES_ENABLED=communications.sms_mode() == "textbee" and communications.textbee.configured())
    return Response("window.PIGEM_CONFIG = " + json.dumps(values) + ";",
                    media_type="application/javascript", headers={"Cache-Control": "no-store"})


@app.get("/api/assets/{asset_path:path}")
def website_asset(asset_path: str):
    base = (getenv("SUPABASE_URL") or "").rstrip("/")
    if not base or any(part in ("", ".", "..") for part in asset_path.split("/")):
        raise HTTPException(404, "Asset unavailable")
    return RedirectResponse(base + "/storage/v1/object/public/website-assets/" + quote(asset_path, safe="/"))


@app.get("/api/health")
@app.get("/health")
def health():
    openai_ok = screening.is_available()
    idp_ok = extraction.is_configured()
    smtp_ok = mailer.is_configured()
    recaptcha_ok = access.is_recaptcha_configured()

    return {
        "status": "ok",
        "api": True,
        "openai": openai_ok,
        "openai_model": openai_client.configured_model(),
        "openai_quality_model": openai_client.configured_quality_model(),
        "provider": "openai",
        "idp": idp_ok,
        "idp_provider": extraction.provider_name(),
        "dynamsoft_configured": enhancement.is_configured(),
        "ocr": idp_ok,
        "locationiq_configured": bool((getenv("LOCATIONIQ_API_KEY") or "").strip()),
        "auto_screening_ready": idp_ok and openai_ok and screening_queue.enabled(),
        "recaptcha": recaptcha_ok,
        "recaptcha_site_key": (getenv("RECAPTCHA_SITE_KEY") or "").strip(),
        "smtp": smtp_ok,
        "supabase_check": access.is_configured(),
        "background_screening": screening_queue.enabled(),
        "active_screenings": 0,
    }


@app.post("/api/verify-captcha")
@app.post("/verify-captcha")
def verify_captcha(data: CaptchaVerifyRequest, request: Request):
    client_ip = request.client.host if request.client else ""
    result = access.verify_recaptcha(data.token, client_ip)
    if result.get("verified") is True and data.application_intake:
        result["screening_ticket"] = screening_queue.intake_ticket()
    return result


@app.post("/api/screen/queue")
def enqueue_screening(data: ScreeningIntake):
    if not screening_queue.enabled():
        raise HTTPException(status_code=503, detail="Background screening is not configured.")
    ticket_str = (data.ticket or "").strip()
    if len(ticket_str) > 150 or not screening_queue.valid_ticket(ticket_str):
        raise HTTPException(status_code=403, detail="Application verification expired.")
    queued = False
    try:
        queued = bool(screening_queue.rpc("pigem_enqueue_screening", {
            "app_id": data.application_id,
            "intake_ticket": ticket_str.split(".")[1],
        }))
    except Exception:
        raise HTTPException(503, "Could not read the document queue.") from None
    return {"queued": queued}


@app.post("/api/screen/worker")
def run_screening_worker(request: Request):
    if not screening_queue.enabled():
        raise HTTPException(status_code=503, detail="Background screening is not configured.")
    expected = "Bearer " + getenv("SCREENING_WORKER_SECRET", "")
    if not compare_digest(request.headers.get("authorization", "").encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Worker authorization required.")
    try:
        site_content.rpc("pigem_publish_due_announcements")
    except HTTPException:
        pass
    return {"processed": record_worker_run("screening", screening_queue.run_one)}


def record_worker_run(name, run):
    outcome = "failed"
    try:
        processed = run()
        outcome = "processed" if processed else "idle"
        return processed
    except httpx.HTTPError as error:
        # The free database was too slow to answer. Log one line instead of a traceback;
        # the worker runs again in a minute and unfinished jobs are picked up again.
        print(f"worker={name} error={type(error).__name__} (database slow; the next run in 1 minute tries again)", flush=True)
        return False
    finally:
        try:
            site_content.rpc("pigem_record_worker_activity", worker_name=name, result=outcome)
        except HTTPException:
            pass


@app.post("/api/notifications/worker")
def run_notification_worker(request: Request):
    if not notifications_worker.enabled():
        raise HTTPException(status_code=503, detail="Notification worker is not configured.")
    secret = getenv("SCREENING_WORKER_SECRET", "")
    if not secret or not compare_digest(request.headers.get("authorization", "").encode(),
                                         ("Bearer " + secret).encode()):
        raise HTTPException(status_code=401, detail="Worker authorization required.")
    return {"processed": record_worker_run("notifications", notifications_worker.run_one)}


@app.get("/api/admin/workers")
def worker_diagnostics(request: Request, response: Response):
    if access.verified_actor(request.headers.get("authorization")).role != "admin":
        raise HTTPException(403, "Admin sign-in required.")
    response.headers["Cache-Control"] = "no-store"
    return site_content.rpc("pigem_worker_diagnostics")


class TestEmailRequest(BaseModel):
    to: str = Field(default="", max_length=254)
    template: str = Field(max_length=30)
    preview_only: bool = False


def _test_email(template):
    """Sample email for the Admin Gmail tester, built with the same text the real flows use."""
    sample = {"reference": "PIGEM-20261220-0001", "first_name": "Juan",
              "rejection_reason": "The ID photo is blurry. Please upload a clearer photo."}
    if template == "code":
        code = f"{secrets.randbelow(900000) + 100000}"
        return {"subject": f"{code} is your PIGEM code", "code": code,
                "message": "Use this code to verify your Gmail address on PIGEM.\n"
                           "It expires in 10 minutes. Never share it with anyone."}
    statuses = {"received": ("Pending Review", ""), "approved": ("Approved", ""),
                "rejected_minor": ("Rejected", "minor"), "rejected_major": ("Rejected", "major")}
    if template in statuses:
        status, level = statuses[template]
        title, message = communications.status_email(status, {**sample, "rejection_level": level})
        return {"subject": "PIGEM - " + title, "message": message,
                "button_label": "Open my PIGEM account", "button_url": communications.portal_url("login.html")}
    if template == "offer":
        return {"subject": "PIGEM - New internet offer",
                "message": "Hello Juan,\nA new PIGEM internet offer is available in your area.\n"
                           "Visit the PIGEM website to see the plans and apply.",
                "button_label": "Visit PIGEM", "button_url": communications.portal_url("index.html")}
    raise HTTPException(422, "Choose an email template.")


@app.post("/api/admin/test-email")
def admin_test_email(data: TestEmailRequest, request: Request):
    """Admin-only: preview one sample email, or send it to a Gmail test address."""
    if access.verified_actor(request.headers.get("authorization")).role != "admin":
        raise HTTPException(403, "Admin sign-in required.")
    email = _test_email(data.template)
    title = email["subject"].removeprefix("PIGEM - ")
    preview = {"subject": email["subject"], "message": email["message"],
               "html": mailer.render_email(title, email["message"], email.get("button_label", ""),
                                           email.get("button_url", ""), email.get("code", ""))}
    if data.preview_only:
        return preview
    to = data.to.strip().lower()
    if not mailer.is_Allowed_customer_gmail(to):
        raise HTTPException(422, "Enter a @gmail.com address.")
    result = mailer.send(to=to, subject=email["subject"], message=email["message"],
                         button_label=email.get("button_label", ""), button_url=email.get("button_url", ""),
                         code=email.get("code", ""))
    return {**preview, "sent": result.get("sent") is True,
            "reason": "" if result.get("sent") else (result.get("reason") or result.get("error") or
                                                     ("Delivery result unknown." if result.get("delivery_unknown") else "Not sent."))}


@app.get("/api/screen/session")
def screening_session(request: Request):
    try:
        access.require_screening_staff(request.headers.get("authorization", ""))
    except HTTPException as error:
        print(f"screening stage=session status={error.status_code}", flush=True)
        raise
    print("screening stage=session status=verified", flush=True)
    return {"verified": True}


class ScreeningDetails(BaseModel):
    full_name: str = Field(default="", max_length=300)
    first_name: str = Field(default="", max_length=100)
    middle_name: str = Field(default="", max_length=100)
    last_name: str = Field(default="", max_length=100)
    birth_date: str = Field(default="", max_length=30)
    id_type: str = Field(default="", max_length=120)
    id_number: str = Field(default="", max_length=120)


class ScreeningDocuments(BaseModel):
    front: str = Field(min_length=1, max_length=512)
    back: Optional[str] = Field(default=None, max_length=512)
    details: ScreeningDetails


@app.post("/api/screen")
@app.post("/screen")
async def screen_document(data: ScreeningDocuments, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("agent", "manager"):
        raise HTTPException(403, "Staff screening access required.")
    settings = site_content.table("system_settings", select="ai_enabled", id="eq.main", limit=1)
    if not settings or settings[0].get("ai_enabled") is not True:
        raise HTTPException(503, "Automated screening is turned off. Review the documents manually.")
    entered = data.details.model_dump()
    application_id = None

    def read(path):
        nonlocal application_id
        if not path:
            return None
        key, record = access.document_access(actor, path)
        if application_id is not None and application_id != record["id"]:
            raise HTTPException(422, "Choose photos from the same application.")
        application_id = record["id"]
        try:
            image = access.load_document(unquote(key))
        except (ValueError, httpx.HTTPError):
            raise HTTPException(422, "The saved photo is unavailable.") from None
        access.validate_document(image)
        return image

    check_id = uuid4().hex
    print(f"screening check={check_id} stage=stored_photos_requested", flush=True)

    def run_check():
        try:
            result = screening.run_conditional_screening_pipeline(
                read(data.front),
                read(data.back),
                entered,
                check_id=check_id,
            )
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
        preparation = (result.get("quality") or {}).get("preprocessed", {})
        for side in ("front", "back"):
            if isinstance(preparation.get(side), dict):
                screening_queue.ScreeningWorker().prepare_preview(
                    preparation[side], check_id, side, application_id
                )
        result["check_id"] = check_id
        return result

    return await run_in_threadpool(run_check)


@app.post("/api/screen-async")
@app.post("/screen-async")
def document_screening_async_notice():
    return {
        "queued": False,
        "screened": False,
        "reason": "Document screening runs through the conditional background queue or when an authorized Agent opens an application.",
    }


@app.post("/api/polite-remark")
@app.post("/polite-remark")
def generate_polite_remark(data: PoliteRemarkRequest, user=Depends(access.require_screening_staff)):
    return screening.write_polite_remark(data.raw_remark, data.chosen_field or "auto")
