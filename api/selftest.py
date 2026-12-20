"""Live self-test of every outside service PIGEM depends on.

GET /api/selftest  (Authorization: Bearer <SCREENING_WORKER_SECRET>, or an Admin sign-in)
Each check makes one small, harmless request and reports ok / not ok with a short reason.
No email or SMS is sent and no secret value is ever returned.
"""
import smtplib
import ssl
import time
from hmac import compare_digest
from os import getenv

import httpx
from fastapi import APIRouter, HTTPException, Request

import access
import textbee

router = APIRouter(prefix="/api/selftest", tags=["selftest"])


def env(name):
    return (getenv(name) or "").strip()


def check_supabase():
    base = env("SUPABASE_URL").rstrip("/")
    auth = httpx.get(base + "/auth/v1/settings", headers={"apikey": env("SUPABASE_ANON_KEY")}, timeout=10)
    if auth.status_code != 200:
        return False, f"Anon key rejected (HTTP {auth.status_code})"
    key = env("SUPABASE_SERVICE_ROLE_KEY")
    table = httpx.get(base + "/rest/v1/system_settings?select=id&limit=1",
                      headers={"apikey": key, "Authorization": "Bearer " + key}, timeout=10)
    if table.status_code != 200:
        return False, f"Service key or schema problem (HTTP {table.status_code}). Was schema.sql run?"
    return True, "Keys accepted and PIGEM tables found"


def check_openai_model(variable):
    model = env(variable)
    reply = httpx.get("https://api.openai.com/v1/models/" + model,
                      headers={"Authorization": "Bearer " + env("OPENAI_API_KEY")}, timeout=10)
    if reply.status_code == 200:
        return True, f"{model} is available"
    reasons = {401: "API key is wrong", 404: "this account cannot use this model", 429: "no credit or rate limit"}
    return False, f"{model}: {reasons.get(reply.status_code, 'HTTP ' + str(reply.status_code))}"


def check_azure():
    endpoint = env("AZURE_DI_ENDPOINT").rstrip("/")
    reply = httpx.get(endpoint + "/documentintelligence/documentModels?api-version=2024-11-30",
                      headers={"Ocp-Apim-Subscription-Key": env("AZURE_DI_KEY")}, timeout=10)
    if reply.status_code == 200:
        return True, "Document Intelligence key accepted"
    return False, f"HTTP {reply.status_code} (check endpoint, key, or subscription)"


def check_dynamsoft():
    import dynamsoft_capture_vision_bundle as sdk
    code, message = sdk.LicenseManager.init_license(env("DYNAMSOFT_SERVER_LICENSE"))
    if code in (sdk.EnumErrorCode.EC_OK, sdk.EnumErrorCode.EC_LICENSE_CACHE_USED):
        return True, "License accepted"
    return False, f"License problem: {message}"


def check_gmail():
    host, port = env("SMTP_HOST") or "smtp.gmail.com", int(env("SMTP_PORT") or 465)
    password = "".join((getenv("SMTP_PASSWORD") or "").split())
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, context=ssl.create_default_context(), timeout=15)
    else:
        server = smtplib.SMTP(host, port, timeout=15)
        server.starttls(context=ssl.create_default_context())
    try:
        server.login(env("SMTP_USER"), password)
    except smtplib.SMTPAuthenticationError:
        return False, "Gmail rejected SMTP_USER / SMTP_PASSWORD (use a 16-letter app password)"
    except smtplib.SMTPException as error:
        return False, f"Gmail login failed: {type(error).__name__}"
    finally:
        try:
            server.quit()
        except smtplib.SMTPException:
            pass
    return True, "Gmail app password accepted (no email sent)"


def check_recaptcha():
    reply = httpx.post("https://www.google.com/recaptcha/api/siteverify",
                       data={"secret": env("RECAPTCHA_SECRET_KEY"), "response": "selftest"}, timeout=10)
    codes = reply.json().get("error-codes", [])
    if "invalid-input-secret" in codes or "missing-input-secret" in codes:
        return False, "Secret key is wrong"
    return True, "Secret key accepted"


def check_textbee():
    status = textbee.device()
    if status["reason"]:
        return False, f"Phone gateway: {status['reason']} (battery {status['battery']}%, {status['connection']})"
    return True, f"Phone online (battery {status['battery']}%, {status['connection']})"


def check_locationiq():
    reply = httpx.get("https://us1.locationiq.com/v1/search",
                      params={"key": env("LOCATIONIQ_API_KEY"), "q": "Dasmarinas Cavite", "format": "json"}, timeout=10)
    return reply.status_code == 200, "Map key accepted" if reply.status_code == 200 else f"HTTP {reply.status_code}"


CHECKS = [
    ("Supabase (database, login, storage)", check_supabase),
    ("OpenAI photo check model", lambda: check_openai_model("OPENAI_QUALITY_MODEL")),
    ("OpenAI recommendation model", lambda: check_openai_model("OPENAI_MODEL")),
    ("Azure Document Intelligence (reads ID)", check_azure),
    ("Dynamsoft (cleans ID photo)", check_dynamsoft),
    ("Gmail SMTP (sends email)", check_gmail),
    ("Google reCAPTCHA", check_recaptcha),
    ("Textbee SMS phone gateway", check_textbee),
    ("LocationIQ map", check_locationiq),
]


def allowed(request: Request):
    header = request.headers.get("authorization", "")
    secret = env("SCREENING_WORKER_SECRET")
    if secret and compare_digest(header.encode(), ("Bearer " + secret).encode()):
        return True
    return access.verified_actor(header).role == "admin"


@router.get("")
def run_selftest(request: Request):
    if not allowed(request):
        raise HTTPException(403, "Admin sign-in or worker secret required.")
    results = []
    for name, check in CHECKS:
        started = time.monotonic()
        try:
            ok, detail = check()
        except Exception as error:  # one failing service must not stop the other checks
            ok, detail = False, f"{type(error).__name__}: could not connect or bad setting"
        results.append({"service": name, "ok": ok, "detail": detail,
                        "ms": int((time.monotonic() - started) * 1000)})
    settings = {name: env(name) for name in (
        "APP_BASE_URL", "PIGEM_SMS_MODE", "PIGEM_PAUSE_NOTIFICATION_API", "OPENAI_MODEL", "OPENAI_QUALITY_MODEL")}
    return {"all_ok": all(r["ok"] for r in results), "results": results, "settings": settings}
