"""Offers management API endpoints."""
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from typing import Optional

import access
import httpx


router = APIRouter(prefix="/api/offers", tags=["offers"])


# ============================================================
# Pydantic Models
# ============================================================

class OfferCreateRequest(BaseModel):
    headline: str = Field(min_length=1, max_length=200)
    target: str = Field(pattern=r"^(all|website_only|test)$")
    body: str = Field(min_length=1, max_length=5000)
    test_recipient: Optional[str] = Field(default=None, max_length=254)
    status: str = Field(default="draft", pattern=r"^(draft|published|archived)$")


class OfferUpdateRequest(BaseModel):
    headline: Optional[str] = Field(default=None, min_length=1, max_length=200)
    target: Optional[str] = Field(default=None, pattern=r"^(all|website_only|test)$")
    body: Optional[str] = Field(default=None, min_length=1, max_length=5000)
    test_recipient: Optional[str] = Field(default=None, max_length=254)
    status: Optional[str] = Field(default=None, pattern=r"^(draft|published|archived)$")


class OfferListRequest(BaseModel):
    status: Optional[str] = Field(default=None, pattern=r"^(draft|published|archived)$")
    search: Optional[str] = Field(default=None, max_length=100)
    page: int = Field(default=1, ge=1)
    limit: int = Field(default=20, ge=1, le=100)


class OfferResponse(BaseModel):
    id: str
    headline: str
    target: str
    test_recipient: Optional[str] = None
    body: str
    status: str
    created_at: str
    published_at: Optional[str] = None
    sent_count: int
    recipient_scope: Optional[str] = None


class OfferListResponse(BaseModel):
    data: list[OfferResponse]
    total: int
    page: int
    limit: int


# ============================================================
# Helpers
# ============================================================

async def _call_rpc(name: str, data: dict):
    """Call a Supabase RPC via REST API using service role."""
    base, headers = access.service_settings()
    headers["Content-Type"] = "application/json"
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(f"{base}/rest/v1/rpc/{name}", headers=headers, json=data)
    if resp.status_code != 200:
        raise HTTPException(503, f"RPC {name} unavailable.")
    return resp.json()


# ============================================================
# Endpoints
# ============================================================

@router.post("", response_model=OfferResponse, status_code=201)
async def create_offer(request: Request, data: OfferCreateRequest):
    """Create a new offer."""
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or Admin sign-in required.")

    if data.target == "test" and (not data.test_recipient or not data.test_recipient.endswith("@gmail.com")):
        raise HTTPException(422, "Test recipient must be a Gmail address.")

    result = await _call_rpc("pigem_create_offer", {
        "p_headline": data.headline,
        "p_target": data.target,
        "p_body": data.body,
        "p_test_recipient": data.test_recipient,
        "p_status": data.status,
    })
    offer_id = result
    return OfferResponse(
        id=offer_id,
        headline=data.headline,
        target=data.target,
        test_recipient=data.test_recipient,
        body=data.body,
        status=data.status,
        created_at="",
        published_at=None,
        sent_count=0,
        recipient_scope=None,
    )


@router.get("", response_model=OfferListResponse)
async def list_offers(request: Request, status: Optional[str] = None, search: Optional[str] = None, page: int = 1, limit: int = 20):
    """List offers with optional filters."""
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or Admin sign-in required.")

    result = await _call_rpc("pigem_list_offers", {
        "p_status": status,
        "p_search": search,
        "p_page": page,
        "p_limit": limit,
    })
    return OfferListResponse(**result)


@router.patch("/{offer_id}", response_model=OfferResponse)
async def update_offer(request: Request, offer_id: str, data: OfferUpdateRequest):
    """Update an offer."""
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or Admin sign-in required.")

    if data.target == "test" and data.test_recipient and not data.test_recipient.endswith("@gmail.com"):
        raise HTTPException(422, "Test recipient must be a Gmail address.")

    success = await _call_rpc("pigem_update_offer", {
        "p_id": offer_id,
        "p_headline": data.headline,
        "p_target": data.target,
        "p_body": data.body,
        "p_test_recipient": data.test_recipient,
        "p_status": data.status,
    })
    if not success:
        raise HTTPException(404, "Offer not found.")

    # Fetch updated offer
    result = await _call_rpc("pigem_get_offer", {"p_id": offer_id})
    if not result:
        raise HTTPException(404, "Offer not found.")
    return OfferResponse(**result)


@router.delete("/{offer_id}", status_code=204)
async def delete_offer(request: Request, offer_id: str):
    """Delete an offer."""
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or Admin sign-in required.")

    success = await _call_rpc("pigem_delete_offer", {"p_id": offer_id})
    if not success:
        raise HTTPException(404, "Offer not found.")
    return None


@router.post("/{offer_id}/publish", status_code=200)
async def publish_offer(request: Request, offer_id: str):
    """Publish an offer (draft → published)."""
    actor = access.verified_actor(request.headers.get("authorization"))
    if actor.role not in ("manager", "admin"):
        raise HTTPException(403, "Manager or Admin sign-in required.")

    result = await _call_rpc("pigem_publish_offer", {"p_id": offer_id})
    return result