"""Website publishing, application form configuration and maintenance controls."""
from datetime import datetime, timezone
import re

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access


router = APIRouter(prefix="/api/content")
TABLES = {"announcements": "site_announcements", "promotions": "site_promotions",
          "forms": "application_form_versions"}
TYPES = {"text", "email", "tel", "date", "select", "radio", "checkbox", "textarea", "document"}
ANNOUNCEMENTS = {"general", "scheduled_maintenance", "emergency_maintenance", "service_advisory"}
CORE_LABELS = {"first_name", "middle_name", "last_name", "birth_date", "email", "phone",
               "phone_alt", "street", "barangay", "city", "province", "id_type", "id_number"}
DEFAULT_FORM = {"id": None, "definition": {"title": "Apply for internet service", "description": "",
                "labels": {}, "sections": {}, "document_help": "", "fields": []}}


def rpc(name, **values):
    return access.service_json("POST", "/rest/v1/rpc/" + name, json=values)


def table(name, **params):
    return access.service_json("GET", "/rest/v1/" + name, params=params)


def clean_text(value, limit=200, required=False):
    if not isinstance(value, str) or len(value) > limit or any(c in value for c in "<>"):
        raise HTTPException(422, "Enter plain text within the stated length.")
    value = value.strip()
    if required and not value:
        raise HTTPException(422, "Complete the required content fields.")
    return value


def form_definition(data):
    fields = data.get("fields", [])
    labels = data.get("labels", {})
    sections = data.get("sections", {})
    if (not isinstance(fields, list) or len(fields) > 12 or not isinstance(labels, dict)
            or labels.keys() - CORE_LABELS or not isinstance(sections, dict)
            or sections.keys() - {str(i) for i in range(6)}):
        raise HTTPException(422, "The form contains unsupported settings.")
    seen = set()
    cleaned = []
    for field in fields:
        if not isinstance(field, dict):
            raise HTTPException(422, "Invalid extra field.")
        key = clean_text(field.get("key"), 32, True)
        kind = field.get("type")
        options = field.get("options", [])
        if (not re.fullmatch("[a-z][a-z0-9_]{0,31}", key) or key in seen or key in CORE_LABELS
                or not isinstance(kind, str) or kind not in TYPES or type(field.get("required", False)) is not bool
                or not isinstance(options, list) or len(options) > 15):
            raise HTTPException(422, "Use unique field keys and supported field types.")
        options = [clean_text(option, 80, True) for option in options]
        if kind in {"select", "radio"} and (not options or len(set(options)) != len(options)):
            raise HTTPException(422, "Add unique choices for the selection field.")
        seen.add(key)
        cleaned.append({"key": key, "type": kind, "required": field.get("required", False),
                        "label": clean_text(field.get("label"), 100, True),
                        "help": clean_text(field.get("help", ""), 250),
                        "options": options if kind in {"select", "radio"} else []})
    return {"title": clean_text(data.get("title"), 120, True),
            "description": clean_text(data.get("description", ""), 600),
            "labels": {key: clean_text(value, 100, True) for key, value in labels.items()},
            "sections": {key: clean_text(value, 100, True) for key, value in sections.items()},
            "document_help": clean_text(data.get("document_help", ""), 500), "fields": cleaned}


def current_form():
    rows = table("application_form_versions", select="id,definition", state="eq.published", limit=1)
    return rows[0] if rows else DEFAULT_FORM


