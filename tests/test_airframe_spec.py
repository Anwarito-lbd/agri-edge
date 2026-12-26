"""The airframe geometry, and the two claims in it that were wrong.

Most of these are ordinary arithmetic checks. The ones that earned their keep:

* the optics here must agree with `geo/georeference.py` and with
  `training/motion_budget.py`, because a disagreement puts every weed in the
  wrong place AND puts a leg in the corner of the frame;
* landing-gear azimuth was first claimed to be worth 40% of the clearance
  radius. For a symmetric four-leg gear it is worth nothing -- a rotation that
  takes two legs off the long axis puts the other two onto it;
* the worst rotation was then guessed as 45 deg. It is the pyramid's own
  diagonal: about 29 deg for the IMX708's 16:9 frame, and it costs 15%;
* until Dec 2026 thrust (2200 g), speeds (4600 and 6800 rpm) and efficiency
  (9 g/W) were four separate guesses that no one propeller can produce.
  `TestPropulsion` holds them to one maker's table and to the physics;
* until Dec 2026 this module still carried the HQ camera's 4:3 resolution and
  the IMX708's diagonal as its width, after the pipeline had been corrected
  (audit finding F8). Every coverage figure was 15% too high, and the claim
  that an aligned sensor is the strict minimum was an artefact of 4:3. For 16:9
  the minimum is 45 deg. `test_optics_are_the_pipelines_own` pins the two
  modules together so that cannot recur.
"""

import json
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mechanical"))

import airframe_spec  # noqa: E402

from airframe_spec import (  # noqa: E402
    Airframe,
    Battery,
    MassBudget,
    Propulsion,
    RotorGeometry,
    blade_pass_hz,
    clearance_radius_m,
    coverage_ha_per_h,
    endurance_min,
    field_of_view,
    gsd_m_per_px,
    ground_footprint_m,
    isolator_static_sag_mm,
    isolator_stiffness_n_per_mm,
    leg_positions,
    max_exposure_s,
    motor_positions,
    summary,
    worst_case_clearance_radius_m,
)

from agri_edge.geo.georeference import IMX708  # noqa: E402


class TestOptics:
    def test_the_three_half_angles_are_ordered(self):
        """Short axis < long axis < diagonal. Quoting one FOV for a rectangular
        sensor is the shortcut that puts landing gear in the corners."""
        f = field_of_view()
        assert f.half_height_deg < f.half_width_deg < f.half_diagonal_deg

    def test_optics_are_the_pipelines_own(self):
        """The spec cannot import the pipeline (it runs inside Blender's Python),
        so the constants are repeated there and compared here."""
        assert airframe_spec.SENSOR_WIDTH_MM == IMX708.sensor_width_mm
        assert airframe_spec.FOCAL_LENGTH_MM == IMX708.focal_length_mm
        assert airframe_spec.IMAGE_WIDTH_PX == IMX708.image_width_px
        assert airframe_spec.IMAGE_HEIGHT_PX == IMX708.image_height_px

    def test_footprint_matches_the_pipeline(self):
        """40.8 x 23.0 m at 30 m."""
        w, h = ground_footprint_m(30.0)
        assert w == pytest.approx(IMX708.gsd_m(30.0) * IMX708.image_width_px)
        assert w == pytest.approx(40.8, abs=0.1)
        assert h == pytest.approx(23.0, abs=0.1)

    def test_gsd_matches_the_pipeline(self):
        assert gsd_m_per_px(30.0) == pytest.approx(IMX708.gsd_m(30.0))
        assert gsd_m_per_px(30.0) * 100 == pytest.approx(0.886, abs=0.001)

    def test_clearance_is_a_rectangle_not_an_ellipse(self):
        """An ellipse through the same axes would UNDER-state the corners, which
        is the direction that puts a part in frame while the maths says fine."""
        drop = 0.2
        corner_az = math.degrees(math.atan2(
            math.tan(math.radians(field_of_view().half_height_deg)),
            math.tan(math.radians(field_of_view().half_width_deg))))
        assert clearance_radius_m(drop, corner_az) == pytest.approx(
            worst_case_clearance_radius_m(drop), rel=1e-6)

    def test_short_axis_is_the_cheapest_azimuth(self):
        drop = 0.2
        assert (clearance_radius_m(drop, 90.0)
                < clearance_radius_m(drop, 0.0)
                < worst_case_clearance_radius_m(drop))

    def test_a_single_item_saves_about_half_on_the_short_axis(self):
        """The claim the module makes for ONE boom or antenna. It holds."""
        drop = 0.2
        saving = 1 - clearance_radius_m(drop, 90.0) / worst_case_clearance_radius_m(drop)
        assert 0.48 < saving < 0.54

    def test_clearance_scales_linearly_with_depth(self):
        assert clearance_radius_m(0.4, 30.0) == pytest.approx(
            2 * clearance_radius_m(0.2, 30.0))


