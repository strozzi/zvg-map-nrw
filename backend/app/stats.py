"""Read-only market statistics and Chancen-Radar scoring for ImmoHammer."""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any, Literal

from .db import (
    KATEGORIE_LABELS,
    KATEGORIE_ORDER,
    _today_bounds_utc,
    compute_limits,
    open_readonly_db,
)
from .schemas import (
    CategoryCancelRateItem,
    CategoryMixItem,
    OpportunityItem,
    RegionDensityItem,
    RegionMedianItem,
    StatsKPIs,
    StatsResponse,
    TimelinePoint,
    ValueBucketItem,
)

_DATA_FILE = Path(__file__).resolve().parent / "data" / "nrw_population.json"

_VALUE_BUCKETS: tuple[tuple[str, str, float | None, float | None], ...] = (
    ("lt_100k", "< 100k €", None, 100_000.0),
    ("100k_200k", "100k–200k €", 100_000.0, 200_000.0),
    ("200k_350k", "200k–350k €", 200_000.0, 350_000.0),
    ("350k_500k", "350k–500k €", 350_000.0, 500_000.0),
    ("gt_500k", "> 500k €", 500_000.0, None),
)

_MONTH_NAMES_DE: tuple[str, ...] = (
    "Jan",
    "Feb",
    "Mär",
    "Apr",
    "Mai",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Okt",
    "Nov",
    "Dez",
)

_STATS_SQL = """
SELECT
    l.id,
    l.land_abk,
    l.amtsgericht,
    l.aktenzeichen,
    l.objektart_raw,
    l.objektart_kategorie,
    l.adresse,
    l.ort,
    l.verkehrswert_eur,
    l.termin_iso,
    l.termin_raw,
    l.status,
    l.wertgrenzen_weggefallen,
    l.first_seen_at,
    l.updated_at,
    COALESCE(d.doc_count, 0) AS doc_count,
    COALESCE(d.has_photos, 0) AS has_photos,
    COALESCE(d.has_gutachten, 0) AS has_gutachten
FROM listings l
LEFT JOIN (
    SELECT
        listing_id,
        COUNT(*) AS doc_count,
        MAX(CASE WHEN doc_type = 'foto' THEN 1 ELSE 0 END) AS has_photos,
        MAX(CASE WHEN doc_type = 'gutachten' THEN 1 ELSE 0 END) AS has_gutachten
    FROM documents
    GROUP BY listing_id
) d ON d.listing_id = l.id
"""


@lru_cache(maxsize=1)
def _load_population_data() -> dict[str, Any]:
    if not _DATA_FILE.is_file():
        return {"source": "IT.NRW (lokal)", "regions": {}, "court_to_region": {}}
    with _DATA_FILE.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def resolve_region(amtsgericht: str, pop_data: dict[str, Any]) -> str:
    """Map an Amtsgericht name to its Kreis / kreisfreie Stadt key."""
    clean = (amtsgericht or "").strip()
    if not clean:
        return "Unbekannt"
    mapping: dict[str, str] = pop_data.get("court_to_region", {})
    if clean in mapping:
        return mapping[clean]
    regions: dict[str, int] = pop_data.get("regions", {})
    if clean in regions:
        return clean
    return clean


