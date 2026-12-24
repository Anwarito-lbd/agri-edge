"""Split Aerial Sheep so the detector is tested on a farm it has never seen.

The published split deals out single photos, and the photos are mostly video
frames: 170 of its 174 test photos show ground that is also in training. This one
goes by place. The photos come from three:

    sunny    flights 0004, 0005 and 0007: one pasture, long shadows
    green    flights 0039 to 0045: another, flown higher
    barn     the numbered photos: a farm with trees and buildings

For each place it writes a dataset that trains on the other two and tests on that
one, and a fourth, `all`, that trains on everything. Same recipe for all four:
the three scores say what to expect of the fourth on a new farm.

The training photos were published as three altered copies each. One copy is used,
and none are tested on: the test photos are the untouched ones.

Run:  python training/split_sheep_by_place.py --src data/aerial-sheep --out C:/somewhere/outside/OneDrive
"""

from __future__ import annotations

import argparse
import re
import shutil
from pathlib import Path

from PIL import Image
from split_imageweeds_fair import SPLITS, Coco

PLACES = {
    "sunny": ("DJI_0004", "DJI_0005", "DJI_0007"),
    "green": ("DJI_0039", "DJI_0040", "DJI_0043", "DJI_0044", "DJI_0045"),
    "barn": ("img",),
}


def place_of(file_name: str) -> str:
    """The place a photo was taken. An unknown flight is an error, not a guess."""
    flight = re.match(r"DJI_\d{4}|img(?=_)", file_name)
    for place, flights in PLACES.items():
        if flight and flight.group() in flights:
            return place
    raise ValueError(f"no place known for {file_name}")


def boxes(label: Path, w: int, h: int) -> list[tuple[int, list[float]]]:
    out = []
    for line in label.read_text("utf-8").split("\n"):
        if line.strip():
            cx, cy, bw, bh = (float(v) for v in line.split()[1:5])
            out.append((1, [(cx - bw / 2) * w, (cy - bh / 2) * h, bw * w, bh * h]))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--src", type=Path, default=Path("data/aerial-sheep"))
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    photos: dict[str, tuple[Path, str]] = {}
    for split in ("test", "valid", "train"):
        for f in sorted((args.src / split / "images").iterdir()):
            photos.setdefault(f.name.split(".rf.")[0], (f, split))

    for hidden in (*PLACES, "all"):
        root = args.out / f"sheep-{hidden}"
        coco = {s: Coco([{"id": 1, "name": "sheep", "supercategory": "animal"}]) for s in SPLITS}
        for s in SPLITS:
            (root / s / "images").mkdir(parents=True, exist_ok=True)
        shutil.copy(args.src / "ATTRIBUTION.md", root / "ATTRIBUTION.md")
        for i, (name, (path, was)) in enumerate(sorted(photos.items())):
            place = place_of(name)
            if place == hidden:
                if was == "train":
                    continue
                into = ("test",)
            else:
                # YOLOX insists on scoring something as it trains. It gets a few
                # training photos, and nothing is chosen by the result.
                into = ("train", "valid") if i % 25 == 0 else ("train",)
            with Image.open(path) as im:
                w, h = im.size
            found = boxes(path.parent.parent / "labels" / f"{path.stem}.txt", w, h)
            for s in into:
                shutil.copy(path, root / s / "images" / path.name)
                coco[s].add(path.name, w, h, found)
        for s in SPLITS:
            coco[s].save(root / "annotations" / f"instances_{s}.json")
        print(hidden, {s: (len(c.data["images"]), len(c.data["annotations"])) for s, c in coco.items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
