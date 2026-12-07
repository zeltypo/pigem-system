"""Extract typed ID fields and text with Azure Document Intelligence."""

import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlsplit

import httpx
from PIL import Image

from _photo import PHOTO_ERRORS, decode_photo, jpeg_bytes


def _azure_endpoint() -> str:
    return (
        os.getenv("AZURE_DI_ENDPOINT")
        or os.getenv("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT")
        or os.getenv("AZURE_FORM_RECOGNIZER_ENDPOINT")
        or ""
    ).strip().rstrip("/")


def _azure_key() -> str:
    return (
        os.getenv("AZURE_DI_KEY")
        or os.getenv("AZURE_DOCUMENT_INTELLIGENCE_KEY")
        or os.getenv("AZURE_FORM_RECOGNIZER_KEY")
        or ""
    ).strip()


def is_configured() -> bool:
    return bool(_azure_endpoint() and _azure_key())


def provider_name() -> str:
    if _azure_endpoint() and _azure_key():
        return "azure_document_intelligence"
    return "unconfigured"


_PH_LABELS = {
    "first_name": re.compile(
        r"^(?:given\s*names?|first\s*name|mga\s*pangalan)\s*[:.\-–—]?\s*(.*)$", re.I
    ),
    "middle_name": re.compile(
        r"^(?:middle\s*name|gitnang\s*apelyido)\s*[:.\-–—]?\s*(.*)$", re.I
    ),
    "last_name": re.compile(
        r"^(?:last\s*name|surname|family\s*name|apelyido)\s*[:.\-–—]?\s*(.*)$", re.I
    ),
    "full_name": re.compile(
        r"^(?:full\s*name|name|pangalan)\s*[:.\-–—]\s*(.*)$", re.I
    ),
    "birth_date": re.compile(
        r"^(?:date\s*of\s*birth|birth\s*date|birthdate|d\.?o\.?b\.?|petsa\s*ng\s*kapanganakan|petsa\s*ng\s*pagsilang)\s*[:.\-–—]?\s*(.*)$",
        re.I,
    ),
    "expiry_date": re.compile(
        r"^(?:date\s*of\s*expir(?:y|ation)|expir(?:y|ation)\s*date|valid\s*until|valid\s*thru|validity)\s*[:.\-–—]?\s*(.*)$",
        re.I,
    ),
    "id_number": re.compile(
        r"^(?:(?:student\s*id|id\s*card|id|student|license|passport|document|pcn|crn|psn|prn|tin)\s*(?:number|no\.?|#)|pcn|crn|psn|license\s*no\.?)\s*[:.\-–—]?\s*(.*)$",
        re.I,
    ),
}

_STANDALONE_ID_PATTERNS = [
    re.compile(r"\b\d{4}-\d{4}-\d{4}-\d{4}\b"),
    re.compile(r"\b[A-Z]\d{2}-\d{2}-\d{6}\b", re.I),
    re.compile(r"\b(?:CRN[-\s]?)?\d{4}-\d{7}-\d\b", re.I),
    re.compile(r"\b[A-Z]\d{7}[A-Z]\b", re.I),
    re.compile(r"\b[A-Z]{2}\d{7}\b", re.I),
    re.compile(r"\b\d{3}-\d{3}-\d{3}(?:-\d{3,5})?\b"),
]