class TestLegClearanceAzimuth:
    """Four legs 90 degrees apart cannot all dodge the long axis, but on a wide
    16:9 frame all four can dodge it equally, at 45 degrees."""

    @staticmethod
    def required(yaw: float) -> float:
        return Airframe(sensor_yaw_vs_gear_deg=yaw).leg_clearance()["required_m"]

    def test_the_best_rotation_is_45_degrees_and_saves_a_fifth(self):
        best = min(range(0, 91), key=lambda y: self.required(float(y)))
        assert best == 45
        assert self.required(45.0) / self.required(0.0) == pytest.approx(0.795, abs=0.01)

    def test_the_worst_rotation_is_the_corner_azimuth(self):
        """The pyramid is widest on its diagonal, so that is where a leg is most
        expensive: about 29 deg for a 16:9 sensor."""
        fov = field_of_view()
        corner = math.degrees(math.atan2(
            math.tan(math.radians(fov.half_height_deg)),
            math.tan(math.radians(fov.half_width_deg))))
        assert corner == pytest.approx(29.4, abs=0.2)
        worst = max(range(0, 91), key=lambda y: self.required(float(y)))
        assert min(abs(worst - corner), abs(worst - (90.0 - corner))) <= 1.0

    def test_a_small_rotation_costs_up_to_15_percent(self):
        """A camera mounted a few degrees off square needs MORE room, not less."""
        aligned = self.required(0.0)
        worst = max(self.required(float(y)) for y in range(0, 91))
        assert all(self.required(float(y)) > aligned for y in range(1, 30))
        assert worst / aligned == pytest.approx(1.147, abs=0.03)

    def test_aligned_gear_is_bound_by_the_long_axis(self):
        af = Airframe(sensor_yaw_vs_gear_deg=0.0)
        legs = af.leg_clearance()
        assert legs["required_m"] == pytest.approx(
            clearance_radius_m(af.lens_drop_below_legs_m, 0.0))

    def test_all_four_legs_are_evaluated(self):
        assert len(Airframe().leg_clearance()["required_per_leg_m"]) == 4

    def test_the_requirement_is_the_worst_leg_not_the_first(self):
        legs = Airframe(sensor_yaw_vs_gear_deg=20.0).leg_clearance()
        assert legs["required_m"] == pytest.approx(max(legs["required_per_leg_m"]))

    def test_short_legs_put_nothing_in_frame(self):
        """With the lens below the feet the pyramid never reaches them."""
        af = Airframe(leg_height_m=0.080)
        assert af.lens_drop_below_legs_m < 0
        assert af.leg_clearance()["in_frame"] is False

    def test_a_wide_enough_gear_clears_at_any_rotation(self):
        af = Airframe(leg_span_radius_m=0.260)
        for yaw in range(0, 91, 5):
            assert not Airframe(
                leg_span_radius_m=0.260, sensor_yaw_vs_gear_deg=float(yaw)
            ).leg_clearance()["in_frame"]
        assert af.leg_clearance()["margin_m"] > 0

    def test_a_narrow_gear_is_caught(self):
        assert Airframe(leg_span_radius_m=0.060).leg_clearance()["in_frame"] is True


class TestObstruction:
    def test_anything_above_the_lens_is_safe(self):
        out = Airframe().obstruction_check("antenna", 0.02, -0.05)
        assert out["above_lens"] is True and out["in_frame"] is False

    def test_the_boom_azimuth_decides_it(self):
        """The saving that IS claimable: one item, put on the short axis."""
        af = Airframe()
        on_long = af.obstruction_check("boom", 0.13, 0.20, azimuth_deg=0.0)
        on_short = af.obstruction_check("boom", 0.13, 0.20, azimuth_deg=90.0)
        assert on_long["in_frame"] is True
        assert on_short["in_frame"] is False


