"""Render the homepage's second film: the aircraft coming apart on a dark stage.

    blender -b -P mechanical/blender_open.py -- --out runs/film/open [--frames 0,24,47] [--samples 96]

The same parts, at the same size, as `blender_airframe.py` builds. Frames have a clear background so the
page's own colour shows through. `open.json` says where each labelled part is in each frame.
"""

from __future__ import annotations

import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "handoff", "scripts")]
import airframe_spec as spec  # noqa: E402
import blender_airframe as airframe  # noqa: E402
from export_airframe import WEB_NODES  # noqa: E402

FRAMES = 48
SIZE = (1500, 1200)
# How far each group travels, metres: x is the nose, z is up. The same order as the 3D viewer's
# (EXPLODE in apps/web/src/lib/airframe.ts), opened wider so that every part stands clear.
TRAVEL = {
    "prop_1": (0, 0, 0.27), "prop_2": (0, 0, 0.27), "prop_3": (0, 0, 0.27), "prop_4": (0, 0, 0.27),
    "motors": (0, 0, 0.11), "gnss": (0.06, -0.06, 0.40), "weather": (-0.14, 0, 0.30), "battery": (0, 0, 0.27),
    "avionics": (0, 0, 0.10), "mount": (0, 0, -0.05), "compute": (0, 0, -0.17),
    "rangefinder": (0.05, 0, -0.28), "camera": (0, 0, -0.27), "enclosure": (0, 0, -0.40),
}
LABELS = {"rotors": "prop_1", "gnss": "gnss", "battery": "battery", "avionics": "avionics", "compute": "compute", "camera": "camera"}


def ease(t):
    return t * t * (3 - 2 * t)


def middle(objects):
    corners = [o.matrix_world @ Vector(c) for o in objects for c in o.bound_box]
    low, high = (Vector(f(c[i] for c in corners) for i in range(3)) for f in (min, max))
    return (low + high) / 2


def main(argv):
    opt = dict(zip(argv[::2], argv[1::2]))
    out = os.path.abspath(opt.get("--out", "runs/film/open"))
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    af = spec.Airframe()
    col = airframe.build(af, spec.MassBudget())["collection"]
    groups = {name: [] for name in WEB_NODES}
    for o in col.objects:
        if o.name.startswith(airframe.GUIDES):
            o.hide_render = True
            continue
        home = next((g for g, starts in WEB_NODES.items() if o.name.startswith(starts)), None)
        if home:
            groups[home].append(o)
    rest = {o.name: o.location.copy() for parts in groups.values() for o in parts}

    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU" if airframe._use_gpu() else "CPU"
    scene.cycles.samples, scene.cycles.use_denoising = int(opt.get("--samples", 96)), True
    scene.render.resolution_x, scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = int(opt.get("--scale", 100))
    scene.render.film_transparent = True
    scene.render.image_settings.file_format, scene.render.image_settings.color_mode = "PNG", "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.5
    scene.world = bpy.data.worlds.new("Stage")
    scene.world.use_nodes = True
    back = scene.world.node_tree.nodes["Background"]
    back.inputs[0].default_value, back.inputs[1].default_value = (0.32, 0.45, 0.62, 1), 0.38
    # Two long lights behind draw the edges of the carbon; a warm one in front reads as low sun.
    airframe._area(col, "Rim.L", (-1.7, 1.5, 1.3), 1.5, 95, color=(0.72, 0.86, 1.0))
    airframe._area(col, "Rim.R", (0.2, 2.2, 0.5), 1.3, 60, color=(0.72, 0.86, 1.0))
    airframe._area(col, "Key", (2.0, -1.5, 1.9), 1.1, 85, color=(1.0, 0.88, 0.70))
    airframe._area(col, "Under", (0.9, -1.4, -1.2), 1.6, 26, color=(0.80, 0.88, 1.0))

    data = bpy.data.cameras.new("Cam")
    data.lens, data.sensor_width = 58, 36
    cam = bpy.data.objects.new("Cam", data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    wanted = [int(f) for f in opt["--frames"].split(",")] if "--frames" in opt else range(FRAMES)
    placed = []
    for f in range(FRAMES):
        t = f / (FRAMES - 1)
        apart = ease(min(max((t - 0.12) / 0.74, 0), 1))
        for name, parts in groups.items():
            for o in parts:
                o.location = rest[o.name] + Vector(TRAVEL.get(name, (0, 0, 0))) * apart
        turn, lift = math.radians(-58 + 34 * t), math.radians(16 + 5 * apart)
        aim = Vector((0, 0, -0.10 + 0.05 * apart))
        away = 2.05 + 0.42 * apart
        cam.location = aim + Vector((math.cos(turn) * math.cos(lift), math.sin(turn) * math.cos(lift), math.sin(lift))) * away
        cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        spots = {}
        for label, group in LABELS.items():
            v = world_to_camera_view(scene, cam, middle(groups[group]))
            spots[label] = [round(v.x, 4), round(1 - v.y, 4)]
        placed.append(spots)
        if f in wanted:
            scene.render.filepath = os.path.join(out, f"open-{f:03d}.png")
            bpy.ops.render.render(write_still=True)
            print("frame", f, "done", flush=True)
    with open(os.path.join(out, "open.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump({"size": SIZE, "parts": placed}, fh)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:])
