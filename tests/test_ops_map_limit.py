"""A big map draws a limited number of dots. No weed may drop off it: close ones share a dot that says how many."""

from __future__ import annotations

import json
import random
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from types import SimpleNamespace

import pytest

from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.ops.ingest import detections_geojson


def _store(*rows):
    return SimpleNamespace(detections=[
        {"detection_id": i, "lat": lat, "lon": lon, "label": label, "ts": f"2026-07-{i % 28 + 1:02d}"}
        for i, (lat, lon, label) in enumerate(rows)])


def _field(n):
    r = random.Random(1)
    return _store(*((52.33 + r.random() * 0.006, -106.09 + r.random() * 0.01, "kochia") for _ in range(n)))


def _weeds(out):
    return sum(f["properties"].get("count", 1) for f in out["features"])


def test_a_small_map_draws_each_weed_newest_first():
    out = detections_geojson(_store((52.0, -106, "kochia"), (52.1, -106, "kochia")), limit=2)
    assert [f["id"] for f in out["features"]] == [1, 0]
    assert out["total"] == 2 and out["grouped"] is False


def test_a_crowded_map_leaves_no_weed_out():
    out = detections_geojson(_field(5000), limit=300)
    assert len(out["features"]) <= 300
    assert _weeds(out) == out["total"] == 5000
    assert out["grouped"] is True


def test_only_close_weeds_share_a_dot_and_it_says_which_weeds():
    here = [(52.0, -106.0, "kochia"), (52.0, -106.0, "wild_oat"), (52.0, -106.0, "kochia")]
    out = detections_geojson(_store((52.1, -106.0, "canada_thistle"), *here), limit=2)
    group, alone = sorted(out["features"], key=lambda f: f["geometry"]["coordinates"][1])
    assert group["properties"]["count"] == 3
    assert group["properties"]["labels"] == {"kochia": 2, "wild_oat": 1}
    assert group["geometry"]["coordinates"] == pytest.approx([-106.0, 52.0])
    assert alone["id"] == 0 and "count" not in alone["properties"]


def test_a_dot_is_made_up_when_any_weed_in_it_is():
    store = _store(*[(52.0, -106.0, "kochia")] * 3)
    store.detections[1]["synthetic"] = True
    assert detections_geojson(store, limit=2)["features"][0]["properties"]["synthetic"] is True


def test_zooming_in_separates_the_weeds():
    store = _field(5000)
    box = (-106.0855, 52.3325, -106.0845, 52.3331)
    inside = {d["detection_id"] for d in store.detections
              if box[0] <= d["lon"] <= box[2] and box[1] <= d["lat"] <= box[3]}
    out = detections_geojson(store, limit=300, bbox=box)
    assert inside and {f["id"] for f in out["features"]} == inside
    assert out["grouped"] is False and out["total"] == 5000


def test_weeds_without_a_position_are_not_counted():
    out = detections_geojson(_store((52.0, -106, "a"), (None, None, "b"), (None, None, "c")), limit=2)
    assert [f["id"] for f in out["features"]] == [0]
    assert out["total"] == 1


@pytest.fixture()
def station():
    store = create_app_store(seed=False, sqlite_path=None)
    store.detections.extend(_store((52.0, -106.0, "kochia"), (53.0, -106.0, "kochia")).detections)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}/api/ops/map/detections"
    httpd.shutdown()
    httpd.server_close()


def test_the_station_answers_for_one_part_of_the_map(station):
    with urllib.request.urlopen(f"{station}?bbox=-107,51.5,-105,52.5", timeout=10) as r:
        out = json.load(r)
    assert [f["id"] for f in out["features"]] == [0] and out["total"] == 2


@pytest.mark.parametrize("bad", ["1,2,3", "a,b,c,d", "nan,1,2,3", "-105,51,-107,52", "-107,52,-105,51"])
def test_a_bad_box_is_refused(station, bad):
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(f"{station}?bbox={bad}", timeout=10)
    assert e.value.code == 400
