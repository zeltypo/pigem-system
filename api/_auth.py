from os import getenv
import httpx
from fastapi import Header, HTTPException
import _access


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
    """Fail closed for paid AI requests; legacy public login is not proof of identity."""
    from _s5_access import enabled, verified_actor

    if enabled():
        actor = verified_actor(authorization)
        if actor.role not in {"agent", "manager"}:
            raise HTTPException(403, "Only authorized Agents and Managers can run AI screening.")
        return {"id": actor.profile_id, "role": actor.role}
    try:
        return _access.verify_screening_staff(authorization)
    except _access.AccessError as error:
        raise HTTPException(status_code=error.status, detail=str(error)) from None
