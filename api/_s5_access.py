"""Server-side access for the staged security cutover."""
from dataclasses import dataclass
from io import BytesIO
from os import getenv
from urllib.parse import quote, unquote, urlsplit
from uuid import uuid4

import httpx
import _auth
from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError


ROLES = {"customer", "agent", "manager", "admin"}
DOCUMENT_PREFIX = "/storage/v1/object/public/documents/"
DOCUMENT_LIMIT = 12_000_000
IMAGE_MIME = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
PORTAL_ROLES = {"customer": ["customer"], "staff": ["agent", "manager"], "admin": ["admin"]}


def enabled():
    return getenv("PIGEM_S5_CUTOVER", "").strip() == "1"


def service_settings():
    base = getenv("SUPABASE_URL", "").rstrip("/")
    key = getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base or not key:
        raise HTTPException(503, "Secure data service unavailable.")
    return base, {"apikey": key, "Authorization": "Bearer " + key}


def service_json(method, route, **kwargs):
    base, headers = service_settings()
    try:
        response = httpx.request(method, base + route, headers=headers, timeout=12, **kwargs)
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Secure data service unavailable.") from None


@dataclass(frozen=True)
class Actor:
    profile_id: str
    role: str
    username: str = ""
    email: str = ""
    full_name: str = ""


def verified_actor(authorization):
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise HTTPException(401, "Sign in to continue.")
    base, _ = service_settings()
    anon = getenv("SUPABASE_ANON_KEY", "").strip()
    if not anon:
        raise HTTPException(503, "Sign-in service unavailable.")
    try:
        response = httpx.get(base + "/auth/v1/user",
                             headers={"apikey": anon, "Authorization": "Bearer " + token}, timeout=10)
        if response.status_code in (401, 403):
            raise HTTPException(401, "Sign in to continue.")
        response.raise_for_status()
        user = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Sign-in service unavailable.") from None
    if not isinstance(user, dict) or not user.get("id") or user.get("is_anonymous"):
        raise HTTPException(401, "Sign in to continue.")
    profile = service_json("POST", "/rest/v1/rpc/pigem_s5_actor",
                           json={"auth_user": user["id"]})
    if not isinstance(profile, dict) or not profile.get("id") or profile.get("role") not in ROLES:
        raise HTTPException(403, "Account access unavailable.")
    return Actor(profile["id"], profile["role"], profile.get("username") or "",
                 profile.get("email") or "", profile.get("full_name") or "")


def identity_for(identifier, portal):
    if portal not in PORTAL_ROLES or not identifier.strip() or len(identifier) > 320:
        return None
    return service_json("POST", "/rest/v1/rpc/pigem_s5_sign_in_identity", json={
        "login_identifier": identifier.strip(), "portal_roles": PORTAL_ROLES[portal],
    })


def auth_request(route, payload, params=None):
    base, _ = service_settings()
    anon = getenv("SUPABASE_ANON_KEY", "").strip()
    if not anon:
        raise HTTPException(503, "Sign-in service unavailable.")
    try:
        response = httpx.post(base + "/auth/v1/" + route, params=params, json=payload,
                              headers={"apikey": anon}, timeout=12)
    except httpx.HTTPError:
        raise HTTPException(503, "Sign-in service unavailable.") from None
    if response.status_code == 429:
        raise HTTPException(429, "Please wait before trying again.")
    if response.status_code >= 500:
        raise HTTPException(503, "Sign-in service unavailable.")
    return response


