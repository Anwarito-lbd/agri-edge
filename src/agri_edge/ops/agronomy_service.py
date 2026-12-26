"""The ops station's view of agronomy: fields, weather, and recommendations.

Glue between the store (fields, station weather, soil probes) and the pure
models in `agri_edge.agronomy`. Weather comes from Open-Meteo (cached an hour;
a stale cache beats nothing when the farm's link drops) merged with the farm's
own station days, which win wherever they are complete. Days older than the
forecast service gives, back to seeding, are fetched once and kept.
"""

from __future__ import annotations

import json
import logging
import sqlite3
import threading
import time
from datetime import date, datetime, timedelta, timezone
from typing import Callable, Optional

from ..agronomy.crops import get_crop
from ..agronomy.engine import FieldProfile, assess_field
from ..agronomy.gdd import SEASON_MAX_DAYS, accumulate
from ..agronomy.weather import (
    Day,
    WeatherSeries,
    fetch_open_meteo,
    fetch_open_meteo_history,
    merge_station,
    station_days,
)
from .boundary_import import validate_polygon
from .store import OpsStore

log = logging.getLogger(__name__)

WEATHER_TTL_S = 3600.0
_cache: dict[tuple[float, float], WeatherSeries] = {}
# Every past day fetched so far, so a season is downloaded once and then only grows.
_past: dict[tuple[float, float], dict[date, Day]] = {}
# The last request for older days: (earliest day asked for, when). At most one per TTL.
_past_asked: dict[tuple[float, float], tuple[date, float]] = {}
_cache_lock = threading.Lock()
# Replaceable for tests and for an offline station: (lat, lon) -> WeatherSeries.
weather_provider: Callable[[float, float], WeatherSeries] = fetch_open_meteo
# The same for older days: (lat, lon, first day, last day) -> days.
history_provider: Callable[[float, float, date, date], list[Day]] = fetch_open_meteo_history


# -- fields ------------------------------------------------------------------------


