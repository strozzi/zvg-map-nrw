"""Tests for REST API endpoints, read-only SQLite access, docs delivery, and SPA fallback."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.db import compute_limits, open_readonly_db, safe_listing_dir
from backend.app.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_SQL = (REPO_ROOT / "shared" / "schema.sql").read_text(encoding="utf-8")


def _make_settings(tmp_path: Path, *, create_dirs: bool = True) -> Settings:
    data_dir = tmp_path / "data"
    docs_dir = data_dir / "docs"
    tiles_dir = data_dir / "tiles"
    static_dir = tmp_path / "static"
    if create_dirs:
        docs_dir.mkdir(parents=True, exist_ok=True)
        tiles_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        data_dir=data_dir,
        db_path=data_dir / "sqlite.db",
        docs_dir=docs_dir,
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
            "381617_Amtliche_Bekanntmachung.pdf",
            "application/pdf",
            76144,
            "2027-01-01T10:00:00Z",
        ),
        (
            "nw:1001",
            "381618",
            "gutachten",
            "Gutachten.pdf",
            "381618_Gutachten.pdf",
            "application/pdf",
            1024000,
            "2027-01-01T10:01:00Z",
        ),
        (
            "nw:1002",
            "400001",
            "foto",
            "Frontansicht.png",
            "400001_Frontansicht.png",
            "image/png",
            12345,
            "2027-01-01T10:02:00Z",
        ),
    ]
    conn.executemany(
        """
        INSERT INTO documents (
            listing_id, file_id, doc_type, original_filename, local_filename,
            mime_type, size_bytes, downloaded_at
        ) VALUES (?,?,?,?,?,?,?,?)
        """,
        documents,
    )

    conn.execute(
        """
        INSERT INTO scrape_runs (
            started_at, finished_at, states, items_found, items_inserted,
            items_updated, items_cancelled, docs_downloaded, geocoded_ok,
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
    assert safe_listing_dir("nw:169365") == "nw_169365"


def test_missing_db_graceful_handling(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, create_dirs=False)
    client = TestClient(create_app(settings))

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "db_ready": False,
        "listing_count": 0,
        "docs_dir_exists": False,
    }
    assert health.headers["referrer-policy"] == "no-referrer"
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["x-frame-options"] == "SAMEORIGIN"

    listings = client.get("/api/listings")
    assert listings.status_code == 200
    assert listings.json() == {"total": 0, "geocoded_count": 0, "items": []}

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
        "docs_dir_exists": True,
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
    assert detail["documents"][0]["url"] == "/api/docs/nw_1001/381617_Amtliche_Bekanntmachung.pdf"
    assert detail["documents"][1]["url"] == "/api/docs/nw_1001/381618_Gutachten.pdf"

    assert client.get("/api/listings/nw:999999").status_code == 404


def test_docs_delivery_and_path_traversal_protection(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    secret_file = settings.data_dir / "sqlite.db"
    secret_file.write_bytes(b"SECRET_DB_BYTES")

    doc_dir = settings.docs_dir / "nw_1001"
    doc_dir.mkdir(parents=True)
    pdf_path = doc_dir / "381617_Amtliche_Bekanntmachung.pdf"
    pdf_path.write_bytes(b"%PDF-1.4 mock pdf")
    png_path = doc_dir / "foto.png"
    png_path.write_bytes(b"\x89PNG\r\n\x1a\nfake")

    # Symlink escaping DOCS_DIR (file level)
    escape_link = doc_dir / "evil.pdf"
    escape_link.symlink_to(secret_file)

    # Symlink escaping DOCS_DIR (directory level)
    outside_dir = tmp_path / "outside"
    outside_dir.mkdir()
    (outside_dir / "leak.pdf").write_bytes(b"LEAK")
    (settings.docs_dir / "linked_dir").symlink_to(outside_dir)

    client = TestClient(create_app(settings))

    # Valid PDF
    res = client.get("/api/docs/nw_1001/381617_Amtliche_Bekanntmachung.pdf")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert "inline" in res.headers["content-disposition"]
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.content == b"%PDF-1.4 mock pdf"

    # Valid PNG
    res = client.get("/api/docs/nw_1001/foto.png")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/png")

    # Missing file
    assert client.get("/api/docs/nw_1001/missing.pdf").status_code == 404

    # Path traversal attempts
    for bad_path in (
        "/api/docs/../sqlite.db",
        "/api/docs/%2e%2e/sqlite.db",
        "/api/docs/nw_1001/%2e%2e/sqlite.db",
        "/api/docs/nw_1001/..%2F..%2Fsqlite.db",
        "/api/docs/nw_1001/..%5Csqlite.db",
        "/api/docs/nw_1001/evil.pdf",
        "/api/docs/linked_dir/leak.pdf",
    ):
        resp = client.get(bad_path)
        assert resp.status_code in (400, 403, 404), f"Expected block for {bad_path}, got {resp.status_code}"
        assert b"SECRET_DB_BYTES" not in resp.content
        assert b"LEAK" not in resp.content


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
