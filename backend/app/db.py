"""Read-only SQLite data access layer for ZVG-Map NRW."""

from __future__ import annotations

import hashlib
import math
import re
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator
from urllib.parse import quote
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .schemas import (
    AmtsgerichtFilter,
    DateRange,
    DocumentOut,
    FiltersResponse,
    KategorieFilter,
    ListingDetail,
    ListingsResponse,
    ListingSummary,
    ScrapeRunOut,
    StatusCounts,
    ValueRange,
)

KATEGORIE_ORDER: tuple[str, ...] = (
    "einfamilienhaus",
    "eigentumswohnung",
    "mehrfamilienhaus",
    "grundstueck",
    "gewerbe",
    "sonstiges",
)

KATEGORIE_LABELS: dict[str, str] = {
    "einfamilienhaus": "Einfamilienhaus",
    "eigentumswohnung": "Eigentumswohnung",
    "mehrfamilienhaus": "Mehrfamilienhaus",
    "grundstueck": "Grundstück",
    "gewerbe": "Gewerbe",
    "sonstiges": "Sonstiges",
}

SORT_CLAUSES: dict[str, str] = {
    "termin_asc": "CASE WHEN l.termin_iso IS NULL OR l.termin_iso = '' THEN 1 ELSE 0 END, l.termin_iso ASC, l.id ASC",
    "termin_desc": "CASE WHEN l.termin_iso IS NULL OR l.termin_iso = '' THEN 1 ELSE 0 END, l.termin_iso DESC, l.id ASC",
    "value_asc": "CASE WHEN l.verkehrswert_eur IS NULL THEN 1 ELSE 0 END, l.verkehrswert_eur ASC, l.id ASC",
    "value_desc": "CASE WHEN l.verkehrswert_eur IS NULL THEN 1 ELSE 0 END, l.verkehrswert_eur DESC, l.id ASC",
    "updated_desc": "l.updated_at DESC, l.id ASC",
}

_LISTING_WITH_DOCS_SQL = """
SELECT
    l.*,
    COALESCE(d.doc_count, 0) AS doc_count,
    COALESCE(d.has_photos, 0) AS has_photos
FROM listings l
LEFT JOIN (
    SELECT
        listing_id,
        COUNT(*) AS doc_count,
        MAX(CASE WHEN doc_type = 'foto' THEN 1 ELSE 0 END) AS has_photos
    FROM documents
    GROUP BY listing_id
) d ON d.listing_id = l.id
"""


def compute_limits(verkehrswert_eur: float | None) -> tuple[float | None, float | None]:
    """Compute statutory 5/10 (50%) and 7/10 (70%) value limits in EUR."""
    if verkehrswert_eur is None:
        return (None, None)
    return (round(verkehrswert_eur * 0.5, 2), round(verkehrswert_eur * 0.7, 2))


@contextmanager
def open_readonly_db(db_path: Path) -> Iterator[sqlite3.Connection | None]:
    """Open the SQLite database strictly in read-only mode.

    Yields None if the database file does not exist yet (e.g. before the first scrape).
    """
    if not db_path.is_file():
        yield None
        return

    encoded_path = quote(str(db_path.resolve()), safe="/")
    uri = f"file:{encoded_path}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _today_bounds_utc() -> tuple[str, str]:
    """Return (YYYY-MM-DD local date, YYYY-MM-DDTHH:MM:SSZ UTC start of today)."""
    try:
        tz = ZoneInfo("Europe/Berlin")
    except ZoneInfoNotFoundError:
        tz = timezone.utc  # type: ignore[assignment]
    now_local = datetime.now(tz)
    midnight_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    midnight_utc = midnight_local.astimezone(timezone.utc)
    return (
        now_local.strftime("%Y-%m-%d"),
        midnight_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
    )


