"""Turn the USU-Corn-WeedDB drone photos into the layout `evaluate.py` reads.

For TESTING a detector on a farm it has never seen, so every photo goes into one
`test` split. The published train/val/test split is not used: tiles cut from the
same drone photo sit on both sides of it, which would flatter any detector
trained on one side.

The first categories are the detector's own classes, in its own order, because
`evaluate.py` matches names to categories by position. The species it was never
taught come after them.

Source: Project-AgML/USU-Corn-WeedDB_detection on Hugging Face, CC BY 4.0.

Run:
    python training/prepare_usu_corn.py --parquet train.parquet --out data/usu-corn
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ATTRIBUTION = """USU-Corn-WeedDB, CC BY 4.0. Photos unchanged; labels converted to COCO.

Bhandari, U., Burlakoti, S., Miller, R., Young, S., Westra, E., Etienne, A. (2026).
USU-Corn-WeedDB: A UAV RGB Image Dataset for Multi-Species Weed Detection in
Forage Corn. arXiv:2606.06709. https://doi.org/10.5281/zenodo.20044178
"""

DETECTOR_CLASSES = ["ragweed", "waterhemp", "horseweed", "redrootpigweed", "kochia"]
# The dataset's own label numbers: 0 CL, 1 RPW, 2 GFT.
SPECIES = ["lambsquarters", "redrootpigweed", "greenfoxtail"]


def to_coco(rows: list[dict], size: int = 640) -> dict:
    """COCO records for `rows`. Boxes are already `[x, y, width, height]` in pixels."""
    names = DETECTOR_CLASSES + [s for s in SPECIES if s not in DETECTOR_CLASSES]
    images, annotations = [], []
    for image_id, row in enumerate(rows, 1):
        images.append(
            {"id": image_id, "file_name": f"usu_{image_id:04d}.jpg", "width": size, "height": size}
        )
        for box, label in zip(row["objects"]["bbox"], row["objects"]["categories"], strict=True):
            annotations.append(
                {
                    "id": len(annotations) + 1,
                    "image_id": image_id,
                    "category_id": names.index(SPECIES[label]) + 1,
                    "bbox": list(box),
                    "area": box[2] * box[3],
                    "iscrowd": 0,
                }
            )
    return {
        "images": images,
        "annotations": annotations,
        "categories": [{"id": i, "name": n} for i, n in enumerate(names, 1)],
    }


def main() -> None:
    import pyarrow.parquet as pq

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--parquet", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    rows = pq.read_table(args.parquet).to_pylist()
    coco = to_coco(rows)
    photos = args.out / "test" / "images"
    photos.mkdir(parents=True, exist_ok=True)
    (args.out / "annotations").mkdir(exist_ok=True)
    for row, image in zip(rows, coco["images"], strict=True):
        (photos / image["file_name"]).write_bytes(row["image"]["bytes"])
    (args.out / "annotations" / "instances_test.json").write_text(json.dumps(coco), encoding="utf-8")
    (args.out / "ATTRIBUTION.md").write_text(ATTRIBUTION, encoding="utf-8", newline="\n")
    print(f"{len(rows)} photos, {len(coco['annotations'])} marked weeds -> {args.out}")


if __name__ == "__main__":
    main()