def _extract_labeled_fallbacks(lines: List[str]) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "first_name": "",
        "middle_name": "",
        "last_name": "",
        "full_name": "",
        "birth_date": "",
        "expiry_date": "",
        "id_number": "",
        "alternate_ids": [],
    }
    clean_lines = [str(ln or "").strip() for ln in lines if str(ln or "").strip()]
    any_label = re.compile(
        r"^(?:given\s*names?|first\s*name|mga\s*pangalan|middle\s*name|gitnang\s*apelyido|"
        r"last\s*name|surname|family\s*name|apelyido|full\s*name|name|pangalan|"
        r"date\s*of\s*birth|birth\s*date|birthdate|d\.?o\.?b\.?|petsa\s*ng\s*kapanganakan|"
        r"date\s*of\s*expir|expir(?:y|ation)\s*date|valid\s*until|sex|gender|address|"
        r"nationality|blood\s*type|marital\s*status|date\s*of\s*issue)\b",
        re.I,
    )
    for idx, line in enumerate(clean_lines):
        for key, regex in _PH_LABELS.items():
            m = regex.match(line)
            if m:
                val = (m.group(1) or "").strip()
                if not val and idx + 1 < len(clean_lines) and not any_label.match(clean_lines[idx + 1]):
                    val = clean_lines[idx + 1].strip()
                if val and not out.get(key):
                    out[key] = val
        for pat in _STANDALONE_ID_PATTERNS:
            for found in pat.findall(line):
                code = found.strip()
                if code and code not in out["alternate_ids"]:
                    out["alternate_ids"].append(code)
    if not out["id_number"] and out["alternate_ids"]:
        out["id_number"] = out["alternate_ids"][0]
    if not out["full_name"] and (out["first_name"] or out["last_name"]):
        out["full_name"] = " ".join(
            p for p in [out["first_name"], out["middle_name"], out["last_name"]] if p
        )
    return out


def _azure_reading_bytes(image_bytes: bytes) -> bytes:
    # Prepare a separate API transport copy: F0 accepts up to 4 MB per document.
    image = decode_photo(image_bytes)
    if min(image.size) < 50:
        raise ValueError("Image dimensions are too small")
    image.thumbnail((3000, 3000), Image.Resampling.LANCZOS)
    for quality in (95, 88, 80):
        encoded = jpeg_bytes(image, quality)
        if len(encoded) <= 3_800_000:
            return encoded
    raise ValueError("Image exceeds Azure reading limit")


def _azure_error_code(response):
    try:
        error = response.json().get("error") or {}
        inner = error.get("innererror") or error.get("innerError") or {}
        # Log only machine codes; Azure error messages may contain private data.
        return re.sub(r"[^A-Za-z0-9_.-]", "", str(inner.get("code") or error.get("code") or "unknown"))[:80]
    except Exception:
        return "unknown"


def _analyze_bytes_azure(image_bytes: bytes, model="prebuilt-idDocument") -> Optional[Dict[str, Any]]:
    endpoint = _azure_endpoint()
    key = _azure_key()
    if not endpoint or not key or not image_bytes:
        return None

    try:
        reading_bytes = _azure_reading_bytes(image_bytes)
    except PHOTO_ERRORS:
        print(f"azure_idp model={model} input_invalid", flush=True)
        return None
    url = f"{endpoint}/documentintelligence/documentModels/{model}:analyze?api-version=2024-11-30"
    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/octet-stream",
    }

    with httpx.Client(timeout=25.0) as client:
        op_location = ""
        for attempt in range(2):
            try:
                resp = client.post(url, headers=headers, content=reading_bytes)
                print(f"azure_idp model={model} status={resp.status_code} bytes={len(reading_bytes)}", flush=True)
                if resp.status_code in (200, 202):
                    if resp.status_code == 200:
                        return resp.json()
                    op_location = (
                        resp.headers.get("Operation-Location")
                        or resp.headers.get("operation-location")
                        or ""
                    )
                    if op_location:
                        break
                if resp.status_code == 429 and attempt == 0:
                    time.sleep(2)
                    continue
                print(f"azure_idp model={model} error_code={_azure_error_code(resp)}", flush=True)
                break
            except Exception:
                continue

        operation = urlsplit(op_location)
        resource = urlsplit(endpoint)
        if (not op_location or operation.scheme != resource.scheme or operation.netloc != resource.netloc
                or operation.username or operation.password):
            return None

        poll_headers = {"Ocp-Apim-Subscription-Key": key}
        deadline = time.time() + 45.0
        while time.time() < deadline:
            time.sleep(0.9)
            try:
                poll_resp = client.get(op_location, headers=poll_headers)
                if poll_resp.status_code != 200:
                    continue
                data = poll_resp.json()
                status = str(data.get("status") or "").lower()
                if status == "succeeded":
                    return data
                if status in ("failed", "canceled"):
                    print(f"azure_idp model={model} poll_error_code={_azure_error_code(poll_resp)}", flush=True)
                    return None
            except Exception:
                break
    return None


