"""Unit tests for SQLite persistence layer."""

from __future__ import annotations

from pathlib import Path

from zvg_scraper.db import (
    cancel_unseen_listings,
    connect_db,
    finish_scrape_run,
    get_geocode_cache,
    get_listing_geocode_state,
    has_document,
    set_geocode_cache,
    start_scrape_run,
    update_listing_geocode,
    upsert_document,
    upsert_listing,
)
from zvg_scraper.parser import ParsedListing


def _make_listing(
    zvg_id: str,
    *,
    land_abk: str = "nw",
    adresse: str = "Rahserfeld 11c, 41747 Viersen",
    strasse: str = "Rahserfeld 11c",
    plz: str = "41747",
    ort: str = "Viersen",
    verkehrswert_eur: float = 439000.0,
    status: str = "active",
) -> ParsedListing:
    return ParsedListing(
        id=f"{land_abk}:{zvg_id}",
        zvg_id=zvg_id,
        land_abk=land_abk,
        amtsgericht="Viersen",
        aktenzeichen=f"0022 K {zvg_id}/2024",
        objektart_raw="Einfamilienhaus",
        objektart_kategorie="einfamilienhaus",
        adresse=adresse,
        strasse=strasse,
        plz=plz,
        ort=ort,
        verkehrswert_eur=verkehrswert_eur,
        status=status,
        source_url=f"https://www.zvg-portal.de/index.php?button=showZvg&zvg_id={zvg_id}&land_abk={land_abk}",
    )


def test_upsert_idempotency_and_geocode_preservation(tmp_path: Path) -> None:
    db_path = tmp_path / "sqlite.db"
    conn = connect_db(db_path)
    try:
        journal_mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        assert str(journal_mode).lower() == "wal"

        item = _make_listing("169365")
        action1, id1 = upsert_listing(conn, item, now="2027-01-01T10:00:00Z")
        assert (action1, id1) == ("inserted", "nw:169365")

        update_listing_geocode(conn, "nw:169365", 51.263, 6.391, "ok")

        # Re-upsert same address with updated value: coordinates MUST be preserved
        updated_item = _make_listing("169365", verkehrswert_eur=450000.0)
        action2, id2 = upsert_listing(conn, updated_item, now="2027-01-02T10:00:00Z")
        assert (action2, id2) == ("updated", "nw:169365")

        geo = get_listing_geocode_state(conn, "nw:169365")
        assert geo == {"lat": 51.263, "lon": 6.391, "geocode_status": "ok"}

        row = conn.execute(
            "SELECT verkehrswert_eur, first_seen_at, updated_at, last_seen_at FROM listings WHERE id = ?",
            ("nw:169365",),
        ).fetchone()
        assert row["verkehrswert_eur"] == 450000.0
        assert row["first_seen_at"] == "2027-01-01T10:00:00Z"
        assert row["updated_at"] == "2027-01-02T10:00:00Z"

        # Address changed: geocode should reset to pending
        moved_item = _make_listing(
            "169365",
            adresse="Neue Str. 5, 50667 Köln",
            strasse="Neue Str. 5",
            plz="50667",
            ort="Köln",
        )
        upsert_listing(conn, moved_item, now="2027-01-03T10:00:00Z")
        geo_after_move = get_listing_geocode_state(conn, "nw:169365")
        assert geo_after_move == {"lat": None, "lon": None, "geocode_status": "pending"}
    finally:
        conn.close()


