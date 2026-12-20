"""Verified accounts and private application access."""
from dataclasses import dataclass
from io import BytesIO
from os import getenv
from time import sleep
from urllib.parse import quote, unquote, urlsplit
from uuid import uuid4

import re
import httpx
from fastapi import Header, HTTPException
from PIL import Image, UnidentifiedImageError


ROLES = {"customer", "agent", "manager", "admin"}
DOCUMENT_PREFIX = "/storage/v1/object/public/documents/"
DOCUMENT_LIMIT = 12_000_000
IMAGE_MIME = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
PORTAL_ROLES = {"customer": ["customer"], "staff": ["agent", "manager"], "admin": ["admin"]}


def service_settings():
    base = getenv("SUPABASE_URL", "").rstrip("/")
    key = getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base or not key:
        raise HTTPException(503, "Secure data service unavailable.")
    return base, {"apikey": key, "Authorization": "Bearer " + key}


# One shared connection pool: a warm Vercel function reuses its open connections to
# Supabase instead of opening a new secure connection for every call.
_client = httpx.Client(timeout=12, limits=httpx.Limits(max_connections=20, max_keepalive_connections=10,
                                                      keepalive_expiry=30))
# The request never reached Supabase, so it is safe to send again for any method.
_NOT_SENT = (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout)
# Supabase may have started the work; only reads are sent again.
_READ_RETRY = (httpx.ReadTimeout, httpx.RemoteProtocolError)
_RETRY_WAITS = (0.4, 1.0)


def supabase_request(method, url, **kwargs):
    """Send one request to Supabase, trying again briefly when the connection fails.
    Raises httpx.HTTPError after the last try."""
    read = method.upper() in {"GET", "HEAD"}
    for attempt in range(len(_RETRY_WAITS) + 1):
        try:
            response = _client.request(method, url, **kwargs)
        except _NOT_SENT + _READ_RETRY as error:
            if attempt == len(_RETRY_WAITS) or not (isinstance(error, _NOT_SENT) or read):
                raise
        else:
            if not (read and response.status_code in (502, 503, 504)) or attempt == len(_RETRY_WAITS):
                return response
        sleep(_RETRY_WAITS[attempt])


def _json_result(route, call):
    try:
        response = call()
    except httpx.HTTPError as error:
        print(f"supabase route={route.split('?')[0]} error=unreachable kind={type(error).__name__}", flush=True)
        raise HTTPException(503, "Secure data service unavailable.") from None
    if response.status_code >= 400:
        raise _upstream_error(route, response)
    try:
        return response.json() if response.content else None
    except ValueError:
        raise HTTPException(503, "Secure data service unavailable.") from None


def service_json(method, route, *, headers_extra=None, **kwargs):
    base, headers = service_settings()
    headers.update(headers_extra or {})
    return _json_result(route, lambda: supabase_request(method, base + route, headers=headers, **kwargs))


def user_rpc(authorization, name, payload=None):
    """Call a database function as the signed-in user (their own session token), so the
    function sees auth.uid() and the 'authenticated' permission. Used for functions that
    check the caller's role themselves, such as agent invitations."""
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "Sign in to continue.")
    base, _ = service_settings()
    anon = getenv("SUPABASE_ANON_KEY", "").strip()
    if not anon:
        raise HTTPException(503, "Secure data service unavailable.")
    route = "/rest/v1/rpc/" + name
    headers = {"apikey": anon, "Authorization": "Bearer " + token}
    return _json_result(route, lambda: supabase_request("POST", base + route, headers=headers, json=payload or {}))


def _upstream_error(route, response):
    """Log the real Supabase error (never the keys) and turn it into a clear message."""
    try:
        error = response.json()
    except ValueError:
        error = {}
    if not isinstance(error, dict):
        error = {}
    code = str(error.get("code") or error.get("error_code") or "")
    message = str(error.get("message") or error.get("msg") or error.get("error_description") or "")[:300]
    print(f"supabase route={route.split('?')[0]} status={response.status_code} code={code} message={message}", flush=True)
    if code in {"PT409", "PT503"}:
        return HTTPException(int(code[2:]), message)
    # P0001 = a RAISE EXCEPTION written in our own SQL, so the text is safe to show.
    if code == "P0001" and message:
        return HTTPException(409, message)
    if code == "23505":
        return HTTPException(409, "That record already exists.")
    return HTTPException(503, "Secure data service unavailable.")


@dataclass(frozen=True)
class Actor:
    profile_id: str
    role: str
    username: str = ""
    email: str = ""
    full_name: str = ""


def verified_auth_user(authorization):
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise HTTPException(401, "Sign in to continue.")
    base, _ = service_settings()
    anon = getenv("SUPABASE_ANON_KEY", "").strip()
    if not anon:
        raise HTTPException(503, "Sign-in service unavailable.")
    try:
        response = supabase_request("GET", base + "/auth/v1/user",
                                    headers={"apikey": anon, "Authorization": "Bearer " + token}, timeout=10)
        if response.status_code in (401, 403):
            raise HTTPException(401, "Sign in to continue.")
        response.raise_for_status()
        user = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Sign-in service unavailable.") from None
    if not isinstance(user, dict) or not user.get("id") or user.get("is_anonymous"):
        raise HTTPException(401, "Sign in to continue.")
    return user


