"""Split ImageWeeds so that no patch of ground is on both sides.

WHY THIS EXISTS
---------------
`prepare_imageweeds.py` splits by file. That is not enough for this dataset:

  * 68 photos are in it twice, under different numbers, with the boxes drawn
    again. 25 of those pairs had one copy in training and one held out.
  * The drone flew overlapping lines, so many different photos show the same
    plants. 29 of the 70 September test photos share ground with training.

A model scored on ground it was trained on looks better than it is. This script
matches every photo against every other one, joins photos that show the same
ground into one group, and gives whole groups to train, valid or test.

It reads the photos `prepare_imageweeds.py` already saved. At 1280 px wide they
show about 0.43 cm of ground per pixel (Phantom 4 Pro at 3.7 m), which is what a
Camera Module 3 sees from about 14 m.

Two datasets come out, with the same photos in each split:

    <out>/imageweeds-fair          whole photos
    <out>/imageweeds-fair-tiles    640 px tiles at full detail, for train and
                                   valid. Its test split is the whole photos,
                                   because the test runs the deployed tiler.

Run:  python training/split_imageweeds_fair.py --out C:/somewhere/outside/OneDrive
"""

from __future__ import annotations

import argparse
import json
import random
import shutil
from collections import Counter
from collections.abc import Callable, Iterator
from pathlib import Path

SPLITS = ("train", "valid", "test")
SHARE = {"train": 0.65, "valid": 0.15, "test": 0.20}
# Points that must agree on one flat-ground transform before two photos count as
# the same ground. Low on purpose: joining two unrelated photos costs nothing,
# missing a real overlap leaks.
MIN_INLIERS = 12
# Below this share of its area inside a tile, a cut-off weed is not labelled.
MIN_VISIBLE = 0.35


def same_ground_pairs(
    files: list[Path], worth_asking: Callable[[int, int], bool] = lambda i, j: True
) -> Iterator[tuple[int, int, int]]:
    """Yield (photo, photo, separate places that agree) for each pair that may share ground.

    A blurry photo can match a dozen points onto the same few spots by chance, so a
    pair with only a handful of separate places is weak evidence.
    """
    import cv2
    import numpy as np
    import torch

    n_feat = 700
    device = "cuda" if torch.cuda.is_available() else "cpu"
    sift = cv2.SIFT_create(n_feat)
    pts = []
    desc = torch.zeros(len(files), n_feat, 128)
    for i, f in enumerate(files):
        grey = cv2.imread(str(f), cv2.IMREAD_GRAYSCALE)
        k, d = sift.detectAndCompute(
            cv2.resize(grey, (800, 533), interpolation=cv2.INTER_AREA), None
        )
        k, d = k[:n_feat], d[:n_feat]
        pts.append(np.float32([p.pt for p in k]))
        desc[i, : len(d)] = torch.from_numpy(np.sqrt(d / (d.sum(1, keepdims=True) + 1e-6)))
    desc = desc.to(device)

    for i in range(len(files)):
        query = desc[i, : len(pts[i])]
        others = [j for j in range(i + 1, len(files)) if worth_asking(i, j)]
        for a in range(0, len(others), 64):
            batch = others[a : a + 64]
            sim = torch.matmul(query[None], desc[batch].transpose(1, 2))
            val, idx = sim.topk(2, dim=2)
            dist = (2 - 2 * val).clamp(min=0).sqrt()
            good = dist[..., 0] < 0.8 * dist[..., 1]
            for j in np.nonzero(good.sum(1).cpu().numpy() >= MIN_INLIERS)[0]:
                m = good[j].cpu().numpy()
                here, there = pts[i][m], pts[batch[j]][idx[j, :, 0].cpu().numpy()[m]]
                _, mask = cv2.findHomography(here, there, cv2.RANSAC, 4)
                if mask is not None and mask.sum() >= MIN_INLIERS:
                    agree = mask.ravel() > 0
                    separate = min(len(np.unique(p[agree].round(), axis=0)) for p in (here, there))
                    yield i, batch[j], separate


