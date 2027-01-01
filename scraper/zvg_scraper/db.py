"""SQLite persistence layer (WAL mode) for ZVG-Map NRW scraper."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import find_schema_path
from .parser import ParsedListing


def utc_now_iso() -> str:
    """Return the current UTC timestamp formatted as ISO-8601 with trailing Z."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def init_schema(conn: sqlite3.Connection, schema_path: Path | None = None) -> None:
    """Initialize database tables and indexes from ``shared/schema.sql``."""
    resolved = find_schema_path(schema_path)
    if not resolved.is_file():
        raise FileNotFoundError(f"SQLite schema file not found: {resolved}")
    sql = resolved.read_text(encoding="utf-8")
    conn.executescript(sql)
    # Re-apply pragmas after executescript for this connection
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.commit()


def connect_db(db_path: Path | str, schema_path: Path | None = None) -> sqlite3.Connection:
    """Open a WAL-enabled SQLite connection and ensure the schema exists."""
    path = Path(db_path)
    if str(path) != ":memory:":
        path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 30000;")
    init_schema(conn, schema_path=schema_path)
    return conn


def has_listings(conn: sqlite3.Connection) -> bool:
    """Return True if the ``listings`` table contains at least one row."""
    row = conn.execute("SELECT 1 FROM listings LIMIT 1").fetchone()
    return row is not None