def _init(store: OpsStore) -> None:
    if not hasattr(store, "fields"):
        store.fields = {}  # type: ignore[attr-defined]
        if store.sqlite_path:
            con = sqlite3.connect(store.sqlite_path)
            try:
                con.execute("CREATE TABLE IF NOT EXISTS fields (field_id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
                for (payload,) in con.execute("SELECT payload FROM fields"):
                    try:
                        prof = FieldProfile(**json.loads(payload)).validate()
                        store.fields[prof.field_id] = prof  # type: ignore[attr-defined]
                    except (TypeError, ValueError):
                        log.warning("skipping invalid stored field: %s", payload[:120])
                con.commit()
            finally:
                con.close()


def list_fields(store: OpsStore) -> list[FieldProfile]:
    _init(store)
    return list(store.fields.values())  # type: ignore[attr-defined]


def upsert_field(store: OpsStore, data: dict) -> FieldProfile:
    _init(store)
    allowed = set(FieldProfile.__dataclass_fields__)
    unknown = set(data) - allowed
    if unknown:
        raise ValueError(f"unknown field attribute(s): {', '.join(sorted(unknown))}")
    try:
        prof = FieldProfile(**data).validate()
    except TypeError as exc:
        raise ValueError(f"field profile incomplete: {exc}") from None
    if prof.boundary is not None:
        prof.boundary = validate_polygon(prof.boundary)
    store.fields[prof.field_id] = prof  # type: ignore[attr-defined]
    if store.sqlite_path:
        con = sqlite3.connect(store.sqlite_path)
        try:
            con.execute("CREATE TABLE IF NOT EXISTS fields (field_id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
            con.execute("INSERT OR REPLACE INTO fields(field_id, payload) VALUES (?, ?)",
                        (prof.field_id, json.dumps(prof.to_dict())))
            con.commit()
        finally:
            con.close()
    return prof


# -- weather -----------------------------------------------------------------------


def weather_for(store: OpsStore, lat: float, lon: float, elevation_m: float,
                since: Optional[date] = None) -> WeatherSeries:
    """Forecast and recent past, plus the days back to `since` when it is given."""
    key = (round(lat, 2), round(lon, 2))
    with _cache_lock:
        cached = _cache.get(key)
    if cached is None or time.time() - cached.fetched_at > WEATHER_TTL_S:
        try:
            fresh = weather_provider(lat, lon)
            with _cache_lock:
                _cache[key] = fresh
                _past.setdefault(key, {}).update(
                    {d.date: d for d in fresh.days if d.source == "model"})
            cached = fresh
        except Exception as exc:  # noqa: BLE001 - offline is normal on a farm
            log.warning("weather fetch failed (%s); using %s", exc,
                        "stale cache" if cached else "station data only")
    series = cached or WeatherSeries(lat, lon, elevation_m, provider="station-only")
    if cached and since:
        series = _back_to(since, cached, key, lat, lon)
    measured = [o for o in store.weather if not o.synthetic]
    if measured:
        series = merge_station(_copy(series), station_days(measured, lat, elevation_m))
    return series


def _back_to(since: date, recent: WeatherSeries, key: tuple[float, float],
             lat: float, lon: float) -> WeatherSeries:
    """`recent` with the days from `since` up to it, asking only for days not already held."""
    held = {d.date for d in recent.days}
    today = datetime.now(timezone.utc).date()
    older = [d for d in (since + timedelta(days=i) for i in range((today - since).days))
             if d not in held]
    with _cache_lock:
        past = _past.setdefault(key, {})
        missing = [d for d in older if d not in past]
        asked_from, asked_at = _past_asked.get(key, (date.max, 0.0))
    now = time.time()
    online = now - recent.fetched_at <= WEATHER_TTL_S
    if missing and online and (missing[0] < asked_from or now - asked_at > WEATHER_TTL_S):
        fetched: list[Day] = []
        try:
            fetched = history_provider(lat, lon, missing[0], missing[-1])
        except Exception as exc:  # noqa: BLE001 - the stage is then reported as unknown
            log.warning("weather history fetch failed (%s)", exc)
        with _cache_lock:
            past.update({d.date: d for d in fetched})
            _past_asked[key] = (missing[0], now)
    series = _copy(recent)
    series.days = sorted([past[d] for d in older if d in past] + recent.days, key=lambda d: d.date)
    return series


def _copy(ws: WeatherSeries) -> WeatherSeries:
    return WeatherSeries(ws.lat, ws.lon, ws.elevation_m, list(ws.days), list(ws.hours),
                         ws.fetched_at, ws.provider)


def clear_weather_cache() -> None:
    with _cache_lock:
        _cache.clear()
        _past.clear()
        _past_asked.clear()


# -- soil probes -----------------------------------------------------------------


def probe_vwc(store: OpsStore, zone_ids: Optional[list[str]] = None) -> dict[date, float]:
    """Daily root-zone volumetric water content (m3/m3) from the store's probes.

    The last reading of each day at each depth, averaged across depths. Only
    real readings of usable quality count; a BAD or STUCK probe must not reset
    the water balance.
    """
    latest: dict[tuple[date, str, float], tuple[str, float]] = {}
    for o in store.soil:
        if o.synthetic or o.moisture_pct is None:
            continue
        if o.quality.value not in ("GOOD", "QUESTIONABLE", "LOW_BATTERY", "WEAK_SIGNAL"):
            continue
        if zone_ids and o.zone_id not in zone_ids:
            continue
        try:
            d = datetime.fromisoformat(o.ts).date()
        except ValueError:
            continue
        k = (d, o.probe_id, o.depth_cm)
        if k not in latest or o.ts > latest[k][0]:
            latest[k] = (o.ts, o.moisture_pct / 100.0)
    by_day: dict[date, list[float]] = {}
    for (d, _, _), (_, v) in latest.items():
        by_day.setdefault(d, []).append(v)
    return {d: sum(v) / len(v) for d, v in by_day.items()}


# -- assessment ------------------------------------------------------------------


def _season_start(prof: FieldProfile, today: date) -> Optional[date]:
    """The seeding date, or None when the season is over by the calendar and needs no weather."""
    seeded = date.fromisoformat(prof.seeded)
    return seeded if (today - seeded).days <= SEASON_MAX_DAYS else None


def assess(store: OpsStore, field_id: str, today: Optional[date] = None,
           zone_ids: Optional[list[str]] = None) -> dict:
    _init(store)
    prof = store.fields.get(field_id)  # type: ignore[attr-defined]
    if prof is None:
        raise KeyError(f"unknown field {field_id}")
    today = today or datetime.now(timezone.utc).date()
    ws = weather_for(store, prof.lat, prof.lon, prof.elevation_m, _season_start(prof, today))
    return assess_field(prof, ws, today, probe_vwc=probe_vwc(store, zone_ids) or None)


def all_recommendations(store: OpsStore, today: Optional[date] = None) -> list[dict]:
    recs: list[dict] = []
    for prof in list_fields(store):
        try:
            recs += assess(store, prof.field_id, today)["recommendations"]
        except Exception as exc:  # noqa: BLE001 - one field's failure must not hide the rest
            recs.append({"field_id": prof.field_id, "kind": "data", "priority": 2,
                         "title": "Assessment failed", "action": "Check the field profile.",
                         "why": [f"{type(exc).__name__}: {exc}"], "missing": [],
                         "confidence": "low", "sources": [], "data": {}})
    return sorted(recs, key=lambda r: r["priority"])


def season_summary(store: OpsStore, field_id: str, today: Optional[date] = None) -> dict:
    _init(store)
    prof = store.fields[field_id]  # type: ignore[attr-defined]
    today = today or datetime.now(timezone.utc).date()
    ws = weather_for(store, prof.lat, prof.lon, prof.elevation_m, _season_start(prof, today))
    s = accumulate(get_crop(prof.crop), date.fromisoformat(prof.seeded),
                   [(d.date, d.t_max, d.t_min) for d in ws.days if d.date < today], today)
    return s.to_dict()
