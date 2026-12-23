"""The simulated test flight: its arithmetic, and that the website's copy still describes today's aircraft."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mechanical"))

from airframe_spec import Airframe, MassBudget  # noqa: E402

spec = importlib.util.spec_from_file_location("sitl_airframe", ROOT / "scripts/sitl_airframe.py")
sitl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sitl)

PLAN = {"agl_m": 30.0, "swath_m": 40.0, "overlap": 0.25, "battery_ah": 10.0,
        "lines_m": [[[0, 0], [0, 1000]], [[30, 1000], [30, 0]]]}


def row(t, x, y, seq, mode="AUTO", up=30.0, used=5.0):
    return [t, x, y, up, 5.0, 3.0, 4.0, used, 22.0, 20.0, seq, mode]


def test_measures_offset_area_and_landing():
    # First line flown 0.5 m to the side; second abandoned half way, then home.
    track = [row(i, 0.5, i * 10.0, 4) for i in range(101)]
    track += [row(200 + i, 30.0, 1000 - i * 10.0, 6) for i in range(51)]
    track += [row(600, 3.0, 4.0, 0, "RTL", 0.0, 8.5)]
    m = sitl.measure(PLAN, {"track": track, "texts": ["Battery Failsafe"]})
    assert m["off_line_p95_m"] == pytest.approx(0.5)
    assert m["area_ha"] == pytest.approx(1500 * 40 * 0.75 / 1e4)
    assert m["lean_p95_deg"] == pytest.approx(5.0)
    assert m["power_mean_w"] == pytest.approx(440.0)
    assert m["battery_left"] == pytest.approx(0.15)
    assert m["landed_from_home_m"] == pytest.approx(5.0)
    assert m["minutes"] == pytest.approx(10.0)
    assert m["came_home_on_reserve"] and not m["crashed"]


def test_simplify_keeps_corners_within_tolerance():
    path = [(0, 0), (5, 0.1), (10, 0), (10, 5), (10, 10)]
    assert sitl._simplify(path, 0.5) == [(0, 0), (10, 0), (10, 10)]


def test_cannot_be_pointed_at_an_aircraft():
    source = (ROOT / "scripts/sitl_airframe.py").read_text(encoding="utf-8")
    assert source.count("mavlink_connection(") == 1
    assert 'mavlink_connection(f"tcp:127.0.0.1:' in source


def test_website_shows_the_flight_of_the_aircraft_as_designed_now():
    flown = json.loads(sitl.WEB.read_text(encoding="utf-8"))
    now = Airframe().performance(MassBudget())
    assert flown["simulated"] is True
    for key, value in flown["design"].items():
        assert value == pytest.approx(now[key]), f"{key} changed since the test flight: fly it again (scripts/sitl_airframe.py)"
