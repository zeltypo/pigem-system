"""Public application intake for verified applicants."""

import re

from fastapi import HTTPException

import access
import communications
import site_content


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


def submit(user, data, front, back, version=None, answers=None, additional=None,
           submission_key=None, *, guest=None):
    if guest:
        owner = guest["id"]
        row = {"email": applicant_email(data.get("email"))}
    else:
        owner = user["id"]
        binding = site_content.rpc("pigem_actor", auth_user=owner)
        if binding and binding.get("role") != "customer":
            raise HTTPException(403, "Use a Customer account to apply.")
        if not binding and not user.get("email_confirmed_at"):
            raise HTTPException(403, "Verify your Gmail address before submitting.")
        row = {"email": applicant_email(data.get("email") if binding and data.get("email") else user.get("email"))}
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
    required = {
        "first_name": "first name",
        "last_name": "last name",
        "birth_date": "birth date",
        "phone": "mobile number",
        "id_type": "ID type",
        "id_number": "ID number",
        "plan": "internet plan",
    }
    missing = [label for field, label in required.items() if not row.get(field)]
    if missing:
        raise HTTPException(422, "Complete these required fields: " + ", ".join(missing) + ".")
    if data.get("agree_sub") is not True:
        raise HTTPException(422, "Accept the Subscriber Certificate and Terms of Service before submitting.")
    main_phone = communications.phone_number(row["phone"])
    row["phone"] = "0" + main_phone[3:]
    if row.get("phone_alt"):
        row["phone_alt"] = "0" + communications.phone_number(row["phone_alt"])[3:]
    row["agree_sub"] = True
    row["agree_tu"] = data.get("agree_tu") is True

    if site_content.rpc("pigem_maintenance_active"):
        raise HTTPException(503, "New submissions are paused for maintenance. Your draft remains on this page.")
    if submission_key:
        row["submission_key"] = submission_key
    row["form_version_id"] = version
    row["custom_answers"] = site_content.validate_answers(version, answers or {})
    if guest:
        paths = [front] + ([back] if back else []) + list((additional or {}).values())
        if not site_content.rpc("pigem_guest_owns_uploads", digest_key=guest["digest"], object_paths=paths):
            raise HTTPException(422, "Choose files from the current application session.")
    row["additional_documents"] = site_content.validate_extra_documents(version, additional or {}, owner)
    if front in row["additional_documents"].values() or back in row["additional_documents"].values():
        raise HTTPException(422, "Upload separate copies for the additional requirements.")
    access.validate_uploaded_document(owner, "original", front)
    if back:
        access.validate_uploaded_document(owner, "original", back)
    if guest:
        result = site_content.rpc("pigem_guest_submit", digest_key=guest["digest"], details=row, front_key=front, back_key=back)
    else:
        result = site_content.rpc("pigem_submit_application", auth_user=owner, details=row, front_key=front, back_key=back)
    if not result:
        raise HTTPException(409, "This application session expired. Start a new application.")
    result["mail_sent"] = False
    return result
