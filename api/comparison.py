"""Compare application details with ID extraction and apply fixed validation rules."""

from datetime import date, datetime
import re
from typing import Any, Dict, List, Optional, Tuple
import unicodedata

import id_types


MONTH_MAP = {
    "JAN": "01", "JANUARY": "01", "ENE": "01", "ENERO": "01",
    "FEB": "02", "FEBRUARY": "02", "PEB": "02", "PEBRERO": "02",
    "MAR": "03", "MARCH": "03", "MARSO": "03",
    "APR": "04", "APRIL": "04", "ABR": "04", "ABRIL": "04",
    "MAY": "05", "MAYO": "05",
    "JUN": "06", "JUNE": "06", "HUN": "06", "HUNYO": "06",
    "JUL": "07", "JULY": "07", "HUL": "07", "HULYO": "07",
    "AUG": "08", "AUGUST": "08", "AGO": "08", "AGOSTO": "08",
    "SEP": "09", "SEPT": "09", "SEPTEMBER": "09", "SET": "09", "SETYEMBRE": "09",
    "OCT": "10", "OCTOBER": "10", "OKT": "10", "OKTUBRE": "10",
    "NOV": "11", "NOVEMBER": "11", "NOB": "11", "NOBYEMBRE": "11",
    "DEC": "12", "DECEMBER": "12", "DIS": "12", "DISYEMBRE": "12",
}

NAME_SUFFIXES = {"JR", "SR", "II", "III", "IV", "V"}

_ID_FORMAT_RULES = {
    "national_id": (re.compile(r"^\d{16}$"), "PhilSys 16-digit PCN"),
    "driver_license": (re.compile(r"^[A-Z]\d{10}$"), "LTO 11-character License No."),
    "umid": (re.compile(r"^(?:CRN)?\d{10,12}$"), "UMID/SSS 10-12 digit CRN"),
    "sss_gsis": (re.compile(r"^\d{10,12}$"), "SSS/GSIS 10-12 digit No."),
    "passport": (re.compile(r"^(?:[A-Z]\d{7}[A-Z]|[A-Z]{2}\d{7})$"), "Philippine Passport 9-character No."),
    "prc": (re.compile(r"^\d{7,8}$"), "PRC 7-8 digit Registration No."),
    "tin": (re.compile(r"^\d{9,14}$"), "BIR 9-12 digit TIN"),
    "postal": (re.compile(r"^(?:PRN)?[A-Z0-9]{11,16}$"), "PHLPost Postal ID No."),
}


def mask_id_number(value: str) -> str:
    raw = str(value or "").strip()
    if len(raw) <= 4:
        return "****" if raw else ""
    visible = raw[-4:]
    return ("*" * min(len(raw) - 4, 8)) + visible


def _mrz_char_value(ch: str) -> int:
    if ch.isdigit():
        return int(ch)
    if "A" <= ch <= "Z":
        return ord(ch) - ord("A") + 10
    return 0


def _verify_mrz_check_digit(data_segment: str, check_char: str) -> bool:
    if not data_segment or not check_char or not check_char.isdigit():
        return True
    weights = (7, 3, 1)
    total = sum(_mrz_char_value(ch) * weights[i % 3] for i, ch in enumerate(data_segment.upper()))
    return (total % 10) == int(check_char)


def _validate_mrz_checksums(mrz_text: str) -> Tuple[bool, str]:
    lines = [re.sub(r"\s+", "", ln.upper()) for ln in (mrz_text or "").splitlines() if len(ln.strip()) >= 30]
    if len(lines) >= 2 and len(lines[1]) >= 28 and lines[0].startswith(("P<", "V<")):
        line2 = lines[1]
        doc_num, doc_chk = line2[0:9], line2[9:10]
        dob_str, dob_chk = line2[13:19], line2[19:20]
        exp_str, exp_chk = line2[21:27], line2[27:28]
        if not _verify_mrz_check_digit(doc_num, doc_chk):
            return False, "MRZ document number checksum failed (possible altered MRZ)."
        if not _verify_mrz_check_digit(dob_str, dob_chk):
            return False, "MRZ birth date checksum failed."
        if not _verify_mrz_check_digit(exp_str, exp_chk):
            return False, "MRZ expiration date checksum failed."
        return True, "MRZ ICAO 9303 check digits verified."
    return True, ""


