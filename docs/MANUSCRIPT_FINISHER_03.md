# Manuscript Finisher 03: Source Code, Appendices, Final Assembly

**For:** the PIGEM capstone team.

This file covers:
1. **Appendix B. Relevant Source Code:** the code to copy into the manuscript, with a short note for each (Part 1).
2. The checklist for **every appendix, A to F** (Part 2).
3. The final order of the whole manuscript, and the defense-day checklist (Parts 3 and 4).

---

## Part 1. Appendix B. Relevant Source Code

### How to paste the code into the Google Doc
- Copy the code inside each grey box exactly. Every box was copied from the real file by a script, so it matches the system (commit e599a51).
- Font: **Consolas** or **Courier New**, size **9 or 10**, single spacing. Keep the indentation (spaces); Python stops working without it.
- Above each box, write the bold title and the file name, as in this file. The reference manuscript shows only code; the title and the one-line note help the panel follow it.
- A line `...` means that lines were skipped to keep the appendix short. The note says which lines.
- **Never paste** the `.env` file, Vercel environment variables, keys, or the worker secret. None of the code below contains a key: all keys are read from the server environment.

The 14 parts follow the life of one application: it is submitted, screened, shown to the Agent, then decided.

---

### B.1 Submitting an application (ownership by verified Gmail)
**File:** `schema.sql`, function `pigem_submit_application` (lines 2992-3032)
**What it does:** saves a new application. The owner is the Customer account registered with the same verified Gmail. An application from an Agent's existing Customer goes straight to that Agent; otherwise it waits in the Public Queue.
```sql
CREATE OR REPLACE FUNCTION public.pigem_submit_application(auth_user uuid, details jsonb, front_key text, back_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  account_email text;
  profile_key text;
  profile_activated boolean;
  contact_email text;
  app_key text;
  retry_key uuid := nullif(details->>'submission_key','')::uuid;
  saved jsonb;
  reference text := 'PIGEM-' || upper(replace(gen_random_uuid()::text, '-', ''));
  form public.applications := jsonb_populate_record(NULL::public.applications, details);
  owner_id text;
  owner_username text;
BEGIN
  SELECT lower(email) INTO account_email FROM auth.users
  WHERE id = auth_user AND email_confirmed_at IS NOT NULL AND is_anonymous IS NOT TRUE;
  IF account_email IS NULL THEN RAISE EXCEPTION 'Verified account required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth_user::text, 0));
  IF EXISTS (SELECT 1 FROM pigem_private.account_bindings b JOIN public.users u ON u.id = b.profile_id
             WHERE b.auth_user_id = auth_user AND u.role <> 'customer') THEN
    RAISE EXCEPTION 'Use a Customer account to apply';
  END IF;
  -- Owner = the registered Customer account of this verified Gmail. A public applicant who has
  -- not registered yet gets no account: customer_id stays NULL until pigem_attach_applications.
  SELECT u.id, u.activated INTO profile_key, profile_activated
  FROM pigem_private.account_bindings b JOIN public.users u ON u.id = b.profile_id
  WHERE b.auth_user_id = auth_user AND u.role = 'customer' AND u.active AND u.activated;
  profile_activated := profile_key IS NOT NULL;
  -- A customer who already has an owner agent (and no referral link this time) goes straight to
  -- that agent, as long as the agent account is still active. Otherwise: public queue.
  IF profile_key IS NOT NULL AND coalesce(form.agent_link_code, '') = '' THEN
    SELECT agent.id, agent.username INTO owner_id, owner_username
    FROM public.users customer JOIN public.users agent ON agent.id = customer.owner_agent_id
    WHERE customer.id = profile_key AND agent.role = 'agent' AND agent.active;
  END IF;
  contact_email := CASE WHEN profile_activated AND lower(form.email) ~ '^[a-z0-9.]+@gmail[.]com$'
    THEN lower(form.email) ELSE account_email END;
  IF contact_email LIKE '%@customer.pigem.invalid' THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE='Enter a valid application Gmail address.';
  END IF;
    ...  -- rest of the function: retry check, plan and photo checks, then INSERT INTO public.applications
    ...  -- with status 'Under Agent Review' when the Customer already has an Agent, else 'Pending Review'
```

