"""Market statistics and Chancen-Radar REST endpoint."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query, Request

from ..config import Settings, load_settings
from ..schemas import StatsResponse
from ..stats import compute_stats

router = APIRouter(prefix="/api", tags=["stats"])

_DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


@router.get("/stats", response_model=StatsResponse)
def get_stats(
    request: Request,
    timeframe: Literal["upcoming", "30d", "3m", "12m", "all"] = Query(default="all"),
    date_from: str | None = Query(default=None, pattern=_DATE_PATTERN),
    date_to: str | None = Query(default=None, pattern=_DATE_PATTERN),
    amtsgericht: list[str] = Query(default=[]),
    kategorie: list[str] = Query(default=[]),
    status: Literal["active", "all"] = Query(default="all"),
    price_mode: Literal["100", "70", "50"] = Query(default="100"),
    max_budget_eur: float | None = Query(default=None, ge=0),
    land_abk: str | None = Query(default=None),
) -> StatsResponse:
    """Return aggregated market statistics and Chancen-Radar opportunities (read-only)."""
    settings = _get_settings(request)
    mode_int: Literal[100, 70, 50] = int(price_mode)  # type: ignore[assignment]
    return compute_stats(
        settings.db_path,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        amtsgericht=amtsgericht or None,
        kategorie=kategorie or None,
        status=status,
        price_mode=mode_int,
        max_budget_eur=max_budget_eur,
        land_abk=land_abk,
    )
