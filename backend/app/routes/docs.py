"""Document delivery endpoint with strict path-traversal protection."""

from __future__ import annotations

import mimetypes
import re
from pathlib import Path
from urllib.parse import quote, unquote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from ..config import Settings, load_settings

router = APIRouter(prefix="/api", tags=["documents"])

_FALLBACK_MIME_TYPES: dict[str, str] = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".txt": "text/plain; charset=utf-8",
}

_SAFE_HEADER_FILENAME_RE = re.compile(r'["\\\r\n]')


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


def _validate_segment(segment: str) -> None:
    """Reject traversal tokens, path separators, and null bytes (including encoded variants)."""
    decoded = unquote(segment)
    for value in (segment, decoded):
        if (
            not value
            or value in (".", "..")
            or "/" in value
            or "\\" in value
            or "\x00" in value
            or ".." in value
        ):
            raise HTTPException(status_code=400, detail="Invalid document path")


def _detect_mime_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in _FALLBACK_MIME_TYPES:
        return _FALLBACK_MIME_TYPES[ext]
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def _build_content_disposition(filename: str) -> str:
    cleaned = _SAFE_HEADER_FILENAME_RE.sub("_", filename)
    ascii_fallback = cleaned.encode("ascii", "replace").decode("ascii")
    if ascii_fallback == cleaned:
        return f'inline; filename="{ascii_fallback}"'
    return f"inline; filename=\"{ascii_fallback}\"; filename*=UTF-8''{quote(cleaned, safe='')}"


@router.get("/docs/{listing_dir}/{filename}")
def serve_document(request: Request, listing_dir: str, filename: str) -> FileResponse:
    """Serve locally stored PDFs and images inline with strict traversal protection."""
    _validate_segment(listing_dir)
    _validate_segment(filename)

    settings = _get_settings(request)
    docs_root = settings.docs_dir.resolve()
    if not docs_root.is_dir():
        raise HTTPException(status_code=404, detail="Document not found")

    dir_candidate = docs_root / listing_dir
    file_candidate = dir_candidate / filename

    # Reject symlink escapes outside DOCS_DIR (directory or file level).
    resolved_dir = dir_candidate.resolve(strict=False)
    resolved_file = file_candidate.resolve(strict=False)
    if not resolved_dir.is_relative_to(docs_root) or not resolved_file.is_relative_to(docs_root):
        raise HTTPException(status_code=403, detail="Access denied")

    if not resolved_file.exists() or not resolved_file.is_file():
        raise HTTPException(status_code=404, detail="Document not found")

    mime_type = _detect_mime_type(resolved_file)
    headers = {
        "Content-Disposition": _build_content_disposition(resolved_file.name),
        "X-Content-Type-Options": "nosniff",
    }
    return FileResponse(path=resolved_file, media_type=mime_type, headers=headers)