def sign_in(identifier, portal, password, captcha):
    if _auth.verify_recaptcha(captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check before signing in.")
    identity = identity_for(identifier, portal)
    if not identity or not identity.get("email"):
        raise HTTPException(401, "Invalid sign-in details.")
    response = auth_request("token", {
        "email": identity["email"], "password": password,
    }, {"grant_type": "password"})
    if not response.is_success:
        raise HTTPException(401, "Invalid sign-in details.")
    data = response.json()
    if (data.get("user", {}).get("id") != identity["id"]
            or not data.get("access_token") or not data.get("refresh_token")):
        raise HTTPException(401, "Invalid sign-in details.")
    return {key: data[key] for key in ("access_token", "refresh_token")}


def request_recovery(identifier, captcha):
    if _auth.verify_recaptcha(captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check before continuing.")
    callback = getenv("PIGEM_S5_RECOVERY_CALLBACK", "").strip()
    location = urlsplit(callback)
    loopback = location.hostname in {"localhost", "127.0.0.1", "::1"}
    if (not location.hostname or location.query or location.fragment or location.username or location.password
            or (location.scheme != "https" and not (loopback and location.scheme == "http"))):
        raise HTTPException(503, "Recovery service unavailable.")
    identity = identity_for(identifier, "customer")
    if identity and identity.get("email"):
        try:
            auth_request("recover", {
                "email": identity["email"],
            }, {"redirect_to": callback})
        except HTTPException:
            # The caller gets the same response for unknown and undeliverable accounts.
            return


def application_access(actor, application):
    if actor.role == "customer":
        return application.get("customer_id") == actor.profile_id
    if actor.role in ("manager", "admin"):
        return True
    if actor.role != "agent":
        return False
    assignment = (application.get("assigned_agent") or "").strip().lower()
    names = {value.strip().lower() for value in (actor.username, actor.email) if value.strip()}
    return (assignment.lstrip("@") in names if assignment else
            application.get("agent_id") == actor.profile_id)


def application_for(actor, reference, *, by_public_reference=False):
    field = "ref_no" if by_public_reference else "id"
    rows = service_json("GET", "/rest/v1/applications", params={
        "select": "id,ref_no,customer_id,agent_id,assigned_agent,email,status",
        field: "eq." + reference,
        "limit": "1",
    })
    if not rows or not application_access(actor, rows[0]):
        raise HTTPException(404, "Application unavailable.")
    return rows[0]


def document_key(value, base):
    source = urlsplit(value or "")
    if source.scheme or source.netloc:
        allowed = urlsplit(base)
        if (source.scheme != allowed.scheme or source.netloc != allowed.netloc
                or not source.path.startswith(DOCUMENT_PREFIX)):
            raise ValueError("Unexpected document location")
        key = unquote(source.path.removeprefix(DOCUMENT_PREFIX))
    else:
        key = source.path
    if (source.query or source.fragment or not key or len(key) > 512 or "\\" in key or "%" in key
            or any(part in ("", ".", "..") for part in key.split("/"))
            or any(ord(char) < 32 or ord(char) == 127 for char in key)):
        raise ValueError("Invalid document path")
    return quote(key, safe="/")


def load_document(value):
    base, headers = service_settings()
    key = document_key(value, base)
    data = bytearray()
    with httpx.stream("GET", f"{base}/storage/v1/object/authenticated/documents/{key}",
                      headers=headers, timeout=20, follow_redirects=False) as response:
        response.raise_for_status()
        for block in response.iter_bytes():
            data.extend(block)
            if len(data) > DOCUMENT_LIMIT:
                raise ValueError("Document exceeds screening size limit")
    return bytes(data)


def validate_document(data):
    if not data or len(data) > DOCUMENT_LIMIT:
        raise HTTPException(413, "Choose a photo smaller than 12 MB.")
    try:
        with Image.open(BytesIO(data)) as image:
            content_type = IMAGE_MIME.get(image.format)
            if (not content_type or image.width * image.height > 25_000_000
                    or getattr(image, "n_frames", 1) != 1):
                raise ValueError("Unsupported image")
            image.verify()
        with Image.open(BytesIO(data)) as image:
            image.load()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(415, "Choose a valid JPG, PNG or WebP photo.") from None
    return content_type


def store_correction_photo(actor, application, data):
    if (actor.role != "customer" or not application_access(actor, application)
            or application.get("status") != "Needs Correction"):
        raise HTTPException(403, "This application is unavailable for corrections.")
    return store_application_photo(application["id"], "correction", data)


def store_provider_photo(actor, application, data):
    if actor.role != "agent" or not application_access(actor, application):
        raise HTTPException(403, "Provider evidence is unavailable for this application.")
    return store_application_photo(application["id"], "provider-evidence", data)


def store_application_photo(application_id, folder, data):
    content_type = validate_document(data)
    key = f"{folder}/{uuid4()}.{content_type.split('/')[1]}"
    base, headers = service_settings()
    try:
        response = httpx.post(f"{base}/storage/v1/object/documents/{key}", content=data,
                              headers={**headers, "Content-Type": content_type, "x-upsert": "false"},
                              timeout=20)
        response.raise_for_status()
    except httpx.HTTPError:
        raise HTTPException(503, "Document storage unavailable.") from None
    service_json("POST", "/rest/v1/rpc/pigem_s5_register_document", json={
        "application_key": application_id, "object_key": key,
    })
    return key


def sign_document(actor, value):
    base, headers = service_settings()
    try:
        quoted = document_key(value, base)
    except ValueError:
        raise HTTPException(404, "Document unavailable.") from None
    matching = service_json("POST", "/rest/v1/rpc/pigem_s5_document_application",
                            json={"object_key": unquote(quoted)})
    if not matching:
        raise HTTPException(404, "Document unavailable.")
    provider_evidence = unquote(quoted).startswith("provider-evidence/")
    can_read_queue_photo = (actor.role == "agent" and matching.get("status") == "Pending Review"
                            and not (matching.get("assigned_agent") or "").strip() and not provider_evidence)
    if ((not can_read_queue_photo and not application_access(actor, matching))
            or (actor.role == "customer" and provider_evidence)):
        raise HTTPException(404, "Document unavailable.")
    result = service_json("POST", f"/storage/v1/object/sign/documents/{quoted}",
                          json={"expiresIn": 120})
    relative = result.get("signedURL") if isinstance(result, dict) else None
    if not relative or not relative.startswith("/object/sign/documents/"):
        raise HTTPException(503, "Document storage unavailable.")
    return base + "/storage/v1" + relative


def send_application_notification(actor, app, template, send):
    status = app.get("status")
    valid_status = (status == "Needs Correction" if template == "correction"
                    else status in {"Approved", "Rejected", "Encoding", "Needs Correction"})
    if (actor.role not in {"agent", "manager"} or not application_access(actor, app)
            or template not in {"correction", "status_update"}
            or not valid_status or not app.get("email")):
        raise HTTPException(403, "Notification unavailable.")
    return send(to=app["email"], subject="PIGEM application update",
                message="Sign in to PIGEM to view your application update.",
                template_type="status_update",
                payload={"ref_no": app["ref_no"], "status": app["status"]})
