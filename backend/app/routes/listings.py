"""Listings and filter metadata endpoints."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request

from ..config import Settings, load_settings
from ..db import get_filters, get_listing_detail, query_listings
from ..schemas import FiltersResponse, ListingDetail, ListingsResponse

router = APIRouter(prefix="/api", tags=["listings"])

_DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


@router.get("/listings", response_model=ListingsResponse)
def list_listings(
    request: Request,
    amtsgericht: list[str] = Query(default=[]),
    kategorie: list[str] = Query(default=[]),
    date_from: str | None = Query(default=None, pattern=_DATE_PATTERN),
    date_to: str | None = Query(default=None, pattern=_DATE_PATTERN),
    min_value: float | None = Query(default=None, ge=0),
    max_value: float | None = Query(default=None, ge=0),
    status: Literal["active", "cancelled", "all"] = Query(default="active"),
    land_abk: str | None = Query(default=None),
    q: str | None = Query(default=None),
    ref_lat: float | None = Query(default=None, ge=-90, le=90),
    ref_lon: float | None = Query(default=None, ge=-180, le=180),
    max_km: float | None = Query(default=None, gt=0, le=1000),
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    new_today: bool = Query(default=False),
    geocoded_only: bool = Query(default=False),
    sort: Literal[
        "termin_asc",
        "termin_desc",
        "value_asc",
        "value_desc",
        "updated_desc",
        "distance_asc",
        "distance_desc",
    ] = Query(default="termin_asc"),
) -> ListingsResponse:
    """Return filtered and sorted foreclosure listings."""
    settings = _get_settings(request)
    return query_listings(
        settings.db_path,
        amtsgericht=amtsgericht or None,
        kategorie=kategorie or None,
        date_from=date_from,
        date_to=date_to,
        min_value=min_value,
        max_value=max_value,
        status=status,
        land_abk=land_abk,
        q=q,
        ref_lat=ref_lat,
        ref_lon=ref_lon,
        max_km=max_km,
        limit=limit,
        offset=offset,
        new_today=new_today,
        geocoded_only=geocoded_only,
        sort=sort,
    )


@router.get("/filters", response_model=FiltersResponse)
def list_filters(request: Request) -> FiltersResponse:
    """Return dynamic filter options, counts, value/date ranges, and last scrape run."""
    settings = _get_settings(request)
    return get_filters(settings.db_path)


@router.get("/listings/{listing_id:str}", response_model=ListingDetail)
def get_listing(request: Request, listing_id: str) -> ListingDetail:
    """Return full details and stored documents for a single listing."""
    settings = _get_settings(request)
    detail = get_listing_detail(settings.db_path, listing_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Listing not found")
    return detail