def validate_answers(version, answers):
    form = current_form()
    if form["id"] != version:
        raise HTTPException(409, "The application form changed. Reload the form and review your details.")
    fields = [field for field in form["definition"]["fields"] if field["type"] != "document"]
    if answers.keys() - {field["key"] for field in fields}:
        raise HTTPException(422, "The application has an unsupported field.")
    result = {}
    for field in fields:
        key, kind = field["key"], field["type"]
        value = answers.get(key)
        if value is None or value == "" or (kind == "checkbox" and value is False):
            if field["required"]:
                raise HTTPException(422, "Complete the field: " + field["label"])
            continue
        if kind == "checkbox":
            if value is not True:
                raise HTTPException(422, "Invalid checkbox answer.")
        else:
            value = clean_text(value, 1000 if kind == "textarea" else 250, True)
            valid = True
            if kind == "email":
                valid = bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value))
            elif kind == "tel":
                valid = bool(re.fullmatch(r"[+0-9(). -]{7,24}", value))
            elif kind == "date":
                try:
                    datetime.strptime(value, "%Y-%m-%d")
                    valid = bool(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value))
                except ValueError:
                    valid = False
            elif kind in {"select", "radio"}:
                valid = value in field["options"]
            if not valid:
                raise HTTPException(422, "Check the field: " + field["label"])
        result[key] = value
    return result


def validate_extra_documents(version, submitted, user_id):
    form = current_form()
    if form["id"] != version:
        raise HTTPException(409, "The application form changed.")
    documents = {field["key"]: field for field in form["definition"]["fields"] if field["type"] == "document"}
    if submitted.keys() - documents.keys() or len(set(submitted.values())) != len(submitted):
        raise HTTPException(422, "Check the additional documents.")
    for key, field in documents.items():
        path = submitted.get(key)
        if not path and field["required"]:
            raise HTTPException(422, "Upload: " + field["label"])
        if path:
            access.validate_uploaded_document(user_id, "original", path)
    return submitted


def schedule(data):
    dates = []
    for key in ("starts_at", "ends_at"):
        try:
            value = datetime.fromisoformat(data[key])
            if value.tzinfo is None:
                raise ValueError()
            dates.append(value.astimezone(timezone.utc))
        except (KeyError, ValueError, TypeError):
            raise HTTPException(422, "Enter a valid start and end time.") from None
    if dates[1] <= dates[0]:
        raise HTTPException(422, "The end must follow the start.")
    return dict(zip(("starts_at", "ends_at"), (value.isoformat() for value in dates)))


def record_data(kind, form):
    if kind == "forms":
        return {"definition": form_definition(form)}
    dates = schedule(form)
    data = {"title": clean_text(form.get("title"), 120, True),
            "description": clean_text(form.get("description"), 1000, True)}
    if kind == "announcements":
        if not isinstance(form.get("type"), str) or form.get("type") not in ANNOUNCEMENTS:
            raise HTTPException(422, "Choose an announcement type.")
        data.update(type=form["type"], services=clean_text(form.get("services", ""), 200),
                    instructions=clean_text(form.get("instructions", ""), 500))
    else:
        image = clean_text(form.get("image", ""), 200)
        if image and (not re.fullmatch(r"[A-Za-z0-9_/-]+\.(png|jpg|jpeg|webp)", image, re.I)
                      or not rpc("pigem_promotion_image_exists", asset_path=image)):
            raise HTTPException(422, "Choose an uploaded image from Website Assets.")
        plan_id = clean_text(form.get("plan_id", ""), 100)
        order = form.get("display_order", 0)
        if type(order) is not int or not 0 <= order <= 999:
            raise HTTPException(422, "Use a display order between 0 and 999.")
        if plan_id and not table("plans", select="id", id="eq." + plan_id, active="eq.true", limit=1):
            raise HTTPException(422, "Select an active internet plan.")
        data.update(image=image, cta=clean_text(form.get("cta", ""), 60))
        dates.update(display_order=order, plan_id=plan_id or None)
    return {**dates, "content": data}