### B.2 Gmail verification on the Apply form
**File:** `web/js/apply.js` (lines 1-45)
**What it does:** a signed-in Customer always applies with the Gmail of the account. A phone that continued the form through the QR link must verify the Gmail again.
```javascript
var signedInApplicant = false;
var signedInEmail = "";
// A signed-in customer always applies with their own account Gmail.
async function checkSignedInApplicant() {
  const profile = await validatedPublicCustomer();
  signedInApplicant = Boolean(profile);
  if (!signedInApplicant) return;
  const { data } = await supabaseClient.auth.getUser();
  signedInEmail = String((data && data.user && data.user.email) || profile.email || "").toLowerCase();
  document.getElementById("btn-send-otp").hidden = true;
  document.getElementById("apply-contact-instruction").textContent = "Enter your contact details for this application.";
  const status = document.getElementById("email-otp-inline-status");
  status.style.display = "block";
  status.innerHTML = "You are applying as <b>" + escapeHtml(signedInEmail) + "</b>. Not you? " +
    '<button type="button" class="link-button" onclick="signOutApplicant()">Sign out</button>';
  useSignedInEmail();
}

function useSignedInEmail() {
  if (!signedInApplicant) return;
  const email = document.getElementById("email");
  email.value = signedInEmail;
  email.readOnly = true;
}

async function signOutApplicant() {
  saveApplyDraftState();
  await supabaseClient.auth.signOut({ scope: "local" }).catch(function () {});
  window.location.reload();
}

// A verified Gmail counts only when this device is signed in with that Gmail.
// A phone that continued the form from a computer must verify again.
async function confirmVerifiedGmailOnThisDevice() {
  if (signedInApplicant || !isContactOtpVerified) return;
  const result = await supabaseClient.auth.getUser().catch(function () { return { data: {} }; });
  const sessionEmail = String((result.data && result.data.user && result.data.user.email) || "").toLowerCase();
  if (sessionEmail && sessionEmail === verifiedEmailAddress) return;
  isContactOtpVerified = false;
  verifiedEmailAddress = "";
  const status = document.getElementById("email-otp-inline-status");
  status.style.display = "block";
  status.textContent = "Verify your Gmail on this device: select Send code and enter the 6-digit code.";
  updateContactOtpButton(document.getElementById("email").value.trim().toLowerCase());
}
```

### B.3 The screening pipeline (the five steps)
**File:** `api/screening.py`, function `run_conditional_screening_pipeline` (lines 535-761)
**What it does:**
1. checks the photos with GPT-6.2 Sol
2. stops early when a photo must be replaced
3. prepares a reading copy with Dynamsoft
4. reads the ID with Azure
5. compares the ID with the form and asks GPT-5.4 for the recommendation
```python
def run_conditional_screening_pipeline(
    front_bytes: bytes,
    back_bytes: Optional[bytes],
    entered: Dict[str, Any],
    check_id: str = "",
    previous_response_id: str = "",
    stage_callback=None,
) -> Dict[str, Any]:
    """Execute the 3-route conditional screening architecture:
    1. Review application field checks and ID photos together.
    2. Conditional Routing:
       - READABLE OR FIXABLE: Prepare a reading copy when needed, then run Azure extraction and field comparison.
       - CONFIRMED DEFECT: Stop early and request replacement of the affected photo.
       - SUSPECTED WRONG SIDE OR NON-ID: Stop before field comparison and ask staff to confirm the upload.
    """
    declared_type = str(entered.get("id_type") or "")
    print(f"screening check={check_id} stage=quality_gate started model={openai_client.configured_quality_model()}", flush=True)
    full_name = str(entered.get("full_name") or "").strip()
    form_rules = _matcher.validate_nlp_rules(entered, {})
    form_quality = {
        "name_present": bool(full_name),
        "name_has_letters": any(ch.isalpha() for ch in full_name),
        "birth_date_present": bool(entered.get("birth_date")),
        "age_eligible": form_rules.get("age_eligible"),
        "id_number_present": bool(entered.get("id_number")),
        "id_number_format_valid": form_rules.get("id_format_valid"),
        "id_type_present": bool(declared_type),
    }
    quality_report = quality.assess_document_uploads(
        front_bytes,
        back_bytes=back_bytes,
        declared_id_type=declared_type,
        form_quality=form_quality,
    )
    quality_report["declared_id_type"] = declared_type
    verdict = quality_report["verdict"]
    chained_resp_id = quality_report.get("response_id") or previous_response_id
    print(
        f"screening check={check_id} stage=quality_gate verdict={verdict} score={quality_report.get('quality_score')}",
        flush=True,
    )
    ...  # lines 576-688: progress update, and the early stop when a photo must be replaced

    idp_front_bytes = front_bytes
    idp_back_bytes = back_bytes
    if callable(stage_callback):
        stage_callback("photo_preparation", {})

    for side, image in (("front", front_bytes), ("back", back_bytes)):
        review = quality_report.get(side)
        # Every readable ID photo is straightened, cropped and turned upright before reading,
        # not only the ones marked "fixable". The original is kept when no card is found.
        if not image or not review or review["verdict"] == "unfixable" or review.get("is_id_document") is not True:
            continue
        reading_copy, preparation[side] = enhancement.prepare_photo(
            image, review.get("rotation_degrees", 0), side=side
        )
        if side == "front":
            idp_front_bytes = reading_copy
        else:
            idp_back_bytes = reading_copy

    print(
        f"screening check={check_id} stage=photo_preparation "
        f"front={preparation['front'].get('crop_status')} "
        f"front_ops={','.join(preparation['front'].get('applied_ops') or []) or 'none'} "
        f"back={(preparation.get('back') or {}).get('crop_status') or 'not_uploaded'} "
        f"back_ops={','.join((preparation.get('back') or {}).get('applied_ops') or []) or 'none'}",
        flush=True,
    )
    print(f"screening check={check_id} stage=idp started", flush=True)
    if callable(stage_callback):
        stage_callback("extraction", {})
    ocr_payload = extraction.extract_id_document(
        idp_front_bytes,
        back_bytes=idp_back_bytes,
        declared_id_type=declared_type,
    )
    print(f"screening check={check_id} stage=idp available={bool(ocr_payload.get('available'))}", flush=True)

    if callable(stage_callback):
        stage_callback("comparison", {})
    comparisons = _matcher.compare(entered, ocr_payload)
    nlp_rules = _matcher.validate_nlp_rules(entered, ocr_payload)
    print(f"screening check={check_id} stage=validation complete", flush=True)

    if callable(stage_callback):
        stage_callback("recommendation", {})
    ai_reasoning = _ai_service.reason_over_validated_json(comparisons, nlp_rules, ocr_payload, quality_report)
    print(
        f"screening check={check_id} stage=llm completed={bool(ai_reasoning.get('available'))} triage={ai_reasoning.get('triage')}",
        flush=True,
    )
    ...  # lines 739-761: the result (route, triage, ID reading, comparisons, checks, AI advice) goes back to the worker
```

