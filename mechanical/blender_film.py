"""Render the homepage film: one camera move from inside the crop to straight above it.

    blender -b -P mechanical/blender_film.py -- --cut wide --out runs/film [--frames 0,40,95] [--samples 64]

The page plays the frames as the reader scrolls. On the ground the canola hides the weeds; from above
they stand out, which is the reason to fly. Field, sky and aircraft are the ones `blender_field.py`
draws, so there is nothing to license, and nothing here is a photograph.

Writes `<cut>-000.png` ... and `<cut>.json`: for each frame, where every weed patch lands in the
picture, so the page can draw boxes that stay on them. The boxes are ours, not the detector's.
"""

from __future__ import annotations

import json
import math
import os
import random
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blender_airframe as airframe  # noqa: E402
import blender_field as place  # noqa: E402

FRAMES = 96
TOP_VIEW = Vector((0.0, 11.0, 25.0))     # where the camera ends, looking straight down
# aim: where the aircraft sits in the picture (fractions from the bottom left), at the start, passing it, and at the end
CUTS = {
    "wide": dict(size=(1600, 900), lens=25, aim=((0.735, 0.70), (0.72, 0.60), (0.60, 0.56))),
    "tall": dict(size=(720, 1280), lens=44, aim=((0.60, 0.46), (0.56, 0.50), (0.56, 0.60))),
}
# Patches of weeds: centre and radius, metres. All inside the last frame of both cuts.
PATCHES = ((-3.6, 14.6, 1.5), (3.4, 6.2, 1.25), (-4.2, 6.6, 0.9), (4.6, 15.4, 0.8), (1.4, 17.4, 0.7))


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def blend(stops, t):
    """Smoothly through (time, value) stops; values are numbers or tuples."""
    for (t0, a), (t1, b) in zip(stops, stops[1:]):
        if t <= t1:
            k = ease((t - t0) / (t1 - t0))
            if isinstance(a, tuple):
                return tuple(p + (q - p) * k for p, q in zip(a, b))
            return a + (b - a) * k
    return stops[-1][1]


def camera_at(t):
    """Height grows by a steady ratio, so the climb feels even from 1 m to 25 m."""
    z = 1.02 * (TOP_VIEW.z / 1.02) ** ease(t ** 1.08)
    y = blend(((0, 0.0), (0.30, 0.0), (1, TOP_VIEW.y)), t)
    tilt = blend(((0, 10.0), (0.30, -4.0), (0.94, -90.0), (1, -90.0)), t)
    return Vector((0, y, z)), math.radians(90 + tilt)


