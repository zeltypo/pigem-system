"""Authentication & Guest Application API endpoints."""

import os
import re
import httpx
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Header, Request
from pydantic import BaseModel, Field

from . import access


router = APIRouter(prefix="/api/auth", tags=["auth"])


# ============================================================
# Pydantic Models
# ============================================================

class GuestStartRequest(BaseModel):
    form_data: dict = Field(default_factory=dict)
    captcha: str = Field(max_length=8192)


class GuestStartResponse(BaseModel):
    guest_id: str
    reference_no: str


class VerifyCaptchaRequest(BaseModel):
    token: str = Field(max_length=8192)
    action: str = Field(default="apply", max_length=50)


class VerifyCaptchaResponse(BaseModel):
    verified: bool
    score: Optional[float] = None
    error: Optional[str] = None


class RequestOtpRequest(BaseModel):
    email: str = Field(max_length=254)
    purpose: str = Field(pattern="^(signup|login|recovery)$")


class RequestOtpResponse(BaseModel):
    sent: bool


class VerifyOtpRequest(BaseModel):
    email: str = Field(max_length=254)
    code: str = Field(min_length=4, max_length=10)
    purpose: str = Field(pattern="^(signup|login|recovery)$")


class VerifyOtpResponse(BaseModel):
    verified: bool
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    user_id: Optional[str] = None


class CompleteGuestRequest(BaseModel):
    guest_id: str
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,30}$")


class CompleteGuestResponse(BaseModel):
    profile_id: str
    username: str
    email: str


class SessionResponse(BaseModel):
    profile_id: str
    username: str
    email: str
    full_name: str
    role: str


# ============================================================
# Helpers
# ============================================================