### B.4 Photo preparation with Dynamsoft (straighten, crop, turn upright)
**File:** `api/enhancement.py`, function `prepare_photo` (lines 293-340)
**What it does:** turns the photo upright and lets Dynamsoft find and straighten the card. If no card is found, it adjusts brightness and contrast only. The original photo is always kept.
```python
def prepare_photo(data: bytes, rotation: int = 0, *, side: str = "front"):
    metadata = {
        "bypassed": True, "enhanced": False, "cropped": False, "crop_verified": False,
        "crop_status": "not_checked", "applied_ops": [], "engine": "none", "preview_data_url": "",
    }
    if not is_configured():
        return data, {**metadata, "crop_status": "normalizer_unavailable"}
    try:
        import dynamsoft_capture_vision_bundle as sdk

        if not _activate_license(sdk):
            return data, {**metadata, "crop_status": "normalizer_unavailable"}
        photo = decode_photo(data)
        photo.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        if rotation in _rotations:
            photo = photo.transpose(_rotations[rotation])
        encoded, cropped, ops, suggested = _normalizer_image(sdk, photo, side)
        if rotation in _rotations:
            ops.insert(0, f"rotate_{rotation}")
            encoded = encoded or jpeg_bytes(photo, 92)
        if not encoded:
            brightness, contrast = _reading_adjustments(photo, None)
            if brightness >= 8:
                photo = ImageEnhance.Brightness(photo).enhance(1 + min(brightness, 16) / 100)
                ops.append("brightness")
            if contrast >= 8:
                adjusted = ImageEnhance.Contrast(photo).enhance(1 + min(contrast, 12) / 100)
                lo, hi = adjusted.convert("L").getextrema()
                if lo > 0 and hi < 255:
                    photo = adjusted
                    ops.append("contrast")
            if not ops:
                return data, {**metadata, "crop_status": "no_useful_copy"}
            encoded = jpeg_bytes(photo, 92)
        preview = decode_photo(encoded)
        preview.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
        url = "data:image/jpeg;base64," + base64.b64encode(jpeg_bytes(preview, 90)).decode("ascii")
        return data if suggested else encoded, {
            "bypassed": False, "enhanced": True, "cropped": cropped, "crop_verified": cropped and not suggested,
            "crop_revision": 2,
            "suggested_preview_crop": suggested,
            "crop_status": "suggested_crop" if suggested else "cropped" if cropped else "reading_adjusted",
            "applied_ops": ops,
            "engine": "dynamsoft", "preview_data_url": url,
        }
    except (ImportError, RuntimeError, TypeError, AttributeError, *PHOTO_ERRORS) as error:
        _logger.warning("document_normalizer stage=prepare status=%s", type(error).__name__)
        return data, {**metadata, "crop_status": "normalizer_unavailable"}
```

### B.5 Reading the ID with Azure AI Document Intelligence
**File:** `api/extraction.py`, function `_analyze_bytes_azure` (lines 146-185)
**What it does:** sends the reading copy to Azure's prebuilt ID document model and waits for the result. The key comes from the server environment, never from the code.
```python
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
    ...  # lines 186-211: polling Azure until the reading is finished
```