def _row_to_summary(row: sqlite3.Row, today_start_utc: str) -> ListingSummary:
    verkehrswert = row["verkehrswert_eur"]
    grenze_50, grenze_70 = compute_limits(verkehrswert)
    first_seen = row["first_seen_at"]
    return ListingSummary(
        id=row["id"],
        zvg_id=row["zvg_id"],
        land_abk=row["land_abk"],
        amtsgericht=row["amtsgericht"],
        aktenzeichen=row["aktenzeichen"],
        objektart_raw=row["objektart_raw"],
        objektart_kategorie=row["objektart_kategorie"],
        adresse=row["adresse"],
        plz=row["plz"],
        ort=row["ort"],
        verkehrswert_eur=verkehrswert,
        grenze_50_eur=grenze_50,
        grenze_70_eur=grenze_70,
        termin_iso=row["termin_iso"],
        termin_raw=row["termin_raw"],
        status=row["status"],
        wertgrenzen_weggefallen=bool(row["wertgrenzen_weggefallen"]),
        lat=row["lat"],
        lon=row["lon"],
        geocode_status=row["geocode_status"],
        doc_count=int(row["doc_count"]),
        has_photos=bool(row["has_photos"]),
        first_seen_at=first_seen,
        is_new_today=bool(first_seen and str(first_seen) >= today_start_utc),
        source_url=row["source_url"],
        updated_at=row["updated_at"],
    )


def get_health_status(db_path: Path) -> dict[str, object]:
    """Check database readiness and listing count."""
    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return {
                    "status": "ok",
                    "db_ready": False,
                    "listing_count": 0,
                }
            row = conn.execute("SELECT COUNT(*) AS cnt FROM listings").fetchone()
            return {
                "status": "ok",
                "db_ready": True,
                "listing_count": int(row["cnt"]) if row else 0,
            }
    except sqlite3.DatabaseError:
        return {
            "status": "ok",
            "db_ready": False,
            "listing_count": 0,
        }


