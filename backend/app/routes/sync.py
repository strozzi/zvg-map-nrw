"""File-IPC sync status and manual trigger endpoints (keeps SQLite strictly read-only)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, status

from ..config import Settings, load_settings
from ..db import _today_bounds_utc
from ..schemas import SyncStatusOut

router = APIRouter(prefix="/api/sync", tags=["sync"])

_STATUS_FILENAME = ".sync_status.json"
_TRIGGER_FILENAME = ".sync_trigger.json"
_MANUAL_SYNC_BATCH = 50


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _status_path(settings: Settings) -> Path:
    return settings.data_dir / _STATUS_FILENAME


def _trigger_path(settings: Settings) -> Path:
    return settings.data_dir / _TRIGGER_FILENAME


def _read_sync_status(settings: Settings) -> SyncStatusOut:
    raw: dict[str, object] = {}
    s_path = _status_path(settings)
    if s_path.is_file():
        try:
            loaded = json.loads(s_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                raw = loaded
        except (OSError, ValueError):
            raw = {}

    state_val = str(raw.get("state") or "idle")
    state = "running" if state_val == "running" else "idle"
    if _trigger_path(settings).is_file() and state != "running":
        state = "queued"

    all_synced = bool(raw.get("all_synced", False))
    last_finished = (
        str(raw["last_run_finished_at"])
        if raw.get("last_run_finished_at")
        else None
    )

    # Reset all_synced on a new local calendar day so users can trigger a fresh check.
    if all_synced and last_finished:
        _, today_start_utc = _today_bounds_utc()
        if last_finished < today_start_utc:
            all_synced = False

    remaining_raw = raw.get("remaining_pending")
    remaining_pending: int | None = None
    if remaining_raw is not None:
        try:
            remaining_pending = int(remaining_raw)
        except (TypeError, ValueError):
            remaining_pending = None

    can_trigger = state == "idle" and not all_synced

    return SyncStatusOut(
        state=state,  # type: ignore[arg-type]
        all_synced=all_synced,
        remaining_pending=remaining_pending,
        last_items_found=int(raw.get("last_items_found") or 0),
        last_items_inserted=int(raw.get("last_items_inserted") or 0),
        last_items_updated=int(raw.get("last_items_updated") or 0),
        max_new_per_run=int(raw.get("max_new_per_run") or _MANUAL_SYNC_BATCH),
        last_run_started_at=(
            str(raw["last_run_started_at"])
            if raw.get("last_run_started_at")
            else None
        ),
        last_run_finished_at=last_finished,
        last_trigger=(
            str(raw["last_trigger"]) if raw.get("last_trigger") else None
        ),
        last_error=str(raw["last_error"]) if raw.get("last_error") else None,
        can_trigger=can_trigger,
    )


def _write_trigger_atomic(trigger_path: Path, max_new: int) -> None:
    trigger_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = trigger_path.with_name(f".{trigger_path.name}.tmp")
    payload = {
        "requested_at": _utc_now_iso(),
        "max_new": max_new,
    }
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_path, trigger_path)


@router.get("/status", response_model=SyncStatusOut)
def get_sync_status(request: Request) -> SyncStatusOut:
    """Return current scraper sync status and whether a manual trigger is allowed."""
    settings = _get_settings(request)
    return _read_sync_status(settings)


@router.post(
    "/trigger",
    response_model=SyncStatusOut,
    status_code=status.HTTP_202_ACCEPTED,
)
def trigger_manual_sync(request: Request) -> SyncStatusOut:
    """Queue a gentle manual scrape run for the next 50 new/changed auctions."""
    settings = _get_settings(request)
    current = _read_sync_status(settings)

    if current.state in ("queued", "running"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Synchronisierung läuft bereits.",
        )
    if current.all_synced:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Alle aktuellen Auktionen sind bereits synchronisiert.",
        )

    _write_trigger_atomic(_trigger_path(settings), _MANUAL_SYNC_BATCH)
    return current.model_copy(
        update={
            "state": "queued",
            "can_trigger": False,
        }
    )