### B.6 ID-type profiles (what each accepted ID normally shows)
**File:** `api/id_types.py` (lines 1-36, 89-126)
**What it does:** one table of the accepted Philippine IDs. Each entry says whether the ID prints a birth date or an expiry date. Screening uses it so that a Student or Company ID without a birth date is not marked wrong.
```python
"""What each accepted Philippine ID normally shows, so screening judges each ID by its own layout.

birth_date: "yes" = always printed, "usually" = most cards print it, "no" = usually not printed
            (a missing birth date is then normal and is not a problem).
expiry:     "yes" = has an expiry or "valid until" date, "sometimes", "no" = no expiry date.
mrz:        True when the ID has the machine-readable lines (<<<) at the bottom.

The keys are the categories that comparison.py detects from the selected ID type.
To add an ID: add one entry here and its keywords in comparison._classify_id_category.
"""

PROFILES = {
    "passport": {
        "label": "Philippine Passport", "birth_date": "yes", "expiry": "yes", "mrz": True,
        "number": "Passport number (1-2 letters, 7 digits, optional letter)",
        "front": "data page: photo, name, birth date, passport number, expiry date, two MRZ lines",
        "back": "a passport has no back side; the second photo may be another page",
    },
    "driver_license": {
        "label": "Driver's License (LTO)", "birth_date": "yes", "expiry": "yes", "mrz": False,
        "number": "License number (1 letter and 10 digits)",
        "front": "photo, name, birth date, address, license number, expiry date",
        "back": "restrictions, conditions, blood type, emergency contact",
    },
    "national_id": {
        "label": "Philippine National ID (PhilSys)", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "PCN (16 digits) or PSN",
        "front": "photo, PCN, name, birth date, address",
        "back": "sex, blood type, marital status, place of birth, QR code",
    },
    "umid": {
        "label": "UMID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "CRN (12 digits)",
        "front": "photo, CRN, name, sex, birth date, address",
        "back": "signature, emergency contact, barcode",
    },
    ...  # lines 37-88: SSS/GSIS, PhilHealth, Postal, PRC, TIN, Voter's, Pag-IBIG, Senior, Barangay, Police Clearance
    "student": {
        "label": "Student ID", "birth_date": "no", "expiry": "sometimes", "mrz": False,
        "number": "Student number",
        "front": "photo, name, school name, student number, course",
        "back": "school year or validation sticker, emergency contact; usually no birth date",
    },
    "company": {
        "label": "Company ID", "birth_date": "no", "expiry": "sometimes", "mrz": False,
        "number": "Employee number",
        "front": "photo, name, company name, employee number, position",
        "back": "emergency contact or company address; usually no birth date",
    },
}

# Any other accepted ID (AFP, PNP, PAF, Firearms License, ACR, OFW, IBP...).
OTHER = {
    "label": "Other accepted ID", "birth_date": "usually", "expiry": "sometimes", "mrz": False,
    "number": "ID number as printed", "front": "photo, name, ID number", "back": "varies by ID",
}


def profile_for(category):
    """The profile for a category from comparison._classify_id_category ("" = unknown)."""
    return PROFILES.get(category or "", OTHER)


def model_summary(category):
    """Short facts for the AI prompts: what this ID type normally shows."""
    profile = profile_for(category)
    return {
        "id_type": profile["label"],
        "prints_birth_date": profile["birth_date"],
        "has_expiry_date": profile["expiry"],
        "has_mrz": profile["mrz"],
        "id_number": profile["number"],
        "front_usually_shows": profile["front"],
        "back_usually_shows": profile["back"],
    }
```

### B.7 Comparing the birth date (ID-type aware)
**File:** `api/comparison.py`, method `_compare_birth_date` (lines 237-313)
**What it does:** compares the birth date on the form with the date read from the ID. When the ID type does not print a birth date, the result is "not on this ID type" instead of a mismatch.
```python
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
```

### B.8 Age, ID number format, and expiry checks
**File:** `api/comparison.py`, method `validate_nlp_rules` (lines 435-538)
**What it does:**
- checks that the ID number has the right format for the ID type
- checks that the applicant is 18 or older
- checks that the ID is not expired

For IDs without a birth date, the age comes from the form.
```python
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
```

### B.9 The background screening worker
**File:** `api/screening_queue.py`, class `ScreeningWorker` (lines 76-91 and 132-149)
**What it does:** takes the next screening job from the database, runs the pipeline, and saves the findings. If anything fails, the job is still closed, so the Agent can review manually.
```python
    def findings(self, job):
        payload = job["payload"]
        front = download_raw_photo(payload.get("front"))
        back = download_raw_photo(payload["back"]) if payload.get("back") else None
        result = screening.run_conditional_screening_pipeline(front, back, payload, check_id=str(job["id"]),
            stage_callback=lambda stage, _: self.report_stage(job, stage))
        extraction = result["ocr"]
        quality = result.get("quality") or {}
        preparation = quality.get("preprocessed") or {}
        for side in ("front", "back"):
            if isinstance(preparation.get(side), dict):
                self.prepare_preview(preparation[side], job["id"], side, job["application_id"])
        guidance = result["ai"]
        defects = quality.get("confirmed_defects") or []
        auto_correction = bool(result.get("triage") == "red" and guidance.get("auto_needs_correction") and defects)
        correction_sides = ["front", "back"] if quality.get("duplicate_front_back") else sorted({d["side"] for d in defects})
    ...  # lines 92-131: the findings are put in the shape the Agent page reads

    def run(self):
        job = rpc("pigem_claim_screening")
        if not job:
            return False
        try:
            result = self.findings(job)
        except Exception as error:
            frame = traceback.extract_tb(error.__traceback__)[-1]
            location = f"{os.path.basename(frame.filename)}:{frame.lineno}"
            print(f"screening job={job['id']} failed={type(error).__name__} location={location}", flush=True)
            result = None
        finished = bool(rpc("pigem_finish_screening", {
            "job_id": job["id"], "job_attempt": job["attempt"], "findings": result
        }))
        return finished

def run_one():
    return ScreeningWorker().run()
```