def same_ground_groups(files: list[Path]) -> tuple[list[int], list[tuple[int, int]]]:
    """Return a group number per photo, and the pairs that are exact copies."""
    import cv2
    import numpy as np

    parent = list(range(len(files)))

    def root(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i, j, _ in same_ground_pairs(files):
        parent[root(i)] = root(j)

    thumbs = []
    for f in files:
        grey = cv2.imread(str(f), cv2.IMREAD_GRAYSCALE)
        t = cv2.resize(grey, (96, 64), interpolation=cv2.INTER_AREA).astype(float)
        thumbs.append(((t - t.mean()) / (t.std() + 1e-6)).ravel())
    v = np.array(thumbs)
    corr = v @ v.T / v.shape[1]
    copies = [
        (i, j)
        for i in range(len(files))
        for j in range(i + 1, len(files))
        if corr[i, j] > 0.9995
    ]
    for i, j in copies:
        parent[root(i)] = root(j)
    return [root(i) for i in range(len(files))], copies


def assign(groups: list[int], counts: list[Counter], seed: int = 0) -> dict[int, str]:
    """Give whole groups to splits, keeping each species near its share."""
    members: dict[int, list[int]] = {}
    for i, g in enumerate(groups):
        members.setdefault(g, []).append(i)
    per_group = {g: sum((counts[i] for i in m), Counter()) for g, m in members.items()}
    total = sum(counts, Counter())
    have = {s: Counter() for s in SPLITS}

    order = sorted(members)
    random.Random(seed).shuffle(order)
    order.sort(key=lambda g: -len(members[g]))
    out = {}
    for g in order:

        def gap(s: str, g: int = g) -> float:
            """How far below its target this split is, for the species in g."""
            return sum(
                n * (SHARE[s] - have[s][c] / total[c]) / SHARE[s] / total[c]
                for c, n in per_group[g].items()
            )

        out[g] = max(SPLITS, key=gap)
        have[out[g]] += per_group[g]
    return out


def cut(box: list[float], tile: tuple[int, int, int, int]) -> list[float] | None:
    """The part of an xywh box inside a tile, in tile pixels."""
    x, y, w, h = box
    x0, y0 = max(x, tile[0]), max(y, tile[1])
    x1, y1 = min(x + w, tile[2]), min(y + h, tile[3])
    if x1 <= x0 or y1 <= y0 or (x1 - x0) * (y1 - y0) < MIN_VISIBLE * w * h:
        return None
    return [x0 - tile[0], y0 - tile[1], x1 - x0, y1 - y0]


class Coco:
    def __init__(self, categories: list[dict]):
        self.data = {"images": [], "annotations": [], "categories": categories}

    def add(self, name: str, w: int, h: int, boxes: list[tuple[int, list[float]]]) -> None:
        image_id = len(self.data["images"]) + 1
        self.data["images"].append({"id": image_id, "file_name": name, "width": w, "height": h})
        for cat, b in boxes:
            self.data["annotations"].append(
                {
                    "id": len(self.data["annotations"]) + 1,
                    "image_id": image_id,
                    "category_id": cat,
                    "bbox": b,
                    "area": b[2] * b[3],
                    "iscrowd": 0,
                    "segmentation": [],
                }
            )

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.data), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--src", type=Path, default=Path("data/imageweeds"))
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    from PIL import Image

    from agri_edge.inference.tiling import plan_tiles

    photos: dict[str, tuple[Path, list[tuple[int, list[float]]]]] = {}
    categories: list[dict] = []
    for split in SPLITS:
        d = json.loads((args.src / "annotations" / f"instances_{split}.json").read_text("utf-8"))
        categories = d["categories"]
        names = {i["id"]: i["file_name"] for i in d["images"]}
        for fn in names.values():
            photos[fn] = (args.src / split / "images" / fn, [])
        for a in d["annotations"]:
            photos[names[a["image_id"]]][1].append((a["category_id"], a["bbox"]))
    order = sorted(photos)

    print(f"Matching {len(order)} photos against each other...")
    groups, copies = same_ground_groups([photos[f][0] for f in order])
    second_copy = {j for _, j in copies}
    keep = [i for i in range(len(order)) if i not in second_copy]
    counts = [
        Counter(c for c, _ in photos[f][1]) if i not in second_copy else Counter()
        for i, f in enumerate(order)
    ]
    split_of = assign(groups, counts)

    whole = args.out / "imageweeds-fair"
    tiles = args.out / "imageweeds-fair-tiles"
    for d in (whole, tiles):
        for s in SPLITS:
            (d / s / "images").mkdir(parents=True, exist_ok=True)
        shutil.copy(args.src / "ATTRIBUTION.md", d / "ATTRIBUTION.md")
    coco_w = {s: Coco(categories) for s in SPLITS}
    coco_t = {s: Coco(categories) for s in SPLITS}

    for i in keep:
        fn = order[i]
        path, boxes = photos[fn]
        split = split_of[groups[i]]
        image = Image.open(path).convert("RGB")
        w, h = image.size
        shutil.copy(path, whole / split / "images" / fn)
        coco_w[split].add(fn, w, h, boxes)
        if split == "test":
            shutil.copy(path, tiles / split / "images" / fn)
            coco_t[split].add(fn, w, h, boxes)
            continue
        for n, tile in enumerate(plan_tiles(w, h, 640, 0.2)):
            inside = [(c, b) for c, b in ((c, cut(b, tile)) for c, b in boxes) if b]
            if not inside and split == "train" and (i + n) % 4:
                continue  # one empty training tile in four is plenty of bare ground
            name = f"{path.stem}_{n}.jpg"
            image.crop(tile).save(tiles / split / "images" / name, quality=95)
            coco_t[split].add(name, tile[2] - tile[0], tile[3] - tile[1], inside)

    for s in SPLITS:
        coco_w[s].save(whole / "annotations" / f"instances_{s}.json")
        coco_t[s].save(tiles / "annotations" / f"instances_{s}.json")
    (args.out / "imageweeds-fair-split.json").write_text(
        json.dumps(
            {
                "photo": {order[i]: split_of[groups[i]] for i in keep},
                "group": {order[i]: groups[i] for i in keep},
                "copies": [[order[a], order[b]] for a, b in copies],
            },
            indent=1,
        ),
        encoding="utf-8",
    )

    names = {c["id"]: c["name"] for c in categories}
    print(f"{len(copies)} copied photos dropped, {len(keep)} kept, {len(set(groups))} pieces of ground")
    for s in SPLITS:
        per = Counter(names[a["category_id"]] for a in coco_w[s].data["annotations"])
        print(f"{s:<6}{len(coco_w[s].data['images']):>4} photos {len(coco_t[s].data['images']):>5} tiles  {dict(per)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
