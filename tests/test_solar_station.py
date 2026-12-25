"""The solar station: does the energy add up, and do the safety limits hold?"""

import json
import math
import sys
from dataclasses import replace
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mechanical"))

import solar_station as ss  # noqa: E402
from airframe_spec import Airframe  # noqa: E402
from solar_station import (  # noqa: E402
    FACTS,
    Day,
    Station,
    ballast_kg,
    charge_minutes,
    compare,
    fact,
    flight_wh_at_bus,
    flying_day,
    hours_below,
    house_wh,
    load_days,
    pad_clearance,
    panel_force_n,
    panel_string_fits,
    reliability,
    run,
    tilted_sun_kwh_m2,
    weather_counts,
)

DAYS = load_days()


def day(ghi=6.0, tmin=12.0, tmean=18.0, tmax=24.0, wind=5.0, date="20200701") -> Day:
    return Day(date, ghi, tmin, tmean, tmax, wind)


class TestWeatherFile:
    def test_it_holds_every_season_day_of_25_years(self):
        assert len(DAYS) == 25 * 153
        assert {d.year for d in DAYS} == set(range(2001, 2026))
        assert {d.month for d in DAYS} == {5, 6, 7, 8, 9}

    def test_the_values_are_possible(self):
        for d in DAYS:
            assert 0 < d.ghi < 10 and d.tmin <= d.tmean <= d.tmax and d.wind_max >= 0

    def test_day_of_year_knows_leap_years(self):
        assert day(date="20200301").day_of_year == 61
        assert day(date="20210301").day_of_year == 60
        assert day(date="20211231").day_of_year == 365

    def test_the_file_says_where_it_came_from(self):
        head = ss.DATA.read_text(encoding="utf-8")[:700]
        assert "power.larc.nasa.gov" in head and "December 2026" in head


class TestSun:
    def test_a_flat_panel_gets_the_flat_reading(self):
        assert tilted_sun_kwh_m2(5.0, 172, 0.0) == pytest.approx(5.0)

    def test_tilting_south_helps_in_september_and_hurts_at_midsummer_when_steep(self):
        assert tilted_sun_kwh_m2(4.0, 265, 40.0) > 4.0
        assert tilted_sun_kwh_m2(8.0, 172, 60.0) < 8.0

    def test_no_sun_no_energy(self):
        assert tilted_sun_kwh_m2(0.0, 172, 15.0) == 0.0
        assert Station().panel_wh(day(ghi=0.0)) == 0.0

    def test_a_hot_panel_makes_less(self):
        cool, hot = day(tmin=5, tmean=10, tmax=15), day(tmin=25, tmean=30, tmax=35)
        assert Station().panel_wh(hot) < Station().panel_wh(cool)

    def test_output_is_below_the_nameplate(self):
        """One kWh of sun per square metre can never give more than the printed
        watts for one hour, once losses are counted."""
        for d in DAYS[::50]:
            s = Station()
            assert s.panel_wh(d) < s.panel_w * tilted_sun_kwh_m2(d.ghi, d.day_of_year, s.tilt_deg)