### B.10 The screening card for Agents and Admin
**File:** `web/js/screening-card.js` (whole file, lines 1-87)
**What it does:** turns the saved findings into the colored card:
- the verdict (green, amber, or red)
- What to do
- Findings
- Form compared with the ID
- the Checks
- the Photo cleanup that was done
```javascript
// Screening result card for Agents and Admin.
// Input: the saved findings object made by api/screening_queue.py (or the same shape built in agent.js):
//   triage, queueSummary, finalRecommendation, aiFindings, fields[{label, status, note}],
//   nlpValidation{age_eligible, age_note, is_expired, expiry_note, id_format_valid, id_format_note},
//   stages.photoPreparation{front, back}.
// The field statuses are the same words as in api/comparison.py ("difference" = mismatch).

const SCREENING_VERDICTS = {
  green: ["is-good", "No issues found"],
  yellow: ["is-review", "Needs your review"],
  red: ["is-bad", "Clear problem with the upload"]
};

const SCREENING_FIELD_RESULTS = {
  match: ["is-good", "Matches"],
  difference: ["is-bad", "Different"],
  partial: ["is-review", "Partly matches"],
  missing: ["is-review", "Not read"],
  low_confidence: ["is-review", "Unsure reading"],
  not_on_id: ["is-neutral", "Not on this ID type"],
  unreadable: ["is-neutral", "Not checked"]
};

const PHOTO_CLEANUP_WORDS = {
  deskew_crop: "straightened and cropped",
  brightness: "brightened",
  contrast: "contrast raised",
  rotate_90: "turned upright (90°)",
  rotate_180: "turned upright (180°)",
  rotate_270: "turned upright (270°)"
};

function screeningPill(tone, text, title) {
  return '<span class="screen-pill ' + tone + '"' + (title ? ' title="' + escapeHtml(title) + '"' : "") + ">" +
    escapeHtml(text) + "</span>";
}

// "Front: straightened and cropped, brightened" or "Front: no cleanup needed".
function describePhotoCleanup(preparation) {
  if (!preparation) return [];
  return ["front", "back"].filter(side => preparation[side]).map(side => {
    const ops = (preparation[side].applied_ops || []).map(op => PHOTO_CLEANUP_WORDS[op] || op);
    const label = side === "front" ? "Front" : "Back";
    if (preparation[side].crop_status === "normalizer_unavailable") return label + ": photo cleanup was not available";
    return label + ": " + (ops.length ? ops.join(", ") : "no cleanup needed");
  });
}

function renderScreeningCard(result, fallbackAdvice) {
  const verdict = SCREENING_VERDICTS[result.triage] || SCREENING_VERDICTS.yellow;
  const advice = result.finalRecommendation || fallbackAdvice || "";
  const findings = (result.aiFindings && result.aiFindings.length ? result.aiFindings : result.photoIssues) || [];
  const fields = (result.fields || []);
  const nlp = result.nlpValidation || {};
  const cleanup = describePhotoCleanup(result.stages && result.stages.photoPreparation);

  const checks = [];
  if (nlp.age_eligible != null) {
    checks.push(screeningPill(nlp.age_eligible ? "is-good" : "is-bad", nlp.age_eligible ? "Age 18+" : "Under 18", nlp.age_note));
  }
  if (nlp.is_expired != null) {
    const noExpiry = /no expiry date/i.test(nlp.expiry_note || "");
    checks.push(screeningPill(nlp.is_expired ? "is-bad" : noExpiry ? "is-neutral" : "is-good",
      nlp.is_expired ? "Expired" : noExpiry ? "No expiry date" : "Not expired", nlp.expiry_note));
  }
  if (nlp.id_format_valid != null) {
    checks.push(screeningPill(nlp.id_format_valid ? "is-good" : "is-review",
      nlp.id_format_valid ? "ID number format OK" : "Check ID number format", nlp.id_format_note));
  }

  return '<div class="screen-card">' +
    '<div class="screen-verdict ' + verdict[0] + '"><strong>' + verdict[1] + "</strong>" +
      (result.queueSummary ? "<span>" + escapeHtml(result.queueSummary) + "</span>" : "") + "</div>" +
    (advice ? '<div class="screen-section"><h4>What to do</h4><p>' + escapeHtml(advice) + "</p></div>" : "") +
    (findings.length ? '<div class="screen-section"><h4>Findings</h4><ul>' +
      findings.map(item => "<li>" + escapeHtml(item) + "</li>").join("") + "</ul></div>" : "") +
    (fields.length ? '<div class="screen-section"><h4>Form compared with the ID</h4><table class="screen-table"><tbody>' +
      fields.map(field => {
        const outcome = SCREENING_FIELD_RESULTS[field.status] || SCREENING_FIELD_RESULTS.unreadable;
        return "<tr><th scope=\"row\">" + escapeHtml(field.label) + "</th><td>" + screeningPill(outcome[0], outcome[1]) + "</td>" +
          '<td class="screen-note">' + escapeHtml(field.note || (field.found ? "ID reads: " + field.found : "")) + "</td></tr>";
      }).join("") + "</tbody></table></div>" : "") +
    (checks.length ? '<div class="screen-section"><h4>Checks</h4><div class="screen-pills">' + checks.join("") + "</div></div>" : "") +
    (cleanup.length ? '<div class="screen-section"><h4>Photo cleanup</h4><p>' + cleanup.map(escapeHtml).join("<br>") + "</p></div>" : "") +
    '<p class="screen-foot">Preliminary result. You make the decision after looking at the original ID photos.</p>' +
  "</div>";
}
```

