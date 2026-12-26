"""Turn the rendered frames of blender_film.py and blender_open.py into what the website plays.

    python mechanical/pack_film.py [--frames runs/film] [--web apps/web]

Writes apps/web/public/film/{wide,tall,open}/NNN.avif, a 000.webp of each first frame (what the page
shows before the film loads, and all that a browser without AVIF gets) and apps/web/src/lib/film.json.
"""

from __future__ import annotations

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
QUALITY = {"wide": 34, "tall": 36, "open": 55}


def pack(source: Path, target: Path, quality: int) -> int:
    with Image.open(source) as img:
        img.save(target, "AVIF", quality=quality, speed=6)
        if target.stem == "000":
            img.save(target.with_suffix(".webp"), "WEBP", quality=74, method=6)
    return target.stat().st_size


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--frames", type=Path, default=ROOT / "runs/film")
    ap.add_argument("--web", type=Path, default=ROOT / "apps/web")
    args = ap.parse_args()
    data: dict = {}
    for cut, quality in QUALITY.items():
        meta = json.loads((args.frames / cut / f"{cut}.json").read_text(encoding="utf-8"))
        if "height" in meta:
            data["height"] = meta.pop("height")
        data[cut] = meta
        out = args.web / "public/film" / cut
        out.mkdir(parents=True, exist_ok=True)
        frames = sorted((args.frames / cut).glob(f"{cut}-*.png"))
        count = len(meta.get("patches") or meta["parts"])
        if len(frames) != count:
            raise SystemExit(f"{cut}: {len(frames)} pictures for {count} frames; render the rest first")
        jobs = [(f, out / f"{f.stem.split('-')[-1]}.avif", quality) for f in frames]
        with ThreadPoolExecutor(8) as pool:
            sizes = list(pool.map(lambda j: pack(*j), jobs))
        print(f"{cut}: {len(sizes)} frames, {sum(sizes) / 1e6:.1f} MB, first {sizes[0] / 1e3:.0f} kB")
    (args.web / "src/lib/film.json").write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