@router.get("/public")
def public_content():
    rpc("pigem_publish_due_announcements")
    now = datetime.now(timezone.utc).isoformat()
    # Live and upcoming announcements: a scheduled one is shown ahead of time as "Upcoming".
    announcements = table("site_announcements", select="id,content,starts_at,ends_at",
                          state="in.(published,scheduled)", ends_at="gt." + now,
                          order="starts_at.asc,id.desc", limit=20)
    promotions = table("site_promotions", select="id,content,plan_id",
                       state="eq.published", starts_at="lte." + now, ends_at="gt." + now,
                       order="display_order.asc,id.desc", limit=20)
    isps = table("isps", select="id,name,logo_path,description", active="eq.true", order="name.asc")
    plans = table("plans", select="id,name,speed,price,tag,featured,isp_id", active="eq.true", order="price.asc")
    for isp in isps:
        isp["plans"] = [plan for plan in plans if plan["isp_id"] == isp["id"]]
    return {"announcements": announcements, "promotions": promotions, "isps": isps,
            "form": current_form(), "maintenance": rpc("pigem_maintenance_active")}


def require_unlocked():
    """Website editing opens only while an announcement is published or scheduled."""
    if not rpc("pigem_cms_unlocked"):
        raise HTTPException(423, "Publish an announcement first to unlock website editing.")


@router.get("/website")
def website_content(request: Request):
    user, actor = staff(request)
    content = table("website_content", select="data,draft_data,locked,locked_by,locked_at", id="eq.main", limit=1)
    result = content[0] if content else {"data": {}, "draft_data": {}, "locked": False, "locked_by": None, "locked_at": None}
    result["unlocked"] = bool(rpc("pigem_cms_unlocked"))
    return result


@router.post("/website/draft")
def edit_website_draft(payload: dict, request: Request):
    user, actor = staff(request)
    require_unlocked()
    if not isinstance(payload, dict) or "draft_data" not in payload or not isinstance(payload.get("draft_data"), dict):
        raise HTTPException(422, "Payload must be an object with a 'draft_data' object field.")
    if not rpc("pigem_edit_website_draft", auth_user=user["id"], patch=payload):
        raise HTTPException(409, "Cannot edit draft: content may be locked by another user.")
    return {"saved": True}


@router.post("/website/lock")
def lock_website(payload: dict, request: Request):
    user, actor = staff(request)
    lock = payload.get("lock", True)
    if not rpc("pigem_lock_website", auth_user=user["id"], lock=lock):
        raise HTTPException(409, "Lock change unavailable.")
    return {"locked": lock}


@router.post("/website/publish")
def publish_website(request: Request):
    user, actor = staff(request)
    require_unlocked()
    if not rpc("pigem_publish_website", auth_user=user["id"]):
        raise HTTPException(409, "No draft to publish or content is locked by another user.")
    return {"published": True}


@router.post("/website/discard")
def discard_website_draft(request: Request):
    user, actor = staff(request)
    if not rpc("pigem_discard_website_draft", auth_user=user["id"]):
        raise HTTPException(409, "No draft to discard or content is locked by another user.")
    return {"discarded": True}


def staff(request):
    user = access.verified_auth_user(request.headers.get("authorization"))
    actor = access.actor_for_user(user)
    if actor.role not in {"manager", "admin"}:
        raise HTTPException(403, "Content management is unavailable.")
    return user, actor


@router.get("/manage")
def manage_content(request: Request):
    staff(request)
    rpc("pigem_publish_due_announcements")
    records = {key: table(name, order="id.desc", limit=100) for key, name in TABLES.items()}
    records["maintenance"] = rpc("pigem_maintenance_active")
    records["plans"] = table("plans", select="id,name", active="eq.true", order="name.asc")
    return records


class ContentChange(BaseModel):
    kind: str
    action: str
    id: int | None = Field(default=None, gt=0)
    data: dict = Field(default_factory=dict)


