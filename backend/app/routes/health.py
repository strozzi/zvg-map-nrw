"""Health check endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Request

from ..config import Settings, load_settings
from ..db import get_health_status
from ..schemas import HealthResponse

router = APIRouter(prefix="/api", tags=["health"])


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


@router.get("/health", response_model=HealthResponse)
def health_check(request: Request) -> HealthResponse:
    """Return service health, database readiness, listing count, and docs directory status."""
    settings = _get_settings(request)
    return HealthResponse(**get_health_status(settings.db_path, settings.docs_dir))
