"""Tests for file-IPC sync status and manual trigger endpoints."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app


def _make_settings(tmp_path: Path) -> Settings:
    data_dir = tmp_path / "data"
    tiles_dir = data_dir / "tiles"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        data_dir=data_dir,
        db_path=data_dir / "sqlite.db",
        tiles_dir=tiles_dir,
        static_dir=tmp_path / "static",
        osm_tile_url_template="https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        osm_tile_user_agent="ZVG-Map-NRW-Test/1.0",
        tile_cache_ttl_days=30,
        tile_request_timeout=5.0,
    )


def test_sync_default_status_and_trigger_queue(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    client = TestClient(create_app(settings))

    status_res = client.get("/api/sync/status")
    assert status_res.status_code == 200
    body = status_res.json()
    assert body["state"] == "idle"
    assert body["all_synced"] is False
    assert body["can_trigger"] is True

    # Trigger manual sync -> 202 + trigger file written
    trig_res = client.post("/api/sync/trigger")
    assert trig_res.status_code == 202
    trig_body = trig_res.json()
    assert trig_body["state"] == "queued"
    assert trig_body["can_trigger"] is False

    trigger_file = settings.data_dir / ".sync_trigger.json"
    assert trigger_file.is_file()
    payload = json.loads(trigger_file.read_text(encoding="utf-8"))
    assert payload["max_new"] == 50

    # Duplicate trigger while queued -> 409
    dup_res = client.post("/api/sync/trigger")
    assert dup_res.status_code == 409


def test_sync_all_synced_today_blocks_trigger(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    (settings.data_dir / ".sync_status.json").write_text(
        json.dumps(
            {
                "state": "idle",
                "all_synced": True,
                "remaining_pending": 0,
                "last_items_found": 60,
                "last_items_inserted": 0,
                "last_items_updated": 0,
                "max_new_per_run": 50,
                "last_run_started_at": now_iso,
                "last_run_finished_at": now_iso,
                "last_trigger": "manual",
                "last_error": None,
            }
        ),
        encoding="utf-8",
    )
    client = TestClient(create_app(settings))

    status_res = client.get("/api/sync/status").json()
    assert status_res["all_synced"] is True
    assert status_res["can_trigger"] is False
    assert client.post("/api/sync/trigger").status_code == 409


def test_sync_all_synced_from_yesterday_resets_automatically(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    two_days_ago = (datetime.now(timezone.utc) - timedelta(days=2)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
    (settings.data_dir / ".sync_status.json").write_text(
        json.dumps(
            {
                "state": "idle",
                "all_synced": True,
                "remaining_pending": 0,
                "last_run_finished_at": two_days_ago,
            }
        ),
        encoding="utf-8",
    )
    client = TestClient(create_app(settings))

    status_res = client.get("/api/sync/status").json()
    assert status_res["all_synced"] is False
    assert status_res["can_trigger"] is True


def test_sync_running_state_blocks_trigger(tmp_path: Path) -> None:
    settings = _make_settings(tmp_path)
    (settings.data_dir / ".sync_status.json").write_text(
        json.dumps({"state": "running", "all_synced": False}),
        encoding="utf-8",
    )
    client = TestClient(create_app(settings))

    status_res = client.get("/api/sync/status").json()
    assert status_res["state"] == "running"
    assert status_res["can_trigger"] is False
    assert client.post("/api/sync/trigger").status_code == 409
