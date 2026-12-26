"""Split the Utah drone photos so that no training tile shows hidden ground.

WHY THIS EXISTS
---------------
USU-Corn-WeedDB is 800 tiles cut from 64 overlapping drone photos of one field.
Its published split puts tiles of the same photo on both sides. Here one end of
the flight is hidden for the test, the next stretch is for validation, and any
remaining tile that shows ground from a held-out one is dropped.

It is still ONE field on ONE day. A good score here says the detector can learn
wild weeds. It does not say it will work on another farm.

Three datasets come out, all with the same seven classes in the same order:

    <out>/wild        the Utah tiles
    <out>/wild-pots   the Utah tiles with the ImageWeeds tiles (potted weeds)
    <out>/pots        only a test split: the 90 whole ImageWeeds test photos

Run:
    python training/split_usu_corn.py --parquet train.parquet --data C:/agri-train/data
"""

from __future__ import annotations

import argparse
import json
import shutil
from collections import Counter
from pathlib import Path

from prepare_usu_corn import ATTRIBUTION, to_coco

SPLITS = ("train", "valid", "test")
# Drone photo numbers, in flight order. 1015-1075 show weeds, 1273-1297 clean corn.
HELD_OUT = {
    "test": {*range(1015, 1022), *range(1273, 1279)},
    "valid": {*range(1022, 1025), *range(1279, 1283)},
}


def assign(photo: list[int], shares_ground: list[tuple[int, int]]) -> list[str | None]:
    """A split per tile. `None` for a tile that shows ground held out elsewhere."""
    split = [next((s for s, p in HELD_OUT.items() if n in p), "train") for n in photo]
    rank = {"train": 0, "valid": 1, "test": 2}
    drop = set()
    for i, j in shares_ground:
        if split[i] != split[j]:
            drop.add(min(i, j, key=lambda t: rank[split[t]]))
    return [None if i in drop else s for i, s in enumerate(split)]


def subset(coco: dict, keep: set[int], prefix: str = "", first_id: int = 0) -> dict:
    """The chosen photos, renumbered after `first_id` so that two sets can be joined."""
    new = {i: first_id + n for n, i in enumerate(sorted(keep), 1)}
    images = [
        {**im, "id": new[im["id"]], "file_name": prefix + im["file_name"]}
        for im in coco["images"]
        if im["id"] in keep
    ]
    annotations = [
        {**a, "id": first_id * 1000 + n, "image_id": new[a["image_id"]]}
        for n, a in enumerate(coco["annotations"], 1)
        if a["image_id"] in keep
    ]
    return {"images": images, "annotations": annotations}


def main() -> None:
    import pyarrow.parquet as pq
    from split_imageweeds_fair import same_ground_pairs

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--parquet", type=Path, required=True)
    ap.add_argument("--data", type=Path, required=True, help="Holds usu-corn and imageweeds-fair*.")
    args = ap.parse_args()

    rows = pq.read_table(args.parquet, columns=["base_image_index", "objects"]).to_pylist()
    utah = to_coco(rows)
    files = [args.data / "usu-corn/test/images" / im["file_name"] for im in utah["images"]]
    pairs = [(i, j) for i, j, _ in same_ground_pairs(files)]
    split_of = assign([int(r["base_image_index"]) for r in rows], pairs)
    names = {c["id"]: c["name"] for c in utah["categories"]}

    def save(root: str, split: str, parts: list[tuple[dict, Path, str]]) -> None:
        out = args.data / root
        (out / split / "images").mkdir(parents=True, exist_ok=True)
        (out / "annotations").mkdir(exist_ok=True)
        merged = {"images": [], "annotations": [], "categories": utah["categories"]}
        for part, folder, prefix in parts:
            for im in part["images"]:
                shutil.copy(folder / im["file_name"][len(prefix):], out / split / "images" / im["file_name"])
            merged["images"] += part["images"]
            merged["annotations"] += part["annotations"]
        (out / "annotations" / f"instances_{split}.json").write_text(json.dumps(merged), encoding="utf-8")
        per = Counter(names[a["category_id"]] for a in merged["annotations"])
        print(f"{root:<10}{split:<6}{len(merged['images']):>5} photos  {dict(per)}")

    for split in SPLITS:
        keep = {i + 1 for i, s in enumerate(split_of) if s == split}
        wild = (subset(utah, keep), files[0].parent, "")
        pots_root = args.data / "imageweeds-fair-tiles"
        pots = json.loads((pots_root / "annotations" / f"instances_{split}.json").read_text("utf-8"))
        ids = {im["id"] for im in pots["images"]}
        save("wild", split, [wild])
        if split == "test":
            save("pots", split, [(subset(pots, ids), pots_root / split / "images", "")])
        else:
            joined = subset(pots, ids, "pots_", first_id=10_000)
            save("wild-pots", split, [wild, (joined, pots_root / split / "images", "pots_")])

    credit = (args.data / "imageweeds-fair-tiles/ATTRIBUTION.md").read_text("utf-8")
    for root in ("wild", "wild-pots", "pots"):
        (args.data / root / "ATTRIBUTION.md").write_text(ATTRIBUTION + "\n" + credit, encoding="utf-8")
    print(f"{split_of.count(None)} tiles dropped for showing held-out ground")


if __name__ == "__main__":
    main()
