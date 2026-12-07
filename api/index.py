from hmac import compare_digest
from uuid import uuid4
from os import getenv
import json
from urllib.parse import quote
from pathlib import Path
import sys
from typing import Any, Dict, Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, RedirectResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

_API_DIRECTORY = str(Path(__file__).resolve().parent)
if _API_DIRECTORY not in sys.path:
    sys.path.insert(0, _API_DIRECTORY)

import _ai
import _auth
import _idp
import _preprocess
import _mailer
import _openai_client
import _screening_queue
import _phone_transfer
import _s5_access

app = FastAPI(title="PIGEM Cloud IDP Screening & Notification API")
app.include_router(_phone_transfer.router)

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
    if not _s5_access.enabled():
        raise HTTPException(404, "Sign-in service unavailable.")
    response.headers["Cache-Control"] = "no-store"
    return _s5_access.sign_in(data.identifier, data.portal, data.password, data.captcha)


@app.post("/api/account/recover", status_code=204)
def secure_recovery(data: SecureRecoveryRequest):
    if not _s5_access.enabled():
        raise HTTPException(404, "Recovery service unavailable.")
    _s5_access.request_recovery(data.identifier, data.captcha)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@app.get("/api/account/session")
def secure_session(request: Request, response: Response):
    if not _s5_access.enabled():
        raise HTTPException(404, "Sign-in service unavailable.")
    actor = _s5_access.verified_actor(request.headers.get("authorization", ""))
    response.headers["Cache-Control"] = "no-store"
    return {"id": actor.profile_id, "role": actor.role, "username": actor.username,
            "email": actor.email, "full_name": actor.full_name or actor.username}


@app.post("/api/documents/link")
def document_link(data: DocumentLinkRequest, request: Request, response: Response):
    if not _s5_access.enabled():
        raise HTTPException(404, "Document service unavailable.")
    actor = _s5_access.verified_actor(request.headers.get("authorization", ""))
    response.headers["Cache-Control"] = "no-store"
    return {"url": _s5_access.sign_document(actor, data.path)}


@app.post("/api/documents/correction")
def correction_document(request: Request, application_id: str = Form(...),
                        file: UploadFile = File(...)):
    if not _s5_access.enabled():
        raise HTTPException(404, "Document service unavailable.")
    actor = _s5_access.verified_actor(request.headers.get("authorization", ""))
    if actor.role != "customer":
        raise HTTPException(403, "This application is unavailable for corrections.")
    application = _s5_access.application_for(actor, application_id)
    data = file.file.read(_s5_access.DOCUMENT_LIMIT + 1)
    return {"path": _s5_access.store_correction_photo(actor, application, data)}


@app.post("/api/documents/provider-evidence")
def upload_provider_evidence(request: Request, application_id: str = Form(...),
                             file: UploadFile = File(...)):
    if not _s5_access.enabled():
        raise HTTPException(404, "Document service unavailable.")
    actor = _s5_access.verified_actor(request.headers.get("authorization", ""))
    if actor.role != "agent":
        raise HTTPException(403, "Provider evidence is unavailable for this application.")
    application = _s5_access.application_for(actor, application_id)
    data = file.file.read(_s5_access.DOCUMENT_LIMIT + 1)
    return {"path": _s5_access.store_provider_photo(actor, application, data)}


@app.get("/api/config.js")
def browser_config():
    values = {key: (getenv(key) or "").strip() for key in (
        "SUPABASE_URL", "SUPABASE_ANON_KEY", "RECAPTCHA_SITE_KEY", "LOCATIONIQ_API_KEY"
    )}
    values["SECURE_ACCOUNT_SESSIONS"] = _s5_access.enabled()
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
    openai_ok = _ai.is_available()
    idp_ok = _idp.is_configured()
    smtp_ok = _mailer.is_configured()
    recaptcha_ok = _auth.is_recaptcha_configured()

    return {
        "status": "ok",
        "api": True,
        "openai": openai_ok,
        "openai_model": _openai_client.configured_model(),
        "openai_quality_model": _openai_client.configured_quality_model(),
        "provider": "openai",
        "idp": idp_ok,
        "idp_provider": _idp.provider_name(),
        "dynamsoft_configured": _preprocess.is_configured(),
        "ocr": idp_ok,
        "locationiq_configured": bool((getenv("LOCATIONIQ_API_KEY") or "").strip()),
        "auto_screening_ready": idp_ok and openai_ok and _screening_queue.enabled(),
        "recaptcha": recaptcha_ok,
        "recaptcha_site_key": (getenv("RECAPTCHA_SITE_KEY") or "").strip(),
        "smtp": smtp_ok,
        "supabase_check": _auth.is_configured(),
        "background_screening": _screening_queue.enabled(),
        "active_screenings": 0,
    }