### B.11 Allowed status changes and rejection rules
**File:** `schema.sql`, trigger function `pigem_validate_status` (lines 194-220)
**What it does:** the database itself refuses any wrong status change. A rejection must give its source (screening, Agent, or provider), minor or major, and a reason. Only a minor rejection can return to review, through the Customer's resubmission.
```sql
CREATE OR REPLACE FUNCTION public.pigem_validate_status()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  -- A rejection must say minor or major, give a reason, and come from the right step:
  -- screening (automatic, server only), agent (before encoding) or provider (after encoding).
  IF NEW.status = 'Rejected' AND (
    NEW.rejection_level IS NULL OR nullif(btrim(NEW.rejection_reason),'') IS NULL OR NOT (
      (OLD.status IN ('Pending Review','Under Agent Review') AND NEW.rejection_source='screening'
        AND current_user IN ('postgres','service_role')) OR
      (OLD.status='Under Agent Review' AND NEW.rejection_source='agent') OR
      (OLD.status='Encoding' AND NEW.rejection_source='provider'))
  ) THEN RAISE EXCEPTION 'A rejection needs the correct source, minor or major, and a reason'; END IF;
  IF NOT (
    (OLD.status='Pending Review' AND NEW.status IN ('Under Agent Review','Rejected')) OR
    (OLD.status='Under Agent Review' AND NEW.status IN ('Encoding','Rejected')) OR
    (OLD.status='Under Agent Review' AND NEW.status='Pending Review' AND
      OLD.assigned_agent IS NOT NULL AND NEW.assigned_agent IS NULL AND current_user IN ('postgres','service_role')) OR
    (OLD.status='Encoding' AND NEW.status IN ('Approved','Rejected')) OR
    -- Only a minor rejection can go back to review, and only through the customer's resubmission.
    (OLD.status='Rejected' AND OLD.rejection_level='minor' AND NEW.status IN ('Pending Review','Under Agent Review')
      AND current_user IN ('postgres','service_role'))
  ) THEN RAISE EXCEPTION 'Invalid application status change: % to %',OLD.status,NEW.status; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pigem_status_transition BEFORE UPDATE OF status ON public.applications
FOR EACH ROW EXECUTE FUNCTION public.pigem_validate_status();
```

### B.12 Rejecting an application (minor or major)
**File:** `schema.sql`, function `pigem_reject_application` (lines 1190-1227)
**What it does:** checks the staff role, then saves the rejection. Only the assigned Agent can reject, and the reason and level are required. The action is written to the activity log.
```sql
CREATE OR REPLACE FUNCTION public.pigem_reject_application(auth_user uuid, application_key text,
  level_choice text, reason_text text, fields jsonb DEFAULT '[]'::jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  actor jsonb := public.pigem_actor(auth_user);
  app public.applications%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF COALESCE(actor->>'role', '') NOT IN ('manager','agent','admin') THEN RAISE EXCEPTION 'Staff sign-in required' USING ERRCODE = '42501'; END IF;

  SELECT * INTO app FROM public.applications WHERE id = application_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0001'; END IF;

  IF app.status NOT IN ('Under Agent Review','Encoding') THEN
    RAISE EXCEPTION 'Only applications under review or in encoding can be rejected' USING ERRCODE = '55P03';
  END IF;
  IF actor->>'role' = 'agent' AND app.assigned_agent IS DISTINCT FROM '@' || ltrim(actor->>'username', '@') THEN
    RAISE EXCEPTION 'Only the assigned agent can reject this application' USING ERRCODE = '42501';
  END IF;
  IF level_choice IS NULL OR level_choice NOT IN ('minor','major') OR nullif(btrim(reason_text), '') IS NULL THEN
    RAISE EXCEPTION 'Choose minor or major and give a reason' USING ERRCODE = '22023';
  END IF;

  UPDATE public.applications
  SET status = 'Rejected',
      rejection_source = CASE WHEN app.status = 'Encoding' THEN 'provider' ELSE 'agent' END,
      rejection_level = level_choice,
      rejection_reason = btrim(reason_text),
      agent_remarks = btrim(reason_text),
      correction_fields = CASE WHEN level_choice = 'minor' THEN COALESCE(fields, '[]'::jsonb) ELSE '[]'::jsonb END,
      updated_at = now()
  WHERE id = application_key;

  INSERT INTO public.system_logs(actor_username, actor_email, action, detail)
  VALUES (actor->>'username', actor->>'email', 'reject_application', application_key);

  RETURN true;
END $$;
```