class TestEnclosureOpening:
    def test_the_baseline_opening_clears_every_corner_of_the_frame(self):
        hole = Airframe().camera_opening()
        assert hole["lens_recess_m"] == pytest.approx(0.020)
        assert hole["clips_frame"] is False
        assert hole["margin_m"] > 0.003

    def test_an_opening_turned_the_wrong_way_is_caught(self):
        """Wide side fore-aft instead of across: the swath loses its edges."""
        assert Airframe(camera_opening_m=(0.038, 0.026)).camera_opening()["clips_frame"]

    def test_a_deeper_enclosure_needs_a_bigger_hole(self):
        deep = Airframe(enclosure_size_m=(0.155, 0.130, 0.080)).camera_opening()
        assert deep["clips_frame"] is True


class TestRotors:
    def test_tip_gap_from_wheelbase_and_prop(self):
        r = RotorGeometry(wheelbase_m=0.650, prop_diameter_in=15.0)
        assert r.adjacent_motor_spacing_m == pytest.approx(0.4596, abs=1e-3)
        assert r.tip_gap_m * 1000 == pytest.approx(79, abs=1)

    def test_overlapping_discs_report_a_negative_gap(self):
        """Silently clamping to zero would hide the one thing worth knowing."""
        assert RotorGeometry(wheelbase_m=0.450, prop_diameter_in=18.0).tip_gap_m < 0

    def test_largest_prop_that_fits_leaves_the_requested_gap(self):
        r = RotorGeometry(wheelbase_m=0.650)
        biggest = RotorGeometry(wheelbase_m=0.650, prop_diameter_in=r.max_prop_diameter_in())
        assert biggest.tip_gap_fraction == pytest.approx(0.10, abs=1e-6)

    def test_blade_pass_counts_blades_not_shafts(self):
        """Out by a factor of two is how a mount gets designed for a frequency
        that is not there."""
        assert blade_pass_hz(4600, blades=2) == pytest.approx(153.3, abs=0.1)
        assert blade_pass_hz(4600, blades=3) == 1.5 * blade_pass_hz(4600, blades=2)

    def test_motor_positions_sit_on_the_wheelbase_circle(self):
        af = Airframe()
        for x, y, _ in motor_positions(af):
            assert math.hypot(x, y) == pytest.approx(af.rotors.arm_radius_m)

    def test_motors_sit_on_their_arms(self):
        """They used to be placed on the top plate while the tubes ran midway
        between the plates, so every render showed four floating motors."""
        af = Airframe()
        tube_top = af.arm_axis_z_m + af.arm_diameter_m / 2.0
        for _, _, z in motor_positions(af):
            assert z == pytest.approx(tube_top + af.motor_mount_m)
        assert af.prop_plane_z_m > 0.0  # discs above the top plate

    def test_legs_sit_between_the_arms(self):
        af = Airframe()
        arm_az = {45.0, 135.0, 225.0, 315.0}
        for x, y, _ in leg_positions(af):
            az = math.degrees(math.atan2(y, x)) % 360.0
            assert min(abs(az - a) for a in arm_az) > 40.0


class TestIsolator:
    def test_stiffness_reproduces_the_target_frequency(self):
        m, f, n = 0.32, 35.0, 4
        k = isolator_stiffness_n_per_mm(m, f, n)
        back = math.sqrt(k * n * 1000.0 / m) / (2 * math.pi)
        assert back == pytest.approx(f)

    def test_a_softer_mount_sags_further(self):
        soft = isolator_stiffness_n_per_mm(0.32, 15.0)
        stiff = isolator_stiffness_n_per_mm(0.32, 60.0)
        assert isolator_static_sag_mm(0.32, soft) > isolator_static_sag_mm(0.32, stiff)

    def test_nonsense_inputs_raise(self):
        for args in [(0.0, 35.0), (0.32, 0.0), (0.32, -5.0)]:
            with pytest.raises(ValueError):
                isolator_stiffness_n_per_mm(*args)

    def test_the_baseline_mount_clears_hover_blade_pass(self):
        v = Airframe().vibration()
        assert v["isolation_ratio"] >= 3.0 and v["adequate"] is True

    def test_frame_modes_are_compared_against_full_throttle(self):
        """Not hover. The frame has to stay clear at the top of the range."""
        v = Airframe().vibration()
        assert v["frame_mode_should_exceed_hz"] == v["blade_pass_full_hz"]