@router.post("/manage")
def change_content(change: ContentChange, request: Request):
    user, actor = staff(request)
    kind, action, item = change.kind, change.action, change.id
    if kind not in TABLES:
        raise HTTPException(422, "Unknown content section.")
    if action in {"start_maintenance", "end_maintenance"} and (kind != "announcements" or actor.role != "admin"):
        raise HTTPException(403, "Only Admin can control application maintenance.")
    if kind == "forms" and action in {"save", "publish"}:
        require_unlocked()
    if action in {"start_maintenance", "end_maintenance"} or (kind == "forms" and action == "publish"):
        if not rpc("pigem_set_control", auth_user=user["id"],
                   action="publish_form" if kind == "forms" else action, item=item):
            raise HTTPException(409, "Select an eligible record before applying this change.")
        return {"saved": True}
    route = "/rest/v1/" + TABLES[kind]
    if action == "save":
        row = record_data(kind, change.data)
        if item is None and kind != "promotions":
            row["created_by"] = actor.profile_id
        if item is not None:
            if not rpc("pigem_edit_draft", collection=kind, item=item, patch=row):
                raise HTTPException(409, "Only drafts can be edited.")
        else:
            access.service_json("POST", route, params={"select": "id"},
                                json=row, headers_extra={"Prefer": "return=representation"})
    elif item is not None and action in {"publish", "schedule", "end", "archive"}:
        if not rpc("pigem_site_transition", auth_user=user["id"], collection=kind, item=item, action=action):
            raise HTTPException(409, "This content change is unavailable for the selected record.")
    else:
        raise HTTPException(422, "Choose a valid content action.")
    return {"saved": True}


def upsert(name, row):
    """Insert a row, or update it when the id already exists (service role only)."""
    access.service_json("POST", "/rest/v1/" + name, json=row,
                        headers_extra={"Prefer": "resolution=merge-duplicates,return=minimal"})


@router.get("/isps")
def list_isps(request: Request):
    staff(request)
    return {"isps": table("isps", order="name.asc"),
            "plans": table("plans", order="isp_id.asc,price.asc")}


@router.post("/isps")
def save_isp(payload: dict, request: Request):
    staff(request)
    require_unlocked()
    isp_id = clean_text(payload.get("id"), 30, True)
    if not re.fullmatch(r"[a-z0-9-]{2,30}", isp_id):
        raise HTTPException(422, "Use 2-30 lowercase letters, numbers or dashes for the ISP id.")
    logo = clean_text(payload.get("logo_path") or "", 200)
    if logo and not re.fullmatch(r"[A-Za-z0-9_/-]+\.(png|jpg|jpeg|webp|svg)", logo, re.I):
        raise HTTPException(422, "Choose an uploaded logo image.")
    active = payload.get("active", True)
    if type(active) is not bool:
        raise HTTPException(422, "Active must be true or false.")
    upsert("isps", {"id": isp_id, "name": clean_text(payload.get("name"), 80, True),
                    "logo_path": logo or None, "active": active,
                    "description": clean_text(payload.get("description") or "", 500)})
    return {"saved": True, "id": isp_id}


@router.post("/plans")
def save_plan(payload: dict, request: Request):
    staff(request)
    require_unlocked()
    plan_id = clean_text(payload.get("id"), 40, True)
    speed, price = payload.get("speed"), payload.get("price")
    featured, active = payload.get("featured", False), payload.get("active", True)
    if (not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", plan_id) or type(speed) is not int or not 1 <= speed <= 100000
            or type(price) not in (int, float) or not 0 < price <= 1000000
            or type(featured) is not bool or type(active) is not bool):
        raise HTTPException(422, "Check the plan id, speed, price and switches.")
    isp_id = clean_text(payload.get("isp_id") or "redfiber", 30, True)
    if not re.fullmatch(r"[a-z0-9-]{2,30}", isp_id) or not table("isps", select="id", id="eq." + isp_id, limit=1):
        raise HTTPException(422, "Choose a registered ISP.")
    upsert("plans", {"id": plan_id, "name": clean_text(payload.get("name"), 80, True), "speed": speed,
                     "price": price, "tag": clean_text(payload.get("tag") or "Fiber for your home", 60),
                     "featured": featured, "active": active, "isp_id": isp_id})
    return {"saved": True, "id": plan_id}