### B.13 Customer statuses (Processing, Approved, Rejected)
**File:** `web/js/customer.js` (lines 311-338)
**What it does:** Customers see three simple statuses. Only a minor rejection shows Correct and resubmit.
```javascript
// Customers see 3 statuses: Processing (Pending Review, Under Agent Review, Encoding), Approved, Rejected.
function customerApplicationStatus(app) {
  return getCustomerStatus(app.status);
}

// Only a minor rejection can be corrected and resubmitted.
function canCustomerCorrect(app) {
  return app.status === "Rejected" && app.rejection_level === "minor";
}

let monitoredApplicationId = "";
let customerOverviewMarkup = "";

function customerNextStep(app) {
  if (canCustomerCorrect(app)) return "Your application needs a small fix. Read the reason, then choose Correct and resubmit.";
  if (app.status === "Rejected") return "This cannot be corrected. Contact PIGEM or submit a new application.";
  return {
    Processing: "We are reviewing your application. Check here for updates.",
    Approved: "The provider approved your application. Open its details for any instructions and keep your registered phone available."
  }[customerApplicationStatus(app)];
}

function rejectionReasonText(app) {
  return app.rejection_reason || app.agent_remarks || "";
}

var CUSTOMER_STATUSES = ["Processing", "Approved", "Rejected"];

```

### B.14 Maintenance mode (Admin only)
**File:** `schema.sql`, function `pigem_set_control` (lines 1542-1572)
**What it does:**
- Only the Admin can start maintenance, and only with an active maintenance announcement.
- The Manager and Agents are notified once for each maintenance.
- The Manager can publish a new application form version.
```sql
CREATE FUNCTION public.pigem_set_control(auth_user uuid, action text, item bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor jsonb := public.pigem_actor(auth_user);
BEGIN
  PERFORM pg_advisory_xact_lock(71437010);
  IF action='publish_form' AND actor->>'role' IN ('manager','admin') THEN
    IF NOT EXISTS (SELECT 1 FROM public.application_form_versions WHERE id=item AND state='draft') THEN RETURN false; END IF;
    UPDATE public.application_form_versions SET state='archived' WHERE state='published';
    UPDATE public.application_form_versions SET state='published' WHERE id=item;
  ELSIF action='start_maintenance' AND actor->>'role'='admin' THEN
    PERFORM 1 FROM public.site_announcements WHERE id=item AND state='published'
      AND starts_at<=now() AND now()<ends_at
      AND content->>'type' IN ('scheduled_maintenance','emergency_maintenance') FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE public.system_settings SET maintenance_mode=true, maintenance_announcement_id=item WHERE id='main';
    -- Tell the other staff (not the person who turned it on) that maintenance started.
    INSERT INTO public.notifications(user_id,role,title,message,event_key)
      SELECT id, role, 'Maintenance mode is on',
        'New applications are paused while PIGEM is under maintenance.',
        concat('maintenance:',item,':',id)
      FROM public.users
      WHERE role IN ('agent','manager','admin') AND active AND id IS DISTINCT FROM actor->>'id'
      ON CONFLICT(event_key) DO NOTHING;
  ELSIF action='end_maintenance' AND actor->>'role'='admin' THEN
    UPDATE public.system_settings SET maintenance_mode=false, maintenance_announcement_id=NULL WHERE id='main';
  ELSE RETURN false;
  END IF;
  INSERT INTO public.system_logs(actor_username,actor_email,action,detail)
    VALUES(actor->>'username',actor->>'email',action,item::text);
  RETURN true;
END $$;
```

### Where the rest of the code is (for questions at the defense)
| Question from the panel | Open this file |
|---|---|
| How does the photo check work? | `api/quality.py` (`QUALITY_PROMPT`, `assess_document_uploads`) |
| What does GPT-5.4 receive and return? | `api/screening.py` (`RECOMMENDATION_PROMPT`, `ScreeningAdvice`) |
| How are emails and SMS sent? | `api/notifications_worker.py`, `api/mailer.py`, `api/textbee.py` |
| How is every request checked? | `api/index.py` (one entry), `api/access.py` |
| How does the QR phone transfer work? | `api/phone_transfer.py`, `web/js/phone-transfer.js` |
| Where are the security rules? | `schema.sql` (Row Level Security policies and `GRANT` lines) |
| How do the workers start? | `workers.sql` (database trigger plus the cron job every minute) |
| What to do when something breaks? | `docs/TROUBLESHOOTING.md` |

---

## Part 2. Checklist for every appendix

