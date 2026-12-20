"""Server-side Textbee gateway. Only sanitized provider fields leave this module."""
import re
from datetime import datetime, timezone
from os import getenv

import httpx

BASE = "https://api.textbee.dev/api/v1"
STATES = {"pending", "dispatched", "sent", "delivered", "failed", "unknown"}


class GatewayError(Exception):
    def __init__(self, reason):
        self.reason = reason
        super().__init__(reason)


def identifier(value):
    if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value):
        return value
    raise GatewayError("invalid_provider_identifier")


def settings():
    key = getenv("TEXTBEE_API_KEY", "").strip()
    device = getenv("TEXTBEE_DEVICE_ID", "").strip()
    slot = getenv("TEXTBEE_SIM_SLOT_INDEX", "0")
    daily = getenv("TEXTBEE_DAILY_LIMIT", "50")
    monthly = getenv("TEXTBEE_MONTHLY_LIMIT", "300")
    if (not re.fullmatch(r"[!-~]{1,512}", key)
            or getenv("TEXTBEE_BASE_URL", BASE).rstrip("/") != BASE
            or not re.fullmatch(r"[0-7]", slot)
            or not re.fullmatch(r"[0-9]{1,3}", daily)
            or not re.fullmatch(r"[0-9]{1,3}", monthly)
            or not 1 <= int(daily) <= 50 or not 1 <= int(monthly) <= 300):
        raise GatewayError("unconfigured")
    return key, identifier(device), int(slot), int(daily), int(monthly)


def configured():
    try:
        settings()
        return True
    except GatewayError:
        return False


def request(method, path, *, payload=None, params=None, idempotency_key=None, hook=False, include_meta=False):
    key, *_ = settings()
    headers = {"x-api-key": key}
    if idempotency_key:
        headers["Idempotency-Key"] = identifier(idempotency_key)
    try:
        # The Supabase SMS hook must answer within 5 seconds, so its single Textbee call gets 2.5 s.
        with httpx.Client(timeout=httpx.Timeout(2.5 if hook else 5.0, connect=1.5 if hook else 2.5),
                          follow_redirects=False, transport=httpx.HTTPTransport(retries=0)) as client:
            response = client.request(method, BASE + path, headers=headers, json=payload, params=params)
    except httpx.TimeoutException:
        raise GatewayError("acceptance_unknown" if method == "POST" else "timeout") from None
    except httpx.HTTPError:
        raise GatewayError("acceptance_unknown" if method == "POST" else "unavailable") from None
    if not response.is_success:
        reason = {400: "request_rejected", 401: "invalid_credentials", 403: "account_not_authorized",
                  404: "not_found", 409: "acceptance_unknown", 422: "idempotency_conflict",
                  429: "quota_exhausted", 503: "unavailable"}.get(response.status_code)
        raise GatewayError(reason or ("acceptance_unknown" if method == "POST" else "unavailable"))
    try:
        body = response.json()
        return (body["data"], body["meta"]) if include_meta else body["data"]
    except (ValueError, KeyError, TypeError):
        raise GatewayError("acceptance_unknown" if method == "POST" else "invalid_response") from None


def timestamp(value):
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else None
    except (AttributeError, ValueError, TypeError):
        return None


def outbound_history():
    from datetime import timedelta
    end = datetime.now(timezone.utc)
    params = {"direction": "sent", "limit": 100, "order": "asc",
              "from": (end - timedelta(days=30)).isoformat(), "to": end.isoformat()}
    counts = {}
    seen = set()
    partial = True
    for _ in range(4):
        rows, meta = request("GET", "/gateway/messages", params=params, include_meta=True)
        if not isinstance(rows, list) or not isinstance(meta, dict) or type(meta.get("hasMore")) is not bool:
            raise GatewayError("invalid_response")
        for row in rows:
            if not isinstance(row, dict) or row.get("direction") != "sent":
                continue
            stamp = timestamp(row.get("createdAt"))
            key = identifier(row.get("_id"))
            if stamp is None or key in seen:
                continue
            seen.add(key)
            status = row.get("status")
            status = status if isinstance(status, str) and status in STATES else "unknown"
            day = stamp.astimezone(timezone(timedelta(hours=8))).date().isoformat()
            counts.setdefault(day, {}).setdefault(status, 0)
            counts[day][status] += 1
        if not meta["hasMore"]:
            partial = False
            break
        cursor = meta.get("nextCursor")
        if not isinstance(cursor, str) or not 1 <= len(cursor) <= 2048 or cursor == params.get("cursor"):
            raise GatewayError("invalid_response")
        params["cursor"] = cursor
    return {"days": counts, "partial": partial}


