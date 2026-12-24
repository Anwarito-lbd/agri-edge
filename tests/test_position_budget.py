"""The position error a detection carries must cover how wrong it can be.

The flight pipeline used a projection that counted terrain relief and nothing
else. At the centre of a photo that is 0.0 m -- on a plain GNSS fix, seconds
old, at 8 m/s. The treatment geofence spends that number from its margin, and a
person walking to the weed uses it as the search radius, so understating it is
both a safety fault and a wasted walk.
"""

from __future__ import annotations

import json
import math
import time

import numpy as np
import pytest

from agri_edge.capture.camera import Camera, Frame
from agri_edge.config import Config
from agri_edge.geo import georef
from agri_edge.geo.georeference import local_to_geographic
from agri_edge.inference.engine import Detection, InferenceEngine, ModelMetadata
from agri_edge.pipeline.runner import Pipeline
from agri_edge.store.spool import Spool
from agri_edge.telemetry.mavlink_link import TelemetrySnapshot, TelemetrySource

LAT, LON = 50.0, -104.0
CENTRE = (0.49, 0.49, 0.51, 0.51)


class _Telemetry(TelemetrySource):
    def __init__(self, age_s: float = 0.0, **kw):
        self.age_s = age_s
        self.kw = dict(lat=LAT, lon=LON, alt_rel_m=45.0, roll_deg=0.0, pitch_deg=0.0,
                       yaw_deg=0.0, groundspeed_ms=8.0, fix_type=3, satellites=14, hdop=0.8)
        self.kw.update(kw)

    def snapshot(self):
        now = time.time()
        return TelemetrySnapshot(timestamp=now - self.age_s, attitude_timestamp=now, **self.kw)


class _Camera(Camera):
    def capture(self, telem):
        img = np.random.default_rng(0).integers(60, 190, (90, 160, 3), dtype=np.uint8)
        return Frame(image=img, telemetry=telem, captured_at=time.time(), sequence=1,
                     bands=["red", "green", "blue"])


class _Engine(InferenceEngine):
    def __init__(self, bbox=CENTRE, delay_s: float = 0.0, validated: bool = False):
        super().__init__(ModelMetadata(name="t", version="1", class_names=["kochia"]))
        self.bbox, self.delay_s, self.validated = bbox, delay_s, validated

    def infer(self, image):
        time.sleep(self.delay_s)
        return [Detection("kochia", 0.9, self.bbox, validated_locally=self.validated)]


def _fly(tmp_path, telemetry, engine=None, cfg=None) -> dict:
    cfg = cfg or Config()
    cfg.camera_geometry.enabled = True
    pipe = Pipeline(cfg, _Camera(), telemetry, Spool(tmp_path / "spool"), engine or _Engine())
    meta = pipe.process_once()
    assert meta is not None
    return meta["detections"][0]


def test_a_weed_at_frame_centre_is_not_claimed_to_be_exact(tmp_path):
    det = _fly(tmp_path, _Telemetry())
    assert det["position_error_m"] >= 2.0, "a plain GNSS fix is metres, wherever the weed is"


def test_an_old_position_at_speed_costs_its_distance(tmp_path):
    fresh = _fly(tmp_path / "a", _Telemetry(age_s=0.0))["position_error_m"]
    old = _fly(tmp_path / "b", _Telemetry(age_s=1.5))["position_error_m"]
    assert old >= 8.0 * 1.5
    assert fresh < 4.0


def test_rtk_is_credited(tmp_path):
    plain = _fly(tmp_path / "a", _Telemetry(fix_type=3))["position_error_m"]
    rtk = _fly(tmp_path / "b", _Telemetry(fix_type=6))["position_error_m"]
    assert rtk < plain


def test_gnss_accuracy_follows_the_fix():
    assert georef.gnss_h_acc_m(6, 0.7) < georef.gnss_h_acc_m(5, 0.7) < georef.gnss_h_acc_m(3, 0.7)
    assert georef.gnss_h_acc_m(3, 2.4) > georef.gnss_h_acc_m(3, 0.7)
    assert georef.gnss_h_acc_m(3, 99.9) >= 10.0, "an unreported HDOP is not a good one"


def test_slow_inference_does_not_make_the_photo_unplaceable(tmp_path):
    """Pose age is measured to the exposure, not to when the detector finished:
    45 tiles on a Pi CPU take far longer than the freshness limit."""
    cfg = Config()
    cfg.capture.max_telemetry_age_s = 0.3
    det = _fly(tmp_path, _Telemetry(), _Engine(delay_s=0.6), cfg)
    assert "lat" in det


def test_a_weed_cut_by_the_photo_edge_keeps_its_position(tmp_path):
    """Tiling rebuilds boxes in floating point; one can end a hair past 1.0."""
    det = _fly(tmp_path, _Telemetry(), _Engine(bbox=(0.97, 0.5, 1.0000000000000002, 0.55)))
    assert "lat" in det


def test_the_overhead_box_is_placed_by_its_centre(tmp_path):
    """Seen from above, a plant's middle is the middle of its box. Using the
    lower edge put every weed half a box towards the tail -- and in opposite
    directions on opposite passes, so the same plant landed in two places."""
    det = _fly(tmp_path, _Telemetry(), _Engine(bbox=(0.4, 0.4, 0.6, 0.6)))
    assert det["lat"] == pytest.approx(LAT, abs=1e-7)
    assert det["lon"] == pytest.approx(LON, abs=1e-7)


@pytest.mark.parametrize("missing,word", [("yaw_deg", "heading"), ("roll_deg", "roll"),
                                          ("pitch_deg", "pitch"), ("alt_rel_m", "alt")])
def test_missing_pose_is_refused_by_name(tmp_path, missing, word):
    det = _fly(tmp_path, _Telemetry(**{missing: None}))
    assert "lat" not in det
    assert word in det["geo_error"]


def test_treatment_is_refused_when_the_error_eats_the_margin(tmp_path):
    """11 m inside the fence, 10 m buffer: 1 m to spare. A plain GNSS fix is not
    good to 1 m, so this must not be treatable. It was: the claimed error was 0."""
    ring = [local_to_geographic(n, e, (LAT, LON))
            for n, e in ((-200, -200), (-200, 11), (200, 11), (200, -200), (-200, -200))]
    path = tmp_path / "zone.geojson"
    path.write_text(json.dumps({"type": "Polygon",
                                "coordinates": [[[lon, lat] for lat, lon in ring]]}),
                    encoding="utf-8")
    cfg = Config()
    cfg.treatment_zone.boundary_geojson = path
    cfg.treatment_zone.buffer_m = 10.0
    det = _fly(tmp_path / "plain", _Telemetry(fix_type=3), _Engine(validated=True), cfg)
    assert det["in_treatment_zone"] is False
    assert det["may_drive_treatment"] is False
    assert math.isfinite(det["position_error_m"])
