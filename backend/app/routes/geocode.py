"""DSGVO-compliant location geocoding endpoint (read-only SQLite + LRU + server-side Nominatim)."""

from __future__ import annotations

import asyncio
import re
import time
from collections import OrderedDict

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from ..config import Settings, load_settings
from ..db import lookup_local_geocode
from ..schemas import GeocodeResult

router = APIRouter(prefix="/api", tags=["geocode"])

_MEM_CACHE_MAX_SIZE = 128
_NOMINATIM_MIN_INTERVAL = 1.05


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


def _normalize_key(query: str) -> str:
    return re.sub(r"\s+", " ", query.strip().lower())


def _get_mem_cache(request: Request) -> OrderedDict[str, GeocodeResult]:
    cache = getattr(request.app.state, "geocode_mem_cache", None)
    if cache is None:
        cache = OrderedDict()
        request.app.state.geocode_mem_cache = cache
    return cache


def _cache_put(
    cache: OrderedDict[str, GeocodeResult],
    key: str,
    value: GeocodeResult,
) -> None:
    cache[key] = value
    cache.move_to_end(key)
    while len(cache) > _MEM_CACHE_MAX_SIZE:
        cache.popitem(last=False)


def _get_rate_lock(request: Request) -> asyncio.Lock:
    lock = getattr(request.app.state, "geocode_rate_lock", None)
    if lock is None:
        lock = asyncio.Lock()
        request.app.state.geocode_rate_lock = lock
    return lock


@router.get("/geocode", response_model=GeocodeResult)
async def geocode_location(
    request: Request,
    q: str = Query(..., min_length=2, max_length=200),
) -> GeocodeResult:
    """Resolve an address, PLZ, or city to coordinates without leaking client IP/headers."""
    q_clean = q.strip()
    if len(q_clean) < 2:
        raise HTTPException(status_code=400, detail="Suchbegriff zu kurz")

    key = _normalize_key(q_clean)
    mem_cache = _get_mem_cache(request)

    # 1. In-memory LRU cache (keeps SQLite strictly read-only)
    cached = mem_cache.get(key)
    if cached is not None:
        mem_cache.move_to_end(key)
        return cached

    settings = _get_settings(request)

    # 2. Local read-only SQLite lookup (geocode_cache -> listings PLZ/ort average)
    local_hit = lookup_local_geocode(settings.db_path, q_clean)
    if local_hit is not None:
        lat, lon, label, source = local_hit
        result = GeocodeResult(
            query=q_clean,
            label=label,
            lat=lat,
            lon=lon,
            source=source,  # type: ignore[arg-type]
        )
        _cache_put(mem_cache, key, result)
        return result

    # 3. Server-side Nominatim fallback (zero client headers/IP forwarded)
    transport = getattr(request.app.state, "geocode_transport", None)
    params = {
        "q": q_clean,
        "format": "json",
        "limit": "1",
        "countrycodes": "de",
    }
    headers = {
        "User-Agent": settings.nominatim_user_agent,
        "Accept-Language": "de",
    }

    try:
        if transport is None:
            lock = _get_rate_lock(request)
            async with lock:
                last_call = float(getattr(request.app.state, "geocode_last_call", 0.0))
                wait_for = _NOMINATIM_MIN_INTERVAL - (time.monotonic() - last_call)
                if wait_for > 0:
                    await asyncio.sleep(wait_for)
                async with httpx.AsyncClient(
                    timeout=settings.nominatim_timeout
                ) as client:
                    resp = await client.get(
                        settings.nominatim_url,
                        params=params,
                        headers=headers,
                    )
                request.app.state.geocode_last_call = time.monotonic()
        else:
            async with httpx.AsyncClient(
                timeout=settings.nominatim_timeout,
                transport=transport,
            ) as client:
                resp = await client.get(
                    settings.nominatim_url,
                    params=params,
                    headers=headers,
                )
        resp.raise_for_status()
        payload = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Standortsuche (Nominatim) vorübergehend nicht erreichbar.",
        ) from exc

    if not isinstance(payload, list) or not payload:
        raise HTTPException(
            status_code=404,
            detail="Standort konnte nicht gefunden werden.",
        )

    hit = payload[0]
    try:
        lat = float(hit["lat"])
        lon = float(hit["lon"])
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Ungültige Antwort vom Geocoding-Dienst.",
        ) from exc

    display_name = str(hit.get("display_name") or q_clean)
    short_label = ", ".join(part.strip() for part in display_name.split(",")[:3] if part.strip()) or q_clean
    result = GeocodeResult(
        query=q_clean,
        label=short_label,
        lat=lat,
        lon=lon,
        source="nominatim",
    )
    _cache_put(mem_cache, key, result)
    return result
