"""Unit tests for the rate-limited Nominatim geocoder."""

from __future__ import annotations

from pathlib import Path

import httpx

from zvg_scraper.db import connect_db
from zvg_scraper.geocoder import NominatimGeocoder, hash_query


def test_geocoder_caches_hits_and_sets_user_agent(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(
            200,
            json=[{"lat": "51.2630", "lon": "6.3910", "display_name": "Viersen, NRW"}],
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        geocoder = NominatimGeocoder(
            conn,
            user_agent="ZVG-Test/1.0 (+https://example.org)",
            min_interval=1.05,
            client=client,
        )
        r1 = geocoder.geocode_address(
            strasse="Rahserfeld 11c", plz="41747", ort="Viersen"
        )
        assert r1.status == "ok"
        assert r1.from_cache is False
        assert r1.lat == 51.263
        assert r1.lon == 6.391
        assert len(calls) == 1
        assert calls[0].headers["User-Agent"] == "ZVG-Test/1.0 (+https://example.org)"

        # Second call with different casing/spacing must hit cache with 0 extra HTTP requests
        r2 = geocoder.geocode_address(
            strasse="  rahserfeld   11c ", plz="41747", ort="viersen"
        )
        assert r2.status == "ok"
        assert r2.from_cache is True
        assert r2.lat == 51.263
        assert len(calls) == 1
    finally:
        client.close()
        conn.close()


def test_geocoder_rate_limit_and_plz_ort_fallback(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    queries: list[str] = []
    sleeps: list[float] = []
    fake_clock = [100.0]

    def monotonic_fn() -> float:
        return fake_clock[0]

    def sleep_fn(seconds: float) -> None:
        sleeps.append(seconds)
        fake_clock[0] += seconds

    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params["q"]
        queries.append(q)
        if "Unbekannter Weg" in q:
            return httpx.Response(200, json=[])
        return httpx.Response(
            200,
            json=[{"lat": "50.9375", "lon": "6.9603", "display_name": "Köln, NRW"}],
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        geocoder = NominatimGeocoder(
            conn,
            min_interval=1.05,
            client=client,
            monotonic_fn=monotonic_fn,
            sleep_fn=sleep_fn,
        )
        result = geocoder.geocode_address(
            strasse="Unbekannter Weg 99", plz="50667", ort="Köln"
        )
        assert result.status == "ok"
        assert result.lat == 50.9375
        assert result.lon == 6.9603
        assert queries == [
            "Unbekannter Weg 99, 50667 Köln, Deutschland",
            "50667 Köln, Deutschland",
        ]
        # Rate limiter must have enforced >= 1.05s between the two HTTP requests
        assert len(sleeps) == 1
        assert abs(sleeps[0] - 1.05) < 1e-6

        # Both full-address miss and fallback hit are cached
        cached_miss = conn.execute(
            "SELECT status FROM geocode_cache WHERE query_hash = ?",
            (hash_query("Unbekannter Weg 99, 50667 Köln, Deutschland"),),
        ).fetchone()
        assert cached_miss["status"] == "not_found"
    finally:
        client.close()
        conn.close()


def test_geocoder_skips_empty_address(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    calls = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=[])

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        geocoder = NominatimGeocoder(conn, client=client)
        result = geocoder.geocode_address()
        assert result.status == "skipped"
        assert calls == 0
    finally:
        client.close()
        conn.close()