def _parse_date(value: str | None) -> datetime | None:
    if not value:
        return None
    text = str(value).strip()
    if len(text) < 10:
        return None
    try:
        return datetime.strptime(text[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _month_label(month_key: str) -> str:
    try:
        year, month = month_key.split("-")
        idx = int(month) - 1
        return f"{_MONTH_NAMES_DE[idx]} {year[2:]}"
    except (ValueError, IndexError):
        return month_key


def _empty_response(
    *,
    price_mode: Literal[100, 70, 50],
    timeframe: Literal["upcoming", "30d", "3m", "12m", "all"],
    status: Literal["active", "all"],
    source: str,
) -> StatsResponse:
    return StatsResponse(
        price_mode=price_mode,
        timeframe=timeframe,
        status=status,
        population_source=source,
        kpis=StatsKPIs(),
        value_buckets=[
            ValueBucketItem(key=k, label=lbl, min_eur=mn, max_eur=mx, count=0)
            for k, lbl, mn, mx in _VALUE_BUCKETS
        ],
    )


def _matches_timeframe(
    row: dict[str, Any],
    *,
    timeframe: str,
    date_from: str | None,
    date_to: str | None,
    today_date: str,
    today_dt: datetime,
) -> bool:
    termin_str = str(row["termin_iso"] or "")[:10]
    first_seen_str = str(row["first_seen_at"] or "")[:10]
    ref_str = termin_str or first_seen_str

    if date_from and (not ref_str or ref_str < date_from):
        return False
    if date_to and (not ref_str or ref_str > date_to):
        return False

    if timeframe == "upcoming":
        return bool(termin_str and termin_str >= today_date)
    if timeframe == "30d":
        cutoff = (today_dt - timedelta(days=30)).strftime("%Y-%m-%d")
        return bool(ref_str and ref_str >= cutoff)
    if timeframe == "3m":
        cutoff = (today_dt - timedelta(days=90)).strftime("%Y-%m-%d")
        return bool(ref_str and ref_str >= cutoff)
    if timeframe == "12m":
        cutoff = (today_dt - timedelta(days=365)).strftime("%Y-%m-%d")
        return bool(ref_str and ref_str >= cutoff)
    return True


def _score_opportunities(
    rows: list[dict[str, Any]],
    *,
    price_factor: float,
    max_budget_eur: float | None,
    limit: int = 8,
) -> list[OpportunityItem]:
    active_priced = [
        r for r in rows if r["status"] == "active" and r["verkehrswert_eur"] and r["verkehrswert_eur"] > 0
    ]
    if not active_priced:
        return []

    by_cat_reg: dict[tuple[str, str], list[float]] = defaultdict(list)
    by_cat: dict[str, list[float]] = defaultdict(list)
    all_vals: list[float] = []

    for r in active_priced:
        eff = float(r["verkehrswert_eur"]) * price_factor
        by_cat_reg[(r["objektart_kategorie"], r["region"])].append(eff)
        by_cat[r["objektart_kategorie"]].append(eff)
        all_vals.append(eff)

    overall_median = median(all_vals)
    scored: list[OpportunityItem] = []

    for r in active_priced:
        vw = float(r["verkehrswert_eur"])
        eff = round(vw * price_factor, 2)
        if max_budget_eur is not None and eff > max_budget_eur:
            continue

        cat_reg_vals = by_cat_reg[(r["objektart_kategorie"], r["region"])]
        cat_vals = by_cat[r["objektart_kategorie"]]
        if len(cat_reg_vals) >= 3:
            peer_med = float(median(cat_reg_vals))
            peer_scope = r["region"]
        elif len(cat_vals) >= 2:
            peer_med = float(median(cat_vals))
            peer_scope = KATEGORIE_LABELS.get(r["objektart_kategorie"], r["objektart_kategorie"])
        else:
            peer_med = float(overall_median)
            peer_scope = "Gesamt"

        discount_pct = ((peer_med - eff) / peer_med * 100.0) if peer_med > 0 else 0.0

        score = 0
        reasons: list[str] = []

        # 1. Discount vs peer median (up to 40 pts)
        if discount_pct >= 30:
            score += 40
            reasons.append(f"–{round(discount_pct)} % unter Median ({peer_scope})")
        elif discount_pct >= 15:
            score += 30
            reasons.append(f"–{round(discount_pct)} % unter Median ({peer_scope})")
        elif discount_pct > 0:
            score += int(round((discount_pct / 15.0) * 20.0))
            reasons.append(f"–{round(discount_pct)} % unter Median ({peer_scope})")

        # 2. Affordable position vs peer median (up to 20 pts)
        if eff <= peer_med * 0.75:
            score += 20
        elif eff <= peer_med:
            score += 12

        # 3. Statutory value limits waived (20 pts)
        if r["wertgrenzen_weggefallen"]:
            score += 20
            reasons.append("Wertgrenzen weggefallen")

        # 4. Document completeness (up to 20 pts)
        if r["has_gutachten"]:
            score += 10
            reasons.append("Gutachten")
        if r["has_photos"]:
            score += 5
            reasons.append("Fotos")
        if r["doc_count"] >= 2:
            score += 5

        grenze_50, grenze_70 = compute_limits(vw)
        scored.append(
            OpportunityItem(
                id=str(r["id"]),
                amtsgericht=str(r["amtsgericht"]),
                aktenzeichen=str(r["aktenzeichen"]),
                objektart_kategorie=str(r["objektart_kategorie"]),
                objektart_raw=r["objektart_raw"],
                adresse=r["adresse"],
                ort=r["ort"],
                region=str(r["region"]),
                verkehrswert_eur=vw,
                effective_value_eur=eff,
                grenze_50_eur=grenze_50,
                grenze_70_eur=grenze_70,
                peer_median_eur=round(peer_med, 2),
                discount_pct=round(discount_pct, 1),
                termin_iso=r["termin_iso"],
                termin_raw=r["termin_raw"],
                wertgrenzen_weggefallen=bool(r["wertgrenzen_weggefallen"]),
                doc_count=int(r["doc_count"]),
                has_gutachten=bool(r["has_gutachten"]),
                has_photos=bool(r["has_photos"]),
                score=min(100, score),
                reasons=reasons,
            )
        )

    scored.sort(key=lambda item: (-item.score, item.effective_value_eur, item.id))
    return scored[:limit]


def compute_stats(
    db_path: Path,
    *,
    timeframe: Literal["upcoming", "30d", "3m", "12m", "all"] = "all",
    date_from: str | None = None,
    date_to: str | None = None,
    amtsgericht: list[str] | None = None,
    kategorie: list[str] | None = None,
    status: Literal["active", "all"] = "all",
    price_mode: Literal[100, 70, 50] = 100,
    max_budget_eur: float | None = None,
    land_abk: str | None = None,
) -> StatsResponse:
    """Compute aggregated market statistics and Chancen-Radar opportunities (read-only)."""
    pop_data = _load_population_data()
    pop_source = str(pop_data.get("source") or "IT.NRW (lokal)")
    pop_regions: dict[str, int] = pop_data.get("regions", {})

    try:
        with open_readonly_db(db_path) as conn:
            if conn is None:
                return _empty_response(
                    price_mode=price_mode,
                    timeframe=timeframe,
                    status=status,
                    source=pop_source,
                )
            raw_rows = conn.execute(_STATS_SQL).fetchall()
    except sqlite3.OperationalError:
        return _empty_response(
            price_mode=price_mode,
            timeframe=timeframe,
            status=status,
            source=pop_source,
        )

    today_date, today_start_utc = _today_bounds_utc()
    today_dt = datetime.strptime(today_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    price_factor = float(price_mode) / 100.0

    clean_ag = {item.strip() for item in (amtsgericht or []) if item and item.strip()}
    clean_kat = {item.strip() for item in (kategorie or []) if item and item.strip()}
    selected_regions = {resolve_region(ag, pop_data) for ag in clean_ag}

    base_rows: list[dict[str, Any]] = []
    for raw in raw_rows:
        if land_abk and str(raw["land_abk"] or "").lower() != land_abk.strip().lower():
            continue
        item = dict(raw)
        item["region"] = resolve_region(str(raw["amtsgericht"]), pop_data)
        item["wertgrenzen_weggefallen"] = bool(raw["wertgrenzen_weggefallen"])
        item["doc_count"] = int(raw["doc_count"] or 0)
        item["has_photos"] = bool(raw["has_photos"])
        item["has_gutachten"] = bool(raw["has_gutachten"])
        if not _matches_timeframe(
            item,
            timeframe=timeframe,
            date_from=date_from,
            date_to=date_to,
            today_date=today_date,
            today_dt=today_dt,
        ):
            continue
        if clean_kat and item["objektart_kategorie"] not in clean_kat:
            continue
        base_rows.append(item)

    # ignoreRegion set (for context highlighting in comparison charts)
    all_region_rows = [
        r for r in base_rows if (status == "all" or r["status"] == "active")
    ]
    # ignoreStatus set (for truthful cancellation rates)
    all_status_rows = [
        r for r in base_rows if (not clean_ag or r["amtsgericht"] in clean_ag)
    ]
    # Fully filtered rows (active filters applied)
    filtered = [
        r for r in all_status_rows if (status == "all" or r["status"] == "active")
    ]

    # --- KPIs ---
    active_count = sum(1 for r in all_status_rows if r["status"] == "active")
    cancelled_count = sum(1 for r in all_status_rows if r["status"] == "cancelled")
    new_today_count = sum(
        1
        for r in filtered
        if r["first_seen_at"] and str(r["first_seen_at"]) >= today_start_utc
    )

    eff_values = [
        float(r["verkehrswert_eur"]) * price_factor
        for r in filtered
        if r["verkehrswert_eur"] is not None and r["verkehrswert_eur"] > 0
    ]
    total_volume = round(sum(eff_values), 2)
    median_val = round(float(median(eff_values)), 2) if eff_values else None
    avg_val = round(sum(eff_values) / len(eff_values), 2) if eff_values else None

    status_base_total = active_count + cancelled_count
    cancelled_ratio = (
        round((cancelled_count / status_base_total) * 100.0, 1)
        if status_base_total > 0
        else 0.0
    )

    lead_days: list[int] = []
    for r in filtered:
        t_dt = _parse_date(r["termin_iso"])
        f_dt = _parse_date(r["first_seen_at"])
        if t_dt and f_dt:
            diff = (t_dt - f_dt).days
            if 0 <= diff <= 365:
                lead_days.append(diff)
    avg_lead = round(sum(lead_days) / len(lead_days), 1) if lead_days else None

    n_filt = len(filtered)
    no_limits_ratio = (
        round((sum(1 for r in filtered if r["wertgrenzen_weggefallen"]) / n_filt) * 100.0, 1)
        if n_filt > 0
        else 0.0
    )
    docs_ratio = (
        round((sum(1 for r in filtered if r["doc_count"] > 0) / n_filt) * 100.0, 1)
        if n_filt > 0
        else 0.0
    )
    photos_ratio = (
        round((sum(1 for r in filtered if r["has_photos"]) / n_filt) * 100.0, 1)
        if n_filt > 0
        else 0.0
    )

    kpis = StatsKPIs(
        total_count=n_filt,
        active_count=active_count,
        cancelled_count=cancelled_count,
        new_today_count=new_today_count,
        total_volume_eur=total_volume,
        median_eur=median_val,
        avg_eur=avg_val,
        cancelled_ratio_pct=cancelled_ratio,
        avg_lead_time_days=avg_lead,
        no_limits_ratio_pct=no_limits_ratio,
        docs_ratio_pct=docs_ratio,
        photos_ratio_pct=photos_ratio,
    )

    # --- Chart 1: Density per 100k inhabitants (ignoreRegion) ---
    reg_counts: dict[str, int] = defaultdict(int)
    reg_prices: dict[str, list[float]] = defaultdict(list)
    for r in all_region_rows:
        reg = str(r["region"])
        reg_counts[reg] += 1
        if r["verkehrswert_eur"] is not None and r["verkehrswert_eur"] > 0:
            reg_prices[reg].append(float(r["verkehrswert_eur"]) * price_factor)

    density_items: list[RegionDensityItem] = []
    for reg, cnt in reg_counts.items():
        pop = pop_regions.get(reg)
        per_100k = round((cnt / pop) * 100_000.0, 2) if pop and pop > 0 else None
        density_items.append(
            RegionDensityItem(
                region=reg,
                count=cnt,
                population=pop,
                per_100k=per_100k,
                selected=bool(selected_regions and reg in selected_regions),
            )
        )
    density_items.sort(
        key=lambda d: (
            d.per_100k is None,
            -(d.per_100k or 0.0),
            -d.count,
            d.region,
        )
    )
    top_density = density_items[:10]
    for item in density_items[10:]:
        if item.selected:
            top_density.append(item)

    # --- Chart 2: Value Buckets ---
    bucket_counts = [0] * len(_VALUE_BUCKETS)
    for val in eff_values:
        for idx, (_, _, mn, mx) in enumerate(_VALUE_BUCKETS):
            if (mn is None or val >= mn) and (mx is None or val < mx):
                bucket_counts[idx] += 1
                break
    value_buckets = [
        ValueBucketItem(key=k, label=lbl, min_eur=mn, max_eur=mx, count=bucket_counts[idx])
        for idx, (k, lbl, mn, mx) in enumerate(_VALUE_BUCKETS)
    ]

    # --- Chart 3: Median price by region (ignoreRegion) ---
    median_items: list[RegionMedianItem] = []
    for reg, vals in reg_prices.items():
        if not vals:
            continue
        median_items.append(
            RegionMedianItem(
                region=reg,
                count=len(vals),
                median_eur=round(float(median(vals)), 2),
                selected=bool(selected_regions and reg in selected_regions),
            )
        )
    median_items.sort(key=lambda m: (-m.median_eur, m.region))
    top_medians = median_items[:10]
    for item in median_items[10:]:
        if item.selected:
            top_medians.append(item)

    # --- Chart 4: Category Mix ---
    cat_counts: dict[str, int] = defaultdict(int)
    cat_prices: dict[str, list[float]] = defaultdict(list)
    for r in filtered:
        key = str(r["objektart_kategorie"])
        cat_counts[key] += 1
        if r["verkehrswert_eur"] is not None and r["verkehrswert_eur"] > 0:
            cat_prices[key].append(float(r["verkehrswert_eur"]) * price_factor)

    by_category = [
        CategoryMixItem(
            key=key,
            label=KATEGORIE_LABELS.get(key, key),
            count=cat_counts[key],
            share_pct=round((cat_counts[key] / n_filt) * 100.0, 1) if n_filt > 0 else 0.0,
            median_eur=round(float(median(cat_prices[key])), 2) if cat_prices[key] else None,
        )
        for key in KATEGORIE_ORDER
        if cat_counts[key] > 0
    ]

    # --- Chart 5: Monthly Timeline (new vs cancelled from SQLite history) ---
    new_by_month: dict[str, int] = defaultdict(int)
    cancel_by_month: dict[str, int] = defaultdict(int)
    for r in all_status_rows:
        f_month = str(r["first_seen_at"] or "")[:7]
        if len(f_month) == 7:
            new_by_month[f_month] += 1
        if r["status"] == "cancelled":
            u_month = str(r["updated_at"] or r["first_seen_at"] or "")[:7]
            if len(u_month) == 7:
                cancel_by_month[u_month] += 1
    months = sorted(set(new_by_month.keys()) | set(cancel_by_month.keys()))[-12:]
    timeline = [
        TimelinePoint(
            month=m,
            label=_month_label(m),
            new_count=new_by_month[m],
            cancelled_count=cancel_by_month[m],
        )
        for m in months
    ]

    # --- Chart 6: Cancellation rate by category (ignoreStatus) ---
    cat_total_all: dict[str, int] = defaultdict(int)
    cat_cancel_all: dict[str, int] = defaultdict(int)
    for r in all_status_rows:
        key = str(r["objektart_kategorie"])
        cat_total_all[key] += 1
        if r["status"] == "cancelled":
            cat_cancel_all[key] += 1

    cancel_rate_by_category = [
        CategoryCancelRateItem(
            key=key,
            label=KATEGORIE_LABELS.get(key, key),
            cancelled_count=cat_cancel_all[key],
            total_count=cat_total_all[key],
            cancel_rate_pct=round((cat_cancel_all[key] / cat_total_all[key]) * 100.0, 1),
        )
        for key in KATEGORIE_ORDER
        if cat_total_all[key] > 0
    ]
    cancel_rate_by_category.sort(key=lambda c: (-c.cancel_rate_pct, -c.total_count, c.key))

    # --- Chancen-Radar Opportunities ---
    opportunities = _score_opportunities(
        filtered,
        price_factor=price_factor,
        max_budget_eur=max_budget_eur,
        limit=8,
    )

    return StatsResponse(
        price_mode=price_mode,
        timeframe=timeframe,
        status=status,
        population_source=pop_source,
        kpis=kpis,
        density_by_region=top_density,
        value_buckets=value_buckets,
        median_by_region=top_medians,
        by_category=by_category,
        timeline=timeline,
        cancel_rate_by_category=cancel_rate_by_category,
        opportunities=opportunities,
    )