def _field_str_and_conf(fields: Dict[str, Any], name: str) -> Tuple[str, float]:
    f = fields.get(name)
    if not isinstance(f, dict):
        return "", 0.0
    val = (
        f.get("valueString")
        or f.get("valueDate")
        or f.get("valueCountryRegion")
        or f.get("content")
        or ""
    )
    if isinstance(val, dict):
        val = val.get("content") or ""
    conf = float(f.get("confidence") or 0.0)
    return str(val).strip(), conf


def _parse_azure_analyze_result(raw: Dict[str, Any]) -> Dict[str, Any]:
    analyze = raw.get("analyzeResult") or raw
    pages = analyze.get("pages") or []
    lines: List[str] = []
    word_confidences: List[float] = []
    for page in pages:
        for ln in page.get("lines") or []:
            txt = str(ln.get("content") or "").strip()
            if txt:
                lines.append(txt)
        for wd in page.get("words") or []:
            if "confidence" in wd:
                word_confidences.append(float(wd["confidence"]))

    docs = analyze.get("documents") or []
    fields: Dict[str, Any] = {}
    doc_type = ""
    doc_confidence = 0.0
    if docs:
        primary_doc = docs[0]
        doc_type = str(primary_doc.get("docType") or "")
        doc_confidence = float(primary_doc.get("confidence") or 0.0)
        fields = primary_doc.get("fields") or {}

    first_name, c_first = _field_str_and_conf(fields, "FirstName")
    middle_name, c_mid = _field_str_and_conf(fields, "MiddleName")
    last_name, c_last = _field_str_and_conf(fields, "LastName")
    doc_number, c_num = _field_str_and_conf(fields, "DocumentNumber")
    dob, c_dob = _field_str_and_conf(fields, "DateOfBirth")
    expiry, c_exp = _field_str_and_conf(fields, "DateOfExpiration")
    issue_date, _ = _field_str_and_conf(fields, "DateOfIssue")
    sex, _ = _field_str_and_conf(fields, "Sex")
    country, _ = _field_str_and_conf(fields, "CountryRegion")
    address, _ = _field_str_and_conf(fields, "Address")

    mrz_raw = ""
    mrz_field = fields.get("MachineReadableZone")
    if isinstance(mrz_field, dict):
        mrz_raw = str(mrz_field.get("content") or "").strip()
        mrz_obj = mrz_field.get("valueObject") or {}
        if not first_name:
            first_name, c_first = _field_str_and_conf(mrz_obj, "FirstName")
        if not last_name:
            last_name, c_last = _field_str_and_conf(mrz_obj, "LastName")
        if not doc_number:
            doc_number, c_num = _field_str_and_conf(mrz_obj, "DocumentNumber")
        if not dob:
            dob, c_dob = _field_str_and_conf(mrz_obj, "DateOfBirth")
        if not expiry:
            expiry, c_exp = _field_str_and_conf(mrz_obj, "DateOfExpiration")

    labeled = _extract_labeled_fallbacks(lines)
    if not first_name and labeled["first_name"]:
        first_name = labeled["first_name"]
    if not middle_name and labeled["middle_name"]:
        middle_name = labeled["middle_name"]
    if not last_name and labeled["last_name"]:
        last_name = labeled["last_name"]
    if not dob and labeled["birth_date"]:
        dob = labeled["birth_date"]
    if not expiry and labeled["expiry_date"]:
        expiry = labeled["expiry_date"]
    if not doc_number and labeled["id_number"]:
        doc_number = labeled["id_number"]

    full_name = " ".join(p for p in [first_name, middle_name, last_name] if p).strip()
    if not full_name and labeled["full_name"]:
        full_name = labeled["full_name"]

    alt_ids = list(labeled["alternate_ids"])
    if doc_number and doc_number not in alt_ids:
        alt_ids.insert(0, doc_number)

    avg_word_conf = (
        sum(word_confidences) / len(word_confidences) if word_confidences else 0.0
    )
    field_confidences = {
        "name": round(max(c_first, c_last, avg_word_conf), 3),
        "birth_date": round(c_dob or avg_word_conf, 3),
        "id_number": round(c_num or avg_word_conf, 3),
        "expiry_date": round(c_exp or avg_word_conf, 3),
        "document": round(doc_confidence or avg_word_conf, 3),
    }

    return {
        "doc_type": doc_type,
        "doc_confidence": round(doc_confidence or avg_word_conf, 3),
        "first_name": first_name,
        "middle_name": middle_name,
        "last_name": last_name,
        "full_name": full_name,
        "birth_date": dob,
        "expiry_date": expiry,
        "issue_date": issue_date,
        "id_number": doc_number,
        "alternate_ids": alt_ids,
        "sex": sex,
        "country": country,
        "address": address,
        "mrz_text": mrz_raw,
        "field_confidences": field_confidences,
        "lines": lines,
    }


