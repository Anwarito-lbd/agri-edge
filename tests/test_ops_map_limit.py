"""The map draws a limited number of weeds. It must say when it leaves some out."""

from types import SimpleNamespace

from agri_edge.ops.ingest import detections_geojson


def _store(*rows):
    return SimpleNamespace(detections=[{"detection_id": i, "lat": a, "lon": -106.0} for i, a in rows])


def test_a_cut_map_says_how_many_weeds_there_are():
    out = detections_geojson(_store((1, 52.0), (2, 52.1), (3, 52.2)), limit=2)
    assert [f["id"] for f in out["features"]] == [3, 2]   # the newest
    assert out["total"] == 3


def test_weeds_without_a_position_do_not_use_up_places():
    out = detections_geojson(_store((1, 52.0), (2, None), (3, None)), limit=2)
    assert [f["id"] for f in out["features"]] == [1]
    assert out["total"] == 1