def verified_actor(authorization):
    return actor_for_user(verified_auth_user(authorization))


def actor_for_user(user):
    profile = service_json("POST", "/rest/v1/rpc/pigem_actor",
                           json={"auth_user": user["id"]})
    if not isinstance(profile, dict) or not profile.get("id") or profile.get("role") not in ROLES:
        raise HTTPException(403, "Account access unavailable.")
    return Actor(profile["id"], profile["role"], profile.get("username") or "",
                 profile.get("email") or "", profile.get("full_name") or "")


def identity_for(identifier, portal):
    if portal not in PORTAL_ROLES or not identifier.strip() or len(identifier) > 320:
        return None
    return service_json("POST", "/rest/v1/rpc/pigem_sign_in_identity", json={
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


def end_auth_sessions(token, scope):
    base, _ = service_settings()
    try:
        response = httpx.post(base + "/auth/v1/logout", params={"scope": scope}, headers={
            "apikey": getenv("SUPABASE_ANON_KEY", ""), "Authorization": "Bearer " + token,
        }, timeout=8)
        return response.is_success
    except httpx.HTTPError:
        return False


def change_auth_password(token, password):
    base, _ = service_settings()
    try:
        response = httpx.put(base + "/auth/v1/user", json={"password": password}, headers={
            "apikey": getenv("SUPABASE_ANON_KEY", ""), "Authorization": "Bearer " + token,
        }, timeout=10)
    except httpx.HTTPError:
        raise HTTPException(503, "Password update is unavailable.") from None
    if not response.is_success:
        raise HTTPException(422, "The password could not be changed. Request a new code and use a different password.")


DISABLED_ACCOUNT = "This account is disabled. Contact the System Administrator to turn it back on."


def _disabled_staff_login(identifier, password):
    """True when the username belongs to a disabled Agent or Manager AND the password is right.
    The password is checked first, so a stranger cannot learn which accounts exist."""
    name = identifier.strip().lstrip("@")
    if not re.fullmatch(r"[A-Za-z0-9_.]{3,30}", name):
        return False
    try:
        rows = service_json("GET", "/rest/v1/users", params={
            "select": "id,username", "username": f"ilike.{name}", "role": "in.(agent,manager)",
            "active": "is.false", "limit": 5})
        profile = next((row for row in rows or [] if (row.get("username") or "").lower() == name.lower()), None)
        if not profile:
            return False
        auth_id = service_json("POST", "/rest/v1/rpc/pigem_staff_auth_id", json={"profile_key": profile["id"]})
        login = service_json("GET", f"/auth/v1/admin/users/{auth_id}") if auth_id else None
        email = (login or {}).get("email")
        if not email:
            return False
        response = auth_request("token", {"email": email, "password": password}, {"grant_type": "password"})
    except HTTPException:
        return False
    if not response.is_success:
        return False
    token = response.json().get("access_token")
    if token:
        end_auth_sessions(token, "local")
    return True


def sign_in(identifier, portal, password, captcha):
    if verify_recaptcha(captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check before signing in.")
    identity = identity_for(identifier, portal)
    if not identity or not identity.get("email"):
        if portal == "staff" and _disabled_staff_login(identifier, password):
            raise HTTPException(423, DISABLED_ACCOUNT)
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
    try:
        service_json("POST", "/rest/v1/rpc/pigem_record_login", json={"auth_user": identity["id"]})
    except HTTPException:
        pass
    # A Customer who signs in gets every application submitted with the same verified Gmail.
    attach_applications(identity["id"])
    return {key: data[key] for key in ("access_token", "refresh_token")}


def attach_applications(auth_user_id):
    """Connect unowned applications whose Gmail equals this account's verified Gmail. Returns how many."""
    try:
        return service_json("POST", "/rest/v1/rpc/pigem_attach_applications", json={"auth_user": auth_user_id}) or 0
    except HTTPException:
        # Sign-in must still work; the next sign-in tries again.
        return 0


def request_recovery(identifier, captcha, *, verified_captcha=False):
    if not verified_captcha and verify_recaptcha(captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check before continuing.")
    callback = getenv("PIGEM_RECOVERY_CALLBACK", "").strip()
    location = urlsplit(callback)
    loopback = location.hostname in {"localhost", "127.0.0.1", "::1"}
    if (not location.hostname or location.query or location.fragment or location.username or location.password
            or (location.scheme != "https" and not (loopback and location.scheme == "http"))):
        raise HTTPException(503, "Recovery service unavailable.")
    email = identifier.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "Enter a valid email address.")
    if email.endswith("@customer.pigem.invalid"):
        return
    try:
        auth_request("recover", {"email": email}, {"redirect_to": callback})
    except HTTPException:
        # Keep the response the same for unknown and undeliverable accounts.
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
        "select": "id,ref_no,customer_id,agent_id,assigned_agent,email,status,rejection_level,customer_instruction",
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
        raise HTTPException(413, "Choose a photo up to 12 MB.")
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


def validate_uploaded_document(user_id, kind, path):
    if not isinstance(path, str) or not re.fullmatch(
        re.escape(f"{kind}/{user_id}/") + r"[0-9a-f-]{36}\.(jpg|png|webp)", path
    ):
        raise HTTPException(422, "Invalid upload reference.")
    try:
        mime = validate_document(load_document(path))
        expected = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[path.rsplit(".", 1)[1]]
        if mime != expected:
            raise HTTPException(415, "The file type does not match the photo content.")
        return mime
    except (ValueError, httpx.HTTPError):
        raise HTTPException(422, "The photo is incomplete or unavailable.") from None


def attach_uploaded_document(actor, application, kind, user_id, path):
    if kind == "correction":
        allowed = (actor.role == "customer" and application.get("status") == "Rejected"
                   and application.get("rejection_level") == "minor")
    else:
        allowed = kind == "provider-evidence" and actor.role == "agent" and bool(application.get("assigned_agent"))
    if not allowed or not application_access(actor, application):
        raise HTTPException(403, "Document upload unavailable.")
    validate_uploaded_document(user_id, kind, path)
    service_json("POST", "/rest/v1/rpc/pigem_register_document", json={
        "application_key": application["id"], "object_key": path,
    })
    return path


def document_access(actor, value):
    base, _ = service_settings()
    try:
        quoted = document_key(value, base)
    except ValueError:
        raise HTTPException(404, "Document unavailable.") from None
    matching = service_json("POST", "/rest/v1/rpc/pigem_document_application",
                            json={"object_key": unquote(quoted)})
    if not matching:
        raise HTTPException(404, "Document unavailable.")
    provider_evidence = unquote(quoted).startswith("provider-evidence/")
    can_read_queue_photo = (actor.role == "agent" and matching.get("status") == "Pending Review"
                            and not (matching.get("assigned_agent") or "").strip() and not provider_evidence)
    if ((not can_read_queue_photo and not application_access(actor, matching))
            or (actor.role == "customer" and provider_evidence)):
        raise HTTPException(404, "Document unavailable.")
    return quoted, matching


def sign_document(actor, value):
    quoted, _ = document_access(actor, value)
    base, _ = service_settings()
    result = service_json("POST", f"/storage/v1/object/sign/documents/{quoted}",
                          json={"expiresIn": 120})
    relative = result.get("signedURL") if isinstance(result, dict) else None
    if not relative or not relative.startswith("/object/sign/documents/"):
        raise HTTPException(503, "Document storage unavailable.")
    return base + "/storage/v1" + relative


class SupabaseTokenVerifier:
    def _get_credentials(self) -> tuple:
        url = (getenv("SUPABASE_URL") or "").strip().rstrip("/")
        key = (getenv("SUPABASE_ANON_KEY") or "").strip()
        return url, key

    def is_configured(self) -> bool:
        url, key = self._get_credentials()
        return bool(url and key)

    def is_recaptcha_configured(self) -> bool:
        secret = (getenv("RECAPTCHA_SECRET_KEY") or "").strip()
        return bool(secret)

    def verify_recaptcha_token(self, response_token: str, remote_ip: str = "") -> dict:
        clean_token = (response_token or "").strip()
        if not clean_token:
            return {"verified": False, "reason": "Missing CAPTCHA verification token."}
        secret = (getenv("RECAPTCHA_SECRET_KEY") or "").strip()
        if not secret:
            return {"verified": False, "reason": "CAPTCHA verification is not configured."}
        payload = {"secret": secret, "response": clean_token}
        if remote_ip:
            payload["remoteip"] = remote_ip
        try:
            reply = httpx.post(
                "https://www.google.com/recaptcha/api/siteverify",
                data=payload,
                timeout=10,
            )
            if reply.status_code == 200:
                body = reply.json()
                return {
                    "verified": bool(body.get("success")),
                    "hostname": body.get("hostname") or "",
                    "error_codes": body.get("error-codes") or [],
                }
        except Exception as err:
            return {"verified": False, "reason": str(err)}
        return {"verified": False, "reason": "CAPTCHA verification service returned an error."}


_verifier = SupabaseTokenVerifier()


def is_configured() -> bool:
    return _verifier.is_configured()


def is_recaptcha_configured() -> bool:
    return _verifier.is_recaptcha_configured()


def verify_recaptcha(token: str, remote_ip: str = "") -> dict:
    return _verifier.verify_recaptcha_token(token, remote_ip)


def require_screening_staff(authorization: str = Header(default="")) -> dict:
    actor = verified_actor(authorization)
    if actor.role not in {"agent", "manager"}:
        raise HTTPException(403, "Only authorized Agents and Managers can run AI screening.")
    return {"id": actor.profile_id, "role": actor.role}
