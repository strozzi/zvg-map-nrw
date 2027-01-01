"""Tests for the stateless zero-disk zvg-portal.de document streaming proxy."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_SQL = (REPO_ROOT / "shared" / "schema.sql").read_text(encoding="utf-8")

SAMPLE_PDF = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
SAMPLE_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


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
        osm_tile_user_agent="ZVG-Map-NRW-Test/1.0 (+https://example.invalid)",
        tile_cache_ttl_days=30,
        tile_request_timeout=5.0,
    )


def _seed_documents(db_path: Path) -> dict[str, int]:
    conn = sqlite3.connect(db_path)
    conn.executescript(SCHEMA_SQL)
    conn.execute(
        """
        INSERT INTO listings (
            id, zvg_id, land_abk, amtsgericht, aktenzeichen, objektart_kategorie,
            status, source_url, geocode_status, first_seen_at, updated_at, last_seen_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "nw:1001",
            "1001",
            "nw",
            "Viersen",
            "0022 K 0018/ 2024",
            "einfamilienhaus",
            "active",
            "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1001&land_abk=nw",
            "ok",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
            "2027-01-01T08:00:00Z",
        ),
    )

    rows = {
        "pdf": (
            "nw:1001",
            "381617",
            "bekanntmachung",
            "Amtliche Bekanntmachung",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=1001",
            "74.36 kB",
            "2027-01-01T08:00:00Z",
        ),
        "jpeg": (
            "nw:1001",
            "381618",
            "foto",
            "Frontansicht",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381618&zvg_id=1001",
            "12.00 kB",
            "2027-01-01T08:00:00Z",
        ),
        "error": (
            "nw:1001",
            "381619",
            "gutachten",
            "Gutachten.pdf",
            "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381619&zvg_id=1001",
            "100 kB",
            "2027-01-01T08:00:00Z",
        ),
        "ssrf": (
            "nw:1001",
            "999999",
            "sonstiges",
            "evil.pdf",
            "http://169.254.169.254/latest/meta-data/",
            None,
            "2027-01-01T08:00:00Z",
        ),
    }

    ids: dict[str, int] = {}
    for key, values in rows.items():
        cur = conn.execute(
            """
            INSERT INTO documents (
                listing_id, file_id, doc_type, original_filename, external_url,
                size_label, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            values,
        )
        ids[key] = int(cur.lastrowid)

    conn.commit()
    conn.close()
    return ids


def test_stream_pdf_sets_referer_strips_client_headers_and_writes_no_files(
    tmp_path: Path,
) -> None:
    settings = _make_settings(tmp_path)
    ids = _seed_documents(settings.db_path)
    seen_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        return httpx.Response(
            200,
            headers={"Content-Type": "application/octet-stream"},
            content=SAMPLE_PDF,
        )

    app = create_app(settings)
    app.state.doc_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    res = client.get(
        f"/api/documents/{ids['pdf']}",
        headers={
            "Cookie": "session=secret",
            "X-Forwarded-For": "203.0.113.42",
            "X-Real-IP": "198.51.100.7",
        },
    )

    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.headers["content-disposition"] == 'inline; filename="Amtliche_Bekanntmachung.pdf"'
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["referrer-policy"] == "no-referrer"
    assert res.headers["cache-control"] == "private, max-age=300"
    assert res.content == SAMPLE_PDF

    assert len(seen_requests) == 1
    req = seen_requests[0]
    assert req.headers["referer"] == (
        "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=1001&land_abk=nw"
    )
    assert req.headers["user-agent"] == settings.osm_tile_user_agent
    assert "cookie" not in req.headers
    assert "x-forwarded-for" not in req.headers
    assert "x-real-ip" not in req.headers

    # Zero disk storage: no docs/ directory or downloaded file created
    assert not (settings.data_dir / "docs").exists()
    assert list(settings.tiles_dir.iterdir()) == []


def test_stream_jpeg_sniffs_content_type(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    ids = _seed_documents(settings.db_path)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"Content-Type": "text/plain"}, content=SAMPLE_JPEG)

    app = create_app(settings)
    app.state.doc_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    res = client.get(f"/api/documents/{ids['jpeg']}")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("image/jpeg")
    assert res.headers["content-disposition"] == 'inline; filename="Frontansicht.jpg"'
    assert res.content == SAMPLE_JPEG


def test_stream_upstream_error_returns_502(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    ids = _seed_documents(settings.db_path)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={"Content-Type": "text/html"}, content=b"error")

    app = create_app(settings)
    app.state.doc_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    res = client.get(f"/api/documents/{ids['error']}")
    assert res.status_code == 502


def test_stream_missing_doc_returns_404(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    _seed_documents(settings.db_path)
    client = TestClient(create_app(settings))

    assert client.get("/api/documents/999999").status_code == 404


def test_stream_rejects_non_zvg_portal_url_ssrf(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    ids = _seed_documents(settings.db_path)
    called = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, content=SAMPLE_PDF)

    app = create_app(settings)
    app.state.doc_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    res = client.get(f"/api/documents/{ids['ssrf']}")
    assert res.status_code == 400
    assert called is False
