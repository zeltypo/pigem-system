"""Offers: Managers/Admin write them; publishing sends them in-app and by Gmail to customers
who agreed to receive offers (users.agree_offers). The emails go out through the notification outbox."""
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import access
from site_content import clean_text, rpc, staff, table


router = APIRouter(prefix="/api/offers")


class OfferDraft(BaseModel):
    id: int | None = Field(default=None, gt=0)
    headline: str
    body: str


class OfferIds(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=100)


def id_list(ids):
    return "in.(" + ",".join(str(int(value)) for value in ids) + ")"


@router.get("")
def list_offers(request: Request, state: str = "draft"):
    staff(request)
    if state not in {"draft", "published"}:
        raise HTTPException(422, "Choose draft or published offers.")
    return {"offers": table("offers", state="eq." + state, order="id.desc", limit=200)}


@router.get("/count")
def count_customers(request: Request):
    """How many customers would receive an offer (used in the confirmation text)."""
    staff(request)
    rows = table("users", select="agree_offers", role="eq.customer", active="eq.true") or []
    return {"customers": sum(1 for row in rows if row.get("agree_offers")), "total": len(rows)}


@router.post("")
def save_offer(offer: OfferDraft, request: Request):
    user, actor = staff(request)
    row = {"headline": clean_text(offer.headline, 120, True), "body": clean_text(offer.body, 1000, True)}
    if offer.id is None:
        row["created_by"] = actor.profile_id
        saved = access.service_json("POST", "/rest/v1/offers", params={"select": "id"}, json=row,
                                    headers_extra={"Prefer": "return=representation"})
    else:
        # Only drafts can be edited; a published offer was already sent.
        saved = access.service_json("PATCH", "/rest/v1/offers", json=row,
                                    params={"id": "eq." + str(offer.id), "state": "eq.draft", "select": "id"},
                                    headers_extra={"Prefer": "return=representation"})
    if not saved:
        raise HTTPException(409, "Only draft offers can be edited.")
    return {"saved": True, "id": saved[0]["id"]}


@router.post("/delete")
def delete_offers(data: OfferIds, request: Request):
    staff(request)
    deleted = access.service_json("DELETE", "/rest/v1/offers",
                                  params={"id": id_list(data.ids), "state": "eq.draft", "select": "id"},
                                  headers_extra={"Prefer": "return=representation"})
    return {"deleted": len(deleted or [])}


@router.post("/publish")
def publish_offers(data: OfferIds, request: Request):
    user, actor = staff(request)
    customers = rpc("pigem_publish_offers", auth_user=user["id"], offer_ids=data.ids)
    return {"customers": customers or 0}
