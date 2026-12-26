"""One field, assessed: stage, water, disease, frost -> ranked recommendations.

Every recommendation carries its evidence (`why`), what it could not see
(`missing`), how much to trust it (`confidence`) and where its data came from
(`sources`). Nothing here actuates anything: a recommendation is text for a
person, and an irrigation or spray decision stays theirs.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import date
from typing import Any

from . import disease, frost
from .crops import Crop, get_crop
from .gdd import SEASON_MAX_DAYS, SeasonGDD, accumulate
from .soils import get_soil
from .water_balance import DayBalance, IrrigationAdvice, advise, run_balance
from .weather import WeatherSeries


@dataclass
class FieldProfile:
    field_id: str
    name: str
    crop: str                     # key in crops.CROPS
    seeded: str                   # ISO date
    soil: str                     # key in soils.SOILS
    lat: float
    lon: float
    elevation_m: float = 500.0
    irrigated: bool = False
    boundary: dict | None = None  # GeoJSON Polygon, optional

    def validate(self) -> "FieldProfile":
        get_crop(self.crop)
        get_soil(self.soil)
        date.fromisoformat(self.seeded)
        if not (-90 <= self.lat <= 90 and -180 <= self.lon <= 180):
            raise ValueError(f"lat/lon out of range: {self.lat}, {self.lon}")
        if not self.field_id or "/" in self.field_id or len(self.field_id) > 64:
            raise ValueError("field_id must be 1-64 characters without '/'")
        return self

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Recommendation:
    field_id: str
    kind: str                     # irrigation | disease | frost | stage | scouting | data
    priority: int                 # 1 act now, 2 this week, 3 for information
    title: str
    action: str
    why: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    confidence: str = "medium"    # low | medium | high
    sources: list[str] = field(default_factory=list)
    data: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


PRIORITY_BY_LEVEL = {"high": 1, "damaging": 1, "moderate": 2, "frost": 2}


def assess_field(profile: FieldProfile, ws: WeatherSeries, today: date,
                 probe_vwc: dict[date, float] | None = None) -> dict:
    crop = get_crop(profile.crop)
    soil = get_soil(profile.soil)
    seeded = date.fromisoformat(profile.seeded)
    past_days = [(d.date, d.t_max, d.t_min) for d in ws.days if d.date < today]
    season = accumulate(crop, seeded, past_days, today)
    sources = sorted({d.source for d in ws.days if d.date < today}) or ["none"]
    recs: list[Recommendation] = []

    def rec(**kw) -> None:
        recs.append(Recommendation(field_id=profile.field_id, sources=list(sources), **kw))

    if season.status == "over":
        return _season_over(profile, crop, season, sources, ws, today)

    elapsed = (today - seeded).days
    if season.days == 0:
        rec(kind="data", priority=2, title="No weather since seeding",
            action="Connect a weather station or check the forecast service.",
            why=["Growth stage, water use and disease risk all need daily weather."],
            confidence="low")
    elif season.status == "unknown":
        rec(kind="data", priority=2,
            title=f"{elapsed - season.days} days of weather missing since seeding",
            action="The growth stage is not known, so stage, irrigation and disease advice is held "
                   "back. Check the stage in the field.",
            why=[f"Weather covers {season.days} of {elapsed} days since seeding."],
            confidence="low")

    if season.status == "unknown":
        # Water use and rooting depth follow the stage, so there is no balance without it.
        balance = []
        water = IrrigationAdvice("no-data", 0.0, 0.0, 0.0, 0.0, None,
                                 ["The growth stage is not known, so there is no water balance."],
                                 confidence="low")
    else:
        rec(kind="stage", priority=3,
            title=f"{crop.name}: BBCH {season.stage_bbch} ({season.stage_name})",
            action=f"Next: {season.next_stage} in about {season.gdd_to_next:.0f} GDD.",
            why=[_heat(crop, season)],
            missing=["stage thresholds are regional defaults; confirm stage in the field"],
            confidence="medium", data=season.to_dict())
        balance = run_balance(crop, soil, seeded, ws.days, probe_vwc=probe_vwc)
        water = advise(balance, today)
    if profile.irrigated and water.action in ("irrigate", "wait"):
        rec(kind="irrigation", priority=1 if water.days_until_stress in (0, 1) else 2,
            title=(f"Irrigate {water.amount_mm:.0f} mm" if water.action == "irrigate"
                   else "Irrigation due, but rain is forecast"),
            action=water.why[-1], why=water.why[:-1], confidence=water.confidence,
            missing=[] if probe_vwc else ["no soil probe in this field; depletion is modelled"],
            data=water.to_dict())
    elif not profile.irrigated and water.action == "irrigate":
        rec(kind="irrigation", priority=3, title="Dryland crop entering water stress",
            action="No irrigation on this field; expect reduced growth. Consider it in "
                   "yield expectations and input decisions.",
            why=water.why[:-1], confidence=water.confidence, data=water.to_dict())

    diseases = disease.assess(profile.crop, ws, today, season.stage_bbch)
    for risk in diseases:
        if risk.in_window and risk.level in ("moderate", "high"):
            rec(kind="disease", priority=PRIORITY_BY_LEVEL[risk.level],
                title=f"{risk.disease.capitalize()} risk {risk.level}",
                action=risk.action, why=risk.why, missing=risk.missing,
                confidence="medium", data=risk.to_dict())

    fr = frost.assess(profile.crop, ws, today, season.stage_bbch)
    if fr.level in ("frost", "damaging"):
        rec(kind="frost", priority=PRIORITY_BY_LEVEL[fr.level],
            title=f"Frost {fr.min_forecast_c:.1f} C forecast on {fr.on}",
            action=fr.action, why=fr.why, data=fr.to_dict(),
            confidence="low" if season.status == "unknown" else "medium",
            missing=["growth stage"] if season.status == "unknown" else [])

    return _answer(profile, today, season, water, balance, diseases, fr, recs, sources)


def _heat(crop: Crop, season: SeasonGDD) -> str:
    return (f"{season.gdd:.0f} growing degree days (base {crop.base_c:.0f} C) since seeding "
            f"on {season.seeded}.")


def _season_over(profile: FieldProfile, crop: Crop, season: SeasonGDD, sources: list[str],
                 ws: WeatherSeries, today: date) -> dict:
    """A ripe or harvested crop: say so, and give no frost, disease or irrigation advice."""
    elapsed = (today - date.fromisoformat(season.seeded)).days
    note = "The season is over for this crop."
    stage = Recommendation(
        field_id=profile.field_id, kind="stage", priority=3, title=f"{crop.name}: season over",
        action="No frost, disease or irrigation advice is given for a finished crop. After harvest, "
               "enter the next crop and its seeding date.",
        why=[f"Seeded {elapsed} days ago, longer than this crop's season."
             if elapsed > SEASON_MAX_DAYS else _heat(crop, season)],
        missing=["harvest date; confirm in the field that the crop is ripe or harvested"],
        confidence="medium", sources=sources, data=season.to_dict())
    return _answer(profile, today, season,
                   IrrigationAdvice("none", 0.0, 0.0, 0.0, 0.0, None, [note]), [],
                   disease.assess(profile.crop, ws, today, season.stage_bbch),
                   frost.FrostRisk("none", None, None, None, "season over", [note]), [stage], sources)


def _answer(profile: FieldProfile, today: date, season: SeasonGDD, water: IrrigationAdvice,
            balance: list[DayBalance], diseases: list[disease.DiseaseRisk], fr: frost.FrostRisk,
            recs: list[Recommendation], sources: list[str]) -> dict:
    recs.sort(key=lambda r: r.priority)
    return {
        "field": profile.to_dict(),
        "today": today.isoformat(),
        "season": season.to_dict(),
        "water": water.to_dict(),
        "balance_tail": [b.to_dict() for b in balance[-14:]],
        "diseases": [r.to_dict() for r in diseases],
        "frost": fr.to_dict(),
        "recommendations": [r.to_dict() for r in recs],
        "weather_sources": sources,
        "calibrated": False,
    }
