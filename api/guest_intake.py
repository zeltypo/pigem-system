"""Guest application cookies, private uploads and atomic ownership handoff."""
from hashlib import sha256
from hmac import digest
from os import getenv
import re
from secrets import token_urlsafe
from urllib.parse import parse_qs, quote, urlsplit
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

import access
import applications
import communications
from site_content import rpc

router = APIRouter(prefix="/api/guest")
COOKIE = "__Host-pigem-intake"


def enabled():
    return bool(getenv("PIGEM_GUEST_APPLICATIONS") == "1" and getenv("SCREENING_WORKER_SECRET"))


def same_origin(request):
    if not enabled():
        raise HTTPException(404, "Guest registration is unavailable.")
    origin = getenv("APP_BASE_URL", "").rstrip("/")
    if not origin.startswith("https://") or request.headers.get("origin") != origin:
        raise HTTPException(403, "Open the application on the PIGEM website.")


def session(request, *, write=True):
    if write:
        same_origin(request)
    elif not enabled():
        raise HTTPException(404, "Guest registration is unavailable.")
    token = request.cookies.get(COOKIE, "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise HTTPException(403, "This application session is unavailable.")
    hashed = sha256(token.encode()).hexdigest()
    result = rpc("pigem_guest_state", digest_key=hashed)
    if not result:
        raise HTTPException(403, "This application session expired or was already claimed.")
    return {**result, "digest": hashed}


class Captcha(BaseModel):
    captcha: str = Field(min_length=1, max_length=8192)


@router.post("/start")
def start(data: Captcha, request: Request, response: Response):
    same_origin(request)
    if request.cookies.get(COOKIE):
        try:
            return {"submitted": session(request)["submitted"]}
        except HTTPException as error:
            if error.status_code != 403:
                raise
    ip = request.client.host if request.client else ""
    if getenv("VERCEL") == "1":
        ip = request.headers.get("x-vercel-forwarded-for", ip).split(",")[0].strip()
    if access.verify_recaptcha(data.captcha, ip).get("verified") is not True:
        raise HTTPException(403, "Complete the security check.")
    if rpc("pigem_maintenance_active"):
        raise HTTPException(503, "New submissions are paused.")
    secret = token_urlsafe(32)
    source = digest(getenv("SCREENING_WORKER_SECRET").encode(), ("guest:" + ip).encode(), "sha256").hex()
    if not rpc("pigem_guest_start", digest_key=sha256(secret.encode()).hexdigest(), source_key=source):
        raise HTTPException(429, "Too many application sessions. Try again later.")
    response.set_cookie(COOKIE, secret, max_age=5400, secure=True, httponly=True, samesite="strict", path="/")
    response.headers["Cache-Control"] = "no-store"
    return {"submitted": False}


class Upload(BaseModel):
    extension: str = Field(pattern=r"^(jpg|png|webp)$")


@router.post("/upload")
def upload(data: Upload, request: Request, response: Response):
    guest = session(request)
    if guest["submitted"]:
        raise HTTPException(409, "This application was already submitted.")
    path = rpc("pigem_guest_reserve_upload", digest_key=guest["digest"], extension=data.extension)
    if not path:
        raise HTTPException(429, "The document upload limit was reached.")
    signed = access.service_json("POST", "/storage/v1/object/upload/sign/documents/" + quote(path, safe="/"),
                                 json={}, headers_extra={"x-upsert": "false"})
    url = signed.get("url", "") if isinstance(signed, dict) else ""
    token = (signed.get("token") or parse_qs(urlsplit(url).query).get("token", [""])[0]) if isinstance(signed, dict) else ""
    if not token:
        raise HTTPException(503, "Private document upload is unavailable.")
    response.headers["Cache-Control"] = "no-store"
    return {"path": path, "token": token}


@router.get("/application")
def application(request: Request, response: Response):
    guest = session(request, write=False)
    if not guest["submitted"]:
        raise HTTPException(409, "Submit an application first.")
    response.headers["Cache-Control"] = "no-store"
    return {key: guest[key] for key in ("reference", "full_name", "email", "phone")}


@router.post("/recovery-code")
def recovery_code(request: Request, response: Response):
    guest = session(request)
    code = token_urlsafe(32)
    if not guest["submitted"] or not rpc("pigem_guest_issue_claim", digest_key=guest["digest"],
                                         claim_key=sha256(code.encode()).hexdigest()):
        raise HTTPException(409, "A recovery code is already issued or this application session is unavailable.")
    response.headers["Cache-Control"] = "no-store"
    return {"code": code}


class RecoveryClaim(BaseModel):
    reference: str = Field(max_length=64)
    code: str = Field(default="", max_length=64)


@router.post("/recover-claim")
def recover_claim(data: RecoveryClaim, request: Request, response: Response):
    same_origin(request)
    user = access.verified_auth_user(request.headers.get("authorization"))
    if access.actor_for_user(user).role != "customer":
        raise HTTPException(403, "Use a Customer account.")
    code = data.code.strip()
    key = sha256(code.encode()).hexdigest() if re.fullmatch(r"[A-Za-z0-9_-]{43}", code) else ""
    result = rpc("pigem_guest_recover_claim", app_reference=data.reference.strip().upper(),
                 claim_key=key, account_id=user["id"])
    if not result:
        raise HTTPException(409, "Unable to link this application. Check your details or contact support.")
    response.headers["Cache-Control"] = "no-store"
    return result


@router.post("/claim")
def claim(request: Request, response: Response):
    same_origin(request)
    user = access.verified_auth_user(request.headers.get("authorization"))
    if access.actor_for_user(user).role != "customer":
        raise HTTPException(403, "Use a Customer account.")
    token = request.cookies.get(COOKIE, "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token) or not rpc(
        "pigem_guest_claim", digest_key=sha256(token.encode()).hexdigest(), account_id=user["id"]
    ):
        raise HTTPException(409, "The application could not be connected to your account.")
    response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict", path="/")
    return {"claimed": True}


class Registration(Captcha):
    full_name: str = Field(min_length=2, max_length=120)
    username: str = Field(min_length=3, max_length=30)
    email: str = Field(max_length=254)
    phone: str = Field(max_length=40)
    password: str = Field(min_length=8, max_length=72)
    confirmation: str = Field(max_length=72)


@router.post("/register")
def register(data: Registration, request: Request, response: Response):
    guest = session(request)
    if not guest["submitted"] or access.verify_recaptcha(data.captcha).get("verified") is not True:
        raise HTTPException(403, "Submit an application and complete the security check.")
    username = data.username.strip().lower()
    full_name = data.full_name.strip()
    if not re.fullmatch(r"[a-z0-9_.-]{3,30}", username) or len(full_name) < 2:
        raise HTTPException(422, "Check your name and username.")
    if (data.password != data.confirmation or len(data.password.encode()) > 72
            or not re.fullmatch(r"(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,72}", data.password)):
        raise HTTPException(422, "Use matching passwords with uppercase, lowercase, a number and a symbol.")
    contact = {"username": username, "full_name": full_name, "email": applications.applicant_email(data.email),
               "phone": communications.phone_number(data.phone)}
    intake = rpc("pigem_guest_reserve_registration", digest_key=guest["digest"], chosen_name=username)
    if not intake:
        raise HTTPException(409, "That username is unavailable for this application session.")
    identity = str(intake) + "@customer.pigem.invalid"
    credentials = {"email": identity, "password": data.password}
    try:
        access.service_json("POST", "/auth/v1/admin/users", json={**credentials, "email_confirm": True,
                            "app_metadata": {"pigem_guest_identity": True}})
    except HTTPException:
        # A previous attempt may have created this identity before ownership was saved.
        pass
    signed_in = access.auth_request("token", credentials, params={"grant_type": "password"})
    if not signed_in.is_success:
        raise HTTPException(409, "Unable to complete registration. If you started earlier, retry with the same password.")
    auth = signed_in.json()
    owner = auth.get("user", {}).get("id")
    if not owner or not auth.get("access_token") or not auth.get("refresh_token") or not rpc(
        "pigem_guest_claim", digest_key=guest["digest"], account_id=owner, registration=contact
    ):
        raise HTTPException(409, "Registration could not be completed. Try again in this browser.")
    response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict", path="/")
    response.headers["Cache-Control"] = "no-store"
    return {"access_token": auth["access_token"], "refresh_token": auth["refresh_token"]}


def cleanup_expired_uploads():
    paths = rpc("pigem_guest_cleanup") or []
    if not paths:
        return
    access.service_json("DELETE", "/storage/v1/object/documents", json={"prefixes": paths})
    for path in paths:
        rpc("pigem_guest_cleanup_done", object_path=path)


def cleanup_abandoned_registrations():
    for identity in rpc("pigem_guest_abandoned_identities") or []:
        access.service_json("DELETE", "/auth/v1/admin/users/" + str(UUID(identity)))
    rpc("pigem_guest_prune_sessions")
