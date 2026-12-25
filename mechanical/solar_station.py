"""A solar charging station for the drone, tried against 25 real prairie summers.

One question: how much panel and how much battery does it take to fly about four
batteries a day (roughly one 160-acre quarter section) near Regina, and on how
many days would the sun not have been enough?

The sun, air temperature and wind are day-by-day values for 2001 to 2025. The
drone's side comes from `airframe_spec.py`. Everything else is a sourced or an
assumed number, listed in FACTS with where it came from. Nothing has been built,
so nothing here is a measurement of our own.

    python mechanical/solar_station.py

The station never sends anything to the flight controller, and this file only
does arithmetic. See docs/DOCK_INTERFACE.md for what the station may say.
"""

from __future__ import annotations

import csv
import json
import math
import sys
from collections.abc import Iterable
from dataclasses import dataclass, replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from airframe_spec import Airframe, coverage_ha_per_h  # noqa: E402

DATA = Path(__file__).resolve().parent / "data" / "regina_daily_2001_2025.csv"
LATITUDE_DEG = 50.45
QUARTER_SECTION_HA = 64.75
SEASON_MONTHS = (5, 6, 7, 8, 9)
PANEL_SLOPE_M = 1.13     # length of each panel along its tilt
TRAILER_GAP_M = 5.0      # least distance from the landing mat: satellite positions can be metres out
FOLD_GUST_KMH = 60.0     # panels are folded flat before gusts this strong


@dataclass(frozen=True)
class Fact:
    """A number and how far to trust it.

    basis: "sourced" (a maker, agency or paper says so; link in `why`) or
    "assumed" (our judgement). None is "measured", because nothing has been
    built. The weather file is a satellite and weather-model estimate.
    """

    value: float
    unit: str
    basis: str
    why: str


TATTU = "https://genstattu.com/ta-p2-25c-10000-6s1p-ec5.html"
VICTRON_LFP = "https://www.fisheriessupply.com/product-resources/victron-energy/smartbatteriesdatasheet-pdf"
VICTRON_MPPT = (
    "https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/"
    "technical-specifications.html"
)
PANEL = "https://cdn.enfsolar.com/z/pp/2025/6/6ugaa9z392h3s2/63dd57dbaa1467dede76e46f-mono-n-topcon-410-430w-full-black.pdf"
HONDA = (
    "https://hondanews.com/en-US/power-equipment/releases/release-60f8b86b82a14607a3e13e208c572efc-"
    "honda-eu2200i-super-quiet-series-generator-technical-specifications"
)
NRCAN_IDLE = "https://oee.nrcan.gc.ca/transportation/idling/facts.cfm"

