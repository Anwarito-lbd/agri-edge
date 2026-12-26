"""A detector without its names file must not be scored.

Its labels come out as "class_3". They used to be counted as the first class, so
a good detector scored 0% on names and nothing said why.
"""

import json
import sys
from pathlib import Path

import pytest

pytest.importorskip("pycocotools")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))

from evaluate import evaluate  # noqa: E402


def test_a_detector_without_names_is_refused(tmp_path, monkeypatch):
    class Nameless:
        class_names: list[str] = []

        def __init__(self, *args, **kwargs):
            pass

    monkeypatch.setattr("agri_edge.inference.engine.OnnxEngine", Nameless)
    (tmp_path / "annotations").mkdir()
    coco = {"images": [], "annotations": [], "categories": [{"id": 1, "name": "ragweed"}]}
    (tmp_path / "annotations/instances_test.json").write_text(json.dumps(coco), encoding="utf-8")
    with pytest.raises(SystemExit, match="no class names"):
        evaluate(Path("nameless.onnx"), tmp_path, "test", 0.01)