def _supabase_settings() -> tuple[str, dict]:
    """Get Supabase base URL and service role headers."""
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base or not key:
        raise HTTPException(503, "Secure data service unavailable.")
    return base, {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def _supabase_anon_headers() -> dict:
    """Get Supabase anon key headers for auth endpoints."""
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not base or not anon:
        raise HTTPException(503, "Sign-in service unavailable.")
    return {"apikey": anon, "Content-Type": "application/json"}


async def _verify_recaptcha_v2(token: str, remote_ip: str = "") -> dict:
    """Verify reCAPTCHA v2 token with Google."""
    secret = os.getenv("RECAPTCHA_SECRET_KEY", "").strip()
    if not secret:
        return {"verified": False, "error": "CAPTCHA verification is not configured."}
    if not token or not token.strip():
        return {"verified": False, "error": "Missing CAPTCHA verification token."}

    payload = {"secret": secret, "response": token.strip()}
    if remote_ip:
        payload["remoteip"] = remote_ip

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post("https://www.google.com/recaptcha/api/siteverify", data=payload)
        if resp.status_code == 200:
            body = resp.json()
            return {
                "verified": bool(body.get("success")),
                "score": body.get("score"),
                "hostname": body.get("hostname"),
                "error_codes": body.get("error-codes") or [],
            }
    except Exception as err:
        return {"verified": False, "error": str(err)}

    return {"verified": False, "error": "CAPTCHA verification service returned an error."}


def _client_ip(request: Request) -> str:
    """Extract client IP from request."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else ""


# ============================================================
# Endpoints
# ============================================================

@router.post("/guest-start", response_model=GuestStartResponse)
async def guest_start(request: Request, data: GuestStartRequest):
    """Start a guest application with CAPTCHA verification."""
    # Verify reCAPTCHA v2
    captcha_result = await _verify_recaptcha_v2(data.captcha, _client_ip(request))
    if not captcha_result.get("verified"):
        raise HTTPException(403, captcha_result.get("error", "Complete the security check."))

    # Call RPC to register guest application
    base, headers = _supabase_settings()
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            f"{base}/rest/v1/rpc/pigem_register_guest",
            headers=headers,
            json={"guest_data": data.form_data, "captcha_token": data.captcha},
        )
    if resp.status_code != 200:
        raise HTTPException(503, "Guest registration unavailable.")
    result = resp.json()
    return GuestStartResponse(guest_id=result["guest_id"], reference_no=result["reference_no"])


@router.post("/verify-captcha", response_model=VerifyCaptchaResponse)
async def verify_captcha(request: Request, data: VerifyCaptchaRequest):
    """Verify reCAPTCHA v2 token."""
    result = await _verify_recaptcha_v2(data.token, _client_ip(request))
    return VerifyCaptchaResponse(
        verified=result.get("verified", False),
        score=result.get("score"),
        error=result.get("error"),
    )


@router.post("/request-otp", response_model=RequestOtpResponse)
async def request_otp(data: RequestOtpRequest):
    """Request OTP for signup, login, or recovery."""
    # Validate email
    email = data.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "Enter a valid email address.")

    # For signup, require Gmail
    if data.purpose == "signup" and not email.endswith("@gmail.com"):
        raise HTTPException(422, "Gmail address required for signup.")

    # Call Supabase Auth to send OTP
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not base or not anon:
        raise HTTPException(503, "Sign-in service unavailable.")

    callback = os.getenv("PIGEM_RECOVERY_CALLBACK", "").strip()
    if not callback:
        raise HTTPException(503, "Recovery service unavailable.")

    # Determine auth endpoint based on purpose
    if data.purpose == "signup":
        auth_endpoint = "signup"
        payload = {"email": email, "password": "", "data": {}}
    elif data.purpose == "login":
        auth_endpoint = "token"
        payload = {"email": email, "grant_type": "password", "password": ""}
    else:  # recovery
        auth_endpoint = "recover"
        payload = {"email": email, "redirect_to": callback}

    async with httpx.AsyncClient(timeout=12) as client:
        resp = await client.post(
            f"{base}/auth/v1/{auth_endpoint}",
            headers={"apikey": anon, "Content-Type": "application/json"},
            json=payload,
        )

    if resp.status_code >= 400:
        # Keep response same for unknown/undeliverable accounts
        return RequestOtpResponse(sent=True)

    return RequestOtpResponse(sent=True)


@router.post("/verify-otp", response_model=VerifyOtpResponse)
async def verify_otp(data: VerifyOtpRequest):
    """Verify OTP code and return session tokens."""
    email = data.email.strip().lower()
    code = data.code.strip()

    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not base or not anon:
        raise HTTPException(503, "Sign-in service unavailable.")

    # Verify OTP via Supabase Auth
    async with httpx.AsyncClient(timeout=12) as client:
        resp = await client.post(
            f"{base}/auth/v1/verify",
            headers={"apikey": anon, "Content-Type": "application/json"},
            json={"email": email, "code": code, "type": "email"},
        )

    if resp.status_code != 200:
        raise HTTPException(401, "Invalid or expired code.")

    auth_data = resp.json()
    if not auth_data.get("access_token") or not auth_data.get("refresh_token"):
        raise HTTPException(401, "Invalid or expired code.")

    # Create server-side session record
    base_svc, headers_svc = _supabase_settings()
    user_id = auth_data.get("user", {}).get("id")
    if user_id:
        from datetime import datetime, timedelta, timezone
        expires_at = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        async with httpx.AsyncClient(timeout=15) as client:
            await client.post(
                f"{base_svc}/rest/v1/sessions",
                headers=headers_svc,
                json={
                    "user_id": user_id,
                    "auth_user_id": user_id,
                    "expires_at": expires_at,
                },
            )

    return VerifyOtpResponse(
        verified=True,
        access_token=auth_data["access_token"],
        refresh_token=auth_data["refresh_token"],
        user_id=user_id,
    )


@router.post("/complete-guest", response_model=CompleteGuestResponse)
async def complete_guest(request: Request, data: CompleteGuestRequest):
    """Convert guest application to registered customer account."""
    # Require valid Supabase Auth session
    user = access.verified_auth_user(request.headers.get("authorization"))
    auth_user_id = user.get("id")
    if not auth_user_id:
        raise HTTPException(401, "Valid sign-in required.")

    # Call RPC to create customer account from guest
    base, headers = _supabase_settings()
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            f"{base}/rest/v1/rpc/pigem_create_customer_account",
            headers=headers,
            json={"auth_user_id": auth_user_id, "guest_id": data.guest_id, "username": data.username},
        )

    if resp.status_code == 409:
        raise HTTPException(409, "Guest application not found, expired, or username taken.")
    if resp.status_code != 200:
        raise HTTPException(503, "Account creation unavailable.")

    result = resp.json()
    return CompleteGuestResponse(
        profile_id=result["profile_id"],
        username=result["username"],
        email=result["email"],
    )


@router.get("/session", response_model=SessionResponse)
async def get_session(authorization: str = Header(default="")):
    """Validate session and return user profile."""
    actor = access.verified_actor(authorization)
    return SessionResponse(
        profile_id=actor.profile_id,
        username=actor.username,
        email=actor.email,
        full_name=actor.full_name,
        role=actor.role,
    )


@router.post("/logout", status_code=204)
async def logout(authorization: str = Header(default="")):
    """Revoke current session."""
    actor = access.verified_actor(authorization)

    # Revoke Supabase Auth session
    base = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if base and anon:
        token = authorization.partition(" ")[2] if authorization.startswith("Bearer ") else ""
        if token:
            async with httpx.AsyncClient(timeout=8) as client:
                await client.post(
                    f"{base}/auth/v1/logout",
                    headers={"apikey": anon, "Authorization": f"Bearer {token}"},
                    params={"scope": "global"},
                )

    # Revoke server-side session record
    base_svc, headers_svc = _supabase_settings()
    async with httpx.AsyncClient(timeout=15) as client:
        await client.post(
            f"{base_svc}/rest/v1/rpc/pigem_revoke_session",
            headers=headers_svc,
            json={"session_id": actor.profile_id},  # Using profile_id as session identifier
        )

    return None