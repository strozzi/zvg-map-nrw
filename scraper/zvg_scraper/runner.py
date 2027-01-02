"""Scrape run orchestrator for ZVG-Map NRW."""

from __future__ import annotations

import json
import logging
import os
import random
import time
from pathlib import Path
from typing import Any

import httpx

from .config import ScraperConfig
from .db import (
    cancel_unseen_listings,
    connect_db,
    finish_scrape_run,
    get_existing_listing_fingerprints,
    get_listing_geocode_state,
    start_scrape_run,
    touch_listings_last_seen,
    update_listing_geocode,
    upsert_document,
    upsert_listing,
    utc_now_iso,
)
from .geocoder import NominatimGeocoder
from .parser import (
    SEARCH_PATH_ALL,
    SEARCH_PATH_PAGED,
    SEARCH_REFERER_PATH,
    SearchResult,
    decode_html,
    is_future_termin,
    normalize_portal_updated_at,
    parse_detail_page,
    parse_pagination_links,
    parse_search_results,
)

logger = logging.getLogger(__name__)

_MAX_PAGINATION_PAGES = 50
_RETRYABLE_STATUS_CODES = {429, 502, 503, 504}
_BACKOFF_SCHEDULE_SECONDS = (2.0, 5.0, 12.0)


def _polite_sleep(delay: float, jitter: float) -> None:
    """Sleep for ``delay + random(0, jitter)`` seconds to avoid hammering upstream servers."""
    base = max(0.0, delay)
    extra = random.uniform(0.0, max(0.0, jitter)) if jitter > 0 else 0.0
    total = base + extra
    if total > 0:
        time.sleep(total)


def _parse_retry_after(header_value: str | None) -> float | None:
    if not header_value:
        return None
    try:
        seconds = float(header_value.strip())
    except ValueError:
        return None
    return min(max(0.0, seconds), 60.0)


def _get_with_backoff(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    max_retries: int = 3,
    sleep_fn=time.sleep,
) -> httpx.Response:
    """GET a URL with gentle exponential backoff on HTTP 429/5xx or transport errors."""
    last_exc: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            response = client.get(url, headers=headers)
            if response.status_code in _RETRYABLE_STATUS_CODES and attempt < max_retries:
                wait = _parse_retry_after(response.headers.get("Retry-After"))
                if wait is None:
                    wait = _BACKOFF_SCHEDULE_SECONDS[min(attempt, len(_BACKOFF_SCHEDULE_SECONDS) - 1)]
                logger.warning(
                    "HTTP %d for %s (attempt %d/%d); backing off %.1fs",
                    response.status_code,
                    url,
                    attempt + 1,
                    max_retries + 1,
                    wait,
                )
                sleep_fn(wait)
                continue
            response.raise_for_status()
            return response
        except httpx.TransportError as exc:
            last_exc = exc
            if attempt >= max_retries:
                raise
            wait = _BACKOFF_SCHEDULE_SECONDS[min(attempt, len(_BACKOFF_SCHEDULE_SECONDS) - 1)]
            logger.warning(
                "Transport error for %s (%s, attempt %d/%d); backing off %.1fs",
                url,
                exc,
                attempt + 1,
                max_retries + 1,
                wait,
            )
            sleep_fn(wait)
    assert last_exc is not None
    raise last_exc


def write_heartbeat(heartbeat_path: Path) -> None:
    """Atomically update the scraper heartbeat file."""
    heartbeat_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = heartbeat_path.with_name(f".{heartbeat_path.name}.tmp")
    tmp_path.write_text(f"{utc_now_iso()}\n", encoding="utf-8")
    os.replace(tmp_path, heartbeat_path)


