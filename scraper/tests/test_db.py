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
            local_filename="555_test.pdf",
            mime_type="application/pdf",
            size_bytes=1234,
        )
        assert has_document(conn, "nw:100", "555")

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
            docs_downloaded=5,
            geocoded_ok=7,
        )
        run = conn.execute("SELECT * FROM scrape_runs WHERE id = ?", (run_id,)).fetchone()
        assert run["states"] == "nw,he"
        assert run["status"] == "completed"
        assert run["items_found"] == 10
        assert run["items_inserted"] == 8
        assert run["items_updated"] == 2
        assert run["items_cancelled"] == 1
        assert run["docs_downloaded"] == 5
        assert run["geocoded_ok"] == 7
        assert run["finished_at"] is not None
    finally:
        conn.close()