def device(*, hook=False):
    _, device_id, slot, _, _ = settings()
    data = request("GET", "/gateway/devices/" + device_id, hook=hook)
    if not isinstance(data, dict) or data.get("_id") != device_id or type(data.get("enabled")) is not bool:
        raise GatewayError("invalid_response")
    seen = timestamp(data.get("lastHeartbeat"))
    age = (datetime.now(timezone.utc) - seen).total_seconds() if seen else None
    network, battery, sim_info = (data.get(key) if isinstance(data.get(key), dict) else {}
                                  for key in ("networkInfo", "batteryInfo", "simInfo"))
    sims = sim_info.get("sims")
    sim = next((entry for entry in sims if isinstance(entry, dict) and entry.get("simSlotIndex") == slot), None) if isinstance(sims, list) else None
    level = battery.get("percentage")
    # The app reports a heartbeat only every so often (often 30 minutes), and Textbee pushes each SMS
    # to the phone, so only a silence of more than 2 hours (Textbee's own offline alert) counts.
    # An app that does not report its SIMs is not a problem.
    reason = ("device_disabled" if not data["enabled"] else
              "heartbeat_unknown" if age is None or age < -60 else
              "heartbeat_stale" if age > 7200 else
              "device_offline" if network.get("networkType") == "none" else
              "sim_slot_empty" if isinstance(sims, list) and sims and sim is None else None)
    connection = network.get("networkType")
    return {"enabled": data["enabled"], "heartbeat": seen.isoformat() if seen else None,
            "connection": connection if connection in ("wifi", "cellular", "none") else None,
            "battery": level if type(level) is int and 0 <= level <= 100 else None,
            "charging": battery.get("isCharging") if type(battery.get("isCharging")) is bool else None,
            "sim_slot": slot, "reason": reason}


def send(number, message, *, send_key, hook=False):
    _, device_id, slot, _, _ = settings()
    if not re.fullmatch(r"\+639[0-9]{9}", number):
        raise GatewayError("invalid_recipient")
    # Textbee refuses only a disabled device; an offline phone gets the SMS when it reconnects.
    # The verification-code hook skips this check to stay inside its 5-second limit.
    if not hook:
        gateway = device()
        if gateway["reason"] in ("device_disabled", "sim_slot_empty"):
            raise GatewayError(gateway["reason"])
    data = request("POST", "/gateway/send-sms", payload={
        "message": message, "recipients": [number], "deviceId": device_id, "simSlotIndex": slot,
    }, idempotency_key=send_key, hook=hook)
    if not isinstance(data, dict):
        raise GatewayError("acceptance_unknown")
    if data.get("success") is False:
        raise GatewayError("request_rejected")
    if data.get("success") is not True or type(data.get("recipientCount")) is not int or data["recipientCount"] != 1:
        raise GatewayError("acceptance_unknown")
    try:
        batch = identifier(data.get("smsBatchId"))
    except GatewayError:
        raise GatewayError("acceptance_unknown") from None
    warning = data.get("warning")
    code = warning.get("code") if isinstance(warning, dict) else None
    return {"batch": batch, "warning": "sms_permission_missing" if code == "SMS_PERMISSION_MISSING"
            else "provider_warning" if warning else None}


def track(batch):
    _, device_id, *_ = settings()
    data = request("GET", "/gateway/devices/" + device_id + "/sms-batch/" + identifier(batch))
    messages = data.get("messages") if isinstance(data, dict) else None
    if not isinstance(messages, list):
        raise GatewayError("invalid_response")
    if len(messages) != 1 or not isinstance(messages[0], dict):
        return {"status": "unknown"}
    message = messages[0]
    status = message.get("status")
    sent_at = timestamp(message.get("sentAt"))
    delivered_at = timestamp(message.get("deliveredAt"))
    return {"status": status if isinstance(status, str) and status in STATES else "unknown",
            "message_id": identifier(message.get("_id")),
            "sent_at": sent_at.isoformat() if sent_at else None,
            "delivered_at": delivered_at.isoformat() if delivered_at else None}
