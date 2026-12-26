"""Overlapping detections become one ordered list of places to walk to.

Survey photos overlap, so one weed is detected several times, each a metre or
three from the others. On a simulated 45 m flight 16 real weeds became 73 points
on the map: nothing a person could walk.
"""

from __future__ import annotations

import itertools
import json
import math
import threading
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer

import numpy as np
import pytest

from agri_edge.geo.georeference import local_to_geographic
from agri_edge.geo.geofence import project_to_local
from agri_edge.ops.api import OpsHandler, create_app_store
from agri_edge.ops.ingest import ingest
from agri_edge.ops.patches import patches_gpx, scouting_list, walking_order

ORIGIN = (50.0, -104.0)
T0 = datetime(2026, 6, 20, 14, 0, tzinfo=timezone.utc)
GPX = "{http://www.topografix.com/GPX/1/1}"


def _row(north, east, frame=0, err=2.4, label="kochia", conf=0.7, at=T0, **kw):
    lat, lon = local_to_geographic(north, east, ORIGIN)
    return {"lat": lat, "lon": lon, "position_error_m": err, "label": label, "confidence": conf,
            "ts": (at + timedelta(seconds=frame)).isoformat(), "frame_id": str(frame),
            "vehicle_id": "scout1", "mission_id": "north", "synthetic": False, **kw}


def _metres(feature):
    lon, lat = feature["geometry"]["coordinates"]
    east, north = project_to_local([lat], [lon], ORIGIN)[0]
    return north, east


# -- merging ------------------------------------------------------------------


def test_one_weed_in_five_overlapping_photos_is_one_stop():
    rows = [_row(n, e, frame=i) for i, (n, e) in
            enumerate([(0, 0), (1.5, 0.5), (-1.2, 1.0), (0.4, -1.6), (-0.8, -0.7)])]
    out = scouting_list(rows)
    assert out["count"] == 1 and out["detections"] == 5
    p = out["features"][0]["properties"]
    assert p["photos"] == 5 and p["plants_at_least"] == 1
    assert math.hypot(*_metres(out["features"][0])) < 1.0


def test_weeds_a_few_steps_apart_stay_separate_stops():
    rows = [_row(0, 0, 0), _row(1, 1, 1), _row(12, 0, 0), _row(11, 1, 1)]
    assert scouting_list(rows)["count"] == 2


def test_plants_seen_together_in_one_photo_are_counted():
    rows = [_row(0, 0, 0), _row(0, 1.5, 0), _row(1.5, 0, 0), _row(0.5, 0.5, 1)]
    out = scouting_list(rows)
    assert out["count"] == 1
    assert out["features"][0]["properties"]["plants_at_least"] == 3


def test_a_long_strip_of_weeds_is_not_collapsed_into_one_stop():
    """Linking neighbour to neighbour would make a 60 m strip a single point."""
    out = scouting_list([_row(0, e, frame=int(e)) for e in np.arange(0, 60, 2.0)])
    assert out["count"] >= 8
    assert all(f["properties"]["search_radius_m"] < 9 for f in out["features"])


def test_the_better_fix_decides_where_the_stop_is():
    out = scouting_list([_row(0, 0, 0, err=0.3), _row(0, 2.5, 1, err=3.0)])
    assert out["count"] == 1
    assert math.hypot(*_metres(out["features"][0])) < 0.2


def test_repeat_sightings_do_not_shrink_the_error():
    """GNSS drifts slowly: photos seconds apart share the same offset, so ten of
    them are no closer to the truth than one."""
    out = scouting_list([_row(0, 0, i, err=2.4) for i in range(10)])
    assert out["features"][0]["properties"]["search_radius_m"] >= 2.4


def test_species_disagreement_is_one_stop_with_the_likelier_name():
    out = scouting_list([_row(0, 0, 0, label="kochia", conf=0.8),
                         _row(0.5, 0, 1, label="ragweed", conf=0.4),
                         _row(0, 0.5, 2, label="kochia", conf=0.5)])
    assert out["count"] == 1
    p = out["features"][0]["properties"]
    assert p["label"] == "kochia" and p["other_labels"] == ["ragweed"]


# -- which flight ----------------------------------------------------------------


def test_only_the_latest_flight_is_listed():
    """The flight before spraying is full of weeds that are now dead."""
    before = [_row(0, 40 * i, i, at=T0 - timedelta(days=10)) for i in range(5)]
    after = [_row(0, 0, 0)]
    out = scouting_list(before + after)
    assert out["count"] == 1
    assert out["flight"]["from"].startswith("2026-06-20")


def test_a_battery_swap_does_not_split_a_flight():
    rows = [_row(0, 0, 0), _row(0, 50, 0, at=T0 + timedelta(minutes=25))]
    assert scouting_list(rows)["count"] == 2


