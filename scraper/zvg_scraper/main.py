"""CLI and interval daemon entrypoint for ZVG-Map NRW scraper."""

from __future__ import annotations

import argparse
import json
import logging
import signal
import sys
import threading
from collections.abc import Sequence
from pathlib import Path

from .config import ScraperConfig, parse_states
from .db import connect_db, has_listings, utc_now_iso
from .runner import run_scrape, write_heartbeat, write_sync_status

logger = logging.getLogger(__name__)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="zvg-scraper",
        description="Scraper für zvg-portal.de (NRW & konfigurierbare Bundesländer)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Einmaligen Scrape-Lauf ausführen und beenden.",
    )
    parser.add_argument(
        "--max-items",
        type=int,
        default=None,
        help="Maximale Anzahl Objekte pro Bundesland aus der Suchliste (0 = alle).",
    )
    parser.add_argument(
        "--max-new",
        type=int,
        default=None,
        help="Maximale Anzahl neuer/geänderter Detailseiten pro Lauf (Standard: 50, 0 = alle).",
    )
    parser.add_argument(
        "--states",
        type=str,
        default=None,
        help="Kommagetrennte Bundesland-Kürzel, z. B. nw,he",
    )
    parser.add_argument(
        "--log-level",
        type=str,
        default="INFO",
        help="Log-Level (DEBUG, INFO, WARNING, ERROR).",
    )
    return parser


def _db_is_empty(config: ScraperConfig) -> bool:
    conn = connect_db(config.db_path, schema_path=config.schema_path)
    try:
        return not has_listings(conn)
    finally:
        conn.close()


def _consume_sync_trigger(trigger_path: Path) -> dict[str, object] | None:
    if not trigger_path.is_file():
        return None
    try:
        raw = trigger_path.read_text(encoding="utf-8")
        data = json.loads(raw) if raw.strip() else {}
    except (OSError, ValueError):
        data = {}
    try:
        trigger_path.unlink(missing_ok=True)
    except OSError:
        logger.warning("Failed removing consumed trigger file %s", trigger_path)
    return data if isinstance(data, dict) else {}


def _sleep_with_heartbeat(
    stop_event: threading.Event,
    config: ScraperConfig,
    total_seconds: float,
    tick_seconds: float = 2.0,
    heartbeat_interval: float = 60.0,
) -> dict[str, object] | None:
    """Sleep up to total_seconds, refreshing heartbeat and polling for manual trigger."""
    remaining = max(0.0, total_seconds)
    since_heartbeat = heartbeat_interval
    while remaining > 0 and not stop_event.is_set():
        trigger = _consume_sync_trigger(config.sync_trigger_path)
        if trigger is not None:
            return trigger
        if since_heartbeat >= heartbeat_interval:
            write_heartbeat(config.heartbeat_path)
            since_heartbeat = 0.0
        chunk = min(tick_seconds, remaining)
        if stop_event.wait(timeout=chunk):
            break
        remaining -= chunk
        since_heartbeat += chunk
    return None


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=getattr(logging, args.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        datefmt="%Y-%m-%dT%H:%M:%S",
    )

    config = ScraperConfig.from_env()
    states = parse_states(args.states) if args.states is not None else config.states
    max_items = args.max_items if args.max_items is not None else config.max_items
    max_new = args.max_new if args.max_new is not None else config.max_new_per_run

    if args.once:
        run_scrape(
            config,
            states=states,
            max_items=max_items,
            max_new_per_run=max_new,
            trigger="cli",
        )
        return 0

    stop_event = threading.Event()

    def _handle_signal(signum: int, _frame: object) -> None:
        logger.info("Received signal %d, shutting down gracefully...", signum)
        stop_event.set()

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    config.data_dir.mkdir(parents=True, exist_ok=True)
    if not config.sync_status_path.is_file():
        write_sync_status(
            config.sync_status_path,
            {
                "state": "idle",
                "all_synced": False,
                "remaining_pending": None,
                "last_items_found": 0,
                "last_items_inserted": 0,
                "last_items_updated": 0,
                "max_new_per_run": max_new or 50,
                "last_run_started_at": None,
                "last_run_finished_at": None,
                "last_trigger": None,
                "last_error": None,
                "updated_at": utc_now_iso(),
            },
        )

    interval_seconds = config.interval_hours * 3600.0
    should_run_immediately = config.run_on_startup or _db_is_empty(config)
    logger.info(
        "Starting zvg-scraper daemon (states=%s, interval_hours=%s, max_new_per_run=%s, future_only=%s, run_now=%s)",
        ",".join(states),
        config.interval_hours,
        max_new,
        config.future_only,
        should_run_immediately,
    )

    first_iteration = True
    pending_trigger: dict[str, object] | None = None
    while not stop_event.is_set():
        if pending_trigger is not None:
            raw_max = pending_trigger.get("max_new", 50)
            try:
                trigger_max_new = max(1, min(50, int(raw_max)))
            except (TypeError, ValueError):
                trigger_max_new = 50
            logger.info("Manual sync trigger received (max_new=%d)", trigger_max_new)
            try:
                run_scrape(
                    config,
                    states=states,
                    max_items=max_items,
                    max_new_per_run=trigger_max_new,
                    trigger="manual",
                )
            except Exception:  # noqa: BLE001
                logger.exception("Manual scrape run failed; returning to idle")
            pending_trigger = None
        elif not first_iteration or should_run_immediately:
            try:
                run_scrape(
                    config,
                    states=states,
                    max_items=max_items,
                    max_new_per_run=max_new,
                    trigger="scheduled",
                )
            except Exception:  # noqa: BLE001
                logger.exception("Scheduled scrape run failed; will retry next interval")
        first_iteration = False
        pending_trigger = _sleep_with_heartbeat(stop_event, config, interval_seconds)

    logger.info("zvg-scraper daemon stopped cleanly.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