def _norm_addr_part(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(str(value).strip().lower().split())


def _item_to_dict(item: ParsedListing | Mapping[str, Any]) -> dict[str, Any]:
    if isinstance(item, ParsedListing):
        return item.to_db_dict()
    return dict(item)


def upsert_listing(
    conn: sqlite3.Connection,
    item: ParsedListing | Mapping[str, Any],
    *,
    now: str | None = None,
) -> tuple[str, str]:
    """Insert or update a listing without clobbering valid geocodes.

    Existing ``lat``, ``lon``, and ``geocode_status`` are preserved whenever
    the normalized address fields have not changed. If the address changed, the
    geocode state is reset to ``pending`` so the geocoder re-resolves it.
    """
    data = _item_to_dict(item)
    land_abk = str(data["land_abk"]).strip().lower()
    zvg_id = str(data["zvg_id"]).strip()
    listing_id = str(data.get("id") or f"{land_abk}:{zvg_id}")
    timestamp = now or utc_now_iso()

    existing = conn.execute(
        """
        SELECT adresse, strasse, plz, ort, lat, lon, geocode_status
        FROM listings
        WHERE id = ?
        """,
        (listing_id,),
    ).fetchone()

    values = {
        "id": listing_id,
        "zvg_id": zvg_id,
        "land_abk": land_abk,
        "amtsgericht": data.get("amtsgericht") or "Unbekannt",
        "aktenzeichen": data.get("aktenzeichen") or "Unbekannt",
        "art_der_versteigerung": data.get("art_der_versteigerung"),
        "grundbuch": data.get("grundbuch"),
        "objekt_lage_raw": data.get("objekt_lage_raw"),
        "objektart_raw": data.get("objektart_raw"),
        "objektart_kategorie": data.get("objektart_kategorie") or "sonstiges",
        "beschreibung": data.get("beschreibung"),
        "adresse": data.get("adresse"),
        "strasse": data.get("strasse"),
        "plz": data.get("plz"),
        "ort": data.get("ort"),
        "verkehrswert_eur": data.get("verkehrswert_eur"),
        "verkehrswert_raw": data.get("verkehrswert_raw"),
        "termin_iso": data.get("termin_iso"),
        "termin_raw": data.get("termin_raw"),
        "ort_der_versteigerung": data.get("ort_der_versteigerung"),
        "hinweis": data.get("hinweis"),
        "wertgrenzen_weggefallen": int(bool(data.get("wertgrenzen_weggefallen", 0))),
        "status": data.get("status") or "active",
        "source_url": data.get("source_url") or "",
        "portal_updated_at": data.get("portal_updated_at"),
    }

    if existing is None:
        conn.execute(
            """
            INSERT INTO listings (
                id, zvg_id, land_abk, amtsgericht, aktenzeichen,
                art_der_versteigerung, grundbuch, objekt_lage_raw, objektart_raw,
                objektart_kategorie, beschreibung, adresse, strasse, plz, ort,
                verkehrswert_eur, verkehrswert_raw, termin_iso, termin_raw,
                ort_der_versteigerung, hinweis, wertgrenzen_weggefallen,
                status, source_url, portal_updated_at,
                lat, lon, geocode_status,
                first_seen_at, updated_at, last_seen_at
            ) VALUES (
                :id, :zvg_id, :land_abk, :amtsgericht, :aktenzeichen,
                :art_der_versteigerung, :grundbuch, :objekt_lage_raw, :objektart_raw,
                :objektart_kategorie, :beschreibung, :adresse, :strasse, :plz, :ort,
                :verkehrswert_eur, :verkehrswert_raw, :termin_iso, :termin_raw,
                :ort_der_versteigerung, :hinweis, :wertgrenzen_weggefallen,
                :status, :source_url, :portal_updated_at,
                NULL, NULL, 'pending',
                :ts, :ts, :ts
            )
            """,
            {**values, "ts": timestamp},
        )
        conn.commit()
        return ("inserted", listing_id)

    address_changed = any(
        _norm_addr_part(existing[field]) != _norm_addr_part(values[field])
        for field in ("adresse", "strasse", "plz", "ort")
    )

    if address_changed:
        lat = None
        lon = None
        geocode_status = "pending"
    else:
        lat = existing["lat"]
        lon = existing["lon"]
        geocode_status = existing["geocode_status"] or "pending"

    conn.execute(
        """
        UPDATE listings SET
            zvg_id = :zvg_id,
            land_abk = :land_abk,
            amtsgericht = :amtsgericht,
            aktenzeichen = :aktenzeichen,
            art_der_versteigerung = :art_der_versteigerung,
            grundbuch = :grundbuch,
            objekt_lage_raw = :objekt_lage_raw,
            objektart_raw = :objektart_raw,
            objektart_kategorie = :objektart_kategorie,
            beschreibung = :beschreibung,
            adresse = :adresse,
            strasse = :strasse,
            plz = :plz,
            ort = :ort,
            verkehrswert_eur = :verkehrswert_eur,
            verkehrswert_raw = :verkehrswert_raw,
            termin_iso = :termin_iso,
            termin_raw = :termin_raw,
            ort_der_versteigerung = :ort_der_versteigerung,
            hinweis = :hinweis,
            wertgrenzen_weggefallen = :wertgrenzen_weggefallen,
            status = :status,
            source_url = :source_url,
            portal_updated_at = :portal_updated_at,
            lat = :lat,
            lon = :lon,
            geocode_status = :geocode_status,
            updated_at = :ts,
            last_seen_at = :ts
        WHERE id = :id
        """,
        {
            **values,
            "lat": lat,
            "lon": lon,
            "geocode_status": geocode_status,
            "ts": timestamp,
        },
    )
    conn.commit()
    return ("updated", listing_id)


def get_listing_geocode_state(
    conn: sqlite3.Connection, listing_id: str
) -> dict[str, Any] | None:
    """Return current coordinates and geocode status for a listing."""
    row = conn.execute(
        "SELECT lat, lon, geocode_status FROM listings WHERE id = ?",
        (listing_id,),
    ).fetchone()
    if row is None:
        return None
    return {
        "lat": row["lat"],
        "lon": row["lon"],
        "geocode_status": row["geocode_status"],
    }


def update_listing_geocode(
    conn: sqlite3.Connection,
    listing_id: str,
    lat: float | None,
    lon: float | None,
    geocode_status: str,
    *,
    now: str | None = None,
) -> None:
    """Persist geocoding result on a listing row."""
    timestamp = now or utc_now_iso()
    conn.execute(
        """
        UPDATE listings
        SET lat = ?, lon = ?, geocode_status = ?, updated_at = ?
        WHERE id = ?
        """,
        (lat, lon, geocode_status, timestamp, listing_id),
    )
    conn.commit()


def cancel_unseen_listings(
    conn: sqlite3.Connection,
    land_abk: str,
    seen_ids: Iterable[str],
    *,
    now: str | None = None,
) -> int:
    """Mark previously active listings not present in ``seen_ids`` as cancelled."""
    normalized_state = land_abk.strip().lower()
    seen_set = set(seen_ids)
    timestamp = now or utc_now_iso()

    active_rows = conn.execute(
        "SELECT id FROM listings WHERE land_abk = ? AND status = 'active'",
        (normalized_state,),
    ).fetchall()
    to_cancel = [(timestamp, row["id"]) for row in active_rows if row["id"] not in seen_set]
    if not to_cancel:
        return 0

    conn.executemany(
        "UPDATE listings SET status = 'cancelled', updated_at = ? WHERE id = ?",
        to_cancel,
    )
    conn.commit()
    return len(to_cancel)


def get_existing_listing_fingerprints(
    conn: sqlite3.Connection, land_abk: str
) -> dict[str, dict[str, Any]]:
    """Return lightweight change-detection metadata for all listings in a state."""
    normalized_state = land_abk.strip().lower()
    rows = conn.execute(
        """
        SELECT id, portal_updated_at, status, termin_iso
        FROM listings
        WHERE land_abk = ?
        """,
        (normalized_state,),
    ).fetchall()
    return {
        str(row["id"]): {
            "portal_updated_at": row["portal_updated_at"],
            "status": row["status"],
            "termin_iso": row["termin_iso"],
        }
        for row in rows
    }


def touch_listings_last_seen(
    conn: sqlite3.Connection,
    listing_ids: Iterable[str],
    *,
    now: str | None = None,
) -> int:
    """Batch-update ``last_seen_at`` for unchanged listings skipped during delta scrape."""
    timestamp = now or utc_now_iso()
    params = [(timestamp, lid) for lid in listing_ids]
    if not params:
        return 0
    conn.executemany(
        "UPDATE listings SET last_seen_at = ? WHERE id = ?",
        params,
    )
    conn.commit()
    return len(params)


def has_document(conn: sqlite3.Connection, listing_id: str, file_id: str) -> bool:
    """Return True if a document record exists for ``(listing_id, file_id)``."""
    row = conn.execute(
        "SELECT 1 FROM documents WHERE listing_id = ? AND file_id = ? LIMIT 1",
        (listing_id, file_id),
    ).fetchone()
    return row is not None


def get_document(
    conn: sqlite3.Connection, listing_id: str, file_id: str
) -> sqlite3.Row | None:
    """Fetch a document row by ``(listing_id, file_id)``."""
    return conn.execute(
        "SELECT * FROM documents WHERE listing_id = ? AND file_id = ?",
        (listing_id, file_id),
    ).fetchone()


def upsert_document(
    conn: sqlite3.Connection,
    *,
    listing_id: str,
    file_id: str,
    doc_type: str,
    original_filename: str,
    local_filename: str,
    mime_type: str | None,
    size_bytes: int | None,
    downloaded_at: str | None = None,
) -> None:
    """Insert or update metadata for a downloaded attachment."""
    timestamp = downloaded_at or utc_now_iso()
    conn.execute(
        """
        INSERT INTO documents (
            listing_id, file_id, doc_type, original_filename,
            local_filename, mime_type, size_bytes, downloaded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(listing_id, file_id) DO UPDATE SET
            doc_type = excluded.doc_type,
            original_filename = excluded.original_filename,
            local_filename = excluded.local_filename,
            mime_type = excluded.mime_type,
            size_bytes = excluded.size_bytes,
            downloaded_at = excluded.downloaded_at
        """,
        (
            listing_id,
            file_id,
            doc_type,
            original_filename,
            local_filename,
            mime_type,
            size_bytes,
            timestamp,
        ),
    )
    conn.commit()


def get_geocode_cache(
    conn: sqlite3.Connection, query_hash: str
) -> dict[str, Any] | None:
    """Look up a cached geocoding result by SHA-256 query hash."""
    row = conn.execute(
        """
        SELECT query_hash, query_text, lat, lon, display_name, status, created_at
        FROM geocode_cache
        WHERE query_hash = ?
        """,
        (query_hash,),
    ).fetchone()
    if row is None:
        return None
    return dict(row)


def set_geocode_cache(
    conn: sqlite3.Connection,
    *,
    query_hash: str,
    query_text: str,
    lat: float | None,
    lon: float | None,
    display_name: str | None,
    status: str,
    created_at: str | None = None,
) -> None:
    """Store or update a geocoding result in ``geocode_cache``."""
    timestamp = created_at or utc_now_iso()
    conn.execute(
        """
        INSERT INTO geocode_cache (
            query_hash, query_text, lat, lon, display_name, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(query_hash) DO UPDATE SET
            query_text = excluded.query_text,
            lat = excluded.lat,
            lon = excluded.lon,
            display_name = excluded.display_name,
            status = excluded.status,
            created_at = excluded.created_at
        """,
        (query_hash, query_text, lat, lon, display_name, status, timestamp),
    )
    conn.commit()


def start_scrape_run(
    conn: sqlite3.Connection,
    states: str | Sequence[str],
    *,
    started_at: str | None = None,
) -> int:
    """Create a ``scrape_runs`` row with status ``running`` and return its id."""
    states_str = states if isinstance(states, str) else ",".join(states)
    timestamp = started_at or utc_now_iso()
    cursor = conn.execute(
        """
        INSERT INTO scrape_runs (started_at, states, status)
        VALUES (?, ?, 'running')
        """,
        (timestamp, states_str),
    )
    conn.commit()
    return int(cursor.lastrowid)


def finish_scrape_run(
    conn: sqlite3.Connection,
    run_id: int,
    *,
    status: str,
    items_found: int = 0,
    items_inserted: int = 0,
    items_updated: int = 0,
    items_cancelled: int = 0,
    docs_downloaded: int = 0,
    geocoded_ok: int = 0,
    error_message: str | None = None,
    finished_at: str | None = None,
) -> None:
    """Finalize a ``scrape_runs`` row with execution statistics."""
    timestamp = finished_at or utc_now_iso()
    conn.execute(
        """
        UPDATE scrape_runs SET
            finished_at = ?,
            items_found = ?,
            items_inserted = ?,
            items_updated = ?,
            items_cancelled = ?,
            docs_downloaded = ?,
            geocoded_ok = ?,
            status = ?,
            error_message = ?
        WHERE id = ?
        """,
        (
            timestamp,
            items_found,
            items_inserted,
            items_updated,
            items_cancelled,
            docs_downloaded,
            geocoded_ok,
            status,
            error_message,
            run_id,
        ),
    )
    conn.commit()
