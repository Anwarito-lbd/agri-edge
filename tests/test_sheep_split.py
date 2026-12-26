"""The sheep split hides whole farms, so a photo must never land at the wrong one."""

import importlib.util
import sys
from pathlib import Path

import pytest

pytest.importorskip("PIL")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))
if importlib.util.find_spec("split_sheep_by_place") is None:
    pytest.skip("training scripts not available", allow_module_level=True)

from split_sheep_by_place import PLACES, boxes, place_of  # noqa: E402


@pytest.mark.parametrize(("name", "place"), [
    ("DJI_0005_0000_jpg.rf.ab.jpg", "sunny"),
    ("DJI_0044_MOV-12_jpg", "green"),
    ("img_2020_jpg.rf.cd.jpg", "barn"),
    # The sunny flights again, saved under numbers.
    ("img_1212_jpg.rf.cd.jpg", "sunny"),
    ("img_1998_jpg.rf.cd.jpg", "sunny"),
    ("img_22977_jpg.rf.cd.jpg", "sunny"),
])
def test_each_flight_belongs_to_one_place(name, place):
    assert place_of(name) == place
    flights = [f for group in PLACES.values() for f in group]
    assert len(flights) == len(set(flights))


@pytest.mark.parametrize("name", ["DJI_0099_0001_jpg", "imgur_1.jpg", "img_1700_jpg", "holiday.jpg"])
def test_an_unknown_flight_is_an_error_not_a_guess(name):
    with pytest.raises(ValueError, match="no place known"):
        place_of(name)


def test_labels_become_pixel_boxes(tmp_path):
    label = tmp_path / "a.txt"
    label.write_text("0 0.5 0.5 0.2 0.1\n\n", encoding="utf-8")
    [(cat, box)] = boxes(label, 600, 400)
    assert cat == 1
    assert box == pytest.approx([240, 180, 120, 40])