FACTS: dict[str, Fact] = {
    # Panel
    "system_loss": Fact(0.14, "fraction", "sourced", "PVWatts default for wiring, mismatch, light dirt, downtime: https://www.osti.gov/servlets/purl/1661115"),
    "field_dust_loss": Fact(0.05, "fraction", "assumed", "extra dust beside a gravel road; no prairie measurement found"),
    "panel_temp_coeff": Fact(-0.0034, "per C", "sourced", PANEL),
    "panel_nmot": Fact(42.0, "C", "sourced", PANEL),
    "panel_w_per_m2": Fact(220.0, "W/m2", "sourced", PANEL),
    "panel_voc_temp_coeff": Fact(-0.0026, "per C", "sourced", PANEL),
    "controller_max_v": Fact(100.0, "V", "sourced", VICTRON_MPPT),
    "bus_full_v": Fact(28.4, "V", "sourced", "recommended full voltage of a 24 V LiFePO4 battery: " + VICTRON_LFP),
    "controller_efficiency": Fact(0.98, "fraction", "sourced", VICTRON_MPPT),
    "ground_reflectance": Fact(0.20, "fraction", "assumed", "usual value for soil and grass"),
    # Station battery (LiFePO4)
    "station_round_trip": Fact(0.92, "fraction", "sourced", VICTRON_LFP),
    "station_floor": Fact(0.20, "fraction", "assumed", "never plan to the bottom of the battery"),
    "station_charge_min_c": Fact(5.0, "C", "sourced", VICTRON_LFP),
    "station_charge_max_c": Fact(50.0, "C", "sourced", VICTRON_LFP),
    # Charging the drone's battery
    "charger_efficiency": Fact(0.90, "fraction", "assumed", "makers of small chargers do not publish it; measure it"),
    "drone_charge_efficiency": Fact(0.95, "fraction", "assumed", "energy out over energy in for a lithium polymer pack"),
    "drone_charge_min_c": Fact(10.0, "C", "sourced", TATTU),
    "drone_charge_max_c": Fact(45.0, "C", "sourced", TATTU),
    "drone_charge_max_a": Fact(10.0, "A", "sourced", TATTU),
    "drone_charge_typical_a": Fact(5.0, "A", "sourced", TATTU),
    "charge_tail_min": Fact(20.0, "min", "assumed", "the last part of a charge is slow, plus cell balancing"),
    "cooldown_min": Fact(15.0, "min", "assumed", "a pack lands warm; check its temperature, not the clock"),
    "turnaround_min": Fact(5.0, "min", "assumed", "land, shut the computer down, swap, check, take off"),
    # The station itself
    "own_use_w": Fact(5.0, "W", "assumed", "small controller, sensors, radio, charger idling, averaged over 24 h"),
    "box_heat_loss_w_per_k": Fact(2.0, "W/K", "assumed", "two insulated half-metre boxes with some leaks"),
    "daylight_share": Fact(0.60, "fraction", "assumed", "share of a day's sun that arrives before the last pack must be charged"),
    # Wind
    "gust_factor": Fact(1.5, "ratio", "assumed", "strongest gust over strongest hourly wind"),
    "panel_force_coeff": Fact(1.5, "ratio", "assumed", "flat plate in open wind; an engineer must replace this with a code value"),
    "ground_friction": Fact(0.40, "ratio", "assumed", "steel or rubber on soil or gravel"),
    "record_gust_kmh": Fact(115.0, "km/h", "sourced", "highest wind recorded at Regina airport: https://parc.ca/saskadapt/extreme-events/wind.html"),
    # The alternatives
    "generator_l_per_h": Fact(3.6 / 8.1, "L/h", "sourced", "3.6 L tank, 8.1 h at quarter load (450 W): " + HONDA),
    "idling_l_per_h": Fact(1.5, "L/h", "sourced", "a quarter litre per ten minutes, 3 L engine: " + NRCAN_IDLE),
    "co2_kg_per_l": Fact(2.3, "kg/L", "sourced", NRCAN_IDLE),
    "grid_co2_kg_per_kwh": Fact(0.63, "kg/kWh", "sourced", "Saskatchewan: https://neb-one.gc.ca/en/data-analysis/energy-markets/province-territory-energy-profiles/saskatchewan.html"),
    "mains_supply_efficiency": Fact(0.90, "fraction", "assumed", "wall or generator power to 24 V"),
    "panel_co2_kg_per_kw": Fact(465.0, "kg/kW", "sourced", "412 to 517 by panel type: https://par.nsf.gov/servlets/purl/10586461"),
    "battery_co2_kg_per_kwh": Fact(62.0, "kg/kWh", "sourced", "54 to 69 for LiFePO4: https://pmc.ncbi.nlm.nih.gov/articles/PMC11603021/"),
}


def fact(name: str) -> float:
    return FACTS[name].value


