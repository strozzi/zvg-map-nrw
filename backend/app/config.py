"""Environment-based configuration for the ZVG-Map NRW backend."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

DEFAULT_DATA_DIR = "/data"
DEFAULT_STATIC_DIR = "/app/static"
DEFAULT_OSM_TILE_URL_TEMPLATE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
DEFAULT_OSM_TILE_USER_AGENT = "ZVG-Map-NRW/1.0 (+https://github.com/strozzi/zvg-map-nrw)"
DEFAULT_TILE_CACHE_TTL_DAYS = 30
DEFAULT_TILE_REQUEST_TIMEOUT = 10.0
DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
DEFAULT_NOMINATIM_TIMEOUT = 10.0


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    db_path: Path
    tiles_dir: Path
    static_dir: Path
    osm_tile_url_template: str
    osm_tile_user_agent: str
    tile_cache_ttl_days: int
    tile_request_timeout: float
    nominatim_url: str = DEFAULT_NOMINATIM_URL
    nominatim_user_agent: str = DEFAULT_OSM_TILE_USER_AGENT
    nominatim_timeout: float = DEFAULT_NOMINATIM_TIMEOUT


def load_settings() -> Settings:
    """Load runtime configuration from environment variables."""
    data_dir = Path(os.environ.get("DATA_DIR", DEFAULT_DATA_DIR))
    db_path = Path(os.environ.get("DB_PATH", str(data_dir / "sqlite.db")))
    tiles_dir = Path(os.environ.get("TILES_DIR", str(data_dir / "tiles")))
    static_dir = Path(os.environ.get("STATIC_DIR", DEFAULT_STATIC_DIR))
    osm_tile_url_template = os.environ.get(
        "OSM_TILE_URL_TEMPLATE", DEFAULT_OSM_TILE_URL_TEMPLATE
    )
    osm_tile_user_agent = os.environ.get(
        "OSM_TILE_USER_AGENT", DEFAULT_OSM_TILE_USER_AGENT
    )
    tile_cache_ttl_days = int(
        os.environ.get("TILE_CACHE_TTL_DAYS", str(DEFAULT_TILE_CACHE_TTL_DAYS))
    )
    tile_request_timeout = float(
        os.environ.get("TILE_REQUEST_TIMEOUT", str(DEFAULT_TILE_REQUEST_TIMEOUT))
    )
    nominatim_url = os.environ.get("NOMINATIM_URL", DEFAULT_NOMINATIM_URL)
    nominatim_user_agent = os.environ.get("NOMINATIM_USER_AGENT", osm_tile_user_agent)
    nominatim_timeout = float(
        os.environ.get("NOMINATIM_TIMEOUT", str(DEFAULT_NOMINATIM_TIMEOUT))
    )

    return Settings(
        data_dir=data_dir,
        db_path=db_path,
        tiles_dir=tiles_dir,
        static_dir=static_dir,
        osm_tile_url_template=osm_tile_url_template,
        osm_tile_user_agent=osm_tile_user_agent,
        tile_cache_ttl_days=tile_cache_ttl_days,
        tile_request_timeout=tile_request_timeout,
        nominatim_url=nominatim_url,
        nominatim_user_agent=nominatim_user_agent,
        nominatim_timeout=nominatim_timeout,
    )
