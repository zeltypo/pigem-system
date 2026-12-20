import base64
import hashlib
import hmac
import os
import secrets
import time
import traceback
import httpx
import screening
import access

def enabled():
    return all(os.getenv(key, "").strip() for key in (
        "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SCREENING_WORKER_SECRET"
    ))

def intake_ticket():
    if not enabled():
        return ""
    value = f"{int(time.time())}.{secrets.token_hex(24)}"
    signature = hmac.new(os.environ["SCREENING_WORKER_SECRET"].encode(), value.encode(), hashlib.sha256)
    return value + "." + signature.hexdigest()

def valid_ticket(ticket):
    try:
        stamp, nonce, signature = ticket.split(".")
        expected = hmac.new(os.environ["SCREENING_WORKER_SECRET"].encode(),
                            f"{stamp}.{nonce}".encode(), hashlib.sha256).hexdigest()
        return 0 <= time.time() - int(stamp) <= 7200 and len(nonce) == 48 and hmac.compare_digest(expected, signature)
    except (ValueError, KeyError):
        return False

def _rest_headers():
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    return {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}

def rpc(name, data=None):
    # Shared connection pool; a connection that fails before the request is sent is tried again.
    response = access.supabase_request(
        "POST", os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/" + name,
        headers=_rest_headers(), json=data or {}, timeout=15,
    )
    response.raise_for_status()
    return response.json()

def download_raw_photo(url):
    if not url:
        raise ValueError("Missing document location")
    return access.load_document(url)

class ScreeningWorker:
    def report_stage(self, job, stage):
        try:
            rpc("pigem_screening_progress", {"job_id": job["id"], "job_attempt": job["attempt"], "stage": stage})
        except httpx.HTTPError:
            pass

    def prepare_preview(self, preparation, job_id, side, application_id):
        data_url = preparation.pop("preview_data_url", "")
        if not data_url.startswith("data:image/jpeg;base64,"):
            return
        data = base64.b64decode(data_url.split(",", 1)[1])
        path = f"{job_id}_enhanced_{side}.jpg"
        base = os.environ["SUPABASE_URL"].rstrip("/")
        headers = {**_rest_headers(), "Content-Type": "image/jpeg", "x-upsert": "true"}
        try:
            response = httpx.post(f"{base}/storage/v1/object/documents/{path}", content=data, headers=headers, timeout=15)
            response.raise_for_status()
            registered = rpc("pigem_bind_stored_document", {
                "application_key": application_id, "object_key": path,
            })
            if registered:
                preparation["preview_data_url"] = path
        except httpx.HTTPError:
            preparation["preview_data_url"] = ""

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
        # Only a photo that is clearly not an ID is returned to the customer automatically.
        defects = [d for d in quality.get("confirmed_defects") or [] if d.get("code") in screening.AUTO_CORRECTION_DEFECTS]
        auto_correction = bool(result.get("triage") == "red" and guidance.get("auto_needs_correction") and defects)
        correction_sides = sorted({d["side"] for d in defects})
        labels = {"name": "Name", "birth_date": "Birth date", "id_number": "ID number"}
        statuses = {"match": "match", "mismatch": "difference", "partial": "partial",
                    "missing": "missing", "low_confidence": "low_confidence", "not_on_id": "not_on_id"}
        compared = {item["key"]: item["status"] for item in result["comparisons"]}
        notes = {item["key"]: item.get("note", "") for item in result["comparisons"]}
        return {
            "route": result.get("route", "good"),
            "triage": result.get("triage", "yellow"),
            "autoNeedsCorrection": auto_correction,
            "manualFallback": not auto_correction and (
                not guidance.get("available") or bool(quality.get("visual_assessment_unavailable"))
            ),
            "confirmedDefects": defects,
            "correctionPhotoSides": correction_sides if auto_correction else [],
            "correctionType": guidance.get("correction_type", "none"),
            "targetFields": guidance.get("target_fields") or [],
            "queueSummary": guidance.get("queue_summary", ""),
            "finalRecommendation": guidance.get("final_recommendation", ""),
            "fields": [{"key": key, "label": label, "status": statuses.get(compared.get(key), "unreadable"),
                        "note": notes.get(key, "")} for key, label in labels.items()],
            "unclearSides": [side for side, readable in (("Front", extraction.get("front_readable")), ("Back", not back or extraction.get("back_readable"))) if not readable],
            "unavailableSides": [],
            "failedReads": [],
            "duplicatePhotos": bool(quality.get("duplicate_front_back")),
            "photoIssues": quality.get("issues") or [],
            "uploadReview": quality.get("upload_review"),
            "detectedOtherType": extraction.get("detected_document_type", "") if extraction.get("id_type_matches_declared") is False else "",
            "nlpValidation": result["nlp_validation"],
            "aiRecommendation": guidance.get("recommendation", ""),
            "aiFindings": guidance.get("findings") or [],
            "tamperingFlags": guidance.get("tampering_flags") or [],
            "suggestedPoliteRemark": guidance.get("suggested_polite_remark", ""),
            "stages": {
                "checkId": str(job["id"]),
                "qualityGate": {"model": quality.get("model"), "verdict": quality.get("verdict"), "score": quality.get("quality_score")},
                "decision": quality.get("decision", ""),
                "photoPreparation": preparation,
                "extraction": {"provider": extraction.get("provider"), "earlyStopped": bool(extraction.get("early_stopped"))},
            },
        }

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
