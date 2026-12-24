"""Utah labels must land on the right category, or a detector is scored on the wrong weed."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "training"))

from prepare_usu_corn import DETECTOR_CLASSES, to_coco  # noqa: E402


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