| Appendix | What it must contain | Status now | What to do |
|---|---|---|---|
| **A. Resource Persons** | Letter of interview (Fig. 17), interview photos (Fig. 18), evaluation photos (Fig. 19) | Present | Add one short line before the figures: the resource person's name, position (Operations/Sales Manager), and company. If the client signs a **Certificate of Acceptance/Implementation**, add it here as the next figure (the reference manuscript has an "Endorsement Letter" figure). |
| **B. Relevant Source Code** | Key code of the system | **Empty** | Paste B.1 to B.14 from Part 1. |
| **C. Evaluation Tool/Test Documents** | Interview transcript, ISO 25010 questionnaire | Present | Add the **Final Acceptance Test summary** below, after the questionnaire. |
| **D. Sample Input/Output/Reports** | INPUT and OUTPUT screenshots, sample reports | **Empty** | File 02, Part 3. |
| **E. User's Guide** | Step-by-step guide with screenshots | **Empty** | File 02, Part 2 (E1 to E7). |
| **F. Personal Technical Vitae** | One CV per member | Present, with errors | File 01, section 7. |

### Text for Appendix C: Final Acceptance Test summary
Paste this after the evaluation questionnaire, then fill in the numbers after the test:

> **Final Acceptance Test**
>
> The developers performed a final acceptance test of 101 items on the production site on **[date]**. The test follows one complete story: Customers apply, the AI-assisted screening checks the IDs, an Agent handles the applications, the Manager manages the website and offers, and the Admin manages the accounts, screening, and maintenance.

| Section | Items | Passed |
|---|---|---|
| 0. Ready check | 1-3 (3) | ___ |
| 1. Public website | 4-10 (7) | ___ |
| 2. Customer A applies on the laptop | 11-21 (11) | ___ |
| 3. Customer B applies on the phone (referral, Student ID) | 22-28 (7) | ___ |
| 4. Screening (AI) | 29-36 (8) | ___ |
| 5. Customer account | 37-46 (10) | ___ |
| 6. Agent | 47-60 (14) | ___ |
| 7. Manager | 61-73 (13) | ___ |
| 8. Admin | 74-87 (14) | ___ |
| 9. Notifications | 88-90 (3) | ___ |
| 10. Security and roles | 91-97 (7) | ___ |
| 11. Recovery | 98 (1) | ___ |
| 12. SMS | 99-101 (3) | ___ |
| **Total** | **101** | **___** |

---

## Part 3. Final order of the manuscript

Put the Google Doc in this order. Each line says which file has the change.

1. Title Page
2. Endorsement Form for Oral Defense (01 §1.1)
3. Approval Sheet (01 §1.2)
4. Table of Contents (01 §1.3), List of Tables, List of Figures (01 §1.4), List of Appendices (new)
5. **INTRODUCTION:**
   - Project Context (01 §2.1)
   - Purpose and Description (01 §2.2)
   - Objectives (01 §2.3)
   - Scope and Limitations (01 §2.4, §2.5)
   - Review of Related Literature/Studies/Systems (01 §2.6)
   - Synthesis (01 §2.7)
6. **METHODOLOGY:**
   - Technical Background (01 §3.1-3.5)
   - Requirements Analysis (01 §3.6, NEW)
   - Requirements Documentation (DFDs and ERDs, Fig. 2-16)
   - Design (01 §3.7)
   - Development (01 §3.8, NEW)
7. **RESULTS AND DISCUSSION:**
   - Testing with Tables 2-8 (01 §4.2)
   - Description of Prototype (01 §4.3, NEW)
   - Implementation Plan (01 §4.4, NEW)
   - Implementation Results (01 §4.5, NEW: fill in after the test)
8. **CONCLUSION** and Recommendation (01 §5)
9. **REFERENCES** (01 §6)
10. **APPENDICES** A to F (Part 2 of this file, and file 02)

## Part 4. Defense-day checklist

- [ ] All changes from file 01 are made, and all screenshots from file 02 are pasted.
- [ ] **Update the Table of Contents** (Google Docs: click the table → Update) and check every page number.
- [ ] The footer title is the same on every page, and the page numbers continue correctly from the Introduction to the last vitae.
- [ ] Every citation in the text is in the References, and every reference is cited (01 §6.3).
- [ ] Section 4.5 Implementation Results and Appendix C have the real acceptance test numbers.
- [ ] Download as PDF and open it once: check that tables and code boxes are not cut between pages in a bad place.
- [ ] Each member can explain their part with the "How it works" lines in `docs/ACCEPTANCE_TESTS.md` and the table "Where the rest of the code is" above.
- [ ] The production site https://pigem-seven.vercel.app opens and the Admin APIs page is green before the defense starts.

---

> [!CAUTION]
> <span style="color:red"><b>NOT YET DONE: PERFORM THE 101-ITEM FINAL ACCEPTANCE TEST.</b></span>
>
> <span style="color:red"><b>The manuscript is not ready for defense until the team runs all 101 items in docs/ACCEPTANCE_TESTS.md on the production site, writes the result in Section 4.5 (Implementation Results) and in the Appendix C table, and takes the Appendix D and E screenshots during the test.</b></span>
