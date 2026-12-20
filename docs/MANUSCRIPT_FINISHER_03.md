# Manuscript Finisher 03: Source Code, Appendices, Final Assembly

**For:** the PIGEM capstone team.

This file covers:
1. **Appendix B. Relevant Source Code:** the five code boxes to paste (Part 1).
2. The checklist for **every appendix, A to F** (Part 2).
3. The final order of the whole manuscript, and the defense-day checklist (Parts 3 and 4).

---

## Part 1. Appendix B. Relevant Source Code

Like the reference manuscript, Appendix B shows **only the code**: no titles, no notes. Only the parts that make PIGEM different are included. They follow one application: it is submitted, screened, and then decided.

### How to paste
- Copy each grey box exactly as it is. Each box was copied from the real file by a script, so it matches the system.
- Font: **Consolas** or **Courier New**, size **9**, single spacing. Keep the indentation.
- Paste the boxes one after the other, with one empty line between them. Do **not** type a title above them.
- A line `-- ...` or `# ...` means that lines were skipped to keep the appendix short. Paste it as it is.
- None of the code contains a key. Never paste the `.env` file, Vercel settings, keys, or the worker secret.

**For the team only (do not paste):** what each box is, so you can answer the panel.

| Box | File | What it does |
|---|---|---|
| 1 | `schema.sql`, `pigem_submit_application` | Saves the application. The owner is the Customer account with the same verified Gmail. |
| 2 | `api/screening.py`, `decide_photo_route` and `run_conditional_screening_pipeline` | The screening steps: GPT checks the whole application, Python decides (not an ID: back to the customer; clear: read as is; fixable: enhance; unreadable: Agent asks for a new photo), Azure reads the ID, Python compares, GPT writes the recommendation. |
| 3 | `api/enhancement.py`, `prepare_photo` | Runs only for a fixable photo. Dynamsoft finds the card, straightens and crops it; Pillow turns it upright, brightens it and sharpens a slightly blurry photo. The original is kept. |
| 4 | `api/comparison.py`, `validate_nlp_rules` | Age 18 and above, ID number format, and expiry checks, aware of the ID type. |
| 5 | `schema.sql`, `pigem_reject_application` | Rejects as minor (the Customer can correct it) or major (final), with the source: screening, Agent, or provider. |

---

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
  -- ...
```

```python
AUTO_CORRECTION_DEFECTS = {"unrelated_image", "not_accepted_document", "unopenable_photo", "blank_photo", "tiny_photo"}


def decide_photo_route(quality_report: Dict[str, Any]) -> str:
    """Step 2 of the screening: the decision after the full application check.
    auto_correction: a photo is clearly not an ID. new_photo_needed: an ID photo cannot be read, a side is
    wrong, or the same photo was used twice. enhance: readable after cleanup. read_original: clear as is."""
    codes = {item.get("code") for item in quality_report.get("confirmed_defects") or []}
    if codes & AUTO_CORRECTION_DEFECTS:
        return "auto_correction"
    if codes or quality_report.get("upload_review") or quality_report.get("verdict") == "unfixable":
        return "new_photo_needed"
    if quality_report.get("verdict") == "fixable":
        return "enhance"
    return "read_original"


