"""Tests for DSGVO-compliant geocoding and Haversine distance sorting/filtering."""

from __future__ import annotations

import hashlib
import sqlite3
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_SQL = (REPO_ROOT / "shared" / "schema.sql").read_text(encoding="utf-8")


def _make_settings(tmp_path: Path) -> Settings:
    data_dir = tmp_path / "data"
    tiles_dir = data_dir / "tiles"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        data_dir=data_dir,
        db_path=data_dir / "sqlite.db",
        tiles_dir=tiles_dir,
        static_dir=tmp_path / "static",
        osm_tile_url_template="https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        osm_tile_user_agent="ZVG-Map-NRW-Test/1.0",
        tile_cache_ttl_days=30,
        tile_request_timeout=5.0,
        nominatim_url="https://nominatim.example/search",
        nominatim_user_agent="ZVG-Map-NRW-Test/1.0 (+https://example.invalid)",
        nominatim_timeout=5.0,
    )


def _seed_db(db_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    conn.executescript(SCHEMA_SQL)

    listings = [
        # Düsseldorf (~0 km from ref 51.2277, 6.7735)
        (
            "nw:1001", "1001", "nw", "Düsseldorf", "0010 K 0001/2025",
            "einfamilienhaus", "40213", "Düsseldorf", "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1001&land_abk=nw",
            51.2277, 6.7735, "ok", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z",
        ),
        # Neuss (~6 km from Düsseldorf)
        (
            "nw:1002", "1002", "nw", "Neuss", "0010 K 0002/2025",
            "eigentumswohnung", "41460", "Neuss", "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1002&land_abk=nw",
            51.1980, 6.6910, "ok", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z",
        ),
        # Köln (~35 km from Düsseldorf)
        (
            "nw:1003", "1003", "nw", "Köln", "0010 K 0003/2025",
            "gewerbe", "50667", "Köln", "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1003&land_abk=nw",
            50.9375, 6.9603, "ok", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z",
        ),
        # No coords -> must be placed last and excluded by max_km
        (
            "nw:1004", "1004", "nw", "Bonn", "0010 K 0004/2025",
            "sonstiges", "53111", "Bonn", "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1004&land_abk=nw",
            None, None, "failed", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z", "2027-01-01T08:00:00Z",
        ),
    ]
    conn.executemany(
        """
        INSERT INTO listings (
            id, zvg_id, land_abk, amtsgericht, aktenzeichen,
            objektart_kategorie, plz, ort, status, source_url,
            lat, lon, geocode_status, first_seen_at, updated_at, last_seen_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        listings,
    )

    cached_query = "41747 viersen, deutschland"
    conn.execute(
        """
        INSERT INTO geocode_cache (
            query_hash, query_text, lat, lon, display_name, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            hashlib.sha256(cached_query.encode("utf-8")).hexdigest(),
            "41747 Viersen, Deutschland",
            51.2556,
            6.3919,
            "41747, Viersen, Kreis Viersen, Nordrhein-Westfalen, Deutschland",
            "ok",
            "2027-01-01T08:00:00Z",
        ),
    )
    conn.commit()
    conn.close()


def test_geocode_local_cache_and_listings_plz_hit(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json=[])

    app = create_app(settings)
    app.state.geocode_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    r_cache = client.get("/api/geocode", params={"q": "41747 Viersen"})
    assert r_cache.status_code == 200
    body_cache = r_cache.json()
    assert body_cache["source"] == "local_cache"
    assert abs(body_cache["lat"] - 51.2556) < 1e-4
    assert body_cache["label"] == "41747, Viersen, Kreis Viersen"

    r_plz = client.get("/api/geocode", params={"q": "40213"})
    assert r_plz.status_code == 200
    body_plz = r_plz.json()
    assert body_plz["source"] == "local_listings"
    assert abs(body_plz["lat"] - 51.2277) < 1e-4
    assert body_plz["label"] == "40213 Düsseldorf"

    assert called is False


def test_geocode_nominatim_fallback_no_header_leak_and_mem_cache(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json=[
                {
                    "lat": "51.5136",
                    "lon": "7.4653",
                    "display_name": "Dortmund, Nordrhein-Westfalen, Deutschland",
                }
            ],
        )

    app = create_app(settings)
    app.state.geocode_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    r1 = client.get(
        "/api/geocode",
        params={"q": "Dortmund"},
        headers={
            "Cookie": "session=secret",
            "X-Forwarded-For": "203.0.113.42",
        },
    )
    assert r1.status_code == 200
    body = r1.json()
    assert body["source"] == "nominatim"
    assert body["label"] == "Dortmund, Nordrhein-Westfalen, Deutschland"
    assert len(seen) == 1
    assert seen[0].headers["user-agent"] == settings.nominatim_user_agent
    assert "cookie" not in seen[0].headers
    assert "x-forwarded-for" not in seen[0].headers

    # 2nd identical query served from in-memory LRU cache
    r2 = client.get("/api/geocode", params={"q": "dortmund"})
    assert r2.status_code == 200
    assert r2.json() == body
    assert len(seen) == 1


def test_geocode_not_found_returns_404(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[])

    app = create_app(settings)
    app.state.geocode_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    assert client.get("/api/geocode", params={"q": "NichtExistentOrtXYZ"}).status_code == 404


def test_listings_distance_sort_and_max_km_filter(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))

    # Ascending distance from Düsseldorf
    r_asc = client.get(
        "/api/listings",
        params={"ref_lat": 51.2277, "ref_lon": 6.7735, "sort": "distance_asc"},
    )
    assert r_asc.status_code == 200
    items_asc = r_asc.json()["items"]
    assert [i["id"] for i in items_asc] == ["nw:1001", "nw:1002", "nw:1003", "nw:1004"]
    assert items_asc[0]["distance_km"] == 0.0
    assert items_asc[1]["distance_km"] < items_asc[2]["distance_km"]
    assert items_asc[3]["distance_km"] is None

    # Descending distance (un-geocoded still last)
    r_desc = client.get(
        "/api/listings",
        params={"ref_lat": 51.2277, "ref_lon": 6.7735, "sort": "distance_desc"},
    )
    items_desc = r_desc.json()["items"]
    assert [i["id"] for i in items_desc] == ["nw:1003", "nw:1002", "nw:1001", "nw:1004"]

    # Radius filter excludes Köln (~35 km) and un-geocoded Bonn
    r_rad = client.get(
        "/api/listings",
        params={
            "ref_lat": 51.2277,
            "ref_lon": 6.7735,
            "max_km": 25,
            "sort": "distance_asc",
        },
    )
    items_rad = r_rad.json()["items"]
    assert [i["id"] for i in items_rad] == ["nw:1001", "nw:1002"]
    assert all(i["distance_km"] is not None and i["distance_km"] <= 25 for i in items_rad)


def test_listings_pagination_with_distance_sort(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))

    p1 = client.get(
        "/api/listings",
        params={"ref_lat": 51.2277, "ref_lon": 6.7735, "sort": "distance_asc", "limit": 2, "offset": 0},
    ).json()
    assert p1["total"] == 4
    assert p1["geocoded_count"] == 3
    assert p1["limit"] == 2
    assert p1["offset"] == 0
    assert p1["has_more"] is True
    assert [i["id"] for i in p1["items"]] == ["nw:1001", "nw:1002"]

    p2 = client.get(
        "/api/listings",
        params={"ref_lat": 51.2277, "ref_lon": 6.7735, "sort": "distance_asc", "limit": 2, "offset": 2},
    ).json()
    assert p2["total"] == 4
    assert p2["limit"] == 2
    assert p2["offset"] == 2
    assert p2["has_more"] is False
    assert [i["id"] for i in p2["items"]] == ["nw:1003", "nw:1004"]