def extract_id_document(
    front_bytes: bytes, back_bytes: Optional[bytes] = None, declared_id_type: str = ""
) -> Dict[str, Any]:
    """Run Step 2 IDP Extraction on Front (and optional Back) ID image bytes."""
    if not is_configured() or not front_bytes:
        return {
            "available": False,
            "provider": provider_name(),
            "is_valid_government_id": False,
            "id_type_matches_declared": True,
            "detected_document_type": "",
            "extracted_name": "",
            "extracted_first_name": "",
            "extracted_middle_name": "",
            "extracted_last_name": "",
            "extracted_birth_date": "",
            "extracted_expiry_date": "",
            "extracted_id_number": "",
            "alternate_id_numbers": [],
            "unreadable_or_occluded_fields": ["name", "birth_date", "id_number"],
            "confidence": "low",
            "field_confidences": {},
            "authenticity_flags": ["IDP service is not configured."],
            "lines": [],
            "front_readable": False,
            "back_readable": True,
        }

    used_provider = provider_name()

    def read_side(image, models):
        for model in models:
            raw = _analyze_bytes_azure(image, model)
            if raw:
                parsed = _parse_azure_analyze_result(raw)
                if parsed.get("lines") or parsed.get("id_number") or parsed.get("full_name"):
                    return parsed
        return None

    front_parsed = read_side(front_bytes, ("prebuilt-idDocument", "prebuilt-read"))
    back_parsed = None
    if back_bytes:
        time.sleep(1.1)
        back_parsed = read_side(back_bytes, ("prebuilt-read",))

    if not front_parsed:
        return {
            "available": False,
            "provider": used_provider,
            "is_valid_government_id": False,
            "id_type_matches_declared": True,
            "detected_document_type": "",
            "extracted_name": "",
            "extracted_first_name": "",
            "extracted_middle_name": "",
            "extracted_last_name": "",
            "extracted_birth_date": "",
            "extracted_expiry_date": "",
            "extracted_id_number": "",
            "alternate_id_numbers": [],
            "unreadable_or_occluded_fields": ["name", "birth_date", "id_number"],
            "confidence": "low",
            "field_confidences": {},
            "authenticity_flags": ["IDP request failed or timed out."],
            "lines": [],
            "front_readable": False,
            "back_readable": False if back_bytes else True,
        }

    primary = front_parsed or back_parsed or {}
    secondary = back_parsed if front_parsed and back_parsed else {}

    combined_lines = list(primary.get("lines") or []) + [
        ln for ln in (secondary.get("lines") or []) if ln not in (primary.get("lines") or [])
    ]
    combined_labeled = _extract_labeled_fallbacks(combined_lines)

    first_name = primary.get("first_name") or secondary.get("first_name") or combined_labeled["first_name"]
    middle_name = primary.get("middle_name") or secondary.get("middle_name") or combined_labeled["middle_name"]
    last_name = primary.get("last_name") or secondary.get("last_name") or combined_labeled["last_name"]
    full_name = (
        primary.get("full_name")
        or secondary.get("full_name")
        or " ".join(p for p in [first_name, middle_name, last_name] if p)
        or combined_labeled["full_name"]
    )
    birth_date = primary.get("birth_date") or secondary.get("birth_date") or combined_labeled["birth_date"]
    expiry_date = primary.get("expiry_date") or secondary.get("expiry_date") or combined_labeled["expiry_date"]
    id_number = primary.get("id_number") or secondary.get("id_number") or combined_labeled["id_number"]
    mrz_text = primary.get("mrz_text") or secondary.get("mrz_text") or ""

    alt_ids: List[str] = []
    for candidate in (
        list(primary.get("alternate_ids") or [])
        + list(secondary.get("alternate_ids") or [])
        + list(combined_labeled["alternate_ids"])
    ):
        if candidate and candidate not in alt_ids:
            alt_ids.append(candidate)

    f_conf = dict(primary.get("field_confidences") or {})
    s_conf = dict(secondary.get("field_confidences") or {})
    merged_conf = {
        k: max(float(f_conf.get(k, 0.0)), float(s_conf.get(k, 0.0)))
        for k in ("name", "birth_date", "id_number", "expiry_date", "document")
    }

    unreadable: List[str] = []
    if not full_name or merged_conf.get("name", 0.0) < 0.45:
        unreadable.append("name")
    if not birth_date or merged_conf.get("birth_date", 0.0) < 0.45:
        unreadable.append("birth_date")
    if not id_number or merged_conf.get("id_number", 0.0) < 0.45:
        unreadable.append("id_number")

    authenticity_flags: List[str] = list(primary.get("authenticity_flags") or [])
    doc_conf = merged_conf.get("document", 0.0)
    if len(combined_lines) < 2 and not full_name and not id_number:
        authenticity_flags.append("No readable identification text or document structure detected.")
    elif doc_conf > 0 and doc_conf < 0.55:
        authenticity_flags.append(
            f"Low document extraction confidence ({int(doc_conf * 100)}%). Compare the original photo with the extracted details."
        )
    low_conf_fields = [
        label
        for key, label in (("name", "Name"), ("birth_date", "Birth Date"), ("id_number", "ID Number"))
        if 0.0 < merged_conf.get(key, 0.0) < 0.60
    ]
    if low_conf_fields:
        authenticity_flags.append(
            f"Low extraction confidence on {', '.join(low_conf_fields)} — verify printed characters visually."
        )

    is_gov_id = bool(
        primary.get("is_valid_government_id", True)
        and (len(combined_lines) >= 1 or full_name or id_number or birth_date)
    )
    conf_label = "high" if doc_conf >= 0.80 else ("medium" if doc_conf >= 0.55 else "low")

    return {
        "available": True,
        "provider": used_provider,
        "azure_doc_type": primary.get("doc_type") or secondary.get("doc_type") or "",
        "is_valid_government_id": is_gov_id,
        "id_type_matches_declared": True,
        "detected_document_type": primary.get("doc_type") if not str(primary.get("doc_type") or "").startswith("idDocument.") else "",
        "extracted_name": full_name,
        "extracted_first_name": first_name,
        "extracted_middle_name": middle_name,
        "extracted_last_name": last_name,
        "extracted_birth_date": birth_date,
        "extracted_expiry_date": expiry_date,
        "extracted_id_number": id_number,
        "alternate_id_numbers": alt_ids,
        "mrz_text": mrz_text,
        "unreadable_or_occluded_fields": unreadable,
        "confidence": conf_label,
        "field_confidences": merged_conf,
        "authenticity_flags": authenticity_flags,
        "lines": combined_lines,
        "front_readable": bool(primary.get("front_readable", len(primary.get("lines") or []) >= 1 or bool(full_name or id_number))),
        "back_readable": True if not back_bytes else bool(back_parsed and secondary.get("back_readable", True)),
    }
