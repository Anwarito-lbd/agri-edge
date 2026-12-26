"""Utah labels must land on the right category, or a detector is scored on the wrong weed."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "training"))

from prepare_usu_corn import DETECTOR_CLASSES, to_coco  # noqa: E402
from split_usu_corn import assign, subset  # noqa: E402


def test_each_utah_label_gets_its_own_species():
    row = {"objects": {"bbox": [[1, 2, 30, 40]] * 3, "categories": [0, 1, 2]}}
    coco = to_coco([row])
    names = {c["id"]: c["name"] for c in coco["categories"]}
    assert [names[a["category_id"]] for a in coco["annotations"]] == [
        "lambsquarters", "redrootpigweed", "greenfoxtail",
    ]
    assert coco["annotations"][0]["area"] == 1200


def test_a_photo_without_weeds_is_kept():
    coco = to_coco([{"objects": {"bbox": [], "categories": []}}])
    assert len(coco["images"]) == 1 and coco["annotations"] == []


def test_the_detector_classes_come_first_and_in_its_order():
    """`evaluate.py` pairs a detector's names with categories by position."""
    meta = json.loads((ROOT / "models/imageweeds_tiles_yolox_s.onnx.meta.json").read_text("utf-8"))
    names = [c["name"] for c in to_coco([])["categories"]]
    assert names[: len(DETECTOR_CLASSES)] == meta["class_names"]


def test_a_training_tile_that_shows_hidden_ground_is_dropped():
    # Photos 1015 (test), 1030 (train), 1040 (train). The first two show the same ground.
    assert assign([1015, 1030, 1040], [(0, 1)]) == ["test", None, "train"]


def test_the_test_tile_is_the_one_that_stays():
    assert assign([1022, 1015], [(0, 1)]) == [None, "test"]
    assert assign([1015, 1016], [(0, 1)]) == ["test", "test"]


def test_joining_two_sets_keeps_each_box_on_its_own_photo():
    row = {"objects": {"bbox": [[1, 2, 30, 40]], "categories": [1]}}
    coco = to_coco([row, row, row])
    one, two = subset(coco, {1, 3}), subset(coco, {2}, "pots_", first_id=10_000)
    assert [a["image_id"] for a in one["annotations"]] == [1, 2]
    assert two["images"][0]["file_name"] == "pots_usu_0002.jpg"
    assert two["annotations"][0]["image_id"] == two["images"][0]["id"]
    assert not {a["id"] for a in one["annotations"]} & {a["id"] for a in two["annotations"]}
