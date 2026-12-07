"""Public application intake for verified applicants."""

import re
from os import getenv

from fastapi import HTTPException

import access
import mailer


TEXT_FIELDS = (
    "first_name", "middle_name", "last_name", "birth_date", "phone", "phone_alt",
    "house_no", "house_suffix", "unit_no", "unit_type", "floor_no", "building_name",
    "street", "subdivision", "barangay", "city", "province", "landmark",
    "address_line", "id_type", "id_number", "remarks", "agent_link_code", "plan",
)


def applicant_email(value):
    email = str(value or "").strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[a-z0-9.]+@gmail\.com", email):
        raise HTTPException(422, "Enter a valid Gmail address.")
    return email


def request_code(email, captcha):
    email = applicant_email(email)
    import screening_queue
    if not screening_queue.valid_ticket(captcha):
        raise HTTPException(403, "Complete the security check.")
    response = access.auth_request("otp", {"email": email, "create_user": True})
    if not response.is_success:
        raise HTTPException(422, "Could not send the verification code.")


def submit(user, data, front, back):
    if not user.get("email_confirmed_at"):
        raise HTTPException(403, "Verify your Gmail address before submitting.")
    email = applicant_email(user.get("email"))
    row = {}
    for field in TEXT_FIELDS:
        value = data.get(field)
        if value is not None:
            if not isinstance(value, str) or len(value) > 2000:
                raise HTTPException(422, "Check the application details.")
            row[field] = value.strip()
    for key, maximum in (("lat", 90), ("lng", 180)):
        value = data.get(key)
        if value is not None:
            if type(value) not in (int, float) or not -maximum <= value <= maximum:
                raise HTTPException(422, "Check the installation location.")
            row[key] = value
    required = ("first_name", "last_name", "birth_date", "phone", "id_type", "id_number", "plan")
    if any(not row.get(field) for field in required) or data.get("agree_tu") is not True:
        raise HTTPException(422, "Complete the required fields and agreement.")

    access.validate_uploaded_document(user["id"], "original", front)
    if back:
        access.validate_uploaded_document(user["id"], "original", back)
    result = access.service_json("POST", "/rest/v1/rpc/pigem_submit_application", json={
        "auth_user": user["id"], "details": row, "front_key": front, "back_key": back,
    })
    reference = result["ref_no"]
    subject = f"PIGEM application {reference}"
    message = f"Your application was received. Reference number: {reference}."
    if not result["activated"]:
        message += " Open the account setup page and request a code to choose your username and password."
        message += " " + (getenv("APP_BASE_URL", "").rstrip("/") + "/activate.html")
    result["mail_sent"] = mailer.send(to=email, subject=subject, message=message).get("sent", False)
    return result
