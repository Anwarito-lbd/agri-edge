"""Did the spray work? The same field, before and after, place by place.

The trap is a weed that is missing afterwards. It may be dead, or nobody may have
photographed that spot again. Calling the second one a success would be the most
expensive lie this station could tell, so it has to know what each photo covered.
"""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer

import numpy as np
import pytest

from agri_edge.capture.camera import SimulatedCamera
from agri_edge.config import Config
from agri_edge.geo.georeference import local_to_geographic
from agri_edge.inference.engine import InferenceEngine, ModelMetadata
from agri_edge.iot.edge_publisher import detections_message
from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.ops.ingest import ingest, replay_ingest_log
from agri_edge.ops.spray_check import compare_flights
from agri_edge.ops.store import OpsStore
from agri_edge.pipeline.runner import Pipeline
from agri_edge.store.spool import Spool
from agri_edge.telemetry.mavlink_link import SimulatedTelemetry

ORIGIN = (50.0, -104.0)
SPRAYED = datetime(2026, 6, 20, 14, 0, tzinfo=timezone.utc)
BEFORE = SPRAYED - timedelta(days=1)
AFTER = SPRAYED + timedelta(days=14)
TOPIC = "agriedge/farm/f1/vehicle/scout1/detections"


def _weed(north, east, at, frame=0, err=1.0, label="kochia", conf=0.8):
    lat, lon = local_to_geographic(north, east, ORIGIN)
    return {"lat": lat, "lon": lon, "position_error_m": err, "label": label, "confidence": conf,
            "ts": (at + timedelta(seconds=frame)).isoformat(), "frame_id": str(frame),
            "vehicle_id": "scout1", "mission_id": "north"}


def _photo(north, east, at, frame=0, half=20.0, searched=True, height=17.0):
    ring = [local_to_geographic(north + dn, east + de, ORIGIN)
            for dn, de in ((half, -half), (half, half), (-half, half), (-half, -half))]
    return {"ts": (at + timedelta(seconds=frame)).isoformat(), "field_id": "north",
            "searched": searched, "height_m": height, "ring": ring}


def _run(rows, photos, **kw):
    return compare_flights(rows, photos, sprayed=SPRAYED.isoformat(), **kw)


def _status(out):
    return sorted(f["properties"]["status"] for f in out["features"])


def test_each_place_gets_the_answer_the_photos_support():
    rows = [_weed(0, 0, BEFORE), _weed(0, 10, BEFORE), _weed(0, 200, BEFORE),
            _weed(1, 0, AFTER), _weed(-12, -5, AFTER)]
    photos = [_photo(0, 0, BEFORE), _photo(0, 200, BEFORE, 1), _photo(0, 0, AFTER)]
    out = _run(rows, photos)
    assert out["counts"] == {"still_there": 1, "not_seen_again": 1, "not_photographed": 1,
                             "new": 1, "unknown_before": 0}
    assert _status(out) == ["new", "not_photographed", "not_seen_again", "still_there"]


def test_a_missing_weed_with_no_photo_of_the_spot_is_never_a_success():
    out = _run([_weed(0, 0, BEFORE), _weed(0, 300, AFTER)], [_photo(0, 300, AFTER)])
    assert out["counts"]["not_seen_again"] == 0
    assert out["counts"]["not_photographed"] == 1


def test_an_aircraft_that_sends_no_footprints_gives_no_successes():
    """Software from before footprints existed, or a camera nobody calibrated."""
    out = _run([_weed(0, 0, BEFORE), _weed(0, 300, AFTER)], [])
    assert out["counts"]["not_seen_again"] == 0 and out["counts"]["not_photographed"] == 1


def test_a_photo_the_detector_never_searched_does_not_count():
    photos = [_photo(0, 0, AFTER, searched=False)]
    out = _run([_weed(0, 0, BEFORE)], photos)
    assert out["counts"]["not_photographed"] == 1