class BaseTextMatcher:
    _NON_ALNUM_REGEX = re.compile(r"[^A-Z0-9\s]")
    _MULTI_SPACE_REGEX = re.compile(r"\s+")
    _COMPACT_ID_REGEX = re.compile(r"[^A-Z0-9]")
    _ID_PREFIX_REGEX = re.compile(r"^(?:PSN|PCN|CRN|PRN|VIN|TIN|SSS|GSIS|DLNO|IDNO|NO)")
    _ISO_DATE_REGEX = re.compile(r"\b(19\d{2}|20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b")
    _NUMERIC_DATE_REGEX = re.compile(r"\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|[12]\d|3[01])[-/.](19\d{2}|20\d{2})\b")
    _WORD_DATE_1_REGEX = re.compile(r"\b([A-Z]{3,9})\.?\s+(0?[1-9]|[12]\d|3[01]),?\s+(19\d{2}|20\d{2})\b")
    _WORD_DATE_2_REGEX = re.compile(r"\b(0?[1-9]|[12]\d|3[01])[\s\-]+([A-Z]{3,9})\.?,?[\s\-]+(19\d{2}|20\d{2})\b")
    _OCR_LOOKALIKE_GROUPS = (
        {"0", "O", "Q", "D"},
        {"1", "I", "L"},
        {"2", "Z"},
        {"5", "S"},
        {"8", "B"},
    )

    def _strip_accents(self, text: str) -> str:
        raw = str(text or "")
        decomposed = unicodedata.normalize("NFKD", raw)
        return decomposed.encode("ascii", "ignore").decode("ascii")

    def _standardize_filipino_compounds(self, clean_upper: str) -> str:
        s = " " + clean_upper + " "
        for src, dst in (
            (" DE LA ", " DELA "),
            (" DE LOS ", " DELOS "),
            (" DE LAS ", " DELAS "),
            (" STO ", " SANTO "),
            (" STA ", " SANTA "),
        ):
            s = s.replace(src, dst)
        return self._MULTI_SPACE_REGEX.sub(" ", s).strip()

    def _clean_words(self, text: str) -> str:
        ascii_upper = self._strip_accents(text).upper()
        alnum = self._NON_ALNUM_REGEX.sub(" ", ascii_upper)
        compact_spaces = self._MULTI_SPACE_REGEX.sub(" ", alnum).strip()
        return self._standardize_filipino_compounds(compact_spaces)

    def _normalize_id_code(self, text: str) -> str:
        ascii_upper = self._strip_accents(text).upper()
        return self._COMPACT_ID_REGEX.sub("", ascii_upper)

    def _chars_are_lookalikes(self, ch_a: str, ch_b: str) -> bool:
        if ch_a == ch_b:
            return True
        return any(ch_a in grp and ch_b in grp for grp in self._OCR_LOOKALIKE_GROUPS)

    def _extract_dates(self, text: str) -> set:
        upper = self._strip_accents(text).upper()
        dates = set()
        for y, m, d in self._ISO_DATE_REGEX.findall(upper):
            dates.add(f"{int(y):04d}-{int(m):02d}-{int(d):02d}")
        for p1, p2, y in self._NUMERIC_DATE_REGEX.findall(upper):
            n1, n2 = int(p1), int(p2)
            if 1 <= n1 <= 12 and 1 <= n2 <= 31:
                dates.add(f"{int(y):04d}-{n1:02d}-{n2:02d}")
            if 1 <= n2 <= 12 and 1 <= n1 <= 31:
                dates.add(f"{int(y):04d}-{n2:02d}-{n1:02d}")
        for mon, day, yr in self._WORD_DATE_1_REGEX.findall(upper):
            if mon in MONTH_MAP:
                dates.add(f"{int(yr):04d}-{MONTH_MAP[mon]}-{int(day):02d}")
        for day, mon, yr in self._WORD_DATE_2_REGEX.findall(upper):
            if mon in MONTH_MAP:
                dates.add(f"{int(yr):04d}-{MONTH_MAP[mon]}-{int(day):02d}")
        return dates