@app.post("/api/verify-captcha")
@app.post("/verify-captcha")
def verify_captcha(data: CaptchaVerifyRequest, request: Request):
    client_ip = request.client.host if request.client else ""
    result = _auth.verify_recaptcha(data.token, client_ip)
    if result.get("verified") is True and data.application_intake:
        result["screening_ticket"] = _screening_queue.intake_ticket()
    return result


@app.post("/api/screen/queue")
def enqueue_screening(data: ScreeningIntake):
    if not _screening_queue.enabled():
        raise HTTPException(status_code=503, detail="Background screening is not configured.")
    ticket_str = (data.ticket or "").strip()
    if len(ticket_str) > 150 or not _screening_queue.valid_ticket(ticket_str):
        raise HTTPException(status_code=403, detail="Application verification expired.")
    queued = False
    try:
        queued = bool(_screening_queue.rpc("pigem_enqueue_screening", {
            "app_id": data.application_id,
            "intake_ticket": ticket_str.split(".")[1],
        }))
    except Exception:
        raise HTTPException(503, "Could not read the document queue.") from None
    return {"queued": queued}


@app.post("/api/screen/worker")
def run_screening_worker(request: Request):
    if not _screening_queue.enabled():
        raise HTTPException(status_code=503, detail="Background screening is not configured.")
    expected = "Bearer " + getenv("SCREENING_WORKER_SECRET", "")
    if not compare_digest(request.headers.get("authorization", "").encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Worker authorization required.")
    return {"processed": _screening_queue.run_one()}


@app.get("/api/screen/session")
def screening_session(request: Request):
    try:
        _auth.require_screening_staff(request.headers.get("authorization", ""))
    except HTTPException as error:
        print(f"screening stage=session status={error.status_code}", flush=True)
        raise
    print("screening stage=session status=verified", flush=True)
    return {"verified": True}


@app.post("/api/screen")
@app.post("/screen")
async def screen_document(
    id_front: UploadFile = File(...),
    id_back: Optional[UploadFile] = File(default=None),
    full_name: str = Form(default=""),
    first_name: str = Form(default=""),
    middle_name: str = Form(default=""),
    last_name: str = Form(default=""),
    birth_date: str = Form(default=""),
    id_type: str = Form(default=""),
    id_number: str = Form(default=""),
    previous_response_id: str = Form(default=""),
    browser_prepared_front: bool = Form(default=False),
    browser_prepared_back: bool = Form(default=False),
    user=Depends(_auth.require_screening_staff),
):
    front_bytes = await id_front.read(_s5_access.DOCUMENT_LIMIT + 1)
    back_bytes = await id_back.read(_s5_access.DOCUMENT_LIMIT + 1) if id_back else None
    if not front_bytes:
        raise HTTPException(status_code=400, detail="Front ID image is required.")
    _s5_access.validate_document(front_bytes)
    if id_back:
        _s5_access.validate_document(back_bytes)
    entered = {
        "full_name": full_name,
        "first_name": first_name,
        "middle_name": middle_name,
        "last_name": last_name,
        "birth_date": birth_date,
        "id_type": id_type,
        "id_number": id_number,
    }
    check_id = uuid4().hex
    print(f"screening check={check_id} stage=upload accepted", flush=True)

    def run_check():
        try:
            result = _ai.run_conditional_screening_pipeline(
                front_bytes,
                back_bytes,
                entered,
                check_id=check_id,
                previous_response_id=previous_response_id,
            )
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from None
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
    if (getenv("PIGEM_PAUSE_NOTIFICATION_API", "").strip() == "1"
            or not _s5_access.enabled()):
        raise HTTPException(503, "Email notifications are temporarily paused.")
    actor = _s5_access.verified_actor(request.headers.get("authorization", ""))
    if actor.role not in {"agent", "manager"}:
        raise HTTPException(403, "Notification unavailable.")
    payload = data.payload or {}
    app_id = payload.get("application_id")
    reference = app_id if app_id is not None else payload.get("ref_no")
    if not isinstance(reference, str) or not reference or len(reference) > 128:
        raise HTTPException(422, "Application reference required.")
    if data.html_content or data.template_type not in {"correction", "status_update"}:
        raise HTTPException(403, "Notification unavailable.")
    application = _s5_access.application_for(actor, reference, by_public_reference=app_id is None)
    return _s5_access.send_application_notification(actor, application, data.template_type, _mailer.send)


@app.post("/api/polite-remark")
@app.post("/polite-remark")
def generate_polite_remark(data: PoliteRemarkRequest, user=Depends(_auth.require_screening_staff)):
    return _ai.write_polite_remark(data.raw_remark, data.chosen_field or "auto")