class TestPropulsion:
    """Thrust, speed and power must describe the same motor and propeller."""

    D = RotorGeometry().prop_diameter_m

    @classmethod
    def coefficient_gap(cls, points) -> float:
        """How far apart the thrust coefficients of (grams, rpm) points are."""
        c = [airframe_spec.thrust_coefficient(g, rpm, cls.D) for g, rpm in points]
        return max(c) / min(c) - 1.0

    def test_hover_and_full_throttle_could_be_the_same_propeller(self):
        af, g = Airframe(), MassBudget().total_g
        points = [(g / 4, af.hover_rpm),
                  (af.propulsion.max_thrust_per_motor_g, af.full_throttle_rpm)]
        assert self.coefficient_gap(points) < 0.05

    def test_the_old_guesses_would_have_been_caught(self):
        assert self.coefficient_gap([(3432 / 4, 4600), (2200, 6800)]) > 0.15

    def test_every_row_of_the_table_agrees_with_itself(self):
        rows = Propulsion().bench
        assert self.coefficient_gap([(r.thrust_g, r.rpm) for r in rows]) < 0.05
        # The maker prints grams per watt too; a mistyped cell breaks the match.
        printed = (10.26, 8.86, 7.11, 6.78, 6.37)
        for row, g_per_w in zip(rows, printed):
            assert row.thrust_g / row.electrical_w == pytest.approx(g_per_w, abs=0.01)
        for name in ("throttle", "thrust_g", "rpm", "electrical_w"):
            values = [getattr(r, name) for r in rows]
            assert values == sorted(values)

    def test_no_row_beats_the_ideal_rotor(self):
        """Momentum theory sets a floor on power. A real motor and blade together
        need well over that, but not several times more."""
        area = math.pi * (self.D / 2) ** 2
        for r in Propulsion().bench:
            ideal = (r.thrust_g / 1000 * 9.80665) ** 1.5 / math.sqrt(2 * 1.225 * area)
            assert 0.35 < ideal / r.electrical_w < 0.70

    def test_full_throttle_is_inside_the_motors_rating(self):
        assert Propulsion().bench[-1].electrical_w <= airframe_spec.MOTOR_MAX_POWER_W

    def test_the_table_belongs_to_this_propeller_and_battery(self):
        assert "15x5" in airframe_spec.PROPELLER and RotorGeometry().prop_diameter_in == 15.0
        assert Battery().nominal_v == pytest.approx(airframe_spec.BENCH_VOLTAGE_V)

    def test_reading_a_row_returns_that_row(self):
        p = Propulsion()
        for r in p.bench:
            assert p.rpm_at(r.thrust_g) == pytest.approx(r.rpm)
            assert p.motor_power_w(r.thrust_g) == pytest.approx(r.electrical_w)

    def test_speed_and_power_rise_with_thrust(self):
        p = Propulsion()
        grams = range(100, 1881, 20)
        for f in (p.rpm_at, p.motor_power_w):
            values = [f(g) for g in grams]
            assert values == sorted(values)

    def test_more_than_the_motor_can_give_is_refused(self):
        for grams in (1881.0, 0.0, -5.0):
            with pytest.raises(ValueError):
                Propulsion().rpm_at(grams)

    def test_a_heavier_aircraft_spins_faster_and_the_mount_check_sees_it(self):
        heavy = MassBudget([airframe_spec.MassItem("everything", 5000)])
        af = Airframe()
        assert (af.vibration(heavy)["blade_pass_hover_hz"]
                > af.vibration()["blade_pass_hover_hz"])


class TestThinAir:
    def test_sea_level_standard_day_changes_nothing(self):
        af, g = Airframe(), MassBudget().total_g
        out = af.thin_air(0.0, 15.0)
        assert out["air_density_kg_m3"] == pytest.approx(1.225, abs=0.001)
        assert out["thrust_to_weight"] == pytest.approx(
            af.propulsion.thrust_to_weight(g), rel=1e-3)
        assert out["endurance_min"] == pytest.approx(af.performance()["endurance_min"], rel=1e-3)

    def test_a_hot_regina_day_breaks_the_two_to_one_rule(self):
        """Not a pass mark: the open finding. It closes when about 200 g comes
        off, or when a measured motor gives more than the maker's table."""
        hot = Airframe().thin_air(577.0, 30.0)
        assert 1.8 < hot["thrust_to_weight"] < 2.0
        assert 150 < MassBudget().total_g - hot["mass_for_two_to_one_g"] < 260

    def test_a_tired_battery_takes_more(self):
        af = Airframe()
        assert (af.thin_air(577.0, 30.0, pack_v=21.0)["thrust_to_weight"]
                < af.thin_air(577.0, 30.0)["thrust_to_weight"])


