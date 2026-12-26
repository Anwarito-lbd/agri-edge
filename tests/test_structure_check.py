"""The arm check: known beam results, and the finding it is there to report."""

import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mechanical"))

from airframe_spec import Airframe, MassBudget, endurance_min  # noqa: E402
from structure_check import (  # noqa: E402
    G,
    Tube,
    arm_hz,
    arm_stress_pa,
    cold_flight,
    free_length_m,
    section,
    summary,
    tip_mass_kg,
)

AF, MASS = Airframe(), MassBudget()


def test_solid_enough_wall_gives_the_textbook_section():
    inertia, per_m = section(AF, Tube(wall_m=0.0015))
    assert inertia == pytest.approx(math.pi * (0.025**4 - 0.022**4) / 64)
    assert per_m == pytest.approx(1600 * math.pi * (0.025**2 - 0.022**2) / 4)


def test_a_wall_thicker_than_the_tube_is_refused():
    with pytest.raises(ValueError):
        section(AF, Tube(wall_m=0.0125))


def test_stress_matches_force_times_length_over_section_modulus():
    inertia, _ = section(AF, Tube())
    force = AF.propulsion.max_thrust_per_motor_g / 1000 * G
    expected = force * free_length_m(AF) / (inertia / (AF.arm_diameter_m / 2))
    assert arm_stress_pa(AF, Tube(), load_factor=1.0) == pytest.approx(expected)


def test_frequency_follows_the_square_root_of_stiffness():
    one, four = (arm_hz(AF, Tube(stiffness_pa=e), MASS) for e in (30e9, 120e9))
    assert four == pytest.approx(2 * one)


def test_the_tip_carries_one_motor_and_one_propeller():
    assert tip_mass_kg(MASS) == pytest.approx(0.120)


def test_the_arm_is_strong_enough_with_room_to_spare():
    assert summary()["strength_margin"] > 3


def test_an_unlucky_tube_would_ring_inside_the_throttle_range():
    """Not a pass mark: the open risk. A tap test on a real arm closes it."""
    s = summary()
    assert s["may_ring"]
    assert s["blade_pass_hz"][0] < s["arm_hz"][0] < s["blade_pass_hz"][1]


def test_cold_minutes_shrink_with_the_battery():
    warm = endurance_min(AF.battery.usable_wh, AF.propulsion.hover_power_w(MASS.total_g))
    assert cold_flight(1.0, AF, MASS) == pytest.approx(warm)
    assert cold_flight(0.6, AF, MASS) == pytest.approx(0.6 * warm)
    with pytest.raises(ValueError):
        cold_flight(0, AF, MASS)