class TestEnergyBalance:
    @pytest.mark.parametrize("panel_w,battery_wh", [(0, 1280), (200, 1280), (430, 2560), (2000, 640)])
    def test_every_watt_hour_is_accounted_for(self, panel_w, battery_wh):
        s = Station(panel_w=panel_w, battery_wh=battery_wh)
        stored, year = 0.0, None
        for r in run(s, DAYS[:600]):
            if r.date[:4] != year:
                year, stored = r.date[:4], s.usable_wh
            assert stored + r.panel_wh == pytest.approx(
                r.house_wh + r.flights_wh + r.storage_loss_wh + r.unused_wh + r.stored_wh)
            stored = r.stored_wh

    def test_the_battery_never_leaves_its_limits(self):
        s = Station(panel_w=300)
        for r in run(s, DAYS):
            assert 0 <= r.stored_wh <= s.usable_wh + 1e-9
            assert 0 <= r.flights <= s.flights_wanted
            assert min(r.unused_wh, r.short_wh, r.house_wh) >= 0

    def test_without_a_panel_it_runs_down_and_says_so(self):
        results = run(Station(panel_w=0), DAYS[:30])
        assert results[0].met and not results[-1].met
        assert results[-1].flights == 0 and results[-1].short_wh > 0

    def test_starting_empty_is_worse_than_starting_full(self):
        assert run(Station(), [day(ghi=1.0)], start_full=False)[0].flights < 4
        assert run(Station(), [day(ghi=1.0)])[0].met

    def test_nonsense_is_refused(self):
        for bad in (Station(panel_w=-1), Station(battery_wh=0), Station(flights_wanted=-1)):
            with pytest.raises(ValueError):
                run(bad, DAYS[:1])

    def test_a_flight_costs_the_station_more_than_the_drone_uses(self):
        assert flight_wh_at_bus() > Airframe().battery.usable_wh
        assert flight_wh_at_bus() == pytest.approx(177.6 / 0.95 / 0.90)


class TestReliability:
    def test_more_panel_or_more_battery_never_hurts(self):
        base = Station(panel_w=300, battery_wh=1280)
        met = reliability(base, DAYS)["met"]
        assert reliability(replace(base, panel_w=430), DAYS)["met"] >= met
        assert reliability(replace(base, battery_wh=2560), DAYS)["met"] >= met

    def test_the_figures_the_document_quotes(self):
        """docs/SOLAR_STATION.md repeats these. Change one, change both."""
        r = reliability(Station(), DAYS)
        assert r["met"] == pytest.approx(0.995, abs=0.001)
        assert r["worst_year"] == pytest.approx(0.941, abs=0.001)
        assert reliability(Station(panel_w=200), DAYS)["met"] == pytest.approx(0.527, abs=0.002)
        assert reliability(Station(panel_w=430 * 0.75), DAYS)["met"] > 0.97


class TestCold:
    def test_a_warm_night_needs_no_heat(self):
        assert hours_below(day(), 10.0) == (0.0, 0.0)
        assert house_wh(day())[1] == 0.0

    def test_a_day_frozen_throughout_counts_24_hours(self):
        hours, degree_hours = hours_below(day(tmin=-10, tmean=-10, tmax=-10), 0.0)
        assert hours == 24 and degree_hours == pytest.approx(240)

    def test_a_colder_night_costs_more_heat(self):
        assert house_wh(day(tmin=-5, tmean=5, tmax=15))[1] > house_wh(day(tmin=5, tmean=10, tmax=15))[1] > 0

    def test_the_box_is_held_above_both_makers_limits(self):
        """Heating is sized for the drone pack's 10 C, which also covers the
        station battery's 5 C, and both are above freezing."""
        assert fact("drone_charge_min_c") >= fact("station_charge_min_c") > 0

    def test_frost_happens_in_the_working_season(self):
        c = weather_counts(DAYS)
        assert 4 < c["nights_below_0"] < 8
        assert c["nights_below_0"] < c["nights_below_5"] < c["nights_below_10"]


class TestTime:
    def test_charge_time_is_current_times_time_plus_the_slow_end(self):
        assert charge_minutes(10.0) == pytest.approx(8.0 / 10.0 * 60 + fact("charge_tail_min"))
        assert charge_minutes(5.0) > charge_minutes(10.0)

    def test_charging_faster_than_the_maker_allows_is_refused(self):
        for amps in (0.0, -1.0, 10.1):
            with pytest.raises(ValueError):
                charge_minutes(amps)

    def test_one_drone_never_overlaps_itself(self):
        flights = flying_day(4, 2, 10.0)
        for (_, landed), (takeoff, _) in zip(flights, flights[1:]):
            assert takeoff >= landed + fact("turnaround_min")
        assert flights[-1][1] <= 600

    def test_one_pack_waits_for_a_full_charge(self):
        (_, landed), (takeoff, _) = flying_day(1, 1, 10.0)[:2]
        assert takeoff == pytest.approx(
            landed + fact("turnaround_min") + fact("cooldown_min") + charge_minutes(10.0))

    def test_spare_packs_save_most_of_the_day(self):
        one, three = (flying_day(n, 2, 5.0, stop_after=4)[-1][1] for n in (1, 3))
        assert one > 8 * 60 and three < 3.5 * 60

    def test_no_pack_or_no_charger_is_refused(self):
        for packs, chargers in ((0, 1), (1, 0)):
            with pytest.raises(ValueError):
                flying_day(packs, chargers, 5.0)


