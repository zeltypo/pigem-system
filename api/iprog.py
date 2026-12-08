"""Server-side IPROG transport. Provider bodies never leave this module."""
import re
from decimal import Decimal, InvalidOperation
from math import isfinite
from os import getenv

import httpx

BASE = "https://www.iprogsms.com/api/v1"
SENDERS = {"0", "1", "2"}
STANDARD_TIMEOUT = httpx.Timeout(connect=3.0, read=5.0, write=2.0, pool=1.0)
# The Auth hook has two sequential provider calls and also needs time for database work.
HOOK_TIMEOUT = httpx.Timeout(connect=0.65, read=1.1, write=0.25, pool=0.25)


class ProviderError(Exception):
    def __init__(self, reason="unavailable"):
        self.reason = reason
        super().__init__(reason)


def configured():
    token = getenv("IPROG_API_TOKEN", "").strip()
    return bool(re.fullmatch(r"[!-~]{1,512}", token)
                and getenv("IPROG_API_BASE_URL", BASE).rstrip("/") == BASE
                and getenv("IPROG_SMS_PROVIDER", "0") in SENDERS)


def request(method, path, fields=None, *, expected="success", timeout=STANDARD_TIMEOUT):
    if not configured():
        raise ProviderError()
    values = {"api_token": getenv("IPROG_API_TOKEN").strip(), **(fields or {})}
    try:
        # IPROG GET endpoints require credentials in the URL. The transport
        # avoids request URL logging and automatic redirects.
        if method == "GET":
            query = httpx.QueryParams(values)
            url = httpx.URL(BASE + path, query=str(query).encode("ascii"))
            transport_request = httpx.Request(method, url)
        else:
            transport_request = httpx.Request(method, BASE + path, json=values)
        with httpx.HTTPTransport(retries=0) as transport:
            transport_request.extensions["timeout"] = timeout.as_dict()
            response = transport.handle_request(transport_request)
            try:
                if response.status_code == 429:
                    raise ProviderError("rate_limited")
                if response.status_code == 402:
                    raise ProviderError("insufficient_credits")
                response.read()
                payload = response.json()
            finally:
                response.close()
    except httpx.TimeoutException:
        raise ProviderError("timeout") from None
    except (httpx.HTTPError, ValueError):
        raise ProviderError() from None
    if not isinstance(payload, dict):
        raise ProviderError()
    status = payload.get("status")
    if response.is_success and status == expected:
        return payload
    message = str(payload.get("message", "")).lower()
    if status == 429:
        raise ProviderError("rate_limited")
    if status == 402 or "credit" in message or "balance" in message:
        raise ProviderError("insufficient_credits")
    if "smart" in message or "tnt" in message or "unsupported network" in message:
        raise ProviderError("unsupported_network")
    if path == "/otp/verify_otp" and (status == "error" or response.status_code in (400, 422)):
        raise ProviderError("invalid_code")
    if path == "/sms_messages/validate_content" and isinstance(payload.get("data"), dict) and payload["data"].get("passed") is False:
        raise ProviderError("content_rejected")
    raise ProviderError()


def message_id(value):
    if isinstance(value, str) and re.fullmatch(r"iSms-[A-Za-z0-9-]{1,80}", value):
        return value
    raise ProviderError()


def network(number, *, timeout=STANDARD_TIMEOUT):
    data = request("POST", "/phone_numbers/detect", {"phone_number": number}, timeout=timeout).get("data")
    if not isinstance(data, dict) or type(data.get("is_smart_tnt")) is not bool:
        raise ProviderError()
    if data.get("network") not in {"Smart/TNT", "Globe/TM", "DITO"}:
        raise ProviderError("unknown_network")
    return data["is_smart_tnt"]


def check_network(number, *, timeout=STANDARD_TIMEOUT):
    if network(number, timeout=timeout):
        raise ProviderError("unsupported_network")


def send(number, message, *, timeout=STANDARD_TIMEOUT):
    check_network(number, timeout=timeout)
    return message_id(request("POST", "/sms_messages", {
        "phone_number": number.lstrip("+"), "message": message,
        "sms_provider": int(getenv("IPROG_SMS_PROVIDER", "0")),
    }, expected=200, timeout=timeout).get("message_id"))


def send_otp(number):
    check_network(number)
    data = request("POST", "/otp/send_otp", {
        "phone_number": "0" + number[3:], "expires_in_minutes": 5,
        "message": "PIGEM application verification code: :otp. Valid for 5 minutes. Do not share this code.",
    }).get("data")
    if (not isinstance(data, dict) or data.get("phone_number") not in (number, number[1:], "0" + number[3:])
            or data.get("otp_code_confirmed") is not False):
        raise ProviderError()
    code = data.get("otp_code")
    if not isinstance(code, str) or not re.fullmatch(r"[0-9]{6}", code):
        raise ProviderError()
    return code


def verify_otp(number, code):
    request("POST", "/otp/verify_otp", {"phone_number": "0" + number[3:], "otp": code})


def credit_amount(value):
    if isinstance(value, str):
        value = value.strip()
        if not re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", value):
            return None
        try:
            value = Decimal(value)
        except InvalidOperation:
            return None
    elif type(value) not in (int, float):
        return None
    if not value >= 0:
        return None
    try:
        amount = float(value)
    except OverflowError:
        return None
    return amount if isfinite(amount) else None


def credits():
    data = request("GET", "/account/sms_credits").get("data")
    value = data.get("load_balance") if isinstance(data, dict) else None
    amount = credit_amount(value)
    if amount is None:
        raise ProviderError()
    return amount


def clean_status(value):
    known = {"pending", "queued", "submitted", "completed", "failed", "processing", "sent", "delivered", "undelivered",
             "cancelled", "rejected", "expired"}
    normalized = value.strip().lower() if isinstance(value, str) else ""
    return normalized if normalized in known else "unknown"


def status(identifier):
    result = request("GET", "/sms_messages/status", {"message_id": message_id(identifier)}, expected=200)
    return clean_status(result.get("message_status"))


def recent_sms():
    result = request("GET", "/account/recent_sms", {"limit": 15}).get("data")
    if not isinstance(result, list):
        raise ProviderError()
    activity = []
    for row in result:
        if not isinstance(row, dict):
            continue
        try:
            identifier = message_id(row.get("message_id"))
        except ProviderError:
            continue
        value = credit_amount(row.get("credits_used"))
        activity.append({"message_id": identifier, "status": clean_status(row.get("status")),
                         "credits_used": value if value is not None and value <= 1000 else None})
    return activity


def validate_message(message):
    result = request("GET", "/sms_messages/validate_content", {"message": message})
    data = result.get("data")
    return isinstance(data, dict) and data.get("passed") is True
