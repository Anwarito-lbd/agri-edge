"""Hand check of one arm: is it strong enough, and does it ring with the propellers?

A beam calculation, not finite elements and not a test. The arm is a round
carbon tube clamped at the edge of the body plates, with the motor on its end.
The tube's wall and stiffness are ASSUMED (no frame has been bought), so the
ringing answer is given as a range. Tapping a real arm settles it.

    python mechanical/structure_check.py
"""

from __future__ import annotations

import math
import sys
from dataclasses import dataclass
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from mechanical.airframe_spec import (  # noqa: E402
    Airframe,
    Battery,
    MassBudget,
    blade_pass_hz,
    endurance_min,
)

G = 9.80665


@dataclass(frozen=True)
class Tube:
    """A roll-wrapped carbon tube. Every figure here is an assumption."""

    wall_m: float = 0.0015
    stiffness_pa: float = 60e9
    # Well under the strength usually quoted for such tubes, because clamps and
    # drilled holes break them first.
    allowable_pa: float = 200e6
    density: float = 1600.0


# From woven cloth to mostly lengthwise fibre.
STIFFNESS_RANGE_PA = (50e9, 120e9)


def free_length_m(af: Airframe) -> float:
    """From the edge of the body plate, along the 45 degree arm, to the motor."""
    edge = min(af.body_width_m, af.body_length_m) / 2.0 * math.sqrt(2.0)
    return af.rotors.arm_radius_m - edge


def section(af: Airframe, tube: Tube) -> tuple[float, float]:
    """Second moment of area (m^4) and mass per metre."""
    d = af.arm_diameter_m
    inner = d - 2.0 * tube.wall_m
    if inner <= 0 or tube.wall_m <= 0:
        raise ValueError("the wall must be thinner than the tube's radius")
    return math.pi * (d**4 - inner**4) / 64.0, tube.density * math.pi * (d**2 - inner**2) / 4.0


def arm_stress_pa(af: Airframe, tube: Tube, load_factor: float = 2.0) -> float:
    """Bending stress at the clamp at full throttle, times a gust factor."""
    force = af.propulsion.max_thrust_per_motor_g / 1000.0 * G * load_factor
    inertia, _ = section(af, tube)
    return force * free_length_m(af) * af.arm_diameter_m / 2.0 / inertia


def tip_mass_kg(mass: MassBudget) -> float:
    grams = {i.name: i.grams for i in mass.items}
    return (grams["Motors, 4x 3508-class"] + grams["Propellers, 4x 15in"]) / 4000.0


def arm_hz(af: Airframe, tube: Tube, mass: MassBudget) -> float:
    """First bending frequency: a cantilever with a mass on its end.

    33/140 of the beam's own mass acts at the tip (Rayleigh). A real clamp
    gives a little, which can only lower this.
    """
    inertia, per_m = section(af, tube)
    length = free_length_m(af)
    k = 3.0 * tube.stiffness_pa * inertia / length**3
    return math.sqrt(k / (tip_mass_kg(mass) + 33.0 / 140.0 * per_m * length)) / (2.0 * math.pi)


def rpm_that_rings(hz: float, blades: int) -> float:
    return hz * 60.0 / blades


def cold_flight(fraction_left: float, af: Airframe, mass: MassBudget) -> float:
    """Minutes in the air if the cold leaves only this much of the battery."""
    if not 0 < fraction_left <= 1:
        raise ValueError("fraction must be in (0, 1]")
    battery: Battery = af.battery
    return endurance_min(battery.usable_wh * fraction_left, af.propulsion.hover_power_w(mass.total_g))


def summary() -> dict:
    af, mass, tube = Airframe(), MassBudget(), Tube()
    low, high = (arm_hz(af, Tube(stiffness_pa=e), mass) for e in STIFFNESS_RANGE_PA)
    stress = arm_stress_pa(af, tube)
    hover, full = (blade_pass_hz(r, af.rotors.blades) for r in (af.hover_rpm, af.full_throttle_rpm))
    return {
        "free_length_mm": free_length_m(af) * 1000,
        "stress_mpa": stress / 1e6,
        "strength_margin": tube.allowable_pa / stress,
        "arm_hz": [low, high],
        "blade_pass_hz": [hover, full],
        # True when some allowed tube would ring inside the throttle range.
        "may_ring": low < full and high > hover,
        "ringing_rpm": [rpm_that_rings(f, af.rotors.blades) for f in (low, high)],
        "minutes_by_battery_left": {f: cold_flight(f, af, mass) for f in (1.0, 0.8, 0.6)},
    }


if __name__ == "__main__":
    s = summary()
    print(f"free length      {s['free_length_mm']:.0f} mm")
    print(f"stress at clamp  {s['stress_mpa']:.0f} MPa at twice full throttle; margin {s['strength_margin']:.1f}")
    print(f"arm rings at     {s['arm_hz'][0]:.0f} to {s['arm_hz'][1]:.0f} Hz, depending on the tube")
    print(f"blades push at   {s['blade_pass_hz'][0]:.0f} Hz (hover) to {s['blade_pass_hz'][1]:.0f} Hz (full throttle)")
    print("ringing          " + ("POSSIBLE inside the throttle range: tap-test the real arm" if s["may_ring"] else "clear"))
    for f, m in s["minutes_by_battery_left"].items():
        print(f"battery at {f:4.0%}  {m:.1f} min")
