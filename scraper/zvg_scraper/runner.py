"""Scrape run orchestrator for ZVG-Map NRW."""

from __future__ import annotations

import logging
import os
import time
from pathlib import Path
from typing import Any

import httpx

from .config import ScraperConfig
from .db import (
    cancel_unseen_listings,
    connect_db,
    finish_scrape_run,
    get_listing_geocode_state,
    start_scrape_run,
    update_listing_geocode,
    upsert_listing,
    utc_now_iso,
)
from .downloader import DocumentDownloader
from .geocoder import NominatimGeocoder
from .parser import (
    SEARCH_PATH_ALL,
    SEARCH_PATH_PAGED,
    SEARCH_REFERER_PATH,
    SearchResult,
    decode_html,
    parse_detail_page,
    parse_pagination_links,
    parse_search_results,
)

logger = logging.getLogger(__name__)

_MAX_PAGINATION_PAGES = 50


def write_heartbeat(heartbeat_path: Path) -> None:
    """Atomically update the scraper heartbeat file."""
    heartbeat_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = heartbeat_path.with_name(f".{heartbeat_path.name}.tmp")
    tmp_path.write_text(f"{utc_now_iso()}\n", encoding="utf-8")
    os.replace(tmp_path, heartbeat_path)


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
        if config.request_delay > 0:
            time.sleep(config.request_delay)
        page_resp = client.get(next_url, headers=headers)
        page_resp.raise_for_status()
        page_html = decode_html(page_resp.content)
        _merge(parse_search_results(page_html, default_land_abk=state, base_url=base))
        for candidate in parse_pagination_links(page_html, base_url=base):
            if candidate not in visited_pages and candidate not in pending_pages:
                pending_pages.append(candidate)

    return collected


def run_scrape(
    config: ScraperConfig,
    *,
    states: list[str] | None = None,
    max_items: int | None = None,
    zvg_client: httpx.Client | None = None,
    nominatim_client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Execute one full or limited scrape run across configured states."""
    target_states = [s.strip().lower() for s in (states if states is not None else config.states) if s.strip()]
    effective_max_items = config.max_items if max_items is None else max(0, max_items)

    config.data_dir.mkdir(parents=True, exist_ok=True)
    config.docs_dir.mkdir(parents=True, exist_ok=True)
    write_heartbeat(config.heartbeat_path)

    conn = connect_db(config.db_path, schema_path=config.schema_path)
    run_id = start_scrape_run(conn, target_states)

    stats: dict[str, Any] = {
        "run_id": run_id,
        "states": target_states,
        "items_found": 0,
        "items_inserted": 0,
        "items_updated": 0,
        "items_cancelled": 0,
        "docs_downloaded": 0,
        "geocoded_ok": 0,
        "status": "running",
    }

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
    downloader = DocumentDownloader(
        conn,
        config.docs_dir,
        user_agent=config.zvg_user_agent,
        timeout=config.request_timeout,
        request_delay=config.request_delay,
        client=http_client,
    )

    try:
        for state in target_states:
            logger.info(
                "Fetching search results for state=%s (max_items=%s)",
                state,
                effective_max_items,
            )
            results = fetch_search_results(http_client, state, config)
            logger.info("Found %d listings for state=%s", len(results), state)

            if effective_max_items > 0:
                results = results[:effective_max_items]

            stats["items_found"] += len(results)
            seen_ids: set[str] = set()

            for idx, entry in enumerate(results, start=1):
                if config.request_delay > 0:
                    time.sleep(config.request_delay)

                try:
                    detail_headers = {"Referer": f"{config.zvg_base_url.rstrip('/')}{SEARCH_PATH_PAGED}"}
                    detail_resp = http_client.get(entry.source_url, headers=detail_headers)
                    detail_resp.raise_for_status()
                    parsed = parse_detail_page(
                        detail_resp.content,
                        zvg_id=entry.zvg_id,
                        land_abk=entry.land_abk,
                        source_url=entry.source_url,
                        base_url=config.zvg_base_url,
                    )
                except httpx.HTTPError as exc:
                    logger.warning("Failed fetching detail page %s: %s", entry.source_url, exc)
                    continue
                except Exception as exc:  # noqa: BLE001
                    logger.exception("Error parsing detail page %s: %s", entry.source_url, exc)
                    continue

                if parsed is None:
                    logger.warning("No table#anzeige found for %s", entry.source_url)
                    continue

                action, listing_id = upsert_listing(conn, parsed)
                seen_ids.add(listing_id)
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
                    if downloader.download_document(listing_id, doc, referer=entry.source_url):
                        stats["docs_downloaded"] += 1

                if idx % 10 == 0:
                    write_heartbeat(config.heartbeat_path)

            # Only cancel unseen listings on a full run with non-empty search results
            # (protects against wiping active data during portal maintenance outages).
            if effective_max_items == 0 and seen_ids:
                cancelled = cancel_unseen_listings(conn, state, seen_ids)
                stats["items_cancelled"] += cancelled
                if cancelled:
                    logger.info("Cancelled %d unseen listings for state=%s", cancelled, state)

        stats["status"] = "completed"
        finish_scrape_run(
            conn,
            run_id,
            status="completed",
            items_found=stats["items_found"],
            items_inserted=stats["items_inserted"],
            items_updated=stats["items_updated"],
            items_cancelled=stats["items_cancelled"],
            docs_downloaded=stats["docs_downloaded"],
            geocoded_ok=stats["geocoded_ok"],
        )
        logger.info("Scrape run #%d completed: %s", run_id, stats)
        return stats
    except Exception as exc:
        stats["status"] = "failed"
        finish_scrape_run(
            conn,
            run_id,
            status="failed",
            items_found=stats["items_found"],
            items_inserted=stats["items_inserted"],
            items_updated=stats["items_updated"],
            items_cancelled=stats["items_cancelled"],
            docs_downloaded=stats["docs_downloaded"],
            geocoded_ok=stats["geocoded_ok"],
            error_message=str(exc),
        )
        logger.exception("Scrape run #%d failed: %s", run_id, exc)
        raise
    finally:
        write_heartbeat(config.heartbeat_path)
        geocoder.close()
        downloader.close()
        if owns_zvg_client:
            http_client.close()
        conn.close()
