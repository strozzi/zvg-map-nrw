"""Unit tests for the idempotent document downloader."""

from __future__ import annotations

import re
from pathlib import Path

import httpx

from zvg_scraper.db import connect_db, upsert_listing
from zvg_scraper.downloader import (
    DocumentDownloader,
    detect_mime_type,
    sanitize_filename,
    sanitize_listing_id,
)
from zvg_scraper.parser import ParsedDocument, ParsedListing


def _seed_listing(conn, listing_id: str = "nw:169365") -> None:
    land_abk, zvg_id = listing_id.split(":", 1)
    upsert_listing(
        conn,
        ParsedListing(
            id=listing_id,
            zvg_id=zvg_id,
            land_abk=land_abk,
            amtsgericht="Viersen",
            aktenzeichen="0022 K 0018/2024",
            source_url=f"https://www.zvg-portal.de/index.php?button=showZvg&zvg_id={zvg_id}&land_abk={land_abk}",
        ),
    )


def test_sanitize_filename_and_listing_id() -> None:
    assert sanitize_listing_id("nw:169365") == "nw_169365"
    assert sanitize_listing_id("../../evil:1") == "evil_1"

    unsafe = "../../Amtliche Bekanntmachung (Kölner Straße)!.pdf"
    cleaned = sanitize_filename(unsafe)
    assert "/" not in cleaned
    assert "\\" not in cleaned
    assert ".." not in cleaned
    assert re.fullmatch(r"[a-zA-Z0-9._-]+", cleaned)
    assert cleaned.endswith(".pdf")
    assert "Koelner_Strasse" in cleaned


def test_detect_mime_type() -> None:
    assert detect_mime_type("application/pdf; charset=binary", "file.bin") == "application/pdf"
    assert detect_mime_type("application/octet-stream", "foto.jpg") == "image/jpeg"
    assert detect_mime_type(None, "bild.png") == "image/png"
    assert detect_mime_type(None, "unknown.zvgunknown") == "application/octet-stream"


def test_downloader_atomic_and_idempotent(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    docs_dir = tmp_path / "docs"
    _seed_listing(conn, "nw:169365")
    requests_seen = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal requests_seen
        requests_seen += 1
        return httpx.Response(
            200,
            content=b"%PDF-1.4 sample content",
            headers={"Content-Type": "application/pdf"},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        downloader = DocumentDownloader(conn, docs_dir, client=client)
        doc = ParsedDocument(
            file_id="381617",
            zvg_id="169365",
            land_abk="nw",
            doc_type="bekanntmachung",
            original_filename="../Amtliche Bekanntmachung (Köln).pdf",
            download_url="https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=169365",
        )

        # First call downloads file and stores DB record
        downloaded_first = downloader.download_document("nw:169365", doc)
        assert downloaded_first is True
        assert requests_seen == 1

        row = conn.execute(
            "SELECT * FROM documents WHERE listing_id = ? AND file_id = ?",
            ("nw:169365", "381617"),
        ).fetchone()
        assert row is not None
        assert row["mime_type"] == "application/pdf"
        assert row["size_bytes"] == len(b"%PDF-1.4 sample content")
        saved_path = docs_dir / "nw_169365" / row["local_filename"]
        assert saved_path.is_file()
        assert not saved_path.with_name(f".{row['local_filename']}.tmp").exists()

        # Second call skips download because file exists and DB row exists
        downloaded_second = downloader.download_document("nw:169365", doc)
        assert downloaded_second is False
        assert requests_seen == 1
    finally:
        client.close()
        conn.close()


def test_downloader_sends_referer_and_rejects_error_body(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    docs_dir = tmp_path / "docs"
    _seed_listing(conn, "nw:169365")
    captured_referers: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_referers.append(request.headers.get("referer"))
        if "file_id=bad" in str(request.url):
            return httpx.Response(200, content=b"error", headers={"Content-Type": "text/html"})
        return httpx.Response(
            200,
            content=b"%PDF-1.7 real",
            headers={"Content-Type": "application/pdf"},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    try:
        downloader = DocumentDownloader(conn, docs_dir, client=client)
        referer_url = "https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=169365&land_abk=nw"

        bad_doc = ParsedDocument(
            file_id="bad",
            zvg_id="169365",
            land_abk="nw",
            doc_type="bekanntmachung",
            original_filename="bad.pdf",
            download_url="https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=bad&zvg_id=169365",
        )
        assert downloader.download_document("nw:169365", bad_doc, referer=referer_url) is False
        assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0

        good_doc = ParsedDocument(
            file_id="good",
            zvg_id="169365",
            land_abk="nw",
            doc_type="bekanntmachung",
            original_filename="good.pdf",
            download_url="https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=good&zvg_id=169365",
        )
        assert downloader.download_document("nw:169365", good_doc, referer=referer_url) is True
        assert captured_referers == [referer_url, referer_url]
    finally:
        client.close()
        conn.close()

