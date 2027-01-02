"""Tests for REST API endpoints, read-only SQLite access, docs delivery, and SPA fallback."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.db import compute_limits, open_readonly_db
from backend.app.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_SQL = (REPO_ROOT / "shared" / "schema.sql").read_text(encoding="utf-8")


def _make_settings(tmp_path: Path, *, create_dirs: bool = True) -> Settings:
    data_dir = tmp_path / "data"
    tiles_dir = data_dir / "tiles"
    static_dir = tmp_path / "static"
    if create_dirs:
        tiles_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        data_dir=data_dir,
        db_path=data_dir / "sqlite.db",
        tiles_dir=tiles_dir,
        static_dir=static_dir,
        osm_tile_url_template="https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        osm_tile_user_agent="ZVG-Map-NRW-Test/1.0",
        tile_cache_ttl_days=30,
        tile_request_timeout=5.0,
    )


def _seed_db(db_path: Path) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.executescript(SCHEMA_SQL)

    listings = [
        (
            "nw:1001",
            "1001",
            "nw",
            "Viersen",
            "0022 K 0018/2024",
            "Zwangsversteigerung",
            "Blatt 1234",
            "Rahserfeld 11c",
            "gewerblich genutztes Grundstück, Wohn-/Geschäftshaus",
            "gewerbe",
            "Großes Geschäftshaus mit Lagerhalle im Gewerbegebiet.",
            "Rahserfeld 11c, 41747 Viersen",
            "Rahserfeld 11c",
            "41747",
            "Viersen",
            439000.0,
            "439.000,00 €",
            "2027-01-06T09:00:00",
            "Mittwoch, 06. Januar 2027, 09:00 Uhr",
            "Saal 1, Amtsgericht Viersen",
            "5/10 und 7/10 Grenzen weggefallen",
            1,
            "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1001&land_abk=nw",
            "2027-01-01T10:00:00Z",
            51.263,
            6.391,
            "ok",
            "2027-01-01T08:00:00Z",
            "2027-01-01T12:00:00Z",
            "2027-01-01T12:00:00Z",
        ),
        (
            "nw:1002",
            "1002",
            "nw",
            "Köln",
            "0090 K 0044/2025",
            "Zwangsversteigerung",
            "Blatt 55",
            "Musterweg 4",
            "Einfamilienhaus mit Garten",
            "einfamilienhaus",
            "Freistehendes EFH mit Garage und Keller.",
            "Musterweg 4, 50667 Köln",
            "Musterweg 4",
            "50667",
            "Köln",
            600000.0,
            "600.000,00 €",
            "2027-02-15T10:30:00",
            "Montag, 15. Februar 2027, 10:30 Uhr",
            "Saal 3, AG Köln",
            None,
            0,
            "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1002&land_abk=nw",
            None,
            50.9375,
            6.9603,
            "ok",
            "2027-01-01T08:00:00Z",
            "2027-01-01T18:00:00Z",
            "2027-01-01T18:00:00Z",
        ),
        (
            "nw:1003",
            "1003",
            "nw",
            "Bonn",
            "0015 K 0007/2025",
            "Zwangsversteigerung",
            "Blatt 77",
            "Rheinstraße 10",
            "Eigentumswohnung",
            "eigentumswohnung",
            "3-Zimmer-Wohnung im 2. OG mit Balkon_Süd.",
            "Rheinstraße 10, 53111 Bonn",
            "Rheinstraße 10",
            "53111",
            "Bonn",
            250000.0,
            "250.000,00 €",
            "2027-03-20T11:00:00",
            "Samstag, 20. März 2027, 11:00 Uhr",
            "Saal 2, AG Bonn",
            None,
            0,
            "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1003&land_abk=nw",
            None,
            None,
            None,
            "failed",
            "2027-01-01T08:00:00Z",
            "2027-01-01T09:00:00Z",
            "2027-01-01T09:00:00Z",
        ),
        (
            "he:2001",
            "2001",
            "he",
            "Frankfurt am Main",
            "0081 K 0099/2024",
            "Teilungsversteigerung",
            "Blatt 900",
            "Mainzer Landstr. 1",
            "Baugrundstück",
            "grundstueck",
            "Unbebautes Grundstück in Innenstadtlage.",
            "Mainzer Landstr. 1, 60329 Frankfurt",
            "Mainzer Landstr. 1",
            "60329",
            "Frankfurt",
            None,
            None,
            "2027-01-25T14:00:00",
            "Montag, 25. Januar 2027, 14:00 Uhr",
            "Saal 5, AG Frankfurt",
            None,
            0,
            "cancelled",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=2001&land_abk=he",
            None,
            50.1109,
            8.6821,
            "ok",
            "2027-01-01T07:00:00Z",
            "2027-01-01T15:00:00Z",
            "2027-01-01T15:00:00Z",
        ),
    ]

    conn.executemany(
        """
        INSERT INTO listings (
            id, zvg_id, land_abk, amtsgericht, aktenzeichen, art_der_versteigerung,
            grundbuch, objekt_lage_raw, objektart_raw, objektart_kategorie,
            beschreibung, adresse, strasse, plz, ort, verkehrswert_eur,
            verkehrswert_raw, termin_iso, termin_raw, ort_der_versteigerung,
            hinweis, wertgrenzen_weggefallen, status, source_url,
            portal_updated_at, lat, lon, geocode_status, first_seen_at,
            updated_at, last_seen_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        listings,
    )

    documents = [
        (
            "nw:1001",
            "381617",
            "bekanntmachung",
            "Amtliche_Bekanntmachung.pdf",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=1001",
            "74.36 kB",
            "2027-01-01T10:00:00Z",
        ),
        (
            "nw:1001",
            "381618",
            "gutachten",
            "Gutachten.pdf",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381618&zvg_id=1001",
            "1.02 MB",
            "2027-01-01T10:01:00Z",
        ),
        (
            "nw:1002",
            "400001",
            "foto",
            "Frontansicht.png",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=400001&zvg_id=1002",
            "12.06 kB",
            "2027-01-01T10:02:00Z",
        ),
    ]
    conn.executemany(
        """
        INSERT INTO documents (
            listing_id, file_id, doc_type, original_filename, external_url,
            size_label, created_at
        ) VALUES (?,?,?,?,?,?,?)
        """,
        documents,
    )

    conn.execute(
        """
        INSERT INTO scrape_runs (
            started_at, finished_at, states, items_found, items_inserted,
            items_updated, items_cancelled, docs_indexed, geocoded_ok,
            status, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:05:00Z",
            "nw",
            4,
            4,
            0,
            1,
            3,
            3,
            "completed",
            None,
        ),
    )

    conn.commit()
    conn.close()


def test_helpers() -> None:
    assert compute_limits(439000.0) == (219500.0, 307300.0)
    assert compute_limits(100.01) == (round(100.01 * 0.5, 2), round(100.01 * 0.7, 2))
    assert compute_limits(333.33) == (166.66, 233.33)
    assert compute_limits(None) == (None, None)


def test_missing_db_graceful_handling(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, create_dirs=False)
    client = TestClient(create_app(settings))

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "db_ready": False,
        "listing_count": 0,
    }
    assert health.headers["referrer-policy"] == "no-referrer"
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["x-frame-options"] == "SAMEORIGIN"

    listings = client.get("/api/listings")
    assert listings.status_code == 200
    assert listings.json() == {
        "total": 0,
        "geocoded_count": 0,
        "limit": None,
        "offset": 0,
        "has_more": False,
        "items": [],
    }

    filters = client.get("/api/filters")
    assert filters.status_code == 200
    assert filters.json()["amtsgerichte"] == []
    assert filters.json()["kategorien"] == []
    assert filters.json()["status_counts"] == {"active": 0, "cancelled": 0, "all": 0}
    assert filters.json()["last_scrape_run"] is None

    detail = client.get("/api/listings/nw:1001")
    assert detail.status_code == 404


def test_health_and_readonly_enforcement(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)

    with open_readonly_db(settings.db_path) as conn:
        assert conn is not None
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("DELETE FROM listings")

    client = TestClient(create_app(settings))
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {
        "status": "ok",
        "db_ready": True,
        "listing_count": 4,
    }


def test_filters_endpoint(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))

    res = client.get("/api/filters")
    assert res.status_code == 200
    data = res.json()

    assert data["amtsgerichte"] == [
        {"name": "Bonn", "count": 1},
        {"name": "Köln", "count": 1},
        {"name": "Viersen", "count": 1},
    ]
    assert data["kategorien"] == [
        {"key": "einfamilienhaus", "label": "Einfamilienhaus", "count": 1},
        {"key": "eigentumswohnung", "label": "Eigentumswohnung", "count": 1},
        {"key": "gewerbe", "label": "Gewerbe", "count": 1},
    ]
    assert data["status_counts"] == {"active": 3, "cancelled": 1, "all": 4}
    assert data["value_range"] == {"min": 250000.0, "max": 600000.0}
    assert data["date_range"] == {"min": "2027-01-06", "max": "2027-03-20"}
    assert data["last_scrape_run"] is not None
    assert data["last_scrape_run"]["status"] == "completed"
    assert data["last_scrape_run"]["states"] == "nw"
    assert data["last_scrape_run"]["items_found"] == 4


def test_listings_filters_sorting_and_computed_fields(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))

    # Default: active, termin_asc
    res = client.get("/api/listings")
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 3
    assert body["geocoded_count"] == 2
    assert [i["id"] for i in body["items"]] == ["nw:1001", "nw:1002", "nw:1003"]

    first = body["items"][0]
    assert first["grenze_50_eur"] == 219500.0
    assert first["grenze_70_eur"] == 307300.0
    assert first["wertgrenzen_weggefallen"] is True
    assert first["doc_count"] == 2
    assert first["has_photos"] is False

    second = body["items"][1]
    assert second["doc_count"] == 1
    assert second["has_photos"] is True
    assert second["wertgrenzen_weggefallen"] is False

    # Status filters
    res = client.get("/api/listings", params={"status": "cancelled"})
    assert [i["id"] for i in res.json()["items"]] == ["he:2001"]
    assert res.json()["items"][0]["grenze_50_eur"] is None
    assert res.json()["items"][0]["grenze_70_eur"] is None

    res = client.get("/api/listings", params={"status": "all", "land_abk": "he"})
    assert [i["id"] for i in res.json()["items"]] == ["he:2001"]

    # Multiple amtsgericht
    res = client.get("/api/listings", params=[("amtsgericht", "Köln"), ("amtsgericht", "Bonn")])
    assert [i["id"] for i in res.json()["items"]] == ["nw:1002", "nw:1003"]

    # Multiple kategorie
    res = client.get("/api/listings", params=[("kategorie", "gewerbe"), ("kategorie", "eigentumswohnung")])
    assert [i["id"] for i in res.json()["items"]] == ["nw:1001", "nw:1003"]

    # Date range
    res = client.get("/api/listings", params={"date_from": "2027-02-01", "date_to": "2027-02-28"})
    assert [i["id"] for i in res.json()["items"]] == ["nw:1002"]

    # Value range
    res = client.get("/api/listings", params={"min_value": 300000, "max_value": 500000})
    assert [i["id"] for i in res.json()["items"]] == ["nw:1001"]

    # Free-text search across fields and wildcard escaping
    assert [i["id"] for i in client.get("/api/listings", params={"q": "0090 K 0044"}).json()["items"]] == ["nw:1002"]
    assert [i["id"] for i in client.get("/api/listings", params={"q": "Lagerhalle"}).json()["items"]] == ["nw:1001"]
    assert [i["id"] for i in client.get("/api/listings", params={"q": "53111"}).json()["items"]] == ["nw:1003"]
    assert [i["id"] for i in client.get("/api/listings", params={"q": "Balkon_Süd"}).json()["items"]] == ["nw:1003"]
    assert client.get("/api/listings", params={"q": "BalkonXSüd"}).json()["total"] == 0
    assert client.get("/api/listings", params={"q": "%"}).json()["total"] == 0

    # Sorting
    assert [i["id"] for i in client.get("/api/listings", params={"sort": "termin_desc"}).json()["items"]] == [
        "nw:1003", "nw:1002", "nw:1001"
    ]
    assert [i["id"] for i in client.get("/api/listings", params={"sort": "value_asc"}).json()["items"]] == [
        "nw:1003", "nw:1001", "nw:1002"
    ]
    assert [i["id"] for i in client.get("/api/listings", params={"sort": "value_desc"}).json()["items"]] == [
        "nw:1002", "nw:1001", "nw:1003"
    ]
    assert [i["id"] for i in client.get("/api/listings", params={"sort": "updated_desc"}).json()["items"]] == [
        "nw:1002", "nw:1001", "nw:1003"
    ]
    # NULL verkehrswert placed last
    assert [i["id"] for i in client.get("/api/listings", params={"status": "all", "sort": "value_asc"}).json()["items"]][-1] == "he:2001"

    # Invalid sort/status rejected
    assert client.get("/api/listings", params={"sort": "invalid"}).status_code == 422
    assert client.get("/api/listings", params={"status": "invalid"}).status_code == 422


def test_listing_detail_and_404(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))

    res = client.get("/api/listings/nw:1001")
    assert res.status_code == 200
    detail = res.json()
    assert detail["id"] == "nw:1001"
    assert detail["beschreibung"] == "Großes Geschäftshaus mit Lagerhalle im Gewerbegebiet."
    assert detail["grundbuch"] == "Blatt 1234"
    assert detail["grenze_50_eur"] == 219500.0
    assert detail["grenze_70_eur"] == 307300.0
    assert len(detail["documents"]) == 2
    assert detail["documents"][0]["url"] == f"/api/documents/{detail['documents'][0]['id']}"
    assert detail["documents"][0]["external_url"] == "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=1001"
    assert detail["documents"][0]["size_label"] == "74.36 kB"
    assert detail["documents"][1]["url"] == f"/api/documents/{detail['documents'][1]['id']}"
    assert detail["documents"][1]["external_url"] == "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381618&zvg_id=1001"
    assert detail["documents"][1]["size_label"] == "1.02 MB"

    assert client.get("/api/listings/nw:999999").status_code == 404


def test_local_docs_endpoint_removed(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)
    client = TestClient(create_app(settings))
    assert client.get("/api/docs/nw_1001/381617_Amtliche_Bekanntmachung.pdf").status_code == 404
    assert client.get("/api/docs/../sqlite.db").status_code == 404


def test_spa_static_serving_and_fallback(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    settings.static_dir.mkdir(parents=True)
    (settings.static_dir / "index.html").write_text("<html><body>ZVG SPA</body></html>", encoding="utf-8")
    assets = settings.static_dir / "assets"
    assets.mkdir()
    (assets / "app.js").write_text("console.log('ok');", encoding="utf-8")

    client = TestClient(create_app(settings))

    root = client.get("/")
    assert root.status_code == 200
    assert "ZVG SPA" in root.text

    asset = client.get("/assets/app.js")
    assert asset.status_code == 200
    assert "console.log('ok');" in asset.text

    fallback = client.get("/objekt/nw:1001")
    assert fallback.status_code == 200
    assert "ZVG SPA" in fallback.text

    api_missing = client.get("/api/does-not-exist")
    assert api_missing.status_code == 404
    assert "ZVG SPA" not in api_missing.text


def test_new_today_filter_and_count(tmp_path: Path) -> None:
    from datetime import datetime, timezone

    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    conn = sqlite3.connect(settings.db_path)
    conn.execute(
        "UPDATE listings SET first_seen_at = ? WHERE id = 'nw:1001'",
        (now_iso,),
    )
    conn.execute(
        "UPDATE listings SET first_seen_at = '2020-01-01T00:00:00Z' WHERE id != 'nw:1001'"
    )
    conn.commit()
    conn.close()

    client = TestClient(create_app(settings))
    filters_data = client.get("/api/filters").json()
    assert filters_data["new_today_count"] == 1
    assert filters_data["new_today_since"] is not None

    res = client.get("/api/listings", params={"new_today": "true"})
    assert res.status_code == 200
    body = res.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == "nw:1001"
    assert body["items"][0]["is_new_today"] is True


def test_listings_geocoded_only_filter(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_db(settings.db_path)

    conn = sqlite3.connect(settings.db_path)
    conn.execute("UPDATE listings SET lat = NULL, lon = NULL WHERE id = 'nw:1001'")
    conn.commit()
    conn.close()

    client = TestClient(create_app(settings))

    all_res = client.get("/api/listings", params={"status": "all", "geocoded_only": "true"})
    assert all_res.status_code == 200
    all_body = all_res.json()
    assert all_body["total"] == all_body["geocoded_count"] == len(all_body["items"])
    assert all_body["has_more"] is False
    assert all(item["lat"] is not None and item["lon"] is not None for item in all_body["items"])
    assert "nw:1001" not in [item["id"] for item in all_body["items"]]

    unfiltered_all = client.get("/api/listings", params={"status": "all"}).json()
    assert unfiltered_all["total"] > all_body["total"]

    active_res = client.get("/api/listings", params={"status": "active", "geocoded_only": "true"})
    assert active_res.status_code == 200
    active_body = active_res.json()
    assert active_body["total"] == active_body["geocoded_count"] == len(active_body["items"])
    assert active_body["has_more"] is False
    assert all(
        item["status"] == "active" and item["lat"] is not None and item["lon"] is not None
        for item in active_body["items"]
    )
    assert "nw:1001" not in [item["id"] for item in active_body["items"]]

