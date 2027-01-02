"""Tests for GET /api/stats and Chancen-Radar scoring."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app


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
        osm_tile_user_agent="zvg-map-nrw-test/1.0",
        tile_cache_ttl_days=30,
        tile_request_timeout=5.0,
    )


def _init_and_seed(db_path: Path) -> None:
    schema_sql = (
        Path(__file__).resolve().parents[2] / "shared" / "schema.sql"
    ).read_text(encoding="utf-8")
    conn = sqlite3.connect(db_path)
    conn.executescript(schema_sql)

    rows = [
        (
            "nw:1",
            "1",
            "nw",
            "Köln",
            "0010 K 001/26",
            "Einfamilienhaus",
            "einfamilienhaus",
            "Musterstr. 1, 50667 Köln",
            "50667",
            "Köln",
            400000.0,
            "2027-03-15T10:00:00",
            "15.03.2027 10:00",
            0,
            "active",
            "https://www.zvg-portal.de/1",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
        ),
        (
            "nw:2",
            "2",
            "nw",
            "Köln",
            "0010 K 002/26",
            "Einfamilienhaus",
            "einfamilienhaus",
            "Musterstr. 2, 50667 Köln",
            "50667",
            "Köln",
            300000.0,
            "2027-04-10T10:00:00",
            "10.04.2027 10:00",
            0,
            "active",
            "https://www.zvg-portal.de/2",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
        ),
        (
            "nw:3",
            "3",
            "nw",
            "Köln",
            "0010 K 003/26",
            "Einfamilienhaus",
            "einfamilienhaus",
            "Sparweg 3, 50667 Köln",
            "50667",
            "Köln",
            180000.0,
            "2027-04-20T10:00:00",
            "20.04.2027 10:00",
            1,
            "active",
            "https://www.zvg-portal.de/3",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
        ),
        (
            "nw:4",
            "4",
            "nw",
            "Ratingen",
            "0020 K 004/26",
            "Eigentumswohnung",
            "eigentumswohnung",
            "Bahnhofstr. 4, 40878 Ratingen",
            "40878",
            "Ratingen",
            200000.0,
            "2027-02-20T10:00:00",
            "20.02.2027 10:00",
            0,
            "cancelled",
            "https://www.zvg-portal.de/4",
            "2026-12-01T08:00:00Z",
            "2026-12-15T08:00:00Z",
            "2026-12-15T08:00:00Z",
        ),
    ]
    conn.executemany(
        """
        INSERT INTO listings (
            id, zvg_id, land_abk, amtsgericht, aktenzeichen, objektart_raw,
            objektart_kategorie, adresse, plz, ort, verkehrswert_eur,
            termin_iso, termin_raw, wertgrenzen_weggefallen, status, source_url,
            first_seen_at, updated_at, last_seen_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        rows,
    )
    conn.executemany(
        """
        INSERT INTO documents (
            listing_id, file_id, doc_type, original_filename, external_url, created_at
        ) VALUES (?,?,?,?,?,?)
        """,
        [
            ("nw:3", "11", "gutachten", "Gutachten.pdf", "https://www.zvg-portal.de/d1", "2027-01-01T08:00:00Z"),
            ("nw:3", "12", "foto", "Haus.jpg", "https://www.zvg-portal.de/d2", "2027-01-01T08:00:00Z"),
        ],
    )
    conn.commit()
    conn.close()


def test_stats_missing_db_returns_empty(tmp_path: Path) -> None:
    client = TestClient(create_app(_make_settings(tmp_path)))
    res = client.get("/api/stats")
    assert res.status_code == 200
    body = res.json()
    assert body["kpis"]["total_count"] == 0
    assert body["kpis"]["median_eur"] is None
    assert len(body["value_buckets"]) == 5
    assert body["opportunities"] == []


def test_stats_price_modes_and_ignore_status(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _init_and_seed(settings.db_path)
    client = TestClient(create_app(settings))

    r100 = client.get("/api/stats", params={"status": "active", "price_mode": 100})
    assert r100.status_code == 200
    b100 = r100.json()
    # Active count is 3, cancelled count (ignoreStatus) is 1 -> 25.0%
    assert b100["kpis"]["total_count"] == 3
    assert b100["kpis"]["active_count"] == 3
    assert b100["kpis"]["cancelled_count"] == 1
    assert b100["kpis"]["cancelled_ratio_pct"] == 25.0
    assert b100["kpis"]["median_eur"] == 300000.0
    assert b100["kpis"]["total_volume_eur"] == 880000.0
    assert b100["kpis"]["avg_lead_time_days"] is not None

    r70 = client.get("/api/stats", params={"status": "active", "price_mode": 70}).json()
    assert r70["kpis"]["median_eur"] == 210000.0
    assert r70["kpis"]["total_volume_eur"] == 616000.0

    r50 = client.get("/api/stats", params={"status": "active", "price_mode": 50}).json()
    assert r50["kpis"]["median_eur"] == 150000.0
    assert r50["kpis"]["total_volume_eur"] == 440000.0


def test_stats_context_highlighting_and_population_density(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _init_and_seed(settings.db_path)
    client = TestClient(create_app(settings))

    res = client.get("/api/stats", params={"status": "all", "amtsgericht": "Ratingen"})
    assert res.status_code == 200
    body = res.json()

    # ignoreRegion: both Köln and Kreis Mettmann remain visible; only Kreis Mettmann selected
    regions = {item["region"]: item for item in body["density_by_region"]}
    assert "Köln" in regions
    assert "Kreis Mettmann" in regions
    assert regions["Kreis Mettmann"]["selected"] is True
    assert regions["Köln"]["selected"] is False
    assert regions["Köln"]["per_100k"] is not None
    assert regions["Kreis Mettmann"]["per_100k"] is not None


def test_stats_chancen_radar_scoring_and_budget(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _init_and_seed(settings.db_path)
    client = TestClient(create_app(settings))

    body = client.get("/api/stats", params={"status": "active"}).json()
    opps = body["opportunities"]
    assert len(opps) == 3
    top = opps[0]
    assert top["id"] == "nw:3"
    assert top["wertgrenzen_weggefallen"] is True
    assert top["has_gutachten"] is True
    assert top["has_photos"] is True
    assert top["score"] >= 80
    assert any("Wertgrenzen weggefallen" in r for r in top["reasons"])
    assert any("Gutachten" in r for r in top["reasons"])

    limited = client.get(
        "/api/stats", params={"status": "active", "max_budget_eur": 200000}
    ).json()
    assert [o["id"] for o in limited["opportunities"]] == ["nw:3"]


def test_stats_invalid_params_rejected(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _init_and_seed(settings.db_path)
    client = TestClient(create_app(settings))
    assert client.get("/api/stats", params={"price_mode": 60}).status_code == 422
    assert client.get("/api/stats", params={"timeframe": "invalid"}).status_code == 422