class TestWind:
    def test_force_goes_with_the_square_of_the_gust(self):
        assert panel_force_n(20, 2.0) == pytest.approx(4 * panel_force_n(10, 2.0))

    def test_steeper_needs_more_weight(self):
        assert ballast_kg(60, 1.95, 35) > ballast_kg(60, 1.95, 15) > 0

    def test_weight_alone_cannot_hold_it_in_a_record_gust(self):
        """The reason it is folded and strapped to a trailer, not ballasted."""
        area = Station().panel_area_m2
        assert ballast_kg(fact("record_gust_kmh"), area, Station().tilt_deg) > 400

    def test_nonsense_is_refused(self):
        with pytest.raises(ValueError):
            ballast_kg(60, 2.0, 15, base_depth_m=0)
        with pytest.raises(ValueError):
            ballast_kg(60, 2.0, 120)


class TestFits:
    def test_one_big_panel_cannot_fill_a_24_v_battery_on_a_hot_day(self):
        assert not panel_string_fits(1, 32.33, 38.72)["fits"]

    def test_two_in_series_can_and_stay_under_the_limit_in_frost(self):
        assert panel_string_fits(2, 32.33, 38.72)["fits"]
        assert not panel_string_fits(3, 32.33, 38.72)["fits"]

    def test_the_blades_reach_well_past_the_feet(self):
        pad = pad_clearance()
        assert pad["swept_radius_m"] == pytest.approx(0.5155)
        assert pad["swept_radius_m"] > 1.9 * pad["feet_radius_m"]
        assert pad["blade_height_m"] == pytest.approx(0.344, abs=0.001)


class TestComparison:
    def test_the_yard_plug_beats_every_engine(self):
        c = compare(Station())["co2_kg_per_day"]
        assert c["yard_plug"] < c["generator"] < c["idling_truck"]

    def test_solar_takes_years_to_beat_the_yard_plug(self):
        assert compare(Station())["days_to_repay_co2"]["yard_plug"] > 500


class TestHonesty:
    def test_every_fact_says_how_far_to_trust_it(self):
        for name, f in FACTS.items():
            assert f.basis in {"sourced", "assumed"}, name
            assert f.why and f.unit and math.isfinite(f.value), name
            if f.basis == "sourced":
                assert "http" in f.why, name

    def test_nothing_claims_to_be_measured(self):
        assert "measured" not in {f.basis for f in FACTS.values()}

    def test_the_station_has_no_way_to_reach_the_aircraft(self):
        """Arithmetic only: no network, serial or autopilot library."""
        source = Path(ss.__file__).read_text(encoding="utf-8")
        for word in ("pymavlink", "import serial", "import socket", "requests"):
            assert word not in source

    def test_results_can_be_written_down(self):
        json.dumps(reliability(Station(), DAYS[:153]))


def test_the_website_shows_the_current_design():
    """If this fails, rerun
    `python mechanical/solar_station.py --json apps/web/src/lib/station-spec.json`."""
    path = Path(__file__).resolve().parents[1] / "apps/web/src/lib/station-spec.json"
    assert json.loads(path.read_text(encoding="utf-8")) == json.loads(json.dumps(ss.web_spec()))
