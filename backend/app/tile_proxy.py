"""DSGVO-compliant OpenStreetMap tile proxy with atomic disk caching and TTL."""

from __future__ import annotations

import os
import tempfile
import time
from pathlib import Path

import httpx

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_ZOOM = 19


class TileUpstreamError(RuntimeError):
    """Raised when an upstream tile cannot be fetched and no stale cache exists."""


def validate_tile_coords(z: int, x: int, y: int) -> None:
    """Validate Web Mercator tile coordinates (0 <= z <= 19, 0 <= x, y < 2**z)."""
    if isinstance(z, bool) or isinstance(x, bool) or isinstance(y, bool):
        raise ValueError("Tile coordinates must be integers")
    if z < 0 or z > MAX_ZOOM:
        raise ValueError(f"Zoom level {z} out of range (0..{MAX_ZOOM})")
    limit = 1 << z
    if x < 0 or x >= limit:
        raise ValueError(f"Tile x={x} out of range (0..{limit - 1}) for z={z}")
    if y < 0 or y >= limit:
        raise ValueError(f"Tile y={y} out of range (0..{limit - 1}) for z={z}")


def _is_valid_image(content: bytes, content_type: str | None) -> bool:
    if not content:
        return False
    if content.startswith(PNG_MAGIC):
        return True
    if content_type:
        media = content_type.split(";", 1)[0].strip().lower()
        return media.startswith("image/")
    return False


def _write_atomic(target: Path, data: bytes) -> None:
    """Write bytes atomically using a temp file in the same directory and os.replace."""
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        dir=str(target.parent), prefix=f".{target.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def tile_cache_path(tiles_dir: Path, z: int, x: int, y: int) -> Path:
    """Return the disk cache path for a tile."""
    return tiles_dir / str(z) / str(x) / f"{y}.png"


async def fetch_tile(
    z: int,
    x: int,
    y: int,
    *,
    tiles_dir: Path,
    url_template: str,
    user_agent: str,
    ttl_days: int = 30,
    timeout: float = 10.0,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[bytes, str]:
    """Retrieve a tile from disk cache or fetch it server-side from OSM.

    Never forwards client IPs or browser headers to the upstream tile server.
    Returns (content, cache_status) where cache_status is 'HIT', 'MISS', or 'STALE'.
    """
    validate_tile_coords(z, x, y)

    cache_file = tile_cache_path(tiles_dir, z, x, y)
    ttl_seconds = max(0, ttl_days) * 86400
    stale_bytes: bytes | None = None

    if cache_file.is_file():
        age = time.time() - cache_file.stat().st_mtime
        cached = cache_file.read_bytes()
        if cached and age < ttl_seconds:
            return cached, "HIT"
        if cached:
            stale_bytes = cached

    url = url_template.format(z=z, x=x, y=y)
    # Intentionally send ONLY a service User-Agent and Accept header (no IP/cookie/referer leakage).
    headers = {
        "User-Agent": user_agent,
        "Accept": "image/png,image/*;q=0.8",
    }

    try:
        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            transport=transport,
        ) as client:
            response = await client.get(url, headers=headers)

        if response.status_code != 200:
            raise TileUpstreamError(f"Upstream tile server returned HTTP {response.status_code}")

        content_type = response.headers.get("content-type")
        if not _is_valid_image(response.content, content_type):
            raise TileUpstreamError("Upstream response is not a valid image")

        _write_atomic(cache_file, response.content)
        return response.content, "MISS"
    except (httpx.HTTPError, TileUpstreamError) as exc:
        if stale_bytes is not None:
            return stale_bytes, "STALE"
        if isinstance(exc, TileUpstreamError):
            raise
        raise TileUpstreamError(f"Failed to fetch tile from upstream: {exc}") from exc