class TestMassAndFlight:
    def test_baseline_is_a_few_kilograms_not_a_few_hundred(self):
        assert 2.5 < MassBudget().total_kg < 5.0

    def test_nothing_has_been_weighed_yet(self):
        """Brief item 02. The day this stops being 100% is the day the number
        means something."""
        assert MassBudget().estimated_fraction == 1.0

    def test_groups_sum_to_the_total(self):
        m = MassBudget()
        assert sum(m.by_group().values()) == pytest.approx(m.total_g)

    def test_hover_fraction_and_thrust_to_weight_are_consistent(self):
        p, g = Propulsion(), MassBudget().total_g
        assert p.hover_throttle_fraction(g) == pytest.approx(1.0 / p.thrust_to_weight(g))

    def test_endurance_falls_when_the_payload_grows(self):
        b = Battery()
        light = endurance_min(b.usable_wh, Propulsion().hover_power_w(3000))
        heavy = endurance_min(b.usable_wh, Propulsion().hover_power_w(6000))
        assert heavy < light

    def test_never_plan_to_the_whole_pack(self):
        b = Battery()
        assert b.usable_wh < b.energy_wh

    def test_zero_power_raises_rather_than_returning_infinity(self):
        with pytest.raises(ValueError):
            endurance_min(100.0, 0.0)


class TestMission:
    def test_coverage_matches_the_published_figure(self):
        """58.8 ha/h at 30 m and 5 m/s with 20% overlap. The 67.4 published
        before Dec 2026 came from the wrong sensor width."""
        assert coverage_ha_per_h(30.0, 5.0) == pytest.approx(58.8, abs=0.1)
        assert Airframe().performance()["ha_per_battery"] == pytest.approx(21.6, abs=0.1)

    def test_overlap_is_paid_for_in_coverage(self):
        assert coverage_ha_per_h(30.0, 5.0, 0.40) < coverage_ha_per_h(30.0, 5.0, 0.20)

    def test_exposure_budget_matches_motion_budget(self):
        """1.8 ms at 30 m and 5 m/s -- the same figure training/motion_budget.py
        prints. Two implementations of one number must agree."""
        assert max_exposure_s(30.0, 5.0) * 1000 == pytest.approx(1.77, abs=0.02)

    def test_flying_faster_shortens_the_exposure_proportionally(self):
        assert max_exposure_s(30.0, 10.0) == pytest.approx(max_exposure_s(30.0, 5.0) / 2)

    def test_flying_higher_lengthens_it(self):
        """Higher means coarser ground sampling, so a given smear costs fewer
        pixels. This is why the altitude and speed limits are one decision."""
        assert max_exposure_s(60.0, 5.0) > max_exposure_s(30.0, 5.0)


class TestChecks:
    def test_the_baseline_design_passes_every_check(self):
        for label, ok, detail in Airframe().checks():
            assert ok, f"{label}: {detail}"

    def test_checks_fail_loudly_rather_than_clamping(self):
        """A design that quietly adjusts itself to pass teaches nobody anything."""
        bad = Airframe(rotors=RotorGeometry(wheelbase_m=0.450, prop_diameter_in=18.0))
        failed = [label for label, ok, _ in bad.checks() if not ok]
        assert "Propeller tip gap at least 10% of diameter" in failed

    def test_every_check_carries_a_number(self):
        for _, _, detail in Airframe().checks():
            assert any(ch.isdigit() for ch in detail)

    def test_the_website_quotes_the_current_numbers(self):
        """The site published 67.4 ha/h for months after the camera constants
        were corrected elsewhere. If this fails, rerun
        `python mechanical/airframe_spec.py --json apps/web/src/lib/airframe-spec.json`."""
        path = Path(__file__).resolve().parents[1] / "apps/web/src/lib/airframe-spec.json"
        assert json.loads(path.read_text(encoding="utf-8")) == json.loads(
            json.dumps(airframe_spec.web_spec()))

    def test_summary_is_serialisable_and_complete(self):
        s = summary()
        for key in ("fov", "rotors", "mass_g", "performance", "legs", "vibration", "checks"):
            assert key in s
        assert len(s["checks"]) == len(Airframe().checks())
