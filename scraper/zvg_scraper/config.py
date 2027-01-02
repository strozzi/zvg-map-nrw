"""Environment-based configuration for the ZVG-Map NRW scraper."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_USER_AGENT = "ZVG-Map-NRW/1.0 (+https://github.com/strozzi/zvg-map-nrw)"
DEFAULT_ZVG_BASE_URL = "https://www.zvg-portal.de"
DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"


def parse_bool(value: str | None, default: bool = False) -> bool:
    """Parse a boolean environment variable string."""
    if value is None:
        return default
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on", "y"}:
        return True
    if normalized in {"0", "false", "no", "off", "n"}:
        return False
    return default


def parse_states(value: str | None, default: tuple[str, ...] = ("nw",)) -> list[str]:
    """Parse a comma-separated list of zvg-portal.de state codes."""
    if not value:
        return list(default)
    states = [part.strip().lower() for part in value.split(",") if part.strip()]
    # Deduplicate while preserving order
    seen: set[str] = set()
    unique: list[str] = []
    for state in states:
        if state not in seen:
            seen.add(state)
            unique.append(state)
    return unique or list(default)


def find_schema_path(explicit: str | Path | None = None) -> Path:
    """Locate shared/schema.sql across local dev and container layouts."""
    if explicit:
        return Path(explicit)

    env_schema = os.getenv("SCHEMA_PATH")
    if env_schema:
        return Path(env_schema)

    candidates = [
        Path(__file__).resolve().parents[2] / "shared" / "schema.sql",
        Path("/app/shared/schema.sql"),
        Path.cwd() / "shared" / "schema.sql",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate

    return candidates[0]


@dataclass(slots=True)
class ScraperConfig:
    """Runtime configuration for scraping, geocoding, and document storage."""

    data_dir: Path = field(default_factory=lambda: Path("/data"))
    db_path: Path = field(default_factory=lambda: Path("/data/sqlite.db"))
    schema_path: Path = field(default_factory=find_schema_path)
    states: list[str] = field(default_factory=lambda: ["nw"])
    interval_hours: float = 24.0
    run_on_startup: bool = True
    max_items: int = 0
    max_new_per_run: int = 50
    request_delay: float = 1.2
    request_jitter: float = 0.4
    request_timeout: float = 30.0
    future_only: bool = True
    max_consecutive_errors: int = 5
    zvg_base_url: str = DEFAULT_ZVG_BASE_URL
    zvg_user_agent: str = DEFAULT_USER_AGENT
    nominatim_url: str = DEFAULT_NOMINATIM_URL
    nominatim_user_agent: str = DEFAULT_USER_AGENT
    nominatim_min_interval: float = 1.05

    @property
    def heartbeat_path(self) -> Path:
        return self.data_dir / ".scraper_heartbeat"

    @property
    def sync_status_path(self) -> Path:
        return self.data_dir / ".sync_status.json"

    @property
    def sync_trigger_path(self) -> Path:
        return self.data_dir / ".sync_trigger.json"

    @classmethod
    def from_env(cls) -> ScraperConfig:
        """Build configuration from environment variables with safe defaults."""
        data_dir = Path(os.getenv("DATA_DIR", "/data"))
        db_path = Path(os.getenv("DB_PATH", str(data_dir / "sqlite.db")))
        schema_path = find_schema_path(os.getenv("SCHEMA_PATH"))
        states = parse_states(os.getenv("SCRAPER_STATES", "nw"))
        interval_hours = max(0.01, float(os.getenv("SCRAPER_INTERVAL_HOURS", "24")))
        run_on_startup = parse_bool(os.getenv("SCRAPER_RUN_ON_STARTUP"), default=True)
        max_items = max(0, int(os.getenv("SCRAPER_MAX_ITEMS", "0")))
        max_new_per_run = max(0, int(os.getenv("SCRAPER_MAX_NEW_PER_RUN", "50")))
        request_delay = max(0.0, float(os.getenv("SCRAPER_REQUEST_DELAY", "1.2")))
        request_jitter = max(0.0, float(os.getenv("SCRAPER_REQUEST_JITTER", "0.4")))
        request_timeout = max(1.0, float(os.getenv("SCRAPER_REQUEST_TIMEOUT", "30")))
        future_only = parse_bool(os.getenv("SCRAPER_FUTURE_ONLY"), default=True)
        max_consecutive_errors = max(
            1, int(os.getenv("SCRAPER_MAX_CONSECUTIVE_ERRORS", "5"))
        )
        zvg_base_url = os.getenv("ZVG_BASE_URL", DEFAULT_ZVG_BASE_URL).rstrip("/")
        nominatim_url = os.getenv("NOMINATIM_URL", DEFAULT_NOMINATIM_URL)
        nominatim_user_agent = os.getenv("NOMINATIM_USER_AGENT", DEFAULT_USER_AGENT)
        zvg_user_agent = os.getenv("ZVG_USER_AGENT", nominatim_user_agent)
        nominatim_min_interval = max(
            1.0, float(os.getenv("NOMINATIM_MIN_INTERVAL", "1.05"))
        )

        return cls(
            data_dir=data_dir,
            db_path=db_path,
            schema_path=schema_path,
            states=states,
            interval_hours=interval_hours,
            run_on_startup=run_on_startup,
            max_items=max_items,
            max_new_per_run=max_new_per_run,
            request_delay=request_delay,
            request_jitter=request_jitter,
            request_timeout=request_timeout,
            future_only=future_only,
            max_consecutive_errors=max_consecutive_errors,
            zvg_base_url=zvg_base_url,
            zvg_user_agent=zvg_user_agent,
            nominatim_url=nominatim_url,
            nominatim_user_agent=nominatim_user_agent,
            nominatim_min_interval=nominatim_min_interval,
        )