# ---------------------------------------------------------------------------
# Weather
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Day:
    date: str          # YYYYMMDD
    ghi: float         # kWh/m2 on a flat surface
    tmin: float
    tmean: float
    tmax: float
    wind_max: float    # m/s, strongest hourly mean at 10 m

    @property
    def year(self) -> int:
        return int(self.date[:4])

    @property
    def month(self) -> int:
        return int(self.date[4:6])

    @property
    def day_of_year(self) -> int:
        y, m, d = self.year, self.month, int(self.date[6:])
        leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
        return sum((31, 28 + leap, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[: m - 1]) + d


def load_days(path: Path = DATA, months: Iterable[int] = SEASON_MONTHS) -> list[Day]:
    wanted = set(months)
    with open(path, encoding="utf-8", newline="") as fh:
        rows = csv.reader(line for line in fh if not line.startswith("#"))
        next(rows)
        days = [Day(r[0], *map(float, r[1:])) for r in rows]
    return [d for d in days if d.month in wanted]


def hours_below(day: Day, threshold_c: float) -> tuple[float, float]:
    """(hours, degree-hours) below a threshold, for a smooth day from tmin to tmax."""
    mid, half = (day.tmax + day.tmin) / 2.0, (day.tmax - day.tmin) / 2.0
    hours = degree_hours = 0.0
    for h in range(24):
        gap = threshold_c - (mid + half * math.cos(2.0 * math.pi * (h + 0.5) / 24.0))
        if gap > 0:
            hours += 1.0
            degree_hours += gap
    return hours, degree_hours


# ---------------------------------------------------------------------------
# Sun to electricity
# ---------------------------------------------------------------------------


def tilted_sun_kwh_m2(
    ghi: float, day_of_year: int, tilt_deg: float, latitude_deg: float = LATITUDE_DEG
) -> float:
    """Daily sun on a south-facing panel, from daily sun on flat ground.

    Splits the day into direct and scattered light with the Erbs, Klein and
    Duffie daily rule (coefficients as in https://rdrr.io/cran/solaR/src/R/corrFdKt.R),
    then tilts each part the standard way (Liu and Jordan).
    """
    lat, tilt = math.radians(latitude_deg), math.radians(tilt_deg)
    dec = math.radians(23.45) * math.sin(2.0 * math.pi * (284 + day_of_year) / 365.0)
    ws = math.acos(max(-1.0, min(1.0, -math.tan(lat) * math.tan(dec))))
    ws_tilted = min(ws, math.acos(max(-1.0, min(1.0, -math.tan(lat - tilt) * math.tan(dec)))))
    flat_beam = math.cos(lat) * math.cos(dec) * math.sin(ws) + ws * math.sin(lat) * math.sin(dec)
    above_air = (24.0 / math.pi * 1.367
                 * (1.0 + 0.033 * math.cos(2.0 * math.pi * day_of_year / 365.0)) * flat_beam)
    kt = min(1.0, ghi / above_air)
    if ws < 1.4208:
        fd = (1 - 0.2727 * kt + 2.4495 * kt**2 - 11.9514 * kt**3 + 9.3879 * kt**4
              if kt < 0.715 else 0.143)
    else:
        fd = 1 + 0.2832 * kt - 2.5557 * kt**2 + 0.8448 * kt**3 if kt < 0.722 else 0.175
    fd = max(0.0, min(1.0, fd))
    rb = (math.cos(lat - tilt) * math.cos(dec) * math.sin(ws_tilted)
          + ws_tilted * math.sin(lat - tilt) * math.sin(dec)) / flat_beam
    return ghi * ((1 - fd) * rb + fd * (1 + math.cos(tilt)) / 2.0
                  + fact("ground_reflectance") * (1 - math.cos(tilt)) / 2.0)


# ---------------------------------------------------------------------------
# The station
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Station:
    panel_w: float = 430.0
    battery_wh: float = 2560.0      # printed size; the bottom fifth is never used
    # 25 degrees collects under 1% more, but a steeper panel is a bigger sail.
    tilt_deg: float = 15.0
    flights_wanted: int = 4

    @property
    def panel_area_m2(self) -> float:
        return self.panel_w / fact("panel_w_per_m2")

    @property
    def usable_wh(self) -> float:
        return self.battery_wh * (1.0 - fact("station_floor"))

    def panel_wh(self, day: Day) -> float:
        """What the panel puts on the 24 V bus in one day."""
        sun = tilted_sun_kwh_m2(day.ghi, day.day_of_year, self.tilt_deg)
        # Ten hours is a typical length for the productive part of a summer day.
        warmer_by = (fact("panel_nmot") - 20.0) / 800.0 * (sun * 1000.0 / 10.0)
        cell_c = (day.tmean + day.tmax) / 2.0 + warmer_by
        heat = 1.0 + fact("panel_temp_coeff") * (cell_c - 25.0)
        return (self.panel_w * sun * heat * (1 - fact("system_loss"))
                * (1 - fact("field_dust_loss")) * fact("controller_efficiency"))


def flight_wh_at_bus(af: Airframe | None = None) -> float:
    """Energy the station spends to put one flight back into the drone's battery."""
    usable = (af or Airframe()).battery.usable_wh
    return usable / fact("drone_charge_efficiency") / fact("charger_efficiency")


def house_wh(day: Day) -> tuple[float, float]:
    """(electronics, heating) for one day. Heating keeps both boxes at 10 C, the
    warmer of the two makers' lower limits, so cold cells never see a charge."""
    _, degree_hours = hours_below(day, fact("drone_charge_min_c"))
    return fact("own_use_w") * 24.0, fact("box_heat_loss_w_per_k") * degree_hours


@dataclass(frozen=True)
class DayResult:
    date: str
    panel_wh: float
    house_wh: float
    flights: int
    flights_wh: float
    storage_loss_wh: float
    unused_wh: float      # sun turned away because the battery was full
    stored_wh: float      # above the floor, at the end of the day
    short_wh: float       # house load the station could not cover
    met: bool


def run(station: Station, days: list[Day], start_full: bool = True) -> list[DayResult]:
    """Day by day. The battery starts each year full, then carries over.

    Two choices are on the cautious side: every watt-hour is charged a full
    trip through the station battery, and only part of a day's sun counts
    towards that same day's flights.
    """
    if station.panel_w < 0 or station.battery_wh <= 0 or station.flights_wanted < 0:
        raise ValueError("panel, battery and flights must not be negative or empty")
    keep = fact("station_round_trip")
    each = flight_wh_at_bus()
    stored, year, out = 0.0, None, []
    for day in days:
        if day.year != year:
            year, stored = day.year, station.usable_wh if start_full else 0.0
        begin, made = stored, station.panel_wh(day)
        in_time, later = made * fact("daylight_share"), made * (1 - fact("daylight_share"))
        house = sum(house_wh(day))
        ready = min(begin + in_time * keep, station.usable_wh + house)
        flights = min(station.flights_wanted, max(0, int((ready - house) / each + 1e-9)))
        spent = house + flights * each
        end = begin + (in_time + later) * keep - spent
        short = max(0.0, -end)
        unused = max(0.0, end - station.usable_wh) / keep
        stored = min(station.usable_wh, max(0.0, end))
        out.append(DayResult(
            date=day.date, panel_wh=made, house_wh=house - short, flights=flights,
            flights_wh=flights * each, storage_loss_wh=(made - unused) * (1 - keep),
            unused_wh=unused, stored_wh=stored, short_wh=short,
            met=flights == station.flights_wanted and short == 0.0))
    return out


def reliability(station: Station, days: list[Day]) -> dict:
    results = run(station, days)
    by_year: dict[str, list[bool]] = {}
    for r in results:
        by_year.setdefault(r.date[:4], []).append(r.met)
    return {
        "met": sum(r.met for r in results) / len(results),
        "flights_flown": sum(r.flights for r in results) / (len(results) * station.flights_wanted),
        "worst_year": min(sum(v) / len(v) for v in by_year.values()),
        "missed_days_per_season": sum(not r.met for r in results) / len(by_year),
        "unused": sum(r.unused_wh for r in results) / sum(r.panel_wh for r in results),
    }


# ---------------------------------------------------------------------------
# Time: how long a charge takes, and how many flights fit
# ---------------------------------------------------------------------------


def charge_minutes(amps: float, af: Airframe | None = None) -> float:
    """From the 20% reserve back to full."""
    if not 0 < amps <= fact("drone_charge_max_a"):
        raise ValueError(f"charge current must be above 0 and at most {fact('drone_charge_max_a')} A")
    battery = (af or Airframe()).battery
    return battery.capacity_ah * battery.usable_fraction / amps * 60.0 + fact("charge_tail_min")


def flying_day(
    packs: int, chargers: int, amps: float, hours: float = 10.0, stop_after: int | None = None
) -> list[tuple[float, float]]:
    """(takeoff, landing) minutes of each flight in one working day, one drone."""
    if packs < 1 or chargers < 1:
        raise ValueError("need at least one pack and one charger")
    flight, charge = Airframe().performance()["endurance_min"], charge_minutes(amps)
    ready, free, clock, flights = [0.0] * packs, [0.0] * chargers, 0.0, []
    while stop_after is None or len(flights) < stop_after:
        i = ready.index(min(ready))
        takeoff = max(clock, ready[i])
        landing = takeoff + flight
        if landing > hours * 60.0:
            break
        flights.append((takeoff, landing))
        clock = landing + fact("turnaround_min")
        c = free.index(min(free))
        begin = max(landing + fact("turnaround_min") + fact("cooldown_min"), free[c])
        ready[i] = free[c] = begin + charge
    return flights


# ---------------------------------------------------------------------------
# Wind
# ---------------------------------------------------------------------------


def panel_force_n(gust_ms: float, area_m2: float) -> float:
    """Push square to the panel. Goes with the square of the gust."""
    return 0.5 * 1.2 * gust_ms**2 * fact("panel_force_coeff") * area_m2


def ballast_kg(
    gust_kmh: float,
    area_m2: float,
    tilt_deg: float,
    base_depth_m: float = 1.5,
    slope_length_m: float = PANEL_SLOPE_M,
    safety: float = 1.5,
) -> float:
    """Total weight that stops a free-standing panel sliding or tipping.

    Worst case: the wind gets behind the panel, lifting and pushing at once.
    """
    if base_depth_m <= 0 or not 0 <= tilt_deg <= 90:
        raise ValueError("base depth must be positive and tilt between 0 and 90 degrees")
    force = panel_force_n(gust_kmh / 3.6, area_m2)
    tilt = math.radians(tilt_deg)
    up, side = force * math.cos(tilt), force * math.sin(tilt)
    centre_height = 0.3 + slope_length_m / 2.0 * math.sin(tilt)
    slide = up + side / fact("ground_friction")
    tip = up + 2.0 * side * centre_height / base_depth_m
    return safety * max(slide, tip) / 9.80665


# ---------------------------------------------------------------------------
# Two fits that decide parts: panels to the 24 V battery, and drone to the pad
# ---------------------------------------------------------------------------


def panel_string_fits(in_series: int, vmp: float, voc: float) -> dict:
    """Can panels wired in series charge a 24 V battery in heat and stay under
    the charge controller's 100 V limit in a hard frost?

    Panels lose voltage when hot and gain it when cold. 65 C is a panel in full
    summer sun; -40 C is a prairie winter morning.
    """
    hot = in_series * vmp * (1.0 + fact("panel_temp_coeff") * (65.0 - 25.0))
    cold = in_series * voc * (1.0 + fact("panel_voc_temp_coeff") * (-40.0 - 25.0))
    return {
        "hot_v": hot,
        "cold_v": cold,
        "fits": hot >= fact("bus_full_v") + 1.0 and cold < fact("controller_max_v"),
    }


def pad_clearance(af: Airframe | None = None) -> dict:
    """What the drone sweeps when it stands on the pad."""
    af = af or Airframe()
    ground_z = -af.plate_gap_m - af.leg_height_m
    return {
        "swept_radius_m": af.rotors.arm_radius_m + af.rotors.prop_diameter_m / 2.0,
        "blade_height_m": af.prop_plane_z_m - ground_z,
        "feet_radius_m": af.leg_span_radius_m,
    }


# ---------------------------------------------------------------------------
# Against the alternatives
# ---------------------------------------------------------------------------


def compare(station: Station, chargers: int = 2, amps: float = 10.0) -> dict:
    """Fuel and CO2 for one full day of flights, charged four ways.

    The engines run only while packs charge, which flatters nobody: a generator
    or truck left running all day burns more, and the drive to the field is the
    same in every case so it is left out.
    """
    n = station.flights_wanted
    hours = math.ceil(n / chargers) * charge_minutes(amps) / 60.0
    mains_kwh = n * flight_wh_at_bus() / fact("mains_supply_efficiency") / 1000.0
    generator_l, idling_l = hours * fact("generator_l_per_h"), hours * fact("idling_l_per_h")
    build = (station.panel_w / 1000.0 * fact("panel_co2_kg_per_kw")
             + station.battery_wh / 1000.0 * fact("battery_co2_kg_per_kwh"))
    per_day = {
        "generator": generator_l * fact("co2_kg_per_l"),
        "idling_truck": idling_l * fact("co2_kg_per_l"),
        "yard_plug": mains_kwh * fact("grid_co2_kg_per_kwh"),
    }
    return {
        "charging_hours": hours,
        "generator_l": generator_l,
        "idling_l": idling_l,
        "yard_kwh": mains_kwh,
        "co2_kg_per_day": per_day,
        "station_build_co2_kg": build,
        "days_to_repay_co2": {k: build / v for k, v in per_day.items()},
    }


def weather_counts(days: list[Day]) -> dict:
    """Averages per May to September season."""
    years = len({d.year for d in days})

    def per_season(test) -> float:
        return sum(1 for d in days if test(d)) / years

    gust = fact("gust_factor") * 3.6
    return {
        "nights_below_0": per_season(lambda d: d.tmin < 0),
        "nights_below_5": per_season(lambda d: d.tmin < fact("station_charge_min_c")),
        "nights_below_10": per_season(lambda d: d.tmin < fact("drone_charge_min_c")),
        "days_reaching_30": per_season(lambda d: d.tmax >= 30),
        "days_reaching_35": per_season(lambda d: d.tmax >= 35),
        "days_gust_over_60_kmh": per_season(lambda d: d.wind_max * gust > 60),
        "days_wind_over_8_ms": per_season(lambda d: d.wind_max > 8),
        "season_days": len(days) / years,
    }


PANELS_W = (200.0, 300.0, 430.0, 600.0, 860.0)
BATTERIES_WH = (1280.0, 2560.0, 5120.0)


def web_spec() -> dict:
    """What the website shows. Written to apps/web/src/lib/station-spec.json by
    `python mechanical/solar_station.py --json <path>`; a test compares the two,
    so the page cannot quote an old number."""
    station = Station()
    return {
        "panel_w": station.panel_w,
        "panel_area_m2": round(station.panel_area_m2, 3),
        "panel_slope_m": PANEL_SLOPE_M,
        "tilt_deg": station.tilt_deg,
        "battery_kwh": station.battery_wh / 1000.0,
        "flights_wanted": station.flights_wanted,
        "days_with_enough_sun": round(reliability(station, load_days())["met"], 4),
        "hours_with_three_packs": round(flying_day(3, 2, 5.0, stop_after=4)[-1][1] / 60.0, 2),
        "days_to_beat_yard_plug": round(compare(station)["days_to_repay_co2"]["yard_plug"]),
        "swept_radius_m": round(pad_clearance()["swept_radius_m"], 3),
        "trailer_gap_m": TRAILER_GAP_M,
        "fold_gust_kmh": FOLD_GUST_KMH,
    }


def main() -> None:
    days, station, af = load_days(), Station(), Airframe()
    perf = af.performance()
    quarter = QUARTER_SECTION_HA / coverage_ha_per_h(30.0, 5.0) * 60.0 / perf["survey_min"]
    print(f"one quarter section     {quarter:.1f} batteries at 30 m and 5 m/s before turns; planned as {station.flights_wanted}")
    print(f"energy per flight       {af.battery.usable_wh:.0f} Wh in the air, {flight_wh_at_bus():.0f} Wh from the station")
    print(f"station's own use       {fact('own_use_w') * 24:.0f} Wh a day, plus "
          f"{sum(house_wh(d)[1] for d in days) / len(days):.0f} Wh of heat on an average day")
    print(f"panel makes             {sum(station.panel_wh(d) for d in days) / len(days):.0f} Wh on an average day ({station.panel_w:.0f} W)")
    print("\nshare of May to September days with enough energy for all four flights")
    print("  panel   " + "".join(f"{b / 1000:>10.2f} kWh" for b in BATTERIES_WH))
    for p in PANELS_W:
        cells = [reliability(replace(station, panel_w=p, battery_wh=b), days)["met"] for b in BATTERIES_WH]
        print(f"  {p:4.0f} W  " + "".join(f"{c:>13.1%} " for c in cells))
    r = reliability(station, days)
    print(f"\nchosen: {station.panel_w:.0f} W and {station.battery_wh / 1000:.2f} kWh: {r['met']:.1%} of days, worst year "
          f"{r['worst_year']:.1%}, {r['missed_days_per_season']:.1f} short days a season, {r['unused']:.0%} of the sun unused")
    for shortfall in (0.10, 0.25):
        less = reliability(replace(station, panel_w=station.panel_w * (1 - shortfall)), days)
        print(f"  if the panel gives {shortfall:.0%} less than modelled: {less['met']:.1%}, worst year {less['worst_year']:.1%}")
    six = reliability(replace(station, flights_wanted=6), days)
    print(f"  if six flights a day are wanted instead: {six['met']:.1%}")
    print("\ncharging one pack       " + ", ".join(f"{charge_minutes(a):.0f} min at {a:.0f} A" for a in (5.0, 10.0)))
    for packs in (1, 2, 3, 4):
        for amps in (5.0, 10.0):
            four = flying_day(packs, 2, amps, stop_after=4)
            print(f"  {packs} pack(s), {amps:2.0f} A: {len(flying_day(packs, 2, amps)):2d} flights fit in 10 h; "
                  f"flight {len(four)} lands after {four[-1][1] / 60:.1f} h")
    print("\nper season: " + ", ".join(f"{k} {v:.1f}" for k, v in weather_counts(days).items()))
    print(f"\npanel {station.panel_area_m2:.2f} m2 at {station.tilt_deg:.0f} degrees, weight needed to stay put if it only stands there")
    for gust in (40.0, 60.0, 80.0, fact("record_gust_kmh")):
        print(f"  {gust:4.0f} km/h gust: {ballast_kg(gust, station.panel_area_m2, station.tilt_deg):5.0f} kg")
    pad = pad_clearance()
    print(f"\nblades sweep {pad['swept_radius_m']:.2f} m from the centre, {pad['blade_height_m']:.2f} m above the pad")
    c = compare(station)
    print(f"\none day of charging takes {c['charging_hours']:.1f} h: generator {c['generator_l']:.1f} L, idling truck "
          f"{c['idling_l']:.1f} L, yard plug {c['yard_kwh']:.2f} kWh")
    for k, v in c["co2_kg_per_day"].items():
        print(f"  {k:<13} {v:4.1f} kg CO2 a day; the station repays its own {c['station_build_co2_kg']:.0f} kg after {c['days_to_repay_co2'][k]:.0f} days")


if __name__ == "__main__":
    if "--json" in sys.argv:
        with open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8", newline="\n") as fh:
            json.dump(web_spec(), fh, indent=2)
            fh.write("\n")
    else:
        main()