def test_cancel_unseen_listings_scoped_by_state(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    try:
        upsert_listing(conn, _make_listing("1", land_abk="nw"))
        upsert_listing(conn, _make_listing("2", land_abk="nw"))
        upsert_listing(conn, _make_listing("3", land_abk="he"))

        cancelled = cancel_unseen_listings(conn, "nw", seen_ids={"nw:1"}, now="2027-01-05T00:00:00Z")
        assert cancelled == 1

        statuses = {
            row["id"]: row["status"]
            for row in conn.execute("SELECT id, status FROM listings").fetchall()
        }
        assert statuses == {"nw:1": "active", "nw:2": "cancelled", "he:3": "active"}
    finally:
        conn.close()


def test_documents_geocode_cache_and_scrape_runs(tmp_path: Path) -> None:
    conn = connect_db(tmp_path / "sqlite.db")
    try:
        upsert_listing(conn, _make_listing("100"))
        assert not has_document(conn, "nw:100", "555")
        upsert_document(
            conn,
            listing_id="nw:100",
            file_id="555",
            doc_type="bekanntmachung",
            original_filename="test.pdf",
            external_url="https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=555&zvg_id=100",
            size_label="74.36 kB",
        )
        assert has_document(conn, "nw:100", "555")
        doc_row = conn.execute(
            "SELECT external_url, size_label FROM documents WHERE listing_id = ? AND file_id = ?",
            ("nw:100", "555"),
        ).fetchone()
        assert doc_row["external_url"].startswith("https://www.zvg-portal.de/")
        assert doc_row["size_label"] == "74.36 kB"

        set_geocode_cache(
            conn,
            query_hash="abc123",
            query_text="rahserfeld 11c, 41747 viersen, deutschland",
            lat=51.263,
            lon=6.391,
            display_name="Viersen, NRW",
            status="ok",
        )
        cached = get_geocode_cache(conn, "abc123")
        assert cached is not None
        assert cached["lat"] == 51.263
        assert cached["status"] == "ok"

        run_id = start_scrape_run(conn, ["nw", "he"])
        finish_scrape_run(
            conn,
            run_id,
            status="completed",
            items_found=10,
            items_inserted=8,
            items_updated=2,
            items_cancelled=1,
            docs_indexed=5,
            geocoded_ok=7,
        )
        run = conn.execute("SELECT * FROM scrape_runs WHERE id = ?", (run_id,)).fetchone()
        assert run["states"] == "nw,he"
        assert run["status"] == "completed"
        assert run["items_found"] == 10
        assert run["items_inserted"] == 8
        assert run["items_updated"] == 2
        assert run["items_cancelled"] == 1
        assert run["docs_indexed"] == 5
        assert run["geocoded_ok"] == 7
        assert run["finished_at"] is not None
    finally:
        conn.close()


def test_legacy_schema_auto_migration(tmp_path: Path) -> None:
    import sqlite3

    db_path = tmp_path / "legacy.db"
    raw = sqlite3.connect(str(db_path))
    raw.executescript(
        """
        CREATE TABLE listings (
            id TEXT PRIMARY KEY,
            zvg_id TEXT NOT NULL,
            land_abk TEXT NOT NULL,
            amtsgericht TEXT NOT NULL,
            aktenzeichen TEXT NOT NULL,
            objektart_kategorie TEXT NOT NULL DEFAULT 'sonstiges',
            verkehrswert_eur REAL,
            termin_iso TEXT,
            status TEXT NOT NULL DEFAULT 'active',
            lat REAL,
            lon REAL,
            source_url TEXT NOT NULL,
            first_seen_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL
        );
        INSERT INTO listings (id, zvg_id, land_abk, amtsgericht, aktenzeichen, source_url, first_seen_at, updated_at, last_seen_at)
        VALUES ('nw:169365', '169365', 'nw', 'Viersen', '22 K 18/24', 'https://www.zvg-portal.de/index.php?button=showZvg&zvg_id=169365&land_abk=nw', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z');
        CREATE TABLE documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            listing_id TEXT NOT NULL,
            file_id TEXT NOT NULL,
            doc_type TEXT NOT NULL DEFAULT 'sonstiges',
            original_filename TEXT NOT NULL,
            local_filename TEXT NOT NULL,
            mime_type TEXT,
            size_bytes INTEGER,
            downloaded_at TEXT NOT NULL,
            UNIQUE(listing_id, file_id)
        );
        INSERT INTO documents (listing_id, file_id, doc_type, original_filename, local_filename, mime_type, size_bytes, downloaded_at)
        VALUES ('nw:169365', '381617', 'bekanntmachung', 'Bekanntmachung.pdf', '381617_Bekanntmachung.pdf', 'application/pdf', 76144, '2027-01-01T00:00:00Z');
        CREATE TABLE scrape_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at TEXT NOT NULL,
            finished_at TEXT,
            states TEXT NOT NULL,
            items_found INTEGER NOT NULL DEFAULT 0,
            items_inserted INTEGER NOT NULL DEFAULT 0,
            items_updated INTEGER NOT NULL DEFAULT 0,
            items_cancelled INTEGER NOT NULL DEFAULT 0,
            docs_downloaded INTEGER NOT NULL DEFAULT 0,
            geocoded_ok INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'running',
            error_message TEXT
        );
        INSERT INTO scrape_runs (started_at, states, docs_downloaded, status) VALUES ('2027-01-01T00:00:00Z', 'nw', 3, 'completed');
        """
    )
    raw.commit()
    raw.close()

    conn = connect_db(db_path)
    try:
        doc = conn.execute("SELECT * FROM documents WHERE listing_id = 'nw:169365'").fetchone()
        assert doc["external_url"] == "https://www.zvg-portal.de/index.php?button=showAnhang&land_abk=nw&file_id=381617&zvg_id=169365"
        assert doc["size_label"] == "74.36 kB"
        run = conn.execute("SELECT docs_indexed FROM scrape_runs").fetchone()
        assert run["docs_indexed"] == 3
    finally:
        conn.close()

