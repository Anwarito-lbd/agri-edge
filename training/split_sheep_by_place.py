"""Split Aerial Sheep so the detector is tested on a farm it has never seen.

The published split deals out single photos, and the photos are mostly video
frames: 170 of its 174 test photos show ground that is also in training. This one
goes by place. The photos come from three:

    sunny    flights 0004, 0005 and 0007, and the photos numbered 1212 to 1584,
             1998, and from 11002 up, which are the same flights under other names
    green    flights 0039 to 0045, flown higher
    barn     the other numbered photos: a farm with trees and buildings

The names do not say so: matching photos across places found the second set of
names. `--check` does that again and lists every match, best first. On 2026-12-23
photo 1998 was the last real one, with 33 separate places agreeing; the rest had 6
or fewer, which is chance. Run it if the places change.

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
from split_imageweeds_fair import SPLITS, Coco, same_ground_pairs

PLACES = {
    "sunny": ("DJI_0004", "DJI_0005", "DJI_0007"),
    "green": ("DJI_0039", "DJI_0040", "DJI_0043", "DJI_0044", "DJI_0045"),
    "barn": (),
}
# Frames of the sunny flights that were saved with a number instead of a name.
SUNNY_NUMBERS = (range(1212, 1585), range(1998, 1999), range(11002, 1_000_000))
BARN_NUMBERS = (range(1, 560), range(1999, 2764))


def place_of(file_name: str) -> str:
    """The place a photo was taken. An unknown flight is an error, not a guess."""
    number = re.match(r"img_(\d+)_", file_name)
    if number:
        n = int(number.group(1))
        if any(n in r for r in SUNNY_NUMBERS):
            return "sunny"
        if any(n in r for r in BARN_NUMBERS):
            return "barn"
    flight = re.match(r"DJI_\d{4}(?=_)", file_name)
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
    ap.add_argument("--check", action="store_true", help="Only list photos that match across places.")
    args = ap.parse_args()

    photos: dict[str, tuple[Path, str]] = {}
    for split in ("test", "valid", "train"):
        for f in sorted((args.src / split / "images").iterdir()):
            photos.setdefault(f.name.split(".rf.")[0], (f, split))

    if args.check:
        names = sorted(photos)
        places = [place_of(n) for n in names]
        found_pairs = sorted(
            same_ground_pairs([photos[n][0] for n in names], lambda i, j: places[i] != places[j]),
            key=lambda m: -m[2],
        )
        for i, j, points in found_pairs:
            print(points, places[i], names[i], "|", places[j], names[j])
        print(len(found_pairs), "matches across places")
        return 0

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
