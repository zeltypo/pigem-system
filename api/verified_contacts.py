"""Optional mailbox verification for Customers with an independent Auth identity."""
import re
from hashlib import sha256
from hmac import digest
from os import getenv
from secrets import randbelow, token_urlsafe

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

import access
import communications
import mailer
from site_content import rpc

router = APIRouter(prefix="/api/communication/email")


def gmail_address(value):
    value = value.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._+\-]{0,63}@gmail\.com", value):
        return None
    local = value.split("@")[0].split("+")[0].replace(".", "")
    return local + "@gmail.com" if re.fullmatch(r"[a-z0-9]+", local) else None


def verification_digest(account, address, code):
    key = getenv("SCREENING_WORKER_SECRET", "")
    if not key:
        raise HTTPException(503, "Email verification is unavailable.")
    return digest(key.encode(), f"pigem:verify-email:{account}:{address}:{code}".encode(), "sha256").hex()


class StartVerification(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=250)


class ConfirmVerification(BaseModel):
    email: str = Field(max_length=254)
    code: str = Field(pattern=r"^[0-9]{6}$")


@router.post("/start", status_code=204)
def start_verification(data: StartVerification, request: Request):
    user = communications.current_customer(request)
    if not user.get("email", "").endswith("@customer.pigem.invalid"):
        raise HTTPException(422, "Use your existing Supabase account email.")
    address = gmail_address(data.email)
    if not address:
        raise HTTPException(422, "Enter a valid Gmail address.")
    if not mailer.is_configured():
        raise HTTPException(503, "Email verification is unavailable.")
    sign_in = access.auth_request("token", {"email": user["email"], "password": data.password},
                                  {"grant_type": "password"})
    if not sign_in.is_success or sign_in.json().get("user", {}).get("id") != user["id"]:
        raise HTTPException(403, "Your current password could not be verified.")
    proof_session = sign_in.json().get("access_token")
    if not proof_session or not access.end_auth_sessions(proof_session, "local"):
        raise HTTPException(503, "Could not complete the security check. Try again.")
    code = f"{randbelow(1_000_000):06d}"
    if rpc("pigem_issue_email_challenge", target=user["id"], address=address, operation="verify",
           proof=verification_digest(user["id"], address, code)):
        result = mailer.code_email(address, code, "verify your Gmail address on PIGEM")
        if not result.get("sent"):
            raise HTTPException(503, "The verification email could not be sent. Try again in one minute.")
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@router.post("/confirm", status_code=204)
def confirm_verification(data: ConfirmVerification, request: Request):
    user = communications.current_customer(request)
    address = gmail_address(data.email)
    if not address or rpc("pigem_consume_email_challenge", target=user["id"], address=address,
                          operation="verify", proof=verification_digest(user["id"], address, data.code)) != "verified":
        raise HTTPException(422, "The code could not be used. Check the latest email or request a new code.")
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


def request_recovery_for_verified_contact(identifier, captcha):
    if access.verify_recaptcha(captcha).get("verified") is not True:
        raise HTTPException(403, "Complete the security check before continuing.")
    address = gmail_address(identifier)
    owner = rpc("pigem_verified_email_owner", address=address) if address else None
    if not owner:
        return access.request_recovery(identifier, captcha, verified_captcha=True)
    callback = getenv("PIGEM_RECOVERY_CALLBACK", "").strip()
    if callback != communications.portal_url("login.html") or not callback or not mailer.is_configured():
        return
    secret = token_urlsafe(32)
    if rpc("pigem_issue_email_challenge", target=owner, address=address, operation="recover",
           proof=sha256(secret.encode()).hexdigest()):
        link = callback + "#pigem_email_reset=" + secret
        try:
            mailer.send(to=address, subject="Reset your PIGEM password",
                        message="We received a request to reset your password.\n"
                                "Select the button below. The link expires in 10 minutes.\n"
                                "If you did not ask for this, you can ignore this email.",
                        button_label="Reset password", button_url=link)
        except Exception:
            return


class EmailReset(BaseModel):
    key: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    password: str = Field(min_length=8, max_length=72)


@router.post("/reset")
def reset_password(data: EmailReset, response: Response):
    if len(data.password.encode()) > 72 or not re.fullmatch(
        r"(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9\s]).{8,72}", data.password
    ):
        raise HTTPException(422, "Use uppercase, lowercase, a number and a symbol.")
    proof = sha256(data.key.encode()).hexdigest()
    record = rpc("pigem_email_recovery_owner", key_digest=proof)
    unavailable = "This reset link is invalid, expired or already used. Request a new link."
    if not record:
        raise HTTPException(422, unavailable)
    account = record["account"]
    identity = rpc("pigem_consume_email_challenge", target=account, address=record["address"],
                   operation="recover", proof=proof)
    if not identity:
        raise HTTPException(422, unavailable)
    link = access.service_json("POST", "/auth/v1/admin/generate_link", json={"type": "recovery", "email": identity}) or {}
    hashed = link.get("hashed_token")
    if not hashed:
        raise HTTPException(503, "Password recovery is unavailable. Request a new link.")
    verified = access.auth_request("verify", {"type": "recovery", "token_hash": hashed})
    auth = verified.json() if verified.is_success else {}
    token = auth.get("access_token")
    if auth.get("user", {}).get("id") != account or not token:
        raise HTTPException(422, unavailable)
    try:
        if not access.end_auth_sessions(token, "others"):
            raise HTTPException(503, "Could not end existing sessions. Request a new link.")
        if rpc("pigem_verified_email_owner", address=record["address"]) != account:
            raise HTTPException(422, unavailable)
        access.change_auth_password(token, data.password)
    finally:
        signed_out = access.end_auth_sessions(token, "global")
    try:
        rpc("pigem_record_email_recovery", target=account, event_id=proof[:32])
    except HTTPException:
        pass
    response.headers["Cache-Control"] = "no-store"
    return {"message": "Password updated. Sign in using your new password.", "signed_out": signed_out}
