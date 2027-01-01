"""Tests for DSGVO-compliant OSM tile proxy and coordinate validation."""

from __future__ import annotations

import os
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.tile_proxy import tile_cache_path, validate_tile_coords

VALID_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4\x89"
    b"\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _make_settings(tmp_path: Path, *, ttl_days: int = 30) -> Settings:
    data_dir = tmp_path / "data"
    return Settings(
        data_dir=data_dir,
        db_path=data_dir / "sqlite.db",
        docs_dir=data_dir / "docs",
        tiles_dir=data_dir / "tiles",
        static_dir=tmp_path / "static",
        osm_tile_url_template="https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        osm_tile_user_agent="ZVG-Map-NRW-Test/1.0 (+https://example.invalid)",
        tile_cache_ttl_days=ttl_days,
        tile_request_timeout=5.0,
    )


def test_validate_tile_coords() -> None:
    validate_tile_coords(0, 0, 0)
    validate_tile_coords(10, 531, 340)
    validate_tile_coords(19, (1 << 19) - 1, (1 << 19) - 1)

    for z, x, y in [
        (-1, 0, 0),
        (20, 0, 0),
        (0, 1, 0),
        (0, 0, 1),
        (2, -1, 0),
        (2, 0, -1),
        (2, 4, 0),
        (2, 0, 4),
    ]:
        with pytest.raises(ValueError):
            validate_tile_coords(z, x, y)

    with pytest.raises(ValueError):
        validate_tile_coords(True, 0, 0)  # type: ignore[arg-type]


def test_tile_endpoint_rejects_invalid_coords(tmp_path: Path) -> None:
    app = create_app(_make_settings(tmp_path))
    client = TestClient(app)

    assert client.get("/api/tiles/20/0/0.png").status_code == 400
    assert client.get("/api/tiles/-1/0/0.png").status_code == 400
    assert client.get("/api/tiles/2/4/0.png").status_code == 400
    assert client.get("/api/tiles/2/0/4.png").status_code == 400


def test_tile_cache_miss_then_hit_and_no_header_leak(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    seen_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_requests.append(request)
        return httpx.Response(
            200,
            headers={"Content-Type": "image/png"},
            content=VALID_PNG,
        )

    app = create_app(settings)
    app.state.tile_transport = httpx.MockTransport(handler)
    client = TestClient(app)

    # Send sensitive client headers that must NEVER be forwarded to OSM
    client_headers = {
        "X-Forwarded-For": "203.0.113.42",
        "X-Real-IP": "198.51.100.7",
        "Cookie": "session=supersecret",
        "Authorization": "Bearer secret-token",
        "Referer": "https://private.example.local/admin",
        "User-Agent": "EvilClient/9.9",
    }

    r1 = client.get("/api/tiles/10/531/340.png", headers=client_headers)
    assert r1.status_code == 200
    assert r1.content == VALID_PNG
    assert r1.headers["x-tile-cache"] == "MISS"
    assert r1.headers["cache-control"] == "public, max-age=86400"
    assert r1.headers["content-type"] == "image/png"
    assert len(seen_requests) == 1

    upstream_headers = {k.lower(): v for k, v in seen_requests[0].headers.items()}
    assert upstream_headers["user-agent"] == settings.osm_tile_user_agent
    for forbidden in ("x-forwarded-for", "x-real-ip", "cookie", "authorization", "referer"):
        assert forbidden not in upstream_headers

    cached_file = tile_cache_path(settings.tiles_dir, 10, 531, 340)
    assert cached_file.is_file()
    assert list(cached_file.parent.glob("*.tmp")) == []

    # Second request must hit disk cache without calling upstream
    r2 = client.get("/api/tiles/10/531/340.png")
    assert r2.status_code == 200
    assert r2.content == VALID_PNG
    assert r2.headers["x-tile-cache"] == "HIT"
    assert r2.headers["cache-control"] == "public, max-age=86400"
    assert len(seen_requests) == 1


def test_tile_stale_fallback_and_non_image_rejection(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path, ttl_days=1)
    cached_file = tile_cache_path(settings.tiles_dir, 5, 16, 10)
    cached_file.parent.mkdir(parents=True, exist_ok=True)
    cached_file.write_bytes(VALID_PNG)
    old_time = time.time() - (2 * 86400)
    os.utime(cached_file, (old_time, old_time))

    def failing_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service unavailable")

    app = create_app(settings)
    app.state.tile_transport = httpx.MockTransport(failing_handler)
    client = TestClient(app)

    stale_resp = client.get("/api/tiles/5/16/10.png")
    assert stale_resp.status_code == 200
    assert stale_resp.content == VALID_PNG
    assert stale_resp.headers["x-tile-cache"] == "STALE"

    # Uncached tile with upstream HTML 200 response must be rejected and not cached
    def html_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"Content-Type": "text/html"},
            content=b"<html>blocked</html>",
        )

    app.state.tile_transport = httpx.MockTransport(html_handler)
    bad_resp = client.get("/api/tiles/5/16/11.png")
    assert bad_resp.status_code == 502
    assert not tile_cache_path(settings.tiles_dir, 5, 16, 11).exists()