def run_conditional_screening_pipeline(
    front_bytes: bytes,
    back_bytes: Optional[bytes],
    entered: Dict[str, Any],
    check_id: str = "",
    previous_response_id: str = "",
    stage_callback=None,
) -> Dict[str, Any]:
    """Run the screening in four steps:
    1. Check: GPT reviews the form checks and both ID photos together.
    2. Decide (decide_photo_route): return a photo that is not an ID to the customer, read a clear photo
       as it is, enhance a fixable photo first, or stop and tell the Agent to ask for a new photo.
    3. Read and compare: Azure reads the ID and Python compares it with the form and the ID-type profile.
    4. Recommend: GPT writes the summary and the recommendation for the Agent, who decides.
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
    decision = decide_photo_route(quality_report)
    quality_report["photo_decision"] = decision
    # ...
    idp_front_bytes = front_bytes
    idp_back_bytes = back_bytes
    if callable(stage_callback):
        stage_callback("photo_preparation", {})

    for side, image in (("front", front_bytes), ("back", back_bytes)):
        review = quality_report.get(side)
        # Enhancement runs only when the decision is "enhance", and only on a photo marked fixable
        # (sideways, tilted, dim, low contrast or mildly blurred). Clear photos are read as they are.
        # The original is always kept.
        if decision != "enhance" or not image or not review or review.get("verdict") != "fixable":
            continue
        reading_copy, preparation[side] = enhancement.prepare_photo(
            image, review.get("rotation_degrees", 0), side=side,
            sharpen="mild_blur" in (review.get("issues") or []),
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
```

```python
def prepare_photo(data: bytes, rotation: int = 0, *, side: str = "front", sharpen: bool = False):
    """Enhance one photo that the quality check marked fixable. Returns (reading copy, metadata).
    Dynamsoft finds the card, straightens and crops it; Pillow turns it upright, brightens,
    adds contrast and, for a mildly blurred photo, sharpens it. The original is never changed."""
    metadata = {
        "bypassed": True, "enhanced": False, "cropped": False, "crop_verified": False,
        "crop_status": "not_checked", "applied_ops": [], "engine": "none", "preview_data_url": "",
    }
    unavailable = {**metadata, "crop_status": "normalizer_unavailable"}
    if not is_configured():
        return _pillow_only(data, rotation, sharpen, unavailable)
    try:
        import dynamsoft_capture_vision_bundle as sdk

        if not _activate_license(sdk):
            return _pillow_only(data, rotation, sharpen, unavailable)
        photo = decode_photo(data)
        photo.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        if rotation in _rotations:
            photo = photo.transpose(_rotations[rotation])
        if sharpen:
            photo = _sharpen(photo)
        encoded, cropped, ops, suggested = _normalizer_image(sdk, photo, side)
        if sharpen:
            ops.insert(0, "sharpen")
        if rotation in _rotations:
            ops.insert(0, f"rotate_{rotation}")
        if not encoded:
            photo = _pillow_adjust(photo, ops)
            if not ops:
                return data, {**metadata, "crop_status": "no_useful_copy"}
            encoded = jpeg_bytes(photo, 92)
        return data if suggested else encoded, _result(encoded, ops, cropped=cropped, suggested=suggested)
    except (ImportError, RuntimeError, TypeError, AttributeError, *PHOTO_ERRORS) as error:
        _logger.warning("document_normalizer stage=prepare status=%s", type(error).__name__)
        return _pillow_only(data, rotation, sharpen, unavailable)
```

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

---

## Part 2. Checklist for every appendix

| Appendix | What it must contain | Status now | What to do |
|---|---|---|---|
| **A. Resource Persons** | Letter of interview (Fig. 17), interview photos (Fig. 18), evaluation photos (Fig. 19) | Present | Add one short line before the figures: the resource person's name, position (Operations/Sales Manager), and company. If the client signs a **Certificate of Acceptance/Implementation**, add it here as the next figure (the reference manuscript has an "Endorsement Letter" figure). |
| **B. Relevant Source Code** | Key code of the system | **Empty** | Paste the five code boxes from Part 1. |
| **C. Evaluation Tool/Test Documents** | Interview transcript, ISO 25010 questionnaire | Present | Add the **Final Acceptance Test summary** below, after the questionnaire. |
| **D. Sample Input/Output/Reports** | INPUT and OUTPUT screenshots, sample report | **Empty** | File 02, Part 3. |
| **E. User's Guide** | Step-by-step guide with screenshots | **Empty** | File 02, Part 2. |
| **F. Personal Technical Vitae** | One CV per member | Present, with errors | File 04, "Appendix F: vitae fixes". |

### Text for Appendix C: Final Acceptance Test summary
Paste this after the evaluation questionnaire, then fill in the numbers after the test:

> **Final Acceptance Test**
>
> The developers performed a final acceptance test of 111 items on the production site on **[date]**. The test follows one complete story: Customers apply, the AI-assisted screening checks the IDs, an Agent handles the applications, the Manager manages the website and offers, and the Admin manages the accounts, screening, and maintenance.

| Section | Items | Passed |
|---|---|---|
| 0. Ready check | 1-4 (4) | ___ |
| 1. Public website | 5-11 (7) | ___ |
| 2. Customer A applies on the laptop | 12-22 (11) | ___ |
| 3. Customer B applies on the phone (referral, Student ID) | 23-29 (7) | ___ |
| 4. Screening: check, decide, read, recommend | 30-41 (12) | ___ |
| 5. Customer account and mobile verification | 42-55 (14) | ___ |
| 6. Agent | 56-71 (16) | ___ |
| 7. Manager | 72-85 (14) | ___ |
| 8. Admin | 86-99 (14) | ___ |
| 9. Notifications: Gmail and SMS | 100-103 (4) | ___ |
| 10. Security and roles | 104-110 (7) | ___ |
| 11. Recovery | 111 (1) | ___ |
| **Total** | **111** | **___** |

---

## Part 3. Final order of the manuscript

The order in `docs/ournewmanuscript.pdf` is already correct. Keep it, make the text changes in **MANUSCRIPT_FINISHER_04.md**, and paste the appendices:

1. Front pages: Title Page, Endorsement Form, Approval Sheet, Table of Contents, List of Tables, List of Figures, List of Appendices
2. **INTRODUCTION:** Project Context, Purpose and Description, Objectives, Scope and Limitations, Review of Related Literature/Studies/Systems, Synthesis
3. **METHODOLOGY:** Technical Background, Calendar of Activities, Resources, Agile Model (Requirements, Design with the DFDs and ERDs, Development)
4. **RESULTS AND DISCUSSION:** Testing (with the acceptance test result), Evaluation Tool and the evaluation tables
5. **CONCLUSION** and Recommendation
6. **REFERENCES**
7. **APPENDICES** A to F (Part 2 of this file, and file 02)

## Part 4. Defense-day checklist

- [ ] All changes from file 04 are made, and all screenshots from file 02 are pasted.
- [ ] **Update the Table of Contents** (Google Docs: click the table → Update) and check every page number.
- [ ] The footer title is the same on every page, and the page numbers continue correctly from the Introduction to the last vitae.
- [ ] Every citation in the text is in the References, and every reference is cited.
- [ ] The Testing section and Appendix C have the real acceptance test numbers.
- [ ] Download as PDF and open it once: check that tables and code boxes are not cut between pages in a bad place.
- [ ] Each member can explain their part with the "How it works" lines in `docs/ACCEPTANCE_TESTS.md` and the "For the team only" table in Part 1.
- [ ] The production site https://pigem-seven.vercel.app opens, and the Defense-day screening check (TROUBLESHOOTING section 10) is done before the defense starts.

---

> [!CAUTION]
> <span style="color:red"><b>NOT YET DONE: PERFORM THE 111-ITEM FINAL ACCEPTANCE TEST.</b></span>
>
> <span style="color:red"><b>The manuscript is not ready for defense until the team runs all 111 items in docs/ACCEPTANCE_TESTS.md on the production site, writes the result in the Testing section and in the Appendix C table, and takes the Appendix D and E screenshots during the test.</b></span>