_PLZ_RE = re.compile(r"^\d{5}$")
_VALID_SORT_OPTIONS = frozenset(
    (*SORT_CLAUSES.keys(), "distance_asc", "distance_desc")
)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two WGS-84 points in kilometers."""
    radius_km = 6371.0088
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * radius_km * math.asin(min(1.0, math.sqrt(a)))


def lookup_local_geocode(
    db_path: Path, query: str
) -> tuple[float, float, str, str] | None:
    """Resolve a query against read-only SQLite geocode_cache or listings PLZ/ort averages."""
    q_clean = query.strip()
    if not q_clean:
        return None
    norm = re.sub(r"\s+", " ", q_clean.lower())
    candidates = [norm]
    if not norm.endswith(", deutschland"):
        candidates.append(f"{norm}, deutschland")
    hashes = [hashlib.sha256(c.encode("utf-8")).hexdigest() for c in candidates]

    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return None

            # 1. Exact SHA-256 lookup in scraper's geocode_cache
            placeholders = ", ".join("?" for _ in hashes)
            row = conn.execute(
                f"""
                SELECT lat, lon, display_name, query_text
                FROM geocode_cache
                WHERE query_hash IN ({placeholders})
                  AND status = 'ok'
                  AND lat IS NOT NULL
                  AND lon IS NOT NULL
                LIMIT 1
                """,
                hashes,
            ).fetchone()
            if row is not None:
                display = str(row["display_name"] or row["query_text"] or q_clean)
                short_label = (
                    ", ".join(
                        part.strip()
                        for part in display.split(",")[:3]
                        if part.strip()
                    )
                    or q_clean
                )
                return (float(row["lat"]), float(row["lon"]), short_label, "local_cache")

            # 2. Local listings average for 5-digit PLZ or exact city name
            if _PLZ_RE.match(q_clean):
                avg_row = conn.execute(
                    """
                    SELECT AVG(lat) AS avg_lat, AVG(lon) AS avg_lon, MIN(ort) AS ort_name
                    FROM listings
                    WHERE plz = ? AND lat IS NOT NULL AND lon IS NOT NULL
                    """,
                    (q_clean,),
                ).fetchone()
                if avg_row is not None and avg_row["avg_lat"] is not None:
                    ort_name = str(avg_row["ort_name"] or "").strip()
                    label = f"{q_clean} {ort_name}".strip()
                    return (
                        float(avg_row["avg_lat"]),
                        float(avg_row["avg_lon"]),
                        label,
                        "local_listings",
                    )
            else:
                avg_row = conn.execute(
                    """
                    SELECT AVG(lat) AS avg_lat, AVG(lon) AS avg_lon, MIN(ort) AS ort_name
                    FROM listings
                    WHERE LOWER(ort) = ? AND lat IS NOT NULL AND lon IS NOT NULL
                    """,
                    (norm,),
                ).fetchone()
                if avg_row is not None and avg_row["avg_lat"] is not None:
                    label = str(avg_row["ort_name"] or q_clean).strip()
                    return (
                        float(avg_row["avg_lat"]),
                        float(avg_row["avg_lon"]),
                        label,
                        "local_listings",
                    )
    except sqlite3.OperationalError:
        return None

    return None


def query_listings(
    db_path: Path,
    *,
    amtsgericht: list[str] | None = None,
    kategorie: list[str] | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    min_value: float | None = None,
    max_value: float | None = None,
    status: str = "active",
    land_abk: str | None = None,
    q: str | None = None,
    ref_lat: float | None = None,
    ref_lon: float | None = None,
    max_km: float | None = None,
    limit: int | None = None,
    offset: int = 0,
    new_today: bool = False,
    geocoded_only: bool = False,
    sort: str = "termin_asc",
) -> ListingsResponse:
    """Query listings with optional combinable filters, distance radius, pagination, and deterministic sorting."""
    if sort not in _VALID_SORT_OPTIONS:
        raise ValueError(f"Unsupported sort option: {sort}")
    if status not in ("active", "cancelled", "all"):
        raise ValueError(f"Unsupported status option: {status}")

    _, today_start_utc = _today_bounds_utc()

    conditions: list[str] = []
    params: list[object] = []

    if status in ("active", "cancelled"):
        conditions.append("l.status = ?")
        params.append(status)

    if new_today:
        conditions.append("l.first_seen_at >= ?")
        params.append(today_start_utc)

    if geocoded_only:
        conditions.append("l.lat IS NOT NULL AND l.lon IS NOT NULL")

    if land_abk:
        conditions.append("LOWER(l.land_abk) = LOWER(?)")
        params.append(land_abk.strip())

    clean_ag = [item.strip() for item in (amtsgericht or []) if item and item.strip()]
    if clean_ag:
        placeholders = ", ".join("?" for _ in clean_ag)
        conditions.append(f"l.amtsgericht IN ({placeholders})")
        params.extend(clean_ag)

    clean_kat = [item.strip() for item in (kategorie or []) if item and item.strip()]
    if clean_kat:
        placeholders = ", ".join("?" for _ in clean_kat)
        conditions.append(f"l.objektart_kategorie IN ({placeholders})")
        params.extend(clean_kat)

    if date_from:
        conditions.append("substr(l.termin_iso, 1, 10) >= ?")
        params.append(date_from)

    if date_to:
        conditions.append("substr(l.termin_iso, 1, 10) <= ?")
        params.append(date_to)

    if min_value is not None:
        conditions.append("l.verkehrswert_eur >= ?")
        params.append(min_value)

    if max_value is not None:
        conditions.append("l.verkehrswert_eur <= ?")
        params.append(max_value)

    if q and q.strip():
        pattern = f"%{_escape_like(q.strip().lower())}%"
        search_fields = (
            "l.amtsgericht",
            "l.aktenzeichen",
            "l.objektart_raw",
            "l.beschreibung",
            "l.adresse",
            "l.ort",
            "l.plz",
        )
        or_clause = " OR ".join(
            f"LOWER(COALESCE({field}, '')) LIKE ? ESCAPE '\\'"
            for field in search_fields
        )
        conditions.append(f"({or_clause})")
        params.extend([pattern] * len(search_fields))

    sql = _LISTING_WITH_DOCS_SQL
    if conditions:
        sql += " WHERE " + " AND ".join(conditions)
    sql += f" ORDER BY {SORT_CLAUSES.get(sort, SORT_CLAUSES['termin_asc'])}"

    safe_offset = max(0, int(offset))
    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return ListingsResponse(
                    total=0,
                    geocoded_count=0,
                    limit=limit,
                    offset=safe_offset,
                    has_more=False,
                    items=[],
                )
            rows = conn.execute(sql, params).fetchall()
    except sqlite3.OperationalError:
        return ListingsResponse(
            total=0,
            geocoded_count=0,
            limit=limit,
            offset=safe_offset,
            has_more=False,
            items=[],
        )

    items = [_row_to_summary(row, today_start_utc) for row in rows]

    if ref_lat is not None and ref_lon is not None:
        enriched: list[ListingSummary] = []
        for item in items:
            if item.lat is not None and item.lon is not None:
                dist = round(haversine_km(ref_lat, ref_lon, item.lat, item.lon), 1)
                enriched.append(item.model_copy(update={"distance_km": dist}))
            else:
                enriched.append(item)
        items = enriched

        if max_km is not None:
            items = [
                item
                for item in items
                if item.distance_km is not None and item.distance_km <= max_km
            ]

        if sort == "distance_asc":
            items.sort(
                key=lambda item: (
                    item.distance_km is None,
                    item.distance_km if item.distance_km is not None else float("inf"),
                    item.id,
                )
            )
        elif sort == "distance_desc":
            items.sort(
                key=lambda item: (
                    item.distance_km is None,
                    -(item.distance_km if item.distance_km is not None else -1.0),
                    item.id,
                )
            )

    total = len(items)
    geocoded_count = sum(
        1 for item in items if item.lat is not None and item.lon is not None
    )
    if limit is not None:
        page_items = items[safe_offset : safe_offset + limit]
    else:
        page_items = items[safe_offset:]
    has_more = (safe_offset + len(page_items)) < total

    return ListingsResponse(
        total=total,
        geocoded_count=geocoded_count,
        limit=limit,
        offset=safe_offset,
        has_more=has_more,
        items=page_items,
    )


@dataclass(frozen=True)
class DocumentProxyTarget:
    id: int
    external_url: str
    original_filename: str
    doc_type: str
    referer_url: str


def get_document_proxy_target(db_path: Path, doc_id: int) -> DocumentProxyTarget | None:
    """Look up the upstream zvg-portal.de URL and Referer for a document row (read-only)."""
    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return None
            doc_cols = {
                str(r["name"])
                for r in conn.execute("PRAGMA table_info(documents)").fetchall()
            }
            if "external_url" in doc_cols:
                row = conn.execute(
                    """
                    SELECT
                        d.id,
                        d.external_url,
                        d.original_filename,
                        d.doc_type,
                        l.source_url
                    FROM documents d
                    JOIN listings l ON l.id = d.listing_id
                    WHERE d.id = ?
                    """,
                    (doc_id,),
                ).fetchone()
                if row is None:
                    return None
                return DocumentProxyTarget(
                    id=int(row["id"]),
                    external_url=str(row["external_url"]),
                    original_filename=str(row["original_filename"]),
                    doc_type=str(row["doc_type"]),
                    referer_url=str(row["source_url"]),
                )

            row = conn.execute(
                """
                SELECT
                    d.id,
                    d.file_id,
                    d.original_filename,
                    d.doc_type,
                    l.land_abk,
                    l.zvg_id,
                    l.source_url
                FROM documents d
                JOIN listings l ON l.id = d.listing_id
                WHERE d.id = ?
                """,
                (doc_id,),
            ).fetchone()
            if row is None:
                return None
            ext_url = (
                f"https://www.zvg-portal.de/index.php"
                f"?button=showAnhang&land_abk={row['land_abk']}"
                f"&file_id={row['file_id']}&zvg_id={row['zvg_id']}"
            )
            return DocumentProxyTarget(
                id=int(row["id"]),
                external_url=ext_url,
                original_filename=str(row["original_filename"]),
                doc_type=str(row["doc_type"]),
                referer_url=str(row["source_url"]),
            )
    except sqlite3.OperationalError:
        return None


def get_listing_detail(db_path: Path, listing_id: str) -> ListingDetail | None:
    """Fetch a single listing with full metadata and its document stream/external URLs."""
    sql = f"{_LISTING_WITH_DOCS_SQL} WHERE l.id = ?"
    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return None
            row = conn.execute(sql, (listing_id,)).fetchone()
            if row is None:
                return None
            doc_cols = {
                str(r["name"])
                for r in conn.execute("PRAGMA table_info(documents)").fetchall()
            }
            if "external_url" in doc_cols:
                doc_rows = conn.execute(
                    """
                    SELECT id, file_id, doc_type, original_filename, external_url, size_label
                    FROM documents
                    WHERE listing_id = ?
                    ORDER BY doc_type ASC, id ASC
                    """,
                    (listing_id,),
                ).fetchall()
                documents = [
                    DocumentOut(
                        id=int(doc["id"]),
                        file_id=doc["file_id"],
                        doc_type=doc["doc_type"],
                        original_filename=doc["original_filename"],
                        size_label=doc["size_label"],
                        url=f"/api/documents/{int(doc['id'])}",
                        external_url=doc["external_url"],
                    )
                    for doc in doc_rows
                ]
            else:
                doc_rows = conn.execute(
                    """
                    SELECT id, file_id, doc_type, original_filename
                    FROM documents
                    WHERE listing_id = ?
                    ORDER BY doc_type ASC, id ASC
                    """,
                    (listing_id,),
                ).fetchall()
                documents = [
                    DocumentOut(
                        id=int(doc["id"]),
                        file_id=doc["file_id"],
                        doc_type=doc["doc_type"],
                        original_filename=doc["original_filename"],
                        size_label=None,
                        url=f"/api/documents/{int(doc['id'])}",
                        external_url=(
                            f"https://www.zvg-portal.de/index.php"
                            f"?button=showAnhang&land_abk={row['land_abk']}"
                            f"&file_id={doc['file_id']}&zvg_id={row['zvg_id']}"
                        ),
                    )
                    for doc in doc_rows
                ]
    except sqlite3.OperationalError:
        return None

    _, today_start_utc = _today_bounds_utc()
    summary = _row_to_summary(row, today_start_utc)

    return ListingDetail(
        **summary.model_dump(),
        art_der_versteigerung=row["art_der_versteigerung"],
        grundbuch=row["grundbuch"],
        objekt_lage_raw=row["objekt_lage_raw"],
        strasse=row["strasse"],
        verkehrswert_raw=row["verkehrswert_raw"],
        beschreibung=row["beschreibung"],
        ort_der_versteigerung=row["ort_der_versteigerung"],
        hinweis=row["hinweis"],
        portal_updated_at=row["portal_updated_at"],
        last_seen_at=row["last_seen_at"],
        documents=documents,
    )


def get_filters(db_path: Path) -> FiltersResponse:
    """Build dynamic filter metadata, counts, value/date ranges, and last scrape run."""
    today_date_iso, today_start_utc = _today_bounds_utc()
    empty = FiltersResponse(
        amtsgerichte=[],
        kategorien=[],
        status_counts=StatusCounts(),
        value_range=ValueRange(),
        date_range=DateRange(),
        new_today_count=0,
        new_today_since=today_date_iso,
        last_scrape_run=None,
    )

    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return empty

            ag_rows = conn.execute(
                """
                SELECT amtsgericht, COUNT(*) AS cnt
                FROM listings
                WHERE status = 'active'
                GROUP BY amtsgericht
                ORDER BY amtsgericht ASC
                """
            ).fetchall()

            kat_rows = conn.execute(
                """
                SELECT objektart_kategorie, COUNT(*) AS cnt
                FROM listings
                WHERE status = 'active'
                GROUP BY objektart_kategorie
                """
            ).fetchall()

            status_rows = conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM listings GROUP BY status"
            ).fetchall()

            val_row = conn.execute(
                """
                SELECT MIN(verkehrswert_eur) AS min_val, MAX(verkehrswert_eur) AS max_val
                FROM listings
                WHERE status = 'active' AND verkehrswert_eur IS NOT NULL
                """
            ).fetchone()

            date_row = conn.execute(
                """
                SELECT MIN(substr(termin_iso, 1, 10)) AS min_date,
                       MAX(substr(termin_iso, 1, 10)) AS max_date
                FROM listings
                WHERE status = 'active' AND termin_iso IS NOT NULL AND termin_iso != ''
                """
            ).fetchone()

            new_today_row = conn.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM listings
                WHERE status = 'active' AND first_seen_at >= ?
                """,
                (today_start_utc,),
            ).fetchone()

            try:
                run_cols = {
                    str(r["name"])
                    for r in conn.execute("PRAGMA table_info(scrape_runs)").fetchall()
                }
                docs_col = "docs_indexed" if "docs_indexed" in run_cols else "docs_downloaded"
                run_row = conn.execute(
                    f"""
                    SELECT id, started_at, finished_at, states, items_found, items_inserted,
                           items_updated, items_cancelled, {docs_col} AS docs_indexed,
                           geocoded_ok, status, error_message
                    FROM scrape_runs
                    ORDER BY id DESC
                    LIMIT 1
                    """
                ).fetchone()
            except sqlite3.OperationalError:
                run_row = None
    except sqlite3.OperationalError:
        return empty

    amtsgerichte = [
        AmtsgerichtFilter(name=row["amtsgericht"], count=int(row["cnt"]))
        for row in ag_rows
    ]

    kat_counts = {row["objektart_kategorie"]: int(row["cnt"]) for row in kat_rows}
    ordered_keys = [k for k in KATEGORIE_ORDER if k in kat_counts]
    extra_keys = sorted(k for k in kat_counts if k not in KATEGORIE_ORDER)
    kategorien = [
        KategorieFilter(
            key=key,
            label=KATEGORIE_LABELS.get(key, key.replace("_", " ").title()),
            count=kat_counts[key],
        )
        for key in (*ordered_keys, *extra_keys)
    ]

    status_map = {row["status"]: int(row["cnt"]) for row in status_rows}
    active_count = status_map.get("active", 0)
    cancelled_count = status_map.get("cancelled", 0)
    total_count = sum(status_map.values())
    new_today_count = int(new_today_row["cnt"]) if new_today_row else 0

    last_scrape_run = (
        ScrapeRunOut(
            id=int(run_row["id"]),
            started_at=run_row["started_at"],
            finished_at=run_row["finished_at"],
            states=run_row["states"],
            items_found=int(run_row["items_found"]),
            items_inserted=int(run_row["items_inserted"]),
            items_updated=int(run_row["items_updated"]),
            items_cancelled=int(run_row["items_cancelled"]),
            docs_indexed=int(run_row["docs_indexed"]),
            geocoded_ok=int(run_row["geocoded_ok"]),
            status=run_row["status"],
            error_message=run_row["error_message"],
        )
        if run_row is not None
        else None
    )

    return FiltersResponse(
        amtsgerichte=amtsgerichte,
        kategorien=kategorien,
        status_counts=StatusCounts(
            active=active_count,
            cancelled=cancelled_count,
            all=total_count,
        ),
        value_range=ValueRange(
            min=val_row["min_val"] if val_row else None,
            max=val_row["max_val"] if val_row else None,
        ),
        date_range=DateRange(
            min=date_row["min_date"] if date_row else None,
            max=date_row["max_date"] if date_row else None,
        ),
        new_today_count=new_today_count,
        new_today_since=today_date_iso,
        last_scrape_run=last_scrape_run,
    )