class FieldComparisonEngine(BaseTextMatcher):
    def _compare_name(
        self, entered: dict, ext_name: str, ext_first: str, ext_middle: str, ext_last: str
    ) -> dict:
        entered_full = (entered.get("full_name") or "").strip()
        first_raw = (entered.get("first_name") or "").strip()
        middle_raw = (entered.get("middle_name") or "").strip()
        last_raw = (entered.get("last_name") or "").strip()

        id_name_chunk = " ".join(filter(None, [ext_name, ext_first, ext_middle, ext_last]))
        id_name_words = self._clean_words(id_name_chunk).split() if id_name_chunk else []
        search_words = id_name_words

        if not search_words:
            return {
                "field": "Full Name",
                "key": "name",
                "entered": entered_full,
                "found_on_id": "Not clearly visible",
                "status": "partial",
                "note": "Applicant name could not be clearly read from the ID photo.",
            }

        if first_raw and last_raw:
            req_tokens = [
                t
                for t in (self._clean_words(first_raw).split() + self._clean_words(last_raw).split())
                if len(t) > 1 and t not in NAME_SUFFIXES
            ]
            mid_clean = self._clean_words(middle_raw)
            mid_tokens = [
                t for t in mid_clean.split() if t not in ("NA", "N", "NONE") and t not in NAME_SUFFIXES
            ]
            missing_core = [t for t in req_tokens if t not in search_words]
            middle_conflict = False
            if mid_tokens and ext_middle:
                ext_mid_tokens = [t for t in self._clean_words(ext_middle).split() if t not in NAME_SUFFIXES]
                if ext_mid_tokens:
                    first_entered_mid = mid_tokens[0]
                    first_id_mid = ext_mid_tokens[0]
                    if len(first_id_mid) == 1:
                        if first_id_mid != first_entered_mid[0]:
                            middle_conflict = True
                    elif first_entered_mid not in ext_mid_tokens:
                        middle_conflict = True
            if req_tokens and not missing_core and not middle_conflict:
                status = "match"
                note = "Applicant first name, middle name/initial, and surname match the ID."
            elif req_tokens and len(missing_core) == len(req_tokens):
                status = "mismatch"
                note = "Entered name does not match the name printed on the ID."
            else:
                status = "mismatch"
                if middle_conflict and not missing_core:
                    note = f"Middle name on form ({middle_raw}) differs from middle name on ID ({ext_middle})."
                else:
                    note = f"Name discrepancy detected on: {', '.join(missing_core)}."
            return {
                "field": "Full Name",
                "key": "name",
                "entered": entered_full,
                "found_on_id": ext_name or " ".join(search_words[:6]),
                "status": status,
                "note": note,
            }

        name_parts = [
            p
            for p in self._clean_words(entered_full).split()
            if len(p) > 1 and p != "NA" and p not in NAME_SUFFIXES
        ]
        matched_parts = [p for p in name_parts if p in search_words]
        ratio = (len(matched_parts) / len(name_parts)) if name_parts else 0.0
        if ratio >= 0.99:
            status, note = "match", "All name parts match the uploaded ID."
        else:
            status = "mismatch"
            note = f"Entered name ({entered_full}) differs from name read on ID ({ext_name or 'check ID'})."
        return {
            "field": "Full Name",
            "key": "name",
            "entered": entered_full,
            "found_on_id": ext_name or (" ".join(matched_parts) if matched_parts else "Not clearly visible"),
            "status": status,
            "note": note,
        }

    def _compare_birth_date(self, entered_dob: str, ext_dob: str, lines: list, category: str = "") -> dict:
        clean_entered = (entered_dob or "").strip()
        prints_birth_date = id_types.profile_for(category)["birth_date"]
        not_on_id = {
            "field": "Birth Date",
            "key": "birth_date",
            "entered": clean_entered,
            "found_on_id": "Not printed on this ID type",
            "status": "not_on_id",
            "result": "not_on_id",
            "note": "This ID type usually does not print a birth date. Check the age from the form.",
        }
        ext_dob_dates = self._extract_dates(ext_dob) if ext_dob else set()
        if ext_dob and re.match(r"^\d{4}-\d{2}-\d{2}$", ext_dob):
            ext_dob_dates.add(ext_dob)
        if ext_dob_dates:
            if clean_entered in ext_dob_dates:
                return {
                    "field": "Birth Date",
                    "key": "birth_date",
                    "entered": clean_entered,
                    "found_on_id": clean_entered,
                    "status": "match",
                    "note": "Birth date matches the date printed on the ID.",
                }
            dob_found = sorted(ext_dob_dates)[0]
            if prints_birth_date == "no":
                return {**not_on_id, "note": f"This ID type usually does not print a birth date. "
                                             f"The date read ({dob_found}) may be a validity date. Check the age from the form."}
            return {
                "field": "Birth Date",
                "key": "birth_date",
                "entered": clean_entered,
                "found_on_id": dob_found,
                "status": "mismatch",
                "note": f"Entered birth date ({clean_entered}) differs from ID birth date ({dob_found}).",
            }

        dob_context_lines = []
        for idx, ln in enumerate(lines):
            upper_ln = ln.upper()
            if any(k in upper_ln for k in ("BIRTH", "DOB", "KAPANGANAKAN", "BORN", "BDAY", "KAARAWAN")):
                dob_context_lines.append(ln)
                if idx + 1 < len(lines):
                    dob_context_lines.append(lines[idx + 1])

        candidate_dates = self._extract_dates(" ".join(dob_context_lines))
        if clean_entered in candidate_dates:
            return {
                "field": "Birth Date",
                "key": "birth_date",
                "entered": clean_entered,
                "found_on_id": clean_entered,
                "status": "match",
                "note": "Birth date matches the date printed on the ID.",
            }
        if candidate_dates and prints_birth_date != "no":
            dob_found = sorted(candidate_dates)[0]
            return {
                "field": "Birth Date",
                "key": "birth_date",
                "entered": clean_entered,
                "found_on_id": dob_found,
                "status": "mismatch",
                "note": f"Entered birth date ({clean_entered}) differs from ID date ({dob_found}).",
            }
        if prints_birth_date == "no":
            return not_on_id
        return {
            "field": "Birth Date",
            "key": "birth_date",
            "entered": clean_entered,
            "found_on_id": "Not printed on ID",
            "status": "not_found",
            "result": "not_found",
            "note": "No birth date is printed or visible on the uploaded ID card.",
        }

    def _codes_match_strictly(self, entered_code: str, candidate_code: str) -> tuple:
        if not entered_code or not candidate_code:
            return False, ""
        c_clean = self._ID_PREFIX_REGEX.sub("", candidate_code)
        e_clean = self._ID_PREFIX_REGEX.sub("", entered_code)
        for cand in (candidate_code, c_clean):
            if not cand:
                continue
            if e_clean == cand or entered_code == cand:
                return True, "exact"
            if len(entered_code) == 4 and len(cand) >= 4 and cand.endswith(entered_code):
                return True, "last4"
            if len(entered_code) == len(cand) and len(entered_code) >= 8:
                diffs = 0
                all_lookalike = True
                for ca, cb in zip(entered_code, cand):
                    if ca != cb:
                        diffs += 1
                        if not self._chars_are_lookalikes(ca, cb):
                            all_lookalike = False
                            break
                if diffs == 1 and all_lookalike:
                    return True, "lookalike"
        return False, ""

    def _compare_id_number(self, entered_id: str, ext_id: str, alt_ids: list) -> dict:
        clean_entered_raw = (entered_id or "").strip()
        compact_entered = self._normalize_id_code(clean_entered_raw)
        candidates_raw = []
        if ext_id:
            candidates_raw.append(ext_id)
        for item in alt_ids or []:
            if item and str(item).strip() not in candidates_raw:
                candidates_raw.append(str(item).strip())
        for raw_cand in candidates_raw:
            compact_cand = self._normalize_id_code(raw_cand)
            matched, _ = self._codes_match_strictly(compact_entered, compact_cand)
            if matched:
                return {
                    "field": "ID Number",
                    "key": "id_number",
                    "entered": clean_entered_raw,
                    "found_on_id": raw_cand,
                    "status": "match",
                    "note": "ID number matches the number printed on the uploaded ID.",
                }
        if candidates_raw:
            primary_found = candidates_raw[0]
            return {
                "field": "ID Number",
                "key": "id_number",
                "entered": clean_entered_raw,
                "found_on_id": primary_found,
                "status": "mismatch",
                "note": f"Entered ID number ({mask_id_number(clean_entered_raw)}) does not match the number on the ID ({mask_id_number(primary_found)}).",
            }
        return {
            "field": "ID Number",
            "key": "id_number",
            "entered": clean_entered_raw,
            "found_on_id": "Not clearly visible",
            "status": "partial",
            "note": "ID number could not be clearly read from the uploaded photo; manual Agent check advised.",
        }

    def _classify_id_category(self, text: str) -> tuple:
        t = (text or "").lower()
        if not t:
            return "", ""
        if "driver" in t or "land transportation office" in t or "lto" in t or "non-professional" in t or "professional driver" in t:
            return "driver_license", "Philippine Driver's License (LTO)"
        if "pambansang pagkakakilanlan" in t or "philippine identification" in t or "philsys" in t or "ephilid" in t or "national id" in t:
            return "national_id", "Philippine National ID (PhilSys)"
        if "pasaporte" in t or "passport" in t or "p<phl" in t or "department of foreign affairs" in t:
            return "passport", "Philippine Passport"
        if "unified multi-purpose" in t or "umid" in t:
            return "umid", "Unified Multi-Purpose ID (UMID)"
        if "philhealth" in t or "philippine health insurance" in t:
            return "philhealth", "PhilHealth ID"
        if "postal identity" in t or "phlpost" in t or "postal id" in t or "philippine postal" in t:
            return "postal", "Postal ID"
        if "professional regulation commission" in t or "prc" in t:
            return "prc", "PRC ID"
        if "bureau of internal revenue" in t or "taxpayer identification" in t or "tin id" in t:
            return "tin", "TIN ID"
        if "commission on elections" in t or "comelec" in t or "voter" in t:
            return "voter", "Voter's ID"
        if "social security system" in t or "my.sss" in t or "sss id" in t or "gsis" in t:
            return "sss_gsis", "SSS / GSIS ID"
        if "pag-ibig" in t or "home development mutual" in t:
            return "pagibig", "Pag-IBIG ID"
        if "police clearance" in t:
            return "police_clearance", "National Police Clearance"
        if "senior citizen" in t or "osca" in t:
            return "senior", "Senior Citizen ID"
        if "student" in t or "university" in t or "college" in t or "school id" in t:
            return "student", "Student ID"
        if "barangay" in t:
            return "barangay", "Barangay ID"
        if "company id" in t or "employee id" in t:
            return "company", "Company ID"
        return "", ""

    def _verify_declared_id_type_match(
        self, declared_id_type: str, detected_doc_type: str, lines: list, llm_match_flag: bool = True
    ) -> tuple:
        decl_cat, _ = self._classify_id_category(declared_id_type)
        det_cat, det_label = self._classify_id_category(detected_doc_type)
        if not det_cat and lines:
            lines_joined = " ".join(str(x) for x in lines if x)
            det_cat, det_label = self._classify_id_category(lines_joined)
        final_label = det_label or detected_doc_type or ""
        if decl_cat and det_cat and decl_cat != det_cat:
            if {decl_cat, det_cat} <= {"umid", "sss_gsis"}:
                return bool(llm_match_flag), final_label
            return False, (det_label or final_label or "Different ID Type")
        if not llm_match_flag:
            return False, (final_label or det_label or "Different ID Type")
        return True, final_label

    def validate_nlp_rules(self, entered: dict, ocr_payload: dict) -> Dict[str, Any]:
        """Step 3 (NLP Validation): ID number checksum/format, age eligibility (18+), and expiration date."""
        lines = list(ocr_payload.get("lines") or [])
        declared_type = str(entered.get("id_type") or "")
        decl_cat, _ = self._classify_id_category(declared_type)
        id_raw = str(ocr_payload.get("extracted_id_number") or entered.get("id_number") or "").strip()
        compact_id = self._normalize_id_code(id_raw)

        checksum_valid = True
        checksum_note = "ID number format is valid."
        if not compact_id or len(compact_id) < 5:
            checksum_valid = False
            checksum_note = "ID number is too short or missing."
        elif len(set(compact_id)) == 1 or compact_id in ("12345678", "123456789", "1234567890"):
            checksum_valid = False
            checksum_note = "ID number appears to be a placeholder or repeating sequence."
        elif decl_cat in _ID_FORMAT_RULES:
            pattern, fmt_name = _ID_FORMAT_RULES[decl_cat]
            if not pattern.match(compact_id):
                checksum_valid = False
                checksum_note = f"ID number does not match expected {fmt_name} pattern."

        mrz_ok, mrz_msg = _validate_mrz_checksums(str(ocr_payload.get("mrz_text") or ""))
        if not mrz_ok:
            checksum_valid = False
            checksum_note = mrz_msg
        elif mrz_msg:
            checksum_note = mrz_msg

        # IDs that do not print a birth date (Student, Company): a date read from the card may be a
        # validity date, so the age comes from the form only.
        id_birth_date = ocr_payload.get("extracted_birth_date") if id_types.profile_for(decl_cat)["birth_date"] != "no" else ""
        dob_raw = str(id_birth_date or entered.get("birth_date") or "").strip()
        dob_dates = self._extract_dates(dob_raw)
        if re.match(r"^\d{4}-\d{2}-\d{2}$", dob_raw):
            dob_dates.add(dob_raw)
        age_years: Optional[int] = None
        age_eligible = True
        age_note = "Birth date not yet verified."
        today = date.today()
        if dob_dates:
            iso_dob = sorted(dob_dates)[0]
            try:
                bdate = datetime.strptime(iso_dob, "%Y-%m-%d").date()
                age_years = today.year - bdate.year - ((today.month, today.day) < (bdate.month, bdate.day))
                if age_years < 18:
                    age_eligible = False
                    age_note = f"Applicant is under 18 years old ({age_years} yrs) - ineligible for service contract."
                elif age_years > 110:
                    age_eligible = False
                    age_note = f"Implausible birth year detected ({iso_dob})."
                else:
                    age_eligible = True
                    age_note = f"Age eligibility verified ({age_years} years old, 18+ requirement met)."
            except ValueError:
                pass

        exp_raw = str(ocr_payload.get("extracted_expiry_date") or "").strip()
        exp_dates = self._extract_dates(exp_raw) if exp_raw else set()
        if exp_raw and re.match(r"^\d{4}-\d{2}-\d{2}$", exp_raw):
            exp_dates.add(exp_raw)
        if not exp_dates:
            exp_context = []
            for idx, ln in enumerate(lines):
                if any(k in ln.upper() for k in ("EXPIR", "VALID UNTIL", "VALID THRU", "VALIDITY", "BISA")):
                    exp_context.append(ln)
                    if idx + 1 < len(lines):
                        exp_context.append(lines[idx + 1])
            exp_dates = self._extract_dates(" ".join(exp_context))

        is_expired = False
        expiry_iso = ""
        expiry_note = "No expiry date was extracted. Confirm on the ID."
        if exp_dates:
            expiry_iso = sorted(exp_dates)[-1]
            try:
                edate = datetime.strptime(expiry_iso, "%Y-%m-%d").date()
                if edate < today:
                    is_expired = True
                    expiry_note = f"ID document expired on {expiry_iso}."
                else:
                    expiry_note = f"ID is valid until {expiry_iso}."
            except ValueError:
                pass

        if not id_birth_date and age_years is not None:
            age_note = f"Age based on the entered birth date: {age_years} years. Confirm against the ID."
        if not ocr_payload.get("extracted_id_number") and checksum_valid:
            checksum_note = "The entered ID number matches the expected format; the ID itself is not verified."
        if not exp_dates and id_types.profile_for(decl_cat)["expiry"] == "no":
            expiry_note = "This ID type has no expiry date."
        if not ocr_payload.get("available"):
            expiry_note = "ID expiration could not be checked because the document could not be read."

        return {
            "id_format_valid": checksum_valid,
            "id_format_note": checksum_note,
            "age_years": age_years,
            "age_eligible": age_eligible,
            "age_note": age_note,
            "expiry_date": expiry_iso,
            "is_expired": is_expired,
            "expiry_note": expiry_note,
        }

    def compare(self, entered: dict, ocr_payload: dict) -> list:
        if ocr_payload.get("available") is False:
            unv = []
            if (entered.get("full_name") or "").strip():
                unv.append({"field": "Full Name", "key": "name", "entered": str(entered.get("full_name") or "").strip(), "found_on_id": "Unverified (Manual Check)", "status": "unverified", "result": "unverified", "note": "IDP service was unavailable; please verify applicant name visually on the ID."})
            if (entered.get("birth_date") or "").strip():
                unv.append({"field": "Birth Date", "key": "birth_date", "entered": str(entered.get("birth_date") or "").strip(), "found_on_id": "Unverified (Manual Check)", "status": "unverified", "result": "unverified", "note": "IDP service was unavailable; please verify birth date visually on the ID."})
            if (entered.get("id_number") or "").strip():
                unv.append({"field": "ID Number", "key": "id_number", "entered": str(entered.get("id_number") or "").strip(), "found_on_id": "Unverified (Manual Check)", "status": "unverified", "result": "unverified", "note": "IDP service was unavailable; please verify ID number visually on the ID."})
            return unv

        lines = list(ocr_payload.get("lines") or [])
        ext_name = str(ocr_payload.get("extracted_name") or "").strip()
        ext_first = str(ocr_payload.get("extracted_first_name") or "").strip()
        ext_middle = str(ocr_payload.get("extracted_middle_name") or "").strip()
        ext_last = str(ocr_payload.get("extracted_last_name") or "").strip()
        ext_dob = str(ocr_payload.get("extracted_birth_date") or "").strip()
        ext_id = str(ocr_payload.get("extracted_id_number") or "").strip()
        alt_ids = list(ocr_payload.get("alternate_id_numbers") or [])

        results = []
        entered_doc = str(entered.get("id_type") or "").strip()
        detected_doc = str(ocr_payload.get("detected_document_type") or ocr_payload.get("detected_id_type") or "").strip()
        type_matches, resolved_detected_doc = self._verify_declared_id_type_match(
            entered_doc,
            detected_doc,
            lines,
            ocr_payload.get("id_type_matches_declared", True) is not False,
        )
        if resolved_detected_doc:
            ocr_payload["detected_document_type"] = resolved_detected_doc
            ocr_payload["detected_id_type"] = resolved_detected_doc
            detected_doc = resolved_detected_doc
        if not type_matches:
            ocr_payload["id_type_matches_declared"] = False

        if ocr_payload.get("is_valid_government_id") is False:
            detected_label = detected_doc or "Non-ID or unreadable image"
            results.append({
                "field": "Document Type Check",
                "key": "document_type",
                "entered": entered_doc or "Government ID",
                "found_on_id": detected_label,
                "status": "mismatch",
                "note": f"Uploaded image does not appear to be a readable identification document ({detected_label}).",
            })
        elif ocr_payload.get("id_type_matches_declared") is False or not type_matches:
            detected_label = detected_doc or "Different ID type"
            entered_label = entered_doc or "Selected ID"
            results.append({
                "field": "ID Type Match",
                "key": "id_type",
                "entered": entered_label,
                "found_on_id": detected_label,
                "status": "mismatch",
                "note": f"Selected ID type ({entered_label}) does not match the uploaded document ({detected_label}).",
            })

        if (entered.get("full_name") or "").strip():
            results.append(self._compare_name(entered, ext_name, ext_first, ext_middle, ext_last))

        if (entered.get("birth_date") or "").strip():
            declared_category, _ = self._classify_id_category(entered_doc)
            results.append(self._compare_birth_date(entered["birth_date"], ext_dob, lines, declared_category))

        if (entered.get("id_number") or "").strip():
            results.append(self._compare_id_number(entered.get("id_number") or "", ext_id, alt_ids))

        unreadable = set(ocr_payload.get("unreadable_or_occluded_fields") or [])
        confidences = ocr_payload.get("field_confidences") or {}
        extracted = {"name": any((ext_name, ext_first, ext_last)), "birth_date": bool(ext_dob),
                     "id_number": bool(ext_id or alt_ids)}
        for result in results:
            key = result["key"]
            if key not in extracted or result["status"] == "not_on_id":
                continue
            confidence = confidences.get(key)
            if extracted[key] and (key in unreadable or (
                type(confidence) in (float, int) and confidence < 0.55
            )):
                result["status"] = "low_confidence"
                result["note"] = "The extracted value is uncertain. Compare the original photo before deciding."
            elif key in unreadable:
                result["status"] = "missing"
                result["note"] = "No reliable value was extracted. Check the original photo."
        return results