def test_a_spot_on_the_edge_of_the_photo_is_not_photographed():
    """The weed's place is only known to a metre or three. All of that has to be in view."""
    out = _run([_weed(0, 19, BEFORE, err=2.4)], [_photo(0, 0, AFTER)])
    assert out["counts"]["not_photographed"] == 1
    # The neighbouring photo has the rest of the circle.
    both = _run([_weed(0, 19, BEFORE, err=2.4)], [_photo(0, 0, AFTER), _photo(0, 35, AFTER, 1)])
    assert both["counts"]["not_seen_again"] == 1


def test_a_clean_flight_with_no_weeds_at_all_still_counts_as_a_flight():
    """The best result there is. No detections must not mean no flight."""
    out = _run([_weed(0, 0, BEFORE)], [_photo(0, 0, AFTER)])
    assert out["after"] is not None and out["after"]["photos"] == 1
    assert out["counts"]["not_seen_again"] == 1


def test_only_the_flights_either_side_of_the_spraying_are_used():
    rows = [_weed(0, 100, BEFORE - timedelta(days=20)), _weed(0, 0, BEFORE),
            _weed(0, 0, AFTER), _weed(0, 100, AFTER + timedelta(days=30))]
    out = _run(rows, [_photo(0, 0, AFTER)])
    # The last flight after spraying is the one that speaks for the field now.
    assert out["before"]["from"].startswith("2026-06-19")
    assert out["after"]["from"].startswith("2026-08-03")


def test_a_faint_second_sighting_still_counts_as_still_there():
    """The confidence filter picks what to ask about. It must not turn a weed that
    was seen again, less clearly, into one that is gone."""
    rows = [_weed(0, 0, BEFORE, conf=0.8), _weed(0, 0, AFTER, conf=0.35)]
    out = _run(rows, [_photo(0, 0, AFTER)], min_confidence=0.6)
    assert out["counts"]["still_there"] == 1 and out["counts"]["not_seen_again"] == 0


def test_the_name_may_change_between_flights():
    rows = [_weed(0, 0, BEFORE, label="waterhemp"), _weed(0, 0, AFTER, label="redrootpigweed")]
    out = _run(rows, [_photo(0, 0, AFTER)])
    assert out["counts"]["still_there"] == 1


def test_a_weed_where_nobody_looked_before_is_not_called_new():
    rows = [_weed(0, 0, BEFORE), _weed(0, 100, AFTER)]
    out = _run(rows, [_photo(0, 0, BEFORE), _photo(0, 0, AFTER), _photo(0, 100, AFTER, 1)])
    assert out["counts"]["new"] == 0 and out["counts"]["unknown_before"] == 1


def test_flying_higher_afterwards_is_pointed_out():
    rows, low = [_weed(0, 0, BEFORE)], _photo(0, 0, BEFORE, height=15.0)
    assert _run(rows, [low, _photo(0, 0, AFTER, height=16.0)])["warnings"] == []
    assert _run(rows, [low, _photo(0, 0, AFTER, height=30.0)])["warnings"] == ["flown_higher"]


def test_one_flight_is_not_a_comparison():
    out = _run([_weed(0, 0, BEFORE)], [_photo(0, 0, BEFORE)])
    assert out["after"] is None and out["features"] == []
    out = _run([], [])
    assert out["before"] is None and out["after"] is None


def test_other_fields_are_left_out():
    other = {**_photo(0, 0, AFTER), "field_id": "south"}
    out = _run([_weed(0, 0, BEFORE)], [other], field_id="north")
    assert out["after"] is None


