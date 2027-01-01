"""DSGVO-compliant OpenStreetMap tile proxy endpoint."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response

from ..config import Settings, load_settings
from ..tile_proxy import TileUpstreamError, fetch_tile, validate_tile_coords

router = APIRouter(prefix="/api", tags=["tiles"])


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


@router.get("/tiles/{z}/{x}/{y}.png")
async def get_tile(request: Request, z: int, x: int, y: int) -> Response:
    """Serve an OSM map tile through the local disk cache without leaking client headers."""
    try:
        validate_tile_coords(z, x, y)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    settings = _get_settings(request)
    transport = getattr(request.app.state, "tile_transport", None)

    try:
        content, cache_status = await fetch_tile(
            z,
            x,
            y,
            tiles_dir=settings.tiles_dir,
            url_template=settings.osm_tile_url_template,
            user_agent=settings.osm_tile_user_agent,
            ttl_days=settings.tile_cache_ttl_days,
            timeout=settings.tile_request_timeout,
            transport=transport,
        )
    except TileUpstreamError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return Response(
        content=content,
        media_type="image/png",
        headers={
            "X-Tile-Cache": cache_status,
            "Cache-Control": "public, max-age=86400",
        },
    )
