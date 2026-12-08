from hmac import compare_digest
from uuid import UUID, uuid4
from os import getenv
import json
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
import phone_transfer
import access
import applications
import guest_intake
import communications
import site_content
import sms_admin
import verified_contacts

app = FastAPI(title="PIGEM Cloud IDP Screening & Notification API")
app.include_router(phone_transfer.router)
app.include_router(site_content.router)
app.include_router(communications.router)
app.include_router(sms_admin.router)
app.include_router(guest_intake.router)
app.include_router(verified_contacts.router)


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
    if actor.role != "admin":
        raise HTTPException(403, "Admin sign-in required.")
    if len(data.password.encode()) > 72:
        raise HTTPException(422, "Password is too long.")
    auth_id = access.service_json("POST", "/rest/v1/rpc/pigem_staff_auth_id",
                                  json={"profile_key": data.profile_id})
    if not auth_id:
        raise HTTPException(404, "Staff account unavailable.")
    access.service_json("PUT", f"/auth/v1/admin/users/{auth_id}", json={"password": data.password})
    return {"updated": True}


@app.post("/api/account/staff", status_code=201)
def create_staff(data: StaffAccount, request: Request):
    actor = access.verified_actor(request.headers.get("authorization"))
    if not ((actor.role == "admin" and data.role in ("agent", "manager"))
            or (actor.role == "manager" and data.role == "agent")):
        raise HTTPException(403, "Staff provisioning is unavailable for this account.")
    if len(data.password.encode()) > 72 or not data.name.strip() or not all(
        any(check(character) for character in data.password)
        for check in (str.islower, str.isupper, str.isdigit, lambda char: not char.isalnum() and not char.isspace())
    ):
        raise HTTPException(422, "Enter a name and a strong staff password.")
    email = f"{uuid4().hex}@staff.pigem.invalid"
    user = access.service_json("POST", "/auth/v1/admin/users", json={
        "email": email, "password": data.password, "email_confirm": True,
    })
    try:
        return access.service_json("POST", "/rest/v1/rpc/pigem_bind_staff", json={
            "auth_user": user["id"], "staff_username": data.username,
            "staff_name": data.name.strip(), "staff_role": data.role,
        })
    except HTTPException:
        if not access.identity_for(data.username, "staff"):
            raise
        raise HTTPException(409, "That username is already in use.") from None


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
    authorization = request.headers.get("authorization")
    guest = None if authorization else guest_intake.session(request)
    if guest and guest["submitted"]:
        return {"ref_no": guest["reference"], "guest": True}
    user = access.verified_auth_user(authorization) if authorization else None
    saved = applications.submit(user, data.details, data.front, data.back,
                                data.form_version, data.custom_answers, data.additional_documents,
                                submission_key=str(data.submission_key) if data.submission_key else None,
                                guest=guest)
    if guest:
        return {"ref_no": saved["ref_no"], "guest": True}
    return saved


class ActivationRequest(BaseModel):
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,30}$")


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
        raise HTTPException(409, "An inactive Customer application account is required.")
    return {"activated": True}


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


class EmailRequest(BaseModel):
    to: str
    subject: str
    message: Optional[str] = ""
    html_content: Optional[str] = None
    template_type: Optional[str] = "general"
    payload: Optional[Dict[str, Any]] = None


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
                  SMS_UPDATES_ENABLED=communications.sms_mode() == "textbee" and communications.textbee.configured(),
                  GUEST_APPLICATION_ENABLED=guest_intake.enabled())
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
    finally:
        try:
            site_content.rpc("pigem_record_worker_activity", worker_name=name, result=outcome)
        except HTTPException:
            pass


@app.post("/api/notifications/worker")
def run_notification_worker(request: Request):
    secret = getenv("SCREENING_WORKER_SECRET", "")
    if not secret or not compare_digest(request.headers.get("authorization", "").encode(),
                                         ("Bearer " + secret).encode()):
        raise HTTPException(status_code=401, detail="Worker authorization required.")
    return {"processed": record_worker_run("notifications", run_notification_cycle)}


def run_notification_cycle():
    processed = communications.process_next_notification()
    if guest_intake.enabled():
        guest_intake.cleanup_expired_uploads()
        guest_intake.cleanup_abandoned_registrations()
        phone_transfer.cleanup_expired_files()
    return processed


@app.get("/api/admin/workers")
def worker_diagnostics(request: Request, response: Response):
    if access.verified_actor(request.headers.get("authorization")).role != "admin":
        raise HTTPException(403, "Admin sign-in required.")
    response.headers["Cache-Control"] = "no-store"
    return site_content.rpc("pigem_worker_diagnostics")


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


@app.post("/api/notify")
@app.post("/notify")
def send_notification(data: EmailRequest, request: Request):
    if getenv("PIGEM_PAUSE_NOTIFICATION_API", "").strip() == "1":
        raise HTTPException(503, "Email notifications are temporarily paused.")
    actor = access.verified_actor(request.headers.get("authorization", ""))
    if actor.role not in {"agent", "manager"}:
        raise HTTPException(403, "Notification unavailable.")
    payload = data.payload or {}
    app_id = payload.get("application_id")
    reference = app_id if app_id is not None else payload.get("ref_no")
    if not isinstance(reference, str) or not reference or len(reference) > 128:
        raise HTTPException(422, "Application reference required.")
    if data.html_content or data.template_type not in {"correction", "status_update"}:
        raise HTTPException(403, "Notification unavailable.")
    application = access.application_for(actor, reference, by_public_reference=app_id is None)
    status = application["status"]
    if ((data.template_type == "correction" and status != "Needs Correction")
            or status not in {"Needs Correction", "Approved", "Rejected", "Encoding"}):
        raise HTTPException(403, "Notification unavailable.")
    return {"queued": True}


@app.post("/api/polite-remark")
@app.post("/polite-remark")
def generate_polite_remark(data: PoliteRemarkRequest, user=Depends(access.require_screening_staff)):
    return screening.write_polite_remark(data.raw_remark, data.chosen_field or "auto")