def test_a_large_field_is_quick():
    rng = np.random.default_rng(3)
    rows = [_weed(n, e, BEFORE, i // 20) for i, (n, e) in enumerate(rng.uniform(0, 800, (3000, 2)))]
    photos = [_photo(n, e, AFTER, i) for i, (n, e) in enumerate(rng.uniform(0, 800, (3000, 2)))]
    t0 = datetime.now()
    out = _run(rows, photos)
    assert sum(out["counts"].values()) > 500
    assert (datetime.now() - t0).total_seconds() < 15


# -- from the aircraft to the answer -------------------------------------------


class _Engine(InferenceEngine):
    def __init__(self, dets):
        super().__init__(ModelMetadata(name="t", version="1", class_names=["kochia"]))
        self.dets = dets

    def infer(self, image):
        if self.dets is None:
            raise RuntimeError("driver hiccup")
        return list(self.dets)


def _meta(tmp_path, dets, geometry=True):
    cfg = Config()
    cfg.camera_geometry.enabled = geometry
    pipe = Pipeline(cfg, SimulatedCamera(resolution=(64, 48)), SimulatedTelemetry(),
                    Spool(tmp_path / "spool"), _Engine(dets))
    return pipe.process_once()


def test_an_empty_photo_reports_the_ground_it_covered(tmp_path):
    frame = detections_message(_meta(tmp_path, []), "scout1")["frame"]
    assert frame["searched"] is True
    assert len(frame["footprint"]) == 4
    lons, lats = zip(*frame["footprint"])
    assert min(lats) < frame["lat"] < max(lats) and min(lons) < frame["lon"] < max(lons)


def test_no_calibration_means_no_footprint(tmp_path):
    assert detections_message(_meta(tmp_path, [], geometry=False), "scout1")["frame"]["footprint"] is None


def test_a_bad_camera_setting_costs_the_footprint_and_not_the_photo(tmp_path):
    cfg = Config()
    cfg.camera_geometry.enabled = True
    cfg.camera_geometry.focal_length_mm = 0.0
    spool = Spool(tmp_path / "spool")
    pipe = Pipeline(cfg, SimulatedCamera(resolution=(64, 48)), SimulatedTelemetry(), spool, _Engine([]))
    assert pipe.process_once()["footprint"] is None
    assert pipe.stats.spooled == 1


def test_a_crashed_detector_did_not_search_the_photo(tmp_path):
    frame = detections_message(_meta(tmp_path, None), "scout1")["frame"]
    assert frame["searched"] is False


def _message(at, weeds, ring, seq=0):
    feats = [{"type": "Feature", "id": f"{seq}-{i}", "geometry": {"type": "Point", "coordinates":
              list(reversed(local_to_geographic(n, e, ORIGIN)))},
              "properties": {"label": "kochia", "confidence": 0.8, "position_error_m": 1.0}}
             for i, (n, e) in enumerate(weeds)]
    return {"ts": at.isoformat(), "field_id": "north",
            "frame": {"sequence": seq, "alt_rel_m": 17.0, "searched": True, "footprint": ring},
            "detections": {"type": "FeatureCollection", "features": feats}}


RING = [[lon, lat] for lat, lon in _photo(0, 0, AFTER)["ring"]]


@pytest.fixture
def station():
    store = create_app_store(seed=False)
    ingest(store, TOPIC, _message(BEFORE, [(0, 0), (0, 10)], RING))
    ingest(store, TOPIC, _message(AFTER, [(0, 0)], RING))
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}/api/ops/patches/compare?"
    httpd.shutdown()
    httpd.server_close()


def _get(url):
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read())


def test_station_serves_the_comparison(station):
    status, out = _get(station + "field=north&sprayed=2026-06-20T14:00:00Z")
    assert status == 200
    assert out["counts"]["still_there"] == 1 and out["counts"]["not_seen_again"] == 1


@pytest.mark.parametrize("query", ["", "sprayed=soon", "sprayed=2026-06-20&min_confidence=lots"])
def test_bad_input_is_a_400(station, query):
    assert _get(station + query)[0] == 400


def test_a_resent_photo_is_counted_once_and_survives_a_restart(tmp_path):
    path = str(tmp_path / "ops.sqlite")
    store = OpsStore(path)
    for _ in range(2):
        ingest(store, TOPIC, _message(AFTER, [], RING))
    assert len(store.photos) == 1
    again = OpsStore(path)
    replay_ingest_log(again)
    assert len(again.photos) == 1


@pytest.mark.parametrize("ring", ["here", [[0, 0]], [[1, 2], [3, 4], [5, "x"]],
                                  [[-104, 50], [-104, 95], [-103, 50]], [[float("nan"), 50]] * 4])
def test_a_bad_footprint_is_dropped_but_the_weeds_are_kept(ring):
    """A broken outline must not cost us the detections, nor count as a search."""
    store = OpsStore()
    ingest(store, TOPIC, _message(AFTER, [(0, 0)], ring))
    assert len(store.detections) == 1 and len(store.photos) == 0
