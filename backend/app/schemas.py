"""Pydantic response schemas matching ARCHITECTURE.md."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str = "ok"
    db_ready: bool
    listing_count: int


class GeocodeResult(BaseModel):
    query: str
    label: str
    lat: float
    lon: float
    source: Literal["local_cache", "local_listings", "nominatim"]


class ListingSummary(BaseModel):
    id: str
    zvg_id: str
    land_abk: str
    amtsgericht: str
    aktenzeichen: str
    objektart_raw: str | None = None
    objektart_kategorie: str
    adresse: str | None = None
    plz: str | None = None
    ort: str | None = None
    verkehrswert_eur: float | None = None
    grenze_50_eur: float | None = None
    grenze_70_eur: float | None = None
    termin_iso: str | None = None
    termin_raw: str | None = None
    status: str
    wertgrenzen_weggefallen: bool
    lat: float | None = None
    lon: float | None = None
    distance_km: float | None = None
    geocode_status: str
    doc_count: int = 0
    has_photos: bool = False
    first_seen_at: str | None = None
    is_new_today: bool = False
    source_url: str
    updated_at: str


class ListingsResponse(BaseModel):
    total: int
    geocoded_count: int
    limit: int | None = None
    offset: int = 0
    has_more: bool = False
    items: list[ListingSummary]


class DocumentOut(BaseModel):
    id: int
    file_id: str
    doc_type: str
    original_filename: str
    size_label: str | None = None
    url: str
    external_url: str | None = None


class ListingDetail(ListingSummary):
    art_der_versteigerung: str | None = None
    grundbuch: str | None = None
    objekt_lage_raw: str | None = None
    strasse: str | None = None
    verkehrswert_raw: str | None = None
    beschreibung: str | None = None
    ort_der_versteigerung: str | None = None
    hinweis: str | None = None
    portal_updated_at: str | None = None
    last_seen_at: str | None = None
    documents: list[DocumentOut] = Field(default_factory=list)


class AmtsgerichtFilter(BaseModel):
    name: str
    count: int


class KategorieFilter(BaseModel):
    key: str
    label: str
    count: int


class StatusCounts(BaseModel):
    active: int = 0
    cancelled: int = 0
    all: int = 0


class ValueRange(BaseModel):
    min: float | None = None
    max: float | None = None


class DateRange(BaseModel):
    min: str | None = None
    max: str | None = None


class ScrapeRunOut(BaseModel):
    id: int
    started_at: str
    finished_at: str | None = None
    states: str
    items_found: int
    items_inserted: int
    items_updated: int
    items_cancelled: int
    docs_indexed: int
    geocoded_ok: int
    status: str
    error_message: str | None = None


class FiltersResponse(BaseModel):
    amtsgerichte: list[AmtsgerichtFilter]
    kategorien: list[KategorieFilter]
    status_counts: StatusCounts
    value_range: ValueRange
    date_range: DateRange
    new_today_count: int = 0
    new_today_since: str | None = None
    last_scrape_run: ScrapeRunOut | None = None


class SyncStatusOut(BaseModel):
    state: Literal["idle", "queued", "running"] = "idle"
    all_synced: bool = False
    remaining_pending: int | None = None
    last_items_found: int = 0
    last_items_inserted: int = 0
    last_items_updated: int = 0
    max_new_per_run: int = 50
    last_run_started_at: str | None = None
    last_run_finished_at: str | None = None
    last_trigger: str | None = None
    last_error: str | None = None
    can_trigger: bool = True


class StatsKPIs(BaseModel):
    total_count: int = 0
    active_count: int = 0
    cancelled_count: int = 0
    new_today_count: int = 0
    total_volume_eur: float = 0.0
    median_eur: float | None = None
    avg_eur: float | None = None
    cancelled_ratio_pct: float = 0.0
    avg_lead_time_days: float | None = None
    no_limits_ratio_pct: float = 0.0
    docs_ratio_pct: float = 0.0
    photos_ratio_pct: float = 0.0


class RegionDensityItem(BaseModel):
    region: str
    count: int
    population: int | None = None
    per_100k: float | None = None
    selected: bool = False


class ValueBucketItem(BaseModel):
    key: str
    label: str
    min_eur: float | None = None
    max_eur: float | None = None
    count: int


class RegionMedianItem(BaseModel):
    region: str
    count: int
    median_eur: float
    selected: bool = False


class CategoryMixItem(BaseModel):
    key: str
    label: str
    count: int
    share_pct: float
    median_eur: float | None = None


class TimelinePoint(BaseModel):
    month: str
    label: str
    new_count: int
    cancelled_count: int


class CategoryCancelRateItem(BaseModel):
    key: str
    label: str
    cancelled_count: int
    total_count: int
    cancel_rate_pct: float


class OpportunityItem(BaseModel):
    id: str
    amtsgericht: str
    aktenzeichen: str
    objektart_kategorie: str
    objektart_raw: str | None = None
    adresse: str | None = None
    ort: str | None = None
    region: str
    verkehrswert_eur: float
    effective_value_eur: float
    grenze_50_eur: float | None = None
    grenze_70_eur: float | None = None
    peer_median_eur: float | None = None
    discount_pct: float | None = None
    termin_iso: str | None = None
    termin_raw: str | None = None
    wertgrenzen_weggefallen: bool = False
    doc_count: int = 0
    has_gutachten: bool = False
    has_photos: bool = False
    score: int
    reasons: list[str] = Field(default_factory=list)


class StatsResponse(BaseModel):
    price_mode: Literal[100, 70, 50] = 100
    timeframe: Literal["upcoming", "30d", "3m", "12m", "all"] = "all"
    status: Literal["active", "all"] = "all"
    population_source: str = "IT.NRW (lokal)"
    kpis: StatsKPIs
    density_by_region: list[RegionDensityItem] = Field(default_factory=list)
    value_buckets: list[ValueBucketItem] = Field(default_factory=list)
    median_by_region: list[RegionMedianItem] = Field(default_factory=list)
    by_category: list[CategoryMixItem] = Field(default_factory=list)
    timeline: list[TimelinePoint] = Field(default_factory=list)
    cancel_rate_by_category: list[CategoryCancelRateItem] = Field(default_factory=list)
    opportunities: list[OpportunityItem] = Field(default_factory=list)

