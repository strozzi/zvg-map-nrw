"""Nominatim geocoding client with strict rate limiting and SQLite cache."""

from __future__ import annotations

import hashlib
import logging
import re
import sqlite3
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx

from .config import DEFAULT_NOMINATIM_URL, DEFAULT_USER_AGENT
from .db import get_geocode_cache, set_geocode_cache

logger = logging.getLogger(__name__)


def normalize_query(query: str) -> str:
    """Normalize a geocoding query string for stable cache hashing."""
    return re.sub(r"\s+", " ", query.strip().lower())


def hash_query(query: str) -> str:
    """Return the SHA-256 hex digest of a normalized geocoding query."""
    return hashlib.sha256(normalize_query(query).encode("utf-8")).hexdigest()


@dataclass(slots=True)
class GeocodeResult:
    """Outcome of a geocoding lookup."""

    lat: float | None
    lon: float | None
    display_name: str | None
    status: str  # ok|not_found|error|skipped
    from_cache: bool = False
    query_text: str = ""


class NominatimGeocoder:
    """Rate-limited Nominatim client backed by the SQLite ``geocode_cache`` table."""

    def __init__(
        self,
        conn: sqlite3.Connection,
        *,
        user_agent: str = DEFAULT_USER_AGENT,
        min_interval: float = 1.05,
        base_url: str = DEFAULT_NOMINATIM_URL,
        timeout: float = 15.0,
        client: httpx.Client | None = None,
        monotonic_fn: Callable[[], float] = time.monotonic,
        sleep_fn: Callable[[float], None] = time.sleep,
    ) -> None:
        self.conn = conn
        self.user_agent = user_agent
        self.min_interval = max(1.0, float(min_interval))
        self.base_url = base_url
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout,
            headers={
                "User-Agent": self.user_agent,
                "Accept-Language": "de",
            },
            follow_redirects=True,
        )
        self._monotonic = monotonic_fn
        self._sleep = sleep_fn
        self._last_request_at: float | None = None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> NominatimGeocoder:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _respect_rate_limit(self) -> None:
        if self._last_request_at is not None:
            elapsed = self._monotonic() - self._last_request_at
            wait_seconds = self.min_interval - elapsed
            if wait_seconds > 0:
                self._sleep(wait_seconds)
        self._last_request_at = self._monotonic()

    def _query_once(self, query: str) -> GeocodeResult:
        normalized = normalize_query(query)
        qhash = hash_query(normalized)

        cached = get_geocode_cache(self.conn, qhash)
        if cached is not None and cached["status"] in {"ok", "not_found"}:
            return GeocodeResult(
                lat=cached["lat"],
                lon=cached["lon"],
                display_name=cached["display_name"],
                status=cached["status"],
                from_cache=True,
                query_text=cached["query_text"],
            )

        self._respect_rate_limit()
        try:
            response = self._client.get(
                self.base_url,
                params={
                    "q": query,
                    "format": "jsonv2",
                    "limit": 1,
                    "countrycodes": "de",
                },
                headers={
                    "User-Agent": self.user_agent,
                    "Accept-Language": "de",
                },
            )
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning("Nominatim lookup failed for %r: %s", query, exc)
            set_geocode_cache(
                self.conn,
                query_hash=qhash,
                query_text=query,
                lat=None,
                lon=None,
                display_name=None,
                status="error",
            )
            return GeocodeResult(
                lat=None,
                lon=None,
                display_name=None,
                status="error",
                from_cache=False,
                query_text=query,
            )

        if not isinstance(payload, list) or not payload:
            set_geocode_cache(
                self.conn,
                query_hash=qhash,
                query_text=query,
                lat=None,
                lon=None,
                display_name=None,
                status="not_found",
            )
            return GeocodeResult(
                lat=None,
                lon=None,
                display_name=None,
                status="not_found",
                from_cache=False,
                query_text=query,
            )

        best = payload[0]
        try:
            lat = float(best["lat"])
            lon = float(best["lon"])
        except (KeyError, TypeError, ValueError) as exc:
            logger.warning("Invalid Nominatim coordinates for %r: %s", query, exc)
            set_geocode_cache(
                self.conn,
                query_hash=qhash,
                query_text=query,
                lat=None,
                lon=None,
                display_name=None,
                status="error",
            )
            return GeocodeResult(
                lat=None,
                lon=None,
                display_name=None,
                status="error",
                from_cache=False,
                query_text=query,
            )

        display_name = str(best.get("display_name") or "").strip() or None
        set_geocode_cache(
            self.conn,
            query_hash=qhash,
            query_text=query,
            lat=lat,
            lon=lon,
            display_name=display_name,
            status="ok",
        )
        return GeocodeResult(
            lat=lat,
            lon=lon,
            display_name=display_name,
            status="ok",
            from_cache=False,
            query_text=query,
        )

    def _build_candidates(
        self,
        *,
        strasse: str | None = None,
        plz: str | None = None,
        ort: str | None = None,
        adresse: str | None = None,
    ) -> list[str]:
        candidates: list[str] = []
        seen_hashes: set[str] = set()

        def _add(query: str) -> None:
            cleaned = re.sub(r"\s+", " ", query).strip(" ,")
            if not cleaned:
                return
            qhash = hash_query(cleaned)
            if qhash not in seen_hashes:
                seen_hashes.add(qhash)
                candidates.append(cleaned)

        city_part = " ".join(part.strip() for part in (plz, ort) if part and part.strip())
        if strasse and strasse.strip() and city_part:
            _add(f"{strasse.strip()}, {city_part}, Deutschland")
        elif adresse and adresse.strip():
            addr_clean = adresse.strip().rstrip(",")
            if addr_clean.lower().endswith("deutschland"):
                _add(addr_clean)
            else:
                _add(f"{addr_clean}, Deutschland")

        if plz and plz.strip() and ort and ort.strip():
            _add(f"{plz.strip()} {ort.strip()}, Deutschland")
        elif ort and ort.strip():
            _add(f"{ort.strip()}, Deutschland")

        return candidates

    def geocode_address(
        self,
        *,
        strasse: str | None = None,
        plz: str | None = None,
        ort: str | None = None,
        adresse: str | None = None,
    ) -> GeocodeResult:
        """Geocode a full address with fallback to ``<plz> <ort>, Deutschland``."""
        candidates = self._build_candidates(
            strasse=strasse, plz=plz, ort=ort, adresse=adresse
        )
        if not candidates:
            return GeocodeResult(
                lat=None,
                lon=None,
                display_name=None,
                status="skipped",
                from_cache=False,
                query_text="",
            )

        last_result: GeocodeResult | None = None
        for query in candidates:
            result = self._query_once(query)
            last_result = result
            if result.status == "ok":
                return result
            if result.status == "error":
                # Avoid hammering Nominatim after transport/server errors
                return result

        assert last_result is not None
        return last_result
