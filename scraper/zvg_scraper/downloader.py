"""Idempotent, atomic attachment downloader for zvg-portal.de documents."""

from __future__ import annotations

import logging
import mimetypes
import os
import re
import sqlite3
import time
from pathlib import Path

import httpx

from .config import DEFAULT_USER_AGENT
from .db import get_document, upsert_document
from .parser import ParsedDocument

logger = logging.getLogger(__name__)

_UMLAUT_MAP = str.maketrans(
    {
        "ä": "ae",
        "ö": "oe",
        "ü": "ue",
        "Ä": "Ae",
        "Ö": "Oe",
        "Ü": "Ue",
        "ß": "ss",
    }
)

_EXTENSION_MIME_FALLBACK = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".txt": "text/plain",
}


def sanitize_listing_id(listing_id: str) -> str:
    """Convert ``nw:169365`` into a safe directory name ``nw_169365``."""
    safe = listing_id.strip().replace(":", "_")
    safe = re.sub(r"[^a-zA-Z0-9._-]", "_", safe)
    safe = safe.strip("._-")
    return safe or "listing"


def sanitize_filename(filename: str, fallback: str = "document.bin", max_length: int = 120) -> str:
    """Sanitize an attachment filename to contain only ``[a-zA-Z0-9._-]``."""
    # Drop any directory components (POSIX or Windows separators)
    basename = filename.replace("\\", "/").split("/")[-1].strip()
    basename = basename.translate(_UMLAUT_MAP)
    basename = re.sub(r"[^a-zA-Z0-9._-]", "_", basename)
    basename = re.sub(r"_+", "_", basename)
    basename = re.sub(r"\.{2,}", ".", basename)
    basename = basename.strip("._-")

    if not basename:
        return fallback

    if len(basename) > max_length:
        root, ext = os.path.splitext(basename)
        ext = ext[:16]
        allowed_root = max(1, max_length - len(ext))
        basename = f"{root[:allowed_root].rstrip('._-')}{ext}"

    return basename or fallback


def detect_mime_type(content_type: str | None, filename: str) -> str:
    """Determine MIME type from HTTP Content-Type header or filename extension."""
    if content_type:
        header_mime = content_type.split(";", 1)[0].strip().lower()
        if header_mime and header_mime not in {"application/octet-stream", "binary/octet-stream"}:
            return header_mime

    ext = Path(filename).suffix.lower()
    if ext in _EXTENSION_MIME_FALLBACK:
        return _EXTENSION_MIME_FALLBACK[ext]

    guessed, _ = mimetypes.guess_type(filename)
    if guessed:
        return guessed

    if content_type:
        header_mime = content_type.split(";", 1)[0].strip().lower()
        if header_mime:
            return header_mime

    return "application/octet-stream"


class DocumentDownloader:
    """Downloads ZVG attachments idempotently using atomic temp-file renames."""

    def __init__(
        self,
        conn: sqlite3.Connection,
        docs_dir: Path | str,
        *,
        user_agent: str = DEFAULT_USER_AGENT,
        timeout: float = 30.0,
        request_delay: float = 0.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.conn = conn
        self.docs_dir = Path(docs_dir)
        self.request_delay = max(0.0, request_delay)
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout,
            headers={"User-Agent": user_agent},
            follow_redirects=True,
        )

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> DocumentDownloader:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _build_target_path(self, listing_id: str, doc: ParsedDocument) -> tuple[str, Path]:
        safe_listing_id = sanitize_listing_id(listing_id)
        safe_file_id = sanitize_filename(doc.file_id, fallback="file")
        safe_name = sanitize_filename(doc.original_filename, fallback="document.pdf")
        local_filename = f"{safe_file_id}_{safe_name}"

        docs_root = self.docs_dir.resolve()
        target_dir = (docs_root / safe_listing_id).resolve()
        if not target_dir.is_relative_to(docs_root):
            raise ValueError(f"Unsafe listing directory derived from {listing_id!r}")

        target_path = (target_dir / local_filename).resolve()
        if not target_path.is_relative_to(docs_root):
            raise ValueError(f"Unsafe target path derived from {doc.original_filename!r}")

        return local_filename, target_path

    def download_document(
        self,
        listing_id: str,
        doc: ParsedDocument,
        *,
        referer: str | None = None,
    ) -> bool:
        """Download a single attachment if missing locally or not yet indexed.

        Returns ``True`` when a new file was downloaded and persisted, or
        ``False`` when skipped (already downloaded) or on non-fatal download error.
        """
        safe_listing_id = sanitize_listing_id(listing_id)
        existing = get_document(self.conn, listing_id, doc.file_id)
        if existing is not None:
            existing_path = self.docs_dir / safe_listing_id / existing["local_filename"]
            if existing_path.is_file() and existing_path.stat().st_size > 0:
                return False

        local_filename, target_path = self._build_target_path(listing_id, doc)
        if self.request_delay > 0:
            time.sleep(self.request_delay)

        tmp_path = target_path.with_name(f".{local_filename}.tmp")
        req_headers = {"Referer": referer} if referer else {}
        try:
            response = self._client.get(
                doc.download_url,
                headers=req_headers,
                follow_redirects=True,
            )
            response.raise_for_status()
            content = response.content
            if not content or content.strip().lower() == b"error":
                logger.warning(
                    "Skipping invalid/error attachment for %s file_id=%s (len=%d)",
                    listing_id,
                    doc.file_id,
                    len(content),
                )
                return False

            target_path.parent.mkdir(parents=True, exist_ok=True)
            with tmp_path.open("wb") as fh:
                fh.write(content)
                fh.flush()
            os.replace(tmp_path, target_path)
        except httpx.HTTPError as exc:
            logger.warning(
                "Failed downloading attachment %s (listing=%s): %s",
                doc.download_url,
                listing_id,
                exc,
            )
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            return False
        except OSError as exc:
            logger.error("Failed writing attachment %s: %s", target_path, exc)
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            return False

        mime_type = detect_mime_type(
            response.headers.get("Content-Type"),
            doc.original_filename or local_filename,
        )
        upsert_document(
            self.conn,
            listing_id=listing_id,
            file_id=doc.file_id,
            doc_type=doc.doc_type,
            original_filename=doc.original_filename,
            local_filename=local_filename,
            mime_type=mime_type,
            size_bytes=len(content),
        )
        return True