def write_sync_status(status_path: Path, payload: dict[str, Any]) -> None:
    """Atomically write the scraper sync status JSON file for the webapp IPC."""
    status_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = status_path.with_name(f".{status_path.name}.tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_path, status_path)


def fetch_search_results(
    client: httpx.Client,
    state: str,
    config: ScraperConfig,
) -> list[SearchResult]:
    """Fetch deduplicated listing references for one federal state."""
    base = config.zvg_base_url.rstrip("/")
    referer = f"{base}{SEARCH_REFERER_PATH}"
    form_data = {
        "ger_name": "-- Alle Amtsgerichte --",
        "order_by": "2",
        "land_abk": state,
        "ger_id": "0",
    }
    headers = {"Referer": referer}

    response = client.post(
        f"{base}{SEARCH_PATH_ALL}",
        data=form_data,
        headers=headers,
    )
    response.raise_for_status()
    html = decode_html(response.content)
    results = parse_search_results(html, default_land_abk=state, base_url=base)

    if results:
        return results

    logger.info(
        "all=1 returned 0 results for state=%s; falling back to paged search endpoint",
        state,
    )
    paged_resp = client.post(
        f"{base}{SEARCH_PATH_PAGED}",
        data=form_data,
        headers=headers,
    )
    paged_resp.raise_for_status()
    paged_html = decode_html(paged_resp.content)
    seen_keys: set[tuple[str, str]] = set()
    collected: list[SearchResult] = []

    def _merge(items: list[SearchResult]) -> None:
        for item in items:
            key = (item.land_abk, item.zvg_id)
            if key not in seen_keys:
                seen_keys.add(key)
                collected.append(item)

    _merge(parse_search_results(paged_html, default_land_abk=state, base_url=base))

    visited_pages: set[str] = set()
    pending_pages = parse_pagination_links(paged_html, base_url=base)
    while pending_pages and len(visited_pages) < _MAX_PAGINATION_PAGES:
        next_url = pending_pages.pop(0)
        if next_url in visited_pages:
            continue
        visited_pages.add(next_url)
        _polite_sleep(config.request_delay, config.request_jitter)
        page_resp = _get_with_backoff(client, next_url, headers=headers)
        page_html = decode_html(page_resp.content)
        _merge(parse_search_results(page_html, default_land_abk=state, base_url=base))
        for candidate in parse_pagination_links(page_html, base_url=base):
            if candidate not in visited_pages and candidate not in pending_pages:
                pending_pages.append(candidate)

    return collected


def _is_entry_unchanged(
    entry: SearchResult,
    existing_row: dict[str, Any] | None,
) -> bool:
    """Return True if the search-list metadata matches what is already stored in SQLite."""
    if existing_row is None:
        return False
    list_updated = normalize_portal_updated_at(entry.portal_updated_at)
    db_updated = normalize_portal_updated_at(existing_row.get("portal_updated_at"))
    if not list_updated or not db_updated or list_updated != db_updated:
        return False
    expected_status = "cancelled" if entry.is_cancelled else "active"
    return (existing_row.get("status") or "active") == expected_status


def run_scrape(
    config: ScraperConfig,
    *,
    states: list[str] | None = None,
    max_items: int | None = None,
    max_new_per_run: int | None = None,
    trigger: str = "cli",
    zvg_client: httpx.Client | None = None,
    nominatim_client: httpx.Client | None = None,
    backoff_sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Execute one gentle, incremental delta scrape run across configured states."""
    target_states = [s.strip().lower() for s in (states if states is not None else config.states) if s.strip()]
    effective_max_items = config.max_items if max_items is None else max(0, max_items)
    effective_max_new = config.max_new_per_run if max_new_per_run is None else max(0, max_new_per_run)

    started_at_iso = utc_now_iso()
    config.data_dir.mkdir(parents=True, exist_ok=True)
    write_heartbeat(config.heartbeat_path)
    write_sync_status(
        config.sync_status_path,
        {
            "state": "running",
            "all_synced": False,
            "remaining_pending": None,
            "last_items_found": 0,
            "last_items_inserted": 0,
            "last_items_updated": 0,
            "max_new_per_run": effective_max_new or 50,
            "last_run_started_at": started_at_iso,
            "last_run_finished_at": None,
            "last_trigger": trigger,
            "last_error": None,
            "updated_at": started_at_iso,
        },
    )

    conn = connect_db(config.db_path, schema_path=config.schema_path)
    run_id = start_scrape_run(conn, target_states)

    stats: dict[str, Any] = {
        "run_id": run_id,
        "states": target_states,
        "items_found": 0,
        "items_past_skipped": 0,
        "items_skipped_unchanged": 0,
        "items_deferred": 0,
        "items_inserted": 0,
        "items_updated": 0,
        "items_cancelled": 0,
        "docs_indexed": 0,
        "geocoded_ok": 0,
        "status": "running",
    }
    any_aborted_early = False
    unfetched_due_to_abort = 0

    owns_zvg_client = zvg_client is None
    http_client = zvg_client or httpx.Client(
        timeout=config.request_timeout,
        headers={"User-Agent": config.zvg_user_agent},
        follow_redirects=True,
    )
    geocoder = NominatimGeocoder(
        conn,
        user_agent=config.nominatim_user_agent,
        min_interval=config.nominatim_min_interval,
        base_url=config.nominatim_url,
        client=nominatim_client,
    )

    try:
        for state in target_states:
            logger.info(
                "Fetching search results for state=%s (max_items=%s, max_new_per_run=%s, future_only=%s)",
                state,
                effective_max_items,
                effective_max_new,
                config.future_only,
            )
            results = fetch_search_results(http_client, state, config)
            logger.info("Found %d listings in search page for state=%s", len(results), state)

            if effective_max_items > 0:
                results = results[:effective_max_items]

            if config.future_only:
                future_results: list[SearchResult] = []
                for entry in results:
                    if is_future_termin(entry.termin_iso):
                        future_results.append(entry)
                    else:
                        stats["items_past_skipped"] += 1
                results = future_results

            stats["items_found"] += len(results)
            all_seen_ids = {f"{entry.land_abk}:{entry.zvg_id}" for entry in results}
            existing_fingerprints = get_existing_listing_fingerprints(conn, state)

            unchanged_ids: list[str] = []
            to_fetch: list[SearchResult] = []
            for entry in results:
                listing_id = f"{entry.land_abk}:{entry.zvg_id}"
                if _is_entry_unchanged(entry, existing_fingerprints.get(listing_id)):
                    unchanged_ids.append(listing_id)
                else:
                    to_fetch.append(entry)

            if unchanged_ids:
                touch_listings_last_seen(conn, unchanged_ids)
                stats["items_skipped_unchanged"] += len(unchanged_ids)

            if effective_max_new > 0 and len(to_fetch) > effective_max_new:
                stats["items_deferred"] += len(to_fetch) - effective_max_new
                logger.info(
                    "Gentle cap active for state=%s: fetching %d of %d new/changed listings (%d deferred to next run, %d unchanged skipped)",
                    state,
                    effective_max_new,
                    len(to_fetch),
                    len(to_fetch) - effective_max_new,
                    len(unchanged_ids),
                )
                to_fetch = to_fetch[:effective_max_new]
            else:
                logger.info(
                    "Delta plan for state=%s: %d new/changed to fetch, %d unchanged skipped, %d past skipped",
                    state,
                    len(to_fetch),
                    len(unchanged_ids),
                    stats["items_past_skipped"],
                )

            consecutive_errors = 0
            aborted_early = False
            detail_headers = {"Referer": f"{config.zvg_base_url.rstrip('/')}{SEARCH_PATH_PAGED}"}

            for idx, entry in enumerate(to_fetch, start=1):
                _polite_sleep(config.request_delay, config.request_jitter)

                try:
                    detail_resp = _get_with_backoff(
                        http_client,
                        entry.source_url,
                        headers=detail_headers,
                        sleep_fn=backoff_sleep_fn,
                    )
                    parsed = parse_detail_page(
                        detail_resp.content,
                        zvg_id=entry.zvg_id,
                        land_abk=entry.land_abk,
                        source_url=entry.source_url,
                        base_url=config.zvg_base_url,
                    )
                except httpx.HTTPError as exc:
                    consecutive_errors += 1
                    logger.warning(
                        "Failed fetching detail page %s (%d/%d consecutive errors): %s",
                        entry.source_url,
                        consecutive_errors,
                        config.max_consecutive_errors,
                        exc,
                    )
                    if consecutive_errors >= config.max_consecutive_errors:
                        logger.error(
                            "Circuit breaker tripped for state=%s after %d consecutive HTTP errors; stopping gently",
                            state,
                            consecutive_errors,
                        )
                        aborted_early = True
                        any_aborted_early = True
                        unfetched_due_to_abort += len(to_fetch) - idx + 1
                        break
                    continue
                except Exception as exc:  # noqa: BLE001
                    logger.exception("Error parsing detail page %s: %s", entry.source_url, exc)
                    continue

                if parsed is None:
                    logger.warning("No table#anzeige found for %s", entry.source_url)
                    continue

                consecutive_errors = 0
                action, listing_id = upsert_listing(conn, parsed)
                if action == "inserted":
                    stats["items_inserted"] += 1
                else:
                    stats["items_updated"] += 1

                geo_state = get_listing_geocode_state(conn, listing_id)
                if geo_state and geo_state["geocode_status"] == "pending":
                    geo_result = geocoder.geocode_address(
                        strasse=parsed.strasse,
                        plz=parsed.plz,
                        ort=parsed.ort,
                        adresse=parsed.adresse,
                    )
                    db_geo_status = (
                        "ok"
                        if geo_result.status == "ok"
                        else "skipped"
                        if geo_result.status == "skipped"
                        else "failed"
                    )
                    update_listing_geocode(
                        conn,
                        listing_id,
                        geo_result.lat,
                        geo_result.lon,
                        db_geo_status,
                    )
                    if geo_result.status == "ok":
                        stats["geocoded_ok"] += 1

                for doc in parsed.documents:
                    upsert_document(
                        conn,
                        listing_id=listing_id,
                        file_id=doc.file_id,
                        doc_type=doc.doc_type,
                        original_filename=doc.original_filename,
                        external_url=doc.external_url,
                        size_label=doc.size_label,
                    )
                    stats["docs_indexed"] += 1

                if idx % 10 == 0:
                    write_heartbeat(config.heartbeat_path)

            # Only cancel unseen listings on a full, non-aborted run with non-empty search results
            # (protects against wiping active data during portal maintenance outages).
            if effective_max_items == 0 and not aborted_early and all_seen_ids:
                cancelled = cancel_unseen_listings(conn, state, all_seen_ids)
                stats["items_cancelled"] += cancelled
                if cancelled:
                    logger.info("Cancelled %d unseen listings for state=%s", cancelled, state)

        remaining_pending = stats["items_deferred"] + unfetched_due_to_abort
        all_synced = (
            effective_max_items == 0
            and not any_aborted_early
            and remaining_pending == 0
            and stats["items_found"] > 0
        )
        finished_at_iso = utc_now_iso()
        stats["status"] = "completed"
        stats["remaining_pending"] = remaining_pending
        stats["all_synced"] = all_synced
        finish_scrape_run(
            conn,
            run_id,
            status="completed",
            items_found=stats["items_found"],
            items_inserted=stats["items_inserted"],
            items_updated=stats["items_updated"],
            items_cancelled=stats["items_cancelled"],
            docs_indexed=stats["docs_indexed"],
            geocoded_ok=stats["geocoded_ok"],
        )
        write_sync_status(
            config.sync_status_path,
            {
                "state": "idle",
                "all_synced": all_synced,
                "remaining_pending": remaining_pending,
                "last_items_found": stats["items_found"],
                "last_items_inserted": stats["items_inserted"],
                "last_items_updated": stats["items_updated"],
                "max_new_per_run": effective_max_new or 50,
                "last_run_started_at": started_at_iso,
                "last_run_finished_at": finished_at_iso,
                "last_trigger": trigger,
                "last_error": None,
                "updated_at": finished_at_iso,
            },
        )
        logger.info("Scrape run #%d completed: %s", run_id, stats)
        return stats
    except Exception as exc:
        finished_at_iso = utc_now_iso()
        stats["status"] = "failed"
        finish_scrape_run(
            conn,
            run_id,
            status="failed",
            items_found=stats["items_found"],
            items_inserted=stats["items_inserted"],
            items_updated=stats["items_updated"],
            items_cancelled=stats["items_cancelled"],
            docs_indexed=stats["docs_indexed"],
            geocoded_ok=stats["geocoded_ok"],
            error_message=str(exc),
        )
        write_sync_status(
            config.sync_status_path,
            {
                "state": "idle",
                "all_synced": False,
                "remaining_pending": None,
                "last_items_found": stats["items_found"],
                "last_items_inserted": stats["items_inserted"],
                "last_items_updated": stats["items_updated"],
                "max_new_per_run": effective_max_new or 50,
                "last_run_started_at": started_at_iso,
                "last_run_finished_at": finished_at_iso,
                "last_trigger": trigger,
                "last_error": str(exc),
                "updated_at": finished_at_iso,
            },
        )
        logger.exception("Scrape run #%d failed: %s", run_id, exc)
        raise
    finally:
        write_heartbeat(config.heartbeat_path)
        geocoder.close()
        if owns_zvg_client:
            http_client.close()
        conn.close()
