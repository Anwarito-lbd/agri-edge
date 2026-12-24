"""The ImageWeeds split that shares no ground, and the plain found-or-missed counts."""

from __future__ import annotations

import sys
from collections import Counter
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "training"))

from evaluate import found_and_missed, marked_once  # noqa: E402
from split_imageweeds_fair import SPLITS, assign, cut  # noqa: E402


def test_a_group_is_never_divided_and_every_species_reaches_every_split():
    groups = [i // 3 for i in range(300)]
    counts = [Counter({i // 3 % 5: 2}) for i in range(300)]
    split_of = assign(groups, counts)
    assert set(split_of) == set(groups)
    per = {s: Counter() for s in SPLITS}
    for g, c in zip(groups, counts):
        per[split_of[g]] += c
    for s in SPLITS:
        assert set(per[s]) == {0, 1, 2, 3, 4}
    assert sum(per["test"].values()) / 600 == pytest.approx(0.20, abs=0.05)


def test_assign_gives_the_same_answer_twice():
    groups = [i % 40 for i in range(120)]
    counts = [Counter({i % 5: 1}) for i in range(120)]
    assert assign(groups, counts) == assign(groups, counts)


def test_cut_moves_a_box_into_the_tile_and_drops_slivers():
    tile = (512, 0, 1152, 640)
    assert cut([600, 50, 40, 40], tile) == [88, 50, 40, 40]
    assert cut([492, 50, 40, 40], tile) == [0, 50, 20, 40]  # half of it shows
    assert cut([482, 50, 40, 40], tile) is None  # a quarter shows
    assert cut([100, 50, 40, 40], tile) is None


def det(box, cat, score=0.9):
    return {"image_id": 1, "bbox": box, "category_id": cat, "score": score}


def test_counts_found_named_and_unmarked():
    truth = {1: [(1, [0, 0, 10, 10]), (2, [100, 100, 10, 10]), (2, [200, 200, 10, 10])]}
    out = found_and_missed(
        truth,
        [
            det([0, 0, 10, 10], 1),  # right place, right name
            det([1, 0, 10, 10], 1, 0.8),  # the same weed again: not a second find
            det([100, 100, 10, 10], 5),  # right place, wrong name
            det([200, 200, 10, 10], 2, 0.1),  # below the working confidence
            det([400, 400, 10, 10], 1),  # nothing marked there
        ],
        conf=0.3,
    )
    assert out["marked"] == {1: 1, 2: 2}
    assert out["found"] == {1: 1, 2: 1}
    assert out["named_right"] == {1: 1}
    assert out["unmarked_boxes_per_photo"] == 1


def test_photo_with_nothing_found_still_counts_its_weeds():
    out = found_and_missed({1: [(1, [0, 0, 10, 10])], 2: []}, [], conf=0.3)
    assert out["marked"] == {1: 1} and out["found"] == {}


def test_each_animal_is_counted_once_whatever_the_box_size():
    truth = {1: [(1, [0, 0, 40, 40]), (1, [30, 0, 40, 40])], 2: [(1, [0, 0, 40, 40])]}
    out = marked_once(
        truth,
        [
            det([15, 15, 10, 10], 1),  # far smaller than the marked box: still a find
            det([16, 15, 10, 10], 1, 0.8),  # the same animal again: extra
            det([45, 15, 10, 10], 1, 0.7),  # its neighbour
            det([400, 400, 10, 10], 1),  # nothing there: extra
            det([45, 15, 10, 10], 1, 0.1),  # below the working confidence
        ],
        conf=0.3,
    )
    assert (out["marked"], out["found"], out["extra"]) == (3, 2, 2)