def crop(rng, weeds):
    """Thick where the last frame looks, thinner with distance; bare soil under each weed."""
    points = []

    def sow(count, where):
        for _ in range(count):
            x, y = where()
            if y < 1.2 and abs(x) < 0.32:                # room for the camera
                continue
            near = min((math.hypot(x - w[0], y - w[1]) for w in weeds), default=9)
            if near < 0.34:
                continue
            points.append(((x, y, place.swell(x, y)), rng.gauss(1.0, 0.055)))

    def wedge(y0, y1, half=0.98):
        def where():
            y = math.sqrt(rng.uniform(y0 * y0, y1 * y1))
            return rng.uniform(-1, 1) * (half * y + 1), y
        return where
    sow(int(48 * 32 * 27), lambda: (rng.uniform(-24, 24), rng.uniform(-10, 22)))
    sow(int(0.98 * (55 ** 2 - 22 ** 2) * 15), wedge(22, 55))
    sow(int(0.98 * (150 ** 2 - 55 ** 2) * 4.2), wedge(55, 150))
    print("canola plants:", len(points))
    place.scatter("Canola", points, [place.canola_plant(f"Canola.{i}", 40 + i) for i in range(6)], rng)

    bm = bmesh.new()
    rows = [-12, 0, 12, 30, 50, 70, 100, 140, 180, 240, 320, 430, 560, 700, 1000, 1500]
    cols = [i * 60 - 1800 for i in range(61)]
    grid = [[bm.verts.new((x, y, place.swell(x, y) + place.TOP * 0.93 * min(max((y - 60) / 80, 0), 1))) for x in cols] for y in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(len(cols) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).smooth = True
    ground = place.finish("Ground", bm, [place.bloom()])
    bpy.context.scene.collection.objects.link(ground)


def weed_spots(rng):
    spots = []
    for cx, cy, radius in PATCHES:
        wanted = max(4, int(radius * radius * 9))
        tries = 0
        while wanted and tries < 4000:
            tries += 1
            a, r = rng.uniform(0, 2 * math.pi), radius * math.sqrt(rng.random())
            p = (cx + r * math.cos(a), cy + r * math.sin(a))
            if all(math.hypot(p[0] - q[0], p[1] - q[1]) > 0.42 for q in spots):
                spots.append(p)
                wanted -= 1
    return spots


def main(argv):
    opt = dict(zip(argv[::2], argv[1::2]))
    name, out = opt["--cut"], os.path.abspath(opt.get("--out", "runs/film"))
    cut = CUTS[name]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = cut["size"]
    scene.render.resolution_percentage = int(opt.get("--scale", 100))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU" if airframe._use_gpu() else "CPU"
    scene.cycles.samples = int(opt.get("--samples", 64))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces, scene.cycles.transparent_max_bounces = 5, 6
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    rng = random.Random(23)

    place.sky((34, 292))
    cam = place.camera(dict(cam=(0, 0, 1), lens=cut["lens"], shift=0, focus=2.4, fstop=5.6))
    spots = weed_spots(rng)
    crop(rng, spots)
    place.horizon(rng)
    weeds = [place.kochia_plant(f"Kochia.{i}", 7 + i, 1.04 + 0.04 * i) for i in range(4)]
    place.scatter("Weeds", [((x, y, 0), rng.uniform(0.92, 1.08)) for x, y in spots], weeds, rng)
    place.aircraft(dict(drone=((0, 0, 3), 0)))
    pivot = bpy.data.objects["Pivot"]
    scene.frame_set(1)
    # Only the propellers blur: the page stops on any frame, and a still should be sharp.
    scene.render.use_motion_blur, scene.render.motion_blur_shutter = True, 1.0
    scene.render.image_settings.file_format = "PNG"

    wanted = [int(f) for f in opt["--frames"].split(",")] if "--frames" in opt else range(FRAMES)
    placed, heights = [], []
    for f in range(FRAMES):
        t = f / (FRAMES - 1)
        at, tilt = camera_at(t)
        cam.location, cam.rotation_euler = at, (tilt, 0, 0)
        # The aircraft keeps its place in the picture while the camera climbs past it.
        ax, ay = blend(((0, cut["aim"][0]), (0.42, cut["aim"][1]), (1, cut["aim"][2])), t)
        away = blend(((0, 2.3), (0.42, 2.5), (1, 6.2)), t)
        w = 36 / cut["lens"]
        h = w * cut["size"][1] / cut["size"][0]
        ray = Euler((tilt, 0, 0)).to_matrix() @ Vector(((ax - 0.5) * w, (ay - 0.5) * h, -1)) * away
        pivot.location = at + ray
        pivot.rotation_euler = (math.radians(-5 * math.sin(math.pi * t)), 0, math.radians(208 - 50 * ease(t)))
        cam.data.dof.focus_distance = blend(((0, 2.3), (0.42, 2.7), (0.75, 9.0), (1, 24.0)), t)
        cam.data.dof.aperture_fstop = blend(((0, 5.6), (0.42, 6.0), (0.7, 16.0), (1, 22.0)), t)
        scene.view_settings.exposure = blend(((0, 0.30), (0.45, 0.30), (1, 0.62)), t)
        bpy.context.view_layer.update()
        boxes = []
        for cx, cy, radius in PATCHES:
            r = radius + 0.35
            seen = [world_to_camera_view(scene, cam, Vector((cx + i * r, cy + j * r, 1.1))) for i in (-1, 1) for j in (-1, 1)]
            xs, ys = [v.x for v in seen], [1 - v.y for v in seen]
            boxes.append([round(v, 4) for v in (min(xs), min(ys), max(xs), max(ys))] if min(v.z for v in seen) > 0 else None)
        placed.append(boxes)
        heights.append(round(at.z, 2))
        if f in wanted:
            scene.render.filepath = os.path.join(out, f"{name}-{f:03d}.png")
            bpy.ops.render.render(write_still=True)
            print("frame", f, "done", flush=True)
    with open(os.path.join(out, name + ".json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"size": cut["size"], "height": heights, "patches": placed}, fh)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:])