def test_since_label_and_confidence_filters():
    rows = [_row(0, 0, 0, at=T0 - timedelta(days=2)), _row(0, 50, 0, label="crop"),
            _row(0, 90, 0, conf=0.2), _row(0, 130, 0)]
    assert scouting_list(rows, since="2026-06-01T00:00:00Z")["count"] == 4
    assert scouting_list(rows, labels={"kochia"})["count"] == 2
    assert scouting_list(rows, min_confidence=0.5)["count"] == 2


def test_rows_that_cannot_be_placed_or_dated_are_skipped_not_fatal():
    rows = [_row(0, 0, 0), {**_row(0, 9, 0), "lat": None}, {**_row(0, 30, 0), "ts": "yesterday"},
            {**_row(0.5, 0, 1), "position_error_m": None}]
    assert scouting_list(rows)["count"] == 1
    empty = scouting_list([])
    assert empty["count"] == 0 and empty["features"] == [] and empty["walk_m"] == 0


# -- walking order ----------------------------------------------------------------


def _length(pts, order, start=None):
    path = ([np.asarray(start, float)] if start is not None else []) + [pts[i] for i in order]
    return sum(float(np.linalg.norm(b - a)) for a, b in zip(path, path[1:]))


def test_walking_order_visits_every_stop_once_and_is_close_to_the_shortest():
    rng = np.random.default_rng(1)
    for _ in range(5):
        pts = rng.uniform(0, 400, (7, 2))
        order = walking_order(pts, start=(0.0, 0.0))
        assert sorted(order) == list(range(7))
        best = min(_length(pts, p, (0, 0)) for p in itertools.permutations(range(7)))
        assert _length(pts, order, (0, 0)) <= best * 1.15


def test_the_walk_starts_from_where_the_person_is():
    rows = [_row(0, e, i) for i, e in enumerate((0, 100, 200, 300))]
    out = scouting_list(rows, start=local_to_geographic(0, 310, ORIGIN))
    assert [f["properties"]["stop"] for f in out["features"]] == [1, 2, 3, 4]
    assert _metres(out["features"][0])[1] == pytest.approx(300, abs=1)
    assert out["walk_m"] == pytest.approx(310, abs=2)


def test_a_badly_infested_field_is_still_quick():
    rng = np.random.default_rng(2)
    rows = [_row(n, e, i // 20) for i, (n, e) in enumerate(rng.uniform(0, 800, (8000, 2)))]
    t0 = time.monotonic()
    out = scouting_list(rows)
    assert out["count"] > 1000
    assert time.monotonic() - t0 < 15


# -- the station -------------------------------------------------------------------


@pytest.fixture
def station():
    store = create_app_store(seed=False)
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), OpsHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    for seq in range(3):
        feats = [{"type": "Feature", "id": f"{seq}-{i}",
                  "geometry": {"type": "Point", "coordinates":
                               list(reversed(local_to_geographic(seq * 0.6, 60 * i, ORIGIN)))},
                  "properties": {"label": "<b>kochia</b> & co\x07", "confidence": 0.8,
                                 "position_error_m": 2.4}} for i in range(4)]
        ingest(store, "agriedge/farm/f1/vehicle/scout1/detections", {
            "ts": (T0 + timedelta(seconds=seq)).isoformat(), "field_id": "north",
            "frame": {"sequence": seq},
            "detections": {"type": "FeatureCollection", "features": feats}})
    yield f"http://127.0.0.1:{httpd.server_address[1]}"
    httpd.shutdown()
    httpd.server_close()


def _get(url):
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.headers, exc.read()


def test_station_serves_the_list(station):
    status, _, body = _get(station + "/api/ops/patches?field=north&from=50.0,-104.0")
    out = json.loads(body)
    assert status == 200 and out["count"] == 4 and out["detections"] == 12
    assert out["type"] == "FeatureCollection"
    assert json.loads(_get(station + "/api/ops/patches?field=other")[2])["count"] == 0


def test_station_exports_gpx_a_phone_can_open(station):
    status, headers, body = _get(station + "/api/ops/patches?format=gpx")
    assert status == 200 and "gpx" in headers["Content-Type"]
    root = ET.fromstring(body)
    assert len(root.findall(f"{GPX}wpt")) == 4
    names = [p.find(f"{GPX}name").text for p in root.findall(f"{GPX}rte/{GPX}rtept")]
    assert [n.split()[0] for n in names] == ["1", "2", "3", "4"]
    assert "<b>kochia</b> & co" in names[0], "device text is escaped, not interpreted"


@pytest.mark.parametrize("query", ["from=here", "from=95,0", "from=50", "from=nan,0",
                                   "since=soon", "format=doc", "min_confidence=lots"])
def test_bad_input_is_a_400(station, query):
    assert _get(station + "/api/ops/patches?" + query)[0] == 400


def test_gpx_of_an_empty_list_is_valid():
    ET.fromstring(patches_gpx(scouting_list([])))
