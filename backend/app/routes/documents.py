"""Stateless, zero-disk on-demand streaming proxy for zvg-portal.de attachments."""

from __future__ import annotations

import mimetypes
import posixpath
import re
from collections.abc import AsyncIterator
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from ..config import Settings, load_settings
from ..db import get_document_proxy_target

router = APIRouter(prefix="/api", tags=["documents"])

ALLOWED_HOSTS = frozenset({"www.zvg-portal.de", "zvg-portal.de"})
FALLBACK_REFERER = "https://www.zvg-portal.de/index.php?button=Termine+suchen"
DOCUMENT_REQUEST_TIMEOUT = 20.0
_IGNORED_UPSTREAM_TYPES = frozenset(
    {"text/html", "text/plain", "application/octet-stream", ""}
)
_EXT_BY_MIME: dict[str, str] = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
}
_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


def _validate_document_url(raw_url: str) -> str:
    clean_url = raw_url.strip()
    parsed = urlparse(clean_url)
    if (
        parsed.scheme != "https"
        or (parsed.hostname or "").lower() not in ALLOWED_HOSTS
        or parsed.path != "/index.php"
        or parse_qs(parsed.query).get("button") != ["showAnhang"]
    ):
        raise HTTPException(status_code=400, detail="Ungültige Dokument-URL")
    return clean_url


def _safe_referer(raw_referer: str | None) -> str:
    if not raw_referer:
        return FALLBACK_REFERER
    clean = raw_referer.strip()
    parsed = urlparse(clean)
    if parsed.scheme == "https" and (parsed.hostname or "").lower() in ALLOWED_HOSTS:
        return clean
    return FALLBACK_REFERER


def _sniff_media_type(
    first_chunk: bytes,
    upstream_content_type: str | None,
    original_filename: str,
) -> str:
    if first_chunk.startswith(b"%PDF-"):
        return "application/pdf"
    if first_chunk.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if first_chunk.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if first_chunk.startswith(b"GIF8"):
        return "image/gif"
    if len(first_chunk) >= 12 and first_chunk[:4] == b"RIFF" and first_chunk[8:12] == b"WEBP":
        return "image/webp"

    if upstream_content_type:
        base_type = upstream_content_type.split(";", 1)[0].strip().lower()
        if base_type not in _IGNORED_UPSTREAM_TYPES:
            return base_type

    guessed, _ = mimetypes.guess_type(original_filename)
    if guessed:
        return guessed

    return "application/octet-stream"


def _sanitize_filename(original_filename: str, doc_id: int, media_type: str) -> str:
    raw_name = (original_filename or "").replace("\\", "/")
    base = posixpath.basename(raw_name).strip()
    base = base.replace('"', "").replace("\r", "").replace("\n", "")
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    if not cleaned:
        cleaned = f"dokument_{doc_id}"

    expected_ext = _EXT_BY_MIME.get(media_type)
    if expected_ext and "." not in cleaned:
        cleaned = f"{cleaned}{expected_ext}"
    return cleaned


@router.get("/documents/{doc_id}")
async def stream_document(request: Request, doc_id: int) -> StreamingResponse:
    """Stream an official attachment live from zvg-portal.de without disk storage."""
    settings = _get_settings(request)
    target = get_document_proxy_target(settings.db_path, doc_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Dokument nicht gefunden")

    upstream_url = _validate_document_url(target.external_url)
    referer_url = _safe_referer(target.referer_url)

    # Privacy: send ONLY User-Agent and zvg-portal.de Referer (no client headers/cookies/IP).
    upstream_headers = {
        "User-Agent": settings.osm_tile_user_agent,
        "Referer": referer_url,
    }
    transport = getattr(request.app.state, "doc_transport", None)
    client = httpx.AsyncClient(
        timeout=DOCUMENT_REQUEST_TIMEOUT,
        follow_redirects=False,
        transport=transport,
    )
    stream_cm = client.stream("GET", upstream_url, headers=upstream_headers)

    try:
        resp = await stream_cm.__aenter__()
    except httpx.HTTPError as exc:
        await client.aclose()
        raise HTTPException(
            status_code=502,
            detail="Dokument konnte nicht von zvg-portal.de geladen werden.",
        ) from exc

    async def _close_upstream() -> None:
        try:
            await stream_cm.__aexit__(None, None, None)
        finally:
            await client.aclose()

    if resp.status_code != 200:
        await _close_upstream()
        raise HTTPException(
            status_code=502,
            detail="Dokument konnte nicht von zvg-portal.de geladen werden.",
        )

    aiter = resp.aiter_bytes()
    try:
        first_chunk = await anext(aiter, b"")
    except httpx.HTTPError as exc:
        await _close_upstream()
        raise HTTPException(
            status_code=502,
            detail="Dokument konnte nicht von zvg-portal.de geladen werden.",
        ) from exc

    if not first_chunk or first_chunk.strip().lower() == b"error":
        await _close_upstream()
        raise HTTPException(
            status_code=502,
            detail="Dokument konnte nicht von zvg-portal.de geladen werden.",
        )

    media_type = _sniff_media_type(
        first_chunk,
        resp.headers.get("content-type"),
        target.original_filename,
    )
    safe_filename = _sanitize_filename(target.original_filename, doc_id, media_type)

    async def body_stream() -> AsyncIterator[bytes]:
        try:
            yield first_chunk
            async for chunk in aiter:
                if chunk:
                    yield chunk
        finally:
            await _close_upstream()

    return StreamingResponse(
        body_stream(),
        media_type=media_type,
        headers={
            "Content-Disposition": f'inline; filename="{safe_filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=300",
            "Referrer-Policy": "no-referrer",
        },
    )
