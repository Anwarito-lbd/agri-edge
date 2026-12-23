"""Render the website's field pictures: a canola field in bloom, and our aircraft over it.

    blender -b -P mechanical/blender_field.py -- --shot hero --out runs/field [--scale 40] [--samples 160]

The aircraft is the one `blender_airframe.py` builds from `airframe_spec.py`, at its real size.
The field, the weeds and the sky are made here; nothing is downloaded, so there is nothing to license.
These are illustrations: no photograph of a flight exists yet, and the site says so beside them.

Each shot writes `<shot>.png` (field and sky) and, where the page moves the aircraft on its own,
`<shot>-drone.png` (aircraft on transparency), plus `<shot>.json` with where the weeds' eyes landed
in the picture, so the page can put the pupils in and have them follow the reader.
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
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import airframe_spec as spec  # noqa: E402
import blender_airframe as airframe  # noqa: E402

# camera: position, lens (mm), vertical shift, pixels. sun: elevation, heading (0 = behind the field, 180 = behind us).
# drone: position, heading. weeds: x, y, height of the plant's top, eye radius. Metres and degrees.
SHOTS = {
    "hero": dict(size=(2560, 1440), cam=(0, 0, 1.62), lens=33, shift=0.135, sun=(19, 238),
                 drone=((1.12, 3.45, 2.30), 208), split=True, focus=3.4, fstop=5.6,
                 weeds=((0.78, 3.05, 1.50, 0.050), (-1.75, 6.6, 1.38, 0.052), (3.9, 9.5, 1.42, 0.055), (-0.1, 13.0, 1.45, 0.06))),
    "hero-tall": dict(size=(1200, 1800), cam=(0.55, 0, 1.66), lens=30, shift=0.20, sun=(19, 238),
                      drone=((0.74, 2.70, 2.06), 208), split=True, focus=2.8, fstop=5.6,
                      weeds=((0.62, 2.95, 1.50, 0.050), (-0.35, 5.6, 1.38, 0.052), (1.95, 7.6, 1.42, 0.055))),
    # Straight down on the job: the aircraft from above, and the weeds looking back.
    "above": dict(size=(2400, 1100), cam=(0, 9, 9.0), lens=35, shift=0, tilt=-90, sun=(46, 300), patch=(6.5, 5.5, 12.5), exposure=0.75,
                  drone=((0.80, 9.12, 6.2), 118), split=False, focus=2.9, fstop=11,
                  weeds=((-0.35, 8.1, 1.34, 0.085), (-2.6, 10.1, 1.34, 0.085), (3.55, 7.9, 1.34, 0.085))),
    # From inside the crop, looking up.
    "under": dict(size=(2400, 1100), cam=(0, 0, 1.06), lens=26, shift=0.0, tilt=11, sun=(22, 300),
                  drone=((0.80, 1.80, 1.70), 150), split=False, focus=1.9, fstop=4, weeds=()),
    # Packed up for the day at the field's edge.
    "dusk": dict(size=(2400, 1100), cam=(0, 0, 0.98), lens=32, shift=0.0, tilt=-9, sun=(7, 244), edge=4.6, exposure=0.7,
                 drone=((0.66, 2.62, 0.315), 212), split=False, spin=False, focus=2.6, fstop=4, weeds=()),
}

TOP = 1.16          # height of the canola canopy


# --------------------------------------------------------------------------- materials


def leafy(name, rgb, translucent=0.35, rough=0.6, vary=0.12):
    """Thin plant tissue: some light comes through, and no two instances are the same shade."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    n, links = mat.node_tree.nodes, mat.node_tree.links
    n.clear()
    info = n.new("ShaderNodeObjectInfo")
    hsv = n.new("ShaderNodeHueSaturation")
    hsv.inputs["Color"].default_value = (*rgb, 1)
    ramp = n.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = 1 - vary, 1 + vary
    links.new(info.outputs["Random"], ramp.inputs["Value"])
    links.new(ramp.outputs["Result"], hsv.inputs["Value"])
    bsdf = n.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = rough
    trans = n.new("ShaderNodeBsdfTranslucent")
    mix = n.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = translucent
    out = n.new("ShaderNodeOutputMaterial")
    links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(hsv.outputs["Color"], trans.inputs["Color"])
    links.new(bsdf.outputs[0], mix.inputs[1])
    links.new(trans.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs["Surface"])
    return mat


def plain(name, rgb, rough=0.8, haze=0.0, haze_rgb=(0.62, 0.74, 0.86)):
    """A solid colour, optionally washed toward the sky the way distance does it."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    n, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = n["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = rough
    if haze:
        glow = n.new("ShaderNodeEmission")
        glow.inputs["Color"].default_value = (*haze_rgb, 1)
        mix = n.new("ShaderNodeMixShader")
        mix.inputs[0].default_value = haze
        links.new(bsdf.outputs[0], mix.inputs[1])
        links.new(glow.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], n["Material Output"].inputs["Surface"])
    return mat


# --------------------------------------------------------------------------- plants


def strip(bm, points, widths, normal, mat):
    """A ribbon through `points`: a petal, a leaf."""
    prev = None
    for p, w, (a, b) in zip(points, widths, _directions(points)):
        side = (b - a).cross(normal)
        side = side.normalized() * w / 2 if side.length > 1e-6 else Vector((w / 2, 0, 0))
        pair = (bm.verts.new(p - side), bm.verts.new(p + side))
        if prev:
            f = bm.faces.new((prev[0], prev[1], pair[1], pair[0]))
            f.material_index, f.smooth = mat, True
        prev = pair


def _directions(points):
    n = len(points)
    return [(points[max(i - 1, 0)], points[min(i + 1, n - 1)]) for i in range(n)]


def stalk(bm, points, r0, r1, mat, sides=4):
    prev = None
    n = len(points) - 1
    for i, (p, (a, b)) in enumerate(zip(points, _directions(points))):
        q = (b - a).to_track_quat("Z", "Y")
        r = r0 + (r1 - r0) * i / n
        ring = [bm.verts.new(p + q @ Vector((r * math.cos(t), r * math.sin(t), 0)))
                for t in (2 * math.pi * k / sides for k in range(sides))]
        if prev:
            for k in range(sides):
                f = bm.faces.new((prev[k], prev[(k + 1) % sides], ring[(k + 1) % sides], ring[k]))
                f.material_index, f.smooth = mat, True
        prev = ring


def flower(bm, at, facing, size, rng):
    """Canola: four petals in a cross."""
    q = facing.to_track_quat("Z", "Y")
    spin = rng.uniform(0, math.pi / 2)
    for k in range(4):
        a = spin + k * math.pi / 2 + rng.uniform(-0.12, 0.12)
        out = Vector((math.cos(a), math.sin(a), 0))
        lift = rng.uniform(0.0, 0.35)
        pts = [at + q @ (out * size * t + Vector((0, 0, size * z))) for t, z in
               ((0.10, 0.0), (0.55, 0.16 + lift * 0.4), (0.92, 0.12 + lift * 0.6), (1.08, 0.02 + lift * 0.5))]
        strip(bm, pts, (size * 0.18, size * 0.72, size * 0.82, size * 0.40), q @ Vector((0, 0, 1)), 0)


def raceme(bm, base, direction, length, rng):
    """The flowering tip: pods below, open flowers round it, buds on top."""
    d = direction.normalized()
    side = d.orthogonal().normalized()
    tip = base + d * length
    stalk(bm, [base, base + d * length * 0.5, tip], 0.0022, 0.0012, 1, 3)
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(rng.randint(20, 27)):
        t = i / 26
        out = Matrix.Rotation(i * golden, 3, d) @ side
        at = base + d * length * (0.52 + 0.42 * t) + out * (0.030 - 0.016 * t)
        flower(bm, at, (out * (1.15 - t) + d * (0.45 + t)).normalized(), rng.uniform(0.0085, 0.0115), rng)
    for i in range(10):
        out = Matrix.Rotation(i * golden, 3, d) @ side
        p = tip + out * 0.006 * math.sqrt(i / 3) + d * (0.004 - 0.0006 * i)
        strip(bm, [p, p + d * 0.004, p + d * 0.008], (0.002, 0.004, 0.001), out, 3)
    for i in range(rng.randint(5, 10)):
        t = i / 10
        out = Matrix.Rotation(i * golden + 1, 3, d) @ side
        p = base + d * length * 0.48 * t
        stalk(bm, [p, p + (out + d * 0.8) * 0.018, p + (out + d * 2.2) * 0.026], 0.0009, 0.0006, 1, 3)


def canola_plant(name, seed):
    rng = random.Random(seed)
    bm = bmesh.new()
    h = TOP * rng.uniform(0.90, 1.0)
    lean = Vector((rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), 0))
    spine = [lean * t * t + Vector((0, 0, h * 0.86 * t)) for t in (0, 0.35, 0.7, 1)]
    stalk(bm, spine, 0.007, 0.003, 1)
    raceme(bm, spine[-1], Vector((lean.x, lean.y, 1)), 0.14, rng)
    for i in range(rng.randint(5, 7)):
        t = rng.uniform(0.42, 0.82)
        a = i * 2.4 + rng.uniform(-0.3, 0.3)
        out = Vector((math.cos(a), math.sin(a), 0))
        p0 = lean * t * t + Vector((0, 0, h * 0.86 * t))
        rise = h * rng.uniform(0.78, 0.92) - p0.z
        p1 = p0 + out * 0.07 + Vector((0, 0, rise * 0.45))
        p2 = p0 + out * rng.uniform(0.09, 0.15) + Vector((0, 0, max(rise, 0.08)))
        stalk(bm, [p0, p1, p2], 0.0035, 0.002, 1, 3)
        raceme(bm, p2, (p2 - p1).normalized() + Vector((0, 0, 0.8)), rng.uniform(0.09, 0.13), rng)
    for i in range(11):
        t = rng.uniform(0.12, 0.72)
        a = i * 2.4 + rng.uniform(-0.4, 0.4)
        out = Vector((math.cos(a), math.sin(a), 0))
        p = lean * t * t + Vector((0, 0, h * 0.86 * t))
        L = 0.20 * (1.15 - t)
        droop = rng.uniform(0.1, 0.5)
        pts = [p, p + out * L * 0.35 + Vector((0, 0, L * 0.28)), p + out * L * 0.75 + Vector((0, 0, L * 0.25)),
               p + out * L * 1.1 + Vector((0, 0, L * (0.25 - droop)))]
        strip(bm, pts, (0.008, L * 0.34, L * 0.30, 0.004), Vector((0, 0, 1)), 2)
    return finish(name, bm, [
        leafy("Petal", (0.96, 0.76, 0.020), 0.45, 0.55, 0.10),
        leafy("Stem", (0.19, 0.33, 0.085), 0.15),
        leafy("Leaf", (0.060, 0.155, 0.075), 0.3),
        leafy("Bud", (0.42, 0.48, 0.05), 0.2)])


def kochia_plant(name, seed, height):
    """A round bush of fine twigs, green going red, with nowhere left to hide.

    Its eyes come from `eyes`; the pupils are left to the page.
    """
    rng = random.Random(seed)
    bm = bmesh.new()
    stalk(bm, [Vector((0, 0, 0)), Vector((0, 0, height * 0.55))], 0.012, 0.007, 1, 5)
    for _ in range(560):
        u, a = rng.random(), rng.uniform(0, 2 * math.pi)
        start = Vector((0, 0, height * (0.10 + 0.55 * u)))
        polar = rng.uniform(0.05, 1.25) * (1.1 - 0.75 * u)
        d = Vector((math.sin(polar) * math.cos(a), math.sin(polar) * math.sin(a), math.cos(polar)))
        L = (height - start.z) * rng.uniform(0.74, 1.0) / (0.62 + 0.38 * math.cos(polar))
        L = min(L, height * 0.52)
        bend = Vector((0, 0, L * 0.12))
        pts = [start, start + d * L * 0.5, start + d * L + bend]
        stalk(bm, pts, 0.0018, 0.0007, 1, 3)
        for k in range(26):
            t = 0.25 + 0.75 * k / 25
            p = start + d * L * t + bend * max(0, 2 * t - 1)
            b = a + k * 2.4
            out = (d * 0.9 + Vector((math.cos(b), math.sin(b), rng.uniform(-0.2, 0.5)))).normalized()
            ll = rng.uniform(0.026, 0.048) * (1.25 - 0.55 * t)
            strip(bm, [p, p + out * ll * 0.5, p + out * ll], (0.0016, 0.0052, 0.0008), Vector((0, 0, 1)),
                  0 if rng.random() < 0.75 * t - 0.12 else 2)
    plant = finish(name, bm, [leafy("KochiaRed", (0.42, 0.075, 0.060), 0.4), leafy("KochiaStem", (0.40, 0.10, 0.075), 0.1),
                              leafy("KochiaGreen", (0.135, 0.275, 0.090), 0.4)])
    return plant


def finish(name, bm, mats):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    return bpy.data.objects.new(name, mesh)


def scatter(name, points, variants, rng):
    """One object holding thousands of plants: geometry nodes, so memory holds each kind once."""
    kinds = bpy.data.collections.new(name + ".kinds")
    for v in variants:
        kinds.objects.link(v)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([p for p, _ in points], [], [])
    size = mesh.attributes.new("size", "FLOAT", "POINT")
    turn = mesh.attributes.new("turn", "FLOAT_VECTOR", "POINT")
    kind = mesh.attributes.new("kind", "INT", "POINT")
    for i, (_, s) in enumerate(points):
        size.data[i].value = s
        turn.data[i].vector = (rng.gauss(0, 0.05), rng.gauss(0, 0.05), rng.uniform(0, 2 * math.pi))
        kind.data[i].value = rng.randrange(len(variants))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)

    tree = bpy.data.node_groups.new(name, "GeometryNodeTree")
    tree.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    tree.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n, links = tree.nodes, tree.links
    gin, gout = n.new("NodeGroupInput"), n.new("NodeGroupOutput")
    put, info = n.new("GeometryNodeInstanceOnPoints"), n.new("GeometryNodeCollectionInfo")
    info.inputs["Collection"].default_value = kinds
    info.inputs["Separate Children"].default_value = True
    info.inputs["Reset Children"].default_value = True
    put.inputs["Pick Instance"].default_value = True

    def attr(which, data_type):
        a = n.new("GeometryNodeInputNamedAttribute")
        a.data_type = data_type
        a.inputs["Name"].default_value = which
        return next(o for o in a.outputs if o.enabled and o.name == "Attribute")
    links.new(gin.outputs[0], put.inputs["Points"])
    links.new(info.outputs[0], put.inputs["Instance"])
    links.new(attr("kind", "INT"), put.inputs["Instance Index"])
    turn_node = n.new("FunctionNodeEulerToRotation")
    links.new(attr("turn", "FLOAT_VECTOR"), turn_node.inputs[0])
    links.new(turn_node.outputs[0], put.inputs["Rotation"])
    links.new(attr("size", "FLOAT"), put.inputs["Scale"])
    links.new(put.outputs[0], gout.inputs[0])
    obj.modifiers.new("Scatter", "NODES").node_group = tree
    return obj


# --------------------------------------------------------------------------- the place


def swell(x, y):
    """The prairie is not a table: long, low rises."""
    far = min(max((y - 12) / 120, 0), 1)
    return far * (1.1 * math.sin(x * 0.018 + 0.8) + 1.6 * math.sin(y * 0.011 - 0.6) + 1.1)


def field(shot, rng):
    cam = Vector(shot["cam"])
    half = 18 / shot["lens"] * 1.25      # half the view's width per metre of distance, and a margin
    weeds = [Vector((w[0], w[1], 0)) for w in shot["weeds"]]
    points = []
    if "patch" in shot:
        wide, y0, y1 = shot["patch"]
        for _ in range(int(2 * wide * (y1 - y0) * 26)):
            x, y = rng.uniform(-wide, wide), rng.uniform(y0, y1)
            if all((Vector((x, y, 0)) - w).length > 0.30 for w in weeds):
                points.append(((x, y, 0), rng.gauss(1.0, 0.06)))
    bands = () if "patch" in shot else ((0.55, 7, 24), (7, 18, 17), (18, 45, 9), (45, 110, 3.2))
    for near, far, density in bands:
        area = half * (far * far - near * near) + 1.5 * (far - near)
        for _ in range(int(area * density)):
            y = math.sqrt(rng.uniform(near * near, far * far))
            x = cam.x + rng.uniform(-1, 1) * (half * y + 0.6)
            gap = min((Vector((x, y, 0)) - w).length for w in weeds) if weeds else 9
            if gap < 0.13 or y < shot.get("edge", 0) or (y < 1.15 and abs(x - cam.x) < 0.3):
                continue
            # The crop gives way in front of a weed, so that it can be seen.
            low = any(abs(x - w.x) < 0.30 and 0 < w.y - y < 1.0 for w in weeds)
            points.append(((x, y, swell(x, y)), rng.gauss(1.0, 0.055) * (0.90 if low else 1)))
    print("canola plants:", len(points))
    scatter("Canola", points, [canola_plant(f"Canola.{i}", 40 + i) for i in range(6)], rng)

    # Beyond the plants the crop is a surface; up close it is the shade under them.
    bm = bmesh.new()
    rows = [-3, 0, 6, 14, 30, 60, 95, 130, 180, 240, 320, 430, 560, 700]
    cols = [i * 40 - 800 for i in range(41)]
    grid = [[bm.verts.new((x, y, swell(x, y) + (0.0 if y < 60 else TOP * 0.93 * min((y - 60) / 35, 1)))) for x in cols] for y in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(len(cols) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i])).smooth = True
    ground = finish("Ground", bm, [bloom()])
    bpy.context.scene.collection.objects.link(ground)
    if "edge" in shot:
        track(shot["edge"], rng)


def track(edge, rng):
    """The dirt track beside the crop, with tufts of grass and small stones."""
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=300, y_segments=160, size=1, matrix=Matrix.Diagonal((9, 4.2, 1, 1)))
    for v in bm.verts:
        rut = sum(math.exp(-((v.co.y - c) / 0.22) ** 2) for c in (-0.9, 0.7))
        v.co.z = 0.012 + rng.gauss(0, 0.0035) - 0.02 * rut + 0.008 * math.sin(v.co.x * 3.1) * math.sin(v.co.y * 4.3)
    soil = finish("Track", bm, [plain("Soil", (0.205, 0.140, 0.088), 0.95)])
    soil.location = (0, 1.2, 0)
    bpy.context.scene.collection.objects.link(soil)
    tufts, stones = [], []
    for k in range(4):
        bm = bmesh.new()
        for _ in range(26):
            a, L = rng.uniform(0, 6.28), rng.uniform(0.05, 0.15)
            out = Vector((math.cos(a), math.sin(a), 0))
            root = out * rng.uniform(0, 0.02)
            strip(bm, [root, root + out * L * 0.2 + Vector((0, 0, L * 0.6)), root + out * L * 0.6 + Vector((0, 0, L))],
                  (0.003, 0.003, 0.0005), out.cross(Vector((0, 0, 1))), 0)
        tufts.append(finish(f"Tuft.{k}", bm, [leafy("Grass", (0.16, 0.22, 0.055), 0.35)]))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.012)
        for v in bm.verts:
            v.co *= rng.uniform(0.75, 1.2)
            v.co.z *= 0.6
        stones.append(finish(f"Stone.{k}", bm, [plain("Stone", (0.30, 0.26, 0.22), 0.9)]))
    grass = []
    while len(grass) < 2600:
        y = rng.uniform(0.4, edge + 0.2)
        if rng.random() < 0.10 + 0.9 * max(0, (y - edge + 0.9) / 0.9) ** 0.7 or abs(y - 1.1) < 0.35 and rng.random() < 0.35:
            grass.append(((rng.uniform(-5, 5), y, 0.0), rng.uniform(0.6, 1.5)))
    scatter("Grass", grass, tufts, rng)
    scatter("Stones", [((rng.uniform(-4, 4), rng.uniform(0.4, edge), 0.014), rng.uniform(0.2, 1.1)) for _ in range(1500)], stones, rng)


def bloom():
    mat = bpy.data.materials.new("Bloom")
    mat.use_nodes = True
    n, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = n["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.9
    geo, sep = n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Position"], sep.inputs[0])
    fine, broad = n.new("ShaderNodeTexNoise"), n.new("ShaderNodeTexNoise")
    fine.inputs["Scale"].default_value, broad.inputs["Scale"].default_value = 1.7, 0.03
    fine.inputs["Detail"].default_value = 8
    for t in (fine, broad):
        links.new(geo.outputs["Position"], t.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.32, (0.36, 0.33, 0.03, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.62, (0.90, 0.70, 0.02, 1)
    add = n.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 0.55
    links.new(broad.outputs["Fac"], add.inputs[0])
    half = n.new("ShaderNodeMath")
    half.operation = "MULTIPLY"
    half.inputs[1].default_value = 0.5
    links.new(fine.outputs["Fac"], half.inputs[0])
    links.new(half.outputs[0], add.inputs[2])
    links.new(add.outputs[0], ramp.inputs[0])
    near = n.new("ShaderNodeMapRange")
    near.inputs["From Min"].default_value, near.inputs["From Max"].default_value = 45, 90
    links.new(sep.outputs["Y"], near.inputs["Value"])
    mix = n.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (0.045, 0.055, 0.018, 1)
    links.new(near.outputs[0], mix.inputs[0])
    links.new(ramp.outputs[0], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    # distance washes it out
    glow, blend, air = n.new("ShaderNodeEmission"), n.new("ShaderNodeMixShader"), n.new("ShaderNodeMapRange")
    glow.inputs["Color"].default_value = (0.70, 0.74, 0.66, 1)
    air.inputs["From Min"].default_value, air.inputs["From Max"].default_value = 90, 900
    air.inputs["To Max"].default_value = 0.55
    links.new(sep.outputs["Y"], air.inputs["Value"])
    links.new(air.outputs[0], blend.inputs[0])
    links.new(bsdf.outputs[0], blend.inputs[1])
    links.new(glow.outputs[0], blend.inputs[2])
    links.new(blend.outputs[0], n["Material Output"].inputs["Surface"])
    return mat


def horizon(rng):
    """A poplar shelterbelt, three bins and a grain elevator."""
    leaf = plain("Belt", (0.055, 0.105, 0.045), 0.9, haze=0.30)
    trees = []
    for v in range(4):
        bm = bmesh.new()
        r = random.Random(v)
        for _ in range(30):
            a, t = r.uniform(0, 6.28), r.random()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r.uniform(0.7, 1.5),
                                       matrix=Matrix.Translation((math.cos(a) * 1.7 * (1.1 - t), math.sin(a) * 1.7 * (1.1 - t), 1.4 + 6.5 * t)))
        for vert in bm.verts:
            vert.co += Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * 0.20
        trees.append(finish(f"Tree.{v}", bm, [leaf]))
    pts = []
    for x0, x1, y, step in ((-420, -95, 380, 2.6), (-70, 40, 470, 2.6), (150, 460, 400, 2.6)):
        x = x0
        while x < x1:
            pts.append(((x, y + rng.uniform(-4, 4), swell(x, y) - 0.4), rng.uniform(0.9, 1.6)))
            x += step * rng.uniform(0.6, 1.4)
    scatter("Belt", pts, trees, rng)

    red, roof, steel = (plain("Elevator", (0.30, 0.055, 0.04), haze=0.22), plain("Roof", (0.12, 0.10, 0.10), haze=0.25),
                        plain("Bin", (0.55, 0.58, 0.60), 0.4, haze=0.22))
    x, y = 84, 330
    z = swell(x, y)

    def solid(name, mat, size, at, taper=1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= taper
                v.co.y *= 1
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2] + size[2] / 2))
        o = finish(name, bm, [mat])
        o.location = at
        bpy.context.scene.collection.objects.link(o)
    solid("El.body", red, (9, 9, 17), (x, y, z))
    solid("El.shoulder", roof, (9.6, 9.6, 3.4), (x, y, z + 17), 0.42)
    solid("El.head", red, (4.2, 6, 5), (x, y, z + 18.5))
    solid("El.cap", roof, (4.8, 6.6, 1.9), (x, y, z + 23.5), 0.05)
    solid("El.annex", red, (7, 8, 5), (x + 9, y, z))
    solid("El.annexroof", roof, (7.4, 8.4, 2.2), (x + 9, y, z + 5), 0.1)
    for i in range(3):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=3.6, radius2=3.6, depth=7, matrix=Matrix.Translation((0, 0, 3.5)))
        bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=3.8, radius2=0.5, depth=2, matrix=Matrix.Translation((0, 0, 8)))
        o = finish(f"Bin.{i}", bm, [steel])
        o.location = (x - 30 + i * 8.0, y + 6, z + 1)
        bpy.context.scene.collection.objects.link(o)


def sky(sun):
    """Physical sun and sky with thin fair-weather cloud."""
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Prairie")
    scene.world = world
    world.use_nodes = True
    n, links = world.node_tree.nodes, world.node_tree.links
    back = n["Background"]
    tex = n.new("ShaderNodeTexSky")
    kinds = [e.identifier for e in tex.bl_rna.properties["sky_type"].enum_items]
    tex.sky_type = next(k for k in ("MULTIPLE_SCATTERING", "NISHITA") if k in kinds)
    tex.sun_elevation, tex.sun_rotation = math.radians(sun[0]), math.radians(sun[1])
    tex.sun_disc = False
    coord, sep = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ")
    links.new(coord.outputs["Generated"], sep.inputs[0])

    def math_(op, a, b=None, clamp=False):
        m = n.new("ShaderNodeMath")
        m.operation, m.use_clamp = op, clamp
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[i].default_value = v
            else:
                links.new(v, m.inputs[i])
        return m.outputs[0]
    # Project the view onto a flat cloud layer, so cloud shrinks toward the horizon.
    height = math_("MAXIMUM", math_("ADD", sep.outputs["Z"], 0.10), 0.02)
    flat = n.new("ShaderNodeCombineXYZ")
    links.new(math_("DIVIDE", sep.outputs["X"], height), flat.inputs[0])
    links.new(math_("MULTIPLY", math_("DIVIDE", sep.outputs["Y"], height), 1.7), flat.inputs[1])
    noise = n.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 0.62, 9
    noise.inputs["Roughness"].default_value, noise.inputs["Distortion"].default_value = 0.56, 0.35
    links.new(flat.outputs[0], noise.inputs["Vector"])
    cover = n.new("ShaderNodeMapRange")
    cover.interpolation_type = "SMOOTHSTEP"
    cover.inputs["From Min"].default_value, cover.inputs["From Max"].default_value = 0.47, 0.74
    cover.inputs["To Max"].default_value = 0.9
    links.new(noise.outputs["Fac"], cover.inputs["Value"])
    mix = n.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    links.new(cover.outputs[0], mix.inputs[0])
    links.new(tex.outputs[0], mix.inputs[6])
    mix.inputs[7].default_value = (8.5, 8.6, 8.8, 1)
    links.new(mix.outputs[2], back.inputs["Color"])
    back.inputs["Strength"].default_value = 0.10

    lamp = bpy.data.lights.new("Sun", "SUN")
    lamp.energy, lamp.angle, lamp.color = 4.6, math.radians(0.6), (1.0, 0.86, 0.66)
    o = bpy.data.objects.new("Sun", lamp)
    e, r = math.radians(sun[0]), math.radians(sun[1])
    toward = Vector((math.sin(r) * math.cos(e), math.cos(r) * math.cos(e), math.sin(e)))
    o.rotation_euler = toward.to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(o)


def eyes(shot, cam_obj):
    """Two eyeballs per weed, facing us. Returns where they land in the picture, as fractions from the top left."""
    white = plain("Eyeball", (0.86, 0.86, 0.84), 0.16)
    scene = bpy.context.scene
    found = []
    for i, (x, y, h, r) in enumerate(shot["weeds"]):
        plant = kochia_plant(f"Kochia.{i}", 7 + i, h)
        plant.location = (x, y, swell(x, y))
        plant.rotation_euler = (0, 0, i * 1.3)
        scene.collection.objects.link(plant)
        down = shot.get("tilt") == -90
        toward = (Vector(shot["cam"]) - Vector((x, y, h))).to_2d().normalized()
        across = Vector((-toward.y, toward.x))
        pair = []
        for s in (-1, 1):
            if down:                      # seen from overhead, they lie on top of the bush and look up
                at = Vector((x + s * r * 0.98, y, h - r * 0.4))
            else:
                c = Vector((x, y, 0)).to_2d() + toward * 0.15 + across * s * r * 0.98
                at = Vector((c.x, c.y, swell(x, y) + h - r * 1.75))
            bm = bmesh.new()
            bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=r)
            for f in bm.faces:
                f.smooth = True
            ball = finish(f"Eye.{i}.{s}", bm, [white])
            ball.location = at
            scene.collection.objects.link(ball)
            pair.append((at, r))
            if not shot["split"]:
                gaze = (Vector(shot["drone"][0]) - at).normalized()
                gaze = (gaze + (Vector(shot["cam"]) - at).normalized() * 0.9).normalized()
                bm = bmesh.new()
                bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=r * 0.56)
                pupil = finish(f"Pupil.{i}.{s}", bm, [plain("Pupil", (0.006, 0.006, 0.008), 0.12)])
                pupil.location = at + gaze * r * 0.50
                scene.collection.objects.link(pupil)
        found.append(pair)
    bpy.context.view_layer.update()
    aspect = scene.render.resolution_x / scene.render.resolution_y
    out = []
    for pair in found:
        spots = []
        for at, r in pair:
            v = world_to_camera_view(scene, cam_obj, at)
            size = r * cam_obj.data.lens / 36 / v.z * (1 if aspect >= 1 else aspect ** -1)
            spots.append({"x": round(v.x, 5), "y": round(1 - v.y, 5), "r": round(size, 5)})
        out.append(sorted(spots, key=lambda s: s["x"]))
    return out


def aircraft(shot):
    af = spec.Airframe()
    built = airframe.build(af, spec.MassBudget())
    col = built["collection"]
    pivot = bpy.data.objects.new("Pivot", None)
    bpy.context.scene.collection.objects.link(pivot)
    (x, y, z), heading = shot["drone"]
    parts = [o for o in col.objects]
    for o in parts:
        if o.name.startswith(airframe.GUIDES):
            o.hide_render = True
        o.parent = pivot
        # Blurred by their own turning, as a camera would see them.
        if o.name.startswith("Blade.") and not o.name.endswith("Nut") and shot.get("spin", True):
            way = 1 if int(o.name.split(".")[1]) % 2 else -1
            rest = o.rotation_euler.z
            for frame, angle in ((0, -1.3), (2, 1.3)):
                o.rotation_euler.z = rest + way * angle
                o.keyframe_insert("rotation_euler", index=2, frame=frame)
    pivot.location, pivot.rotation_euler = (x, y, z), (math.radians(shot.get("pitch", 0)), 0, math.radians(heading))
    return parts, Vector((x, y, z + built["lens_z"]))


def camera(shot):
    data = bpy.data.cameras.new("Cam")
    data.lens, data.shift_y = shot["lens"], shot["shift"]
    data.sensor_fit, data.sensor_width = "HORIZONTAL", 36
    data.clip_end = 5000
    data.dof.use_dof, data.dof.focus_distance, data.dof.aperture_fstop = True, shot["focus"], shot["fstop"]
    obj = bpy.data.objects.new("Cam", data)
    obj.location, obj.rotation_euler = shot["cam"], (math.radians(90 + shot.get("tilt", 0)), 0, math.radians(shot.get("pan", 0)))
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.scene.camera = obj
    return obj


def main(argv):
    opt = dict(zip(argv[::2], argv[1::2]))
    name, out = opt["--shot"], os.path.abspath(opt.get("--out", "runs/field"))
    shot = SHOTS[name]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = shot["size"]
    scene.render.resolution_percentage = int(opt.get("--scale", 100))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU" if airframe._use_gpu() else "CPU"
    scene.cycles.samples = int(opt.get("--samples", 160))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces, scene.cycles.transparent_max_bounces = 6, 8
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = shot.get("exposure", 0.35)
    scene.render.image_settings.file_format = "PNG"
    rng = random.Random(11)

    sky(shot["sun"])
    cam = camera(shot)
    field(shot, rng)
    horizon(rng)
    spots = eyes(shot, cam)
    parts, lens = aircraft(shot)
    bpy.context.view_layer.update()
    v = world_to_camera_view(scene, cam, lens)
    json.dump({"eyes": spots, "lens": [round(v.x, 5), round(1 - v.y, 5)]}, open(os.path.join(out, name + ".json"), "w"), indent=1)

    scene.frame_set(1)
    if not shot["split"]:
        scene.render.use_motion_blur = True
        scene.render.motion_blur_shutter = 1.0
    if shot["split"]:
        for o in parts:
            o.visible_camera = False
    scene.render.filepath = os.path.join(out, name + ".png")
    bpy.ops.render.render(write_still=True)

    if shot["split"]:
        for o in scene.collection.objects:
            if o.name not in ("Sun", "Cam", "Pivot"):
                o.hide_render = True
        for o in parts:
            o.visible_camera = True
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30)
        bounce = finish("Bounce", bm, [plain("Bounce", (0.55, 0.42, 0.03))])
        bounce.location, bounce.visible_camera = (0, 0, TOP), False
        scene.collection.objects.link(bounce)
        scene.render.film_transparent = True
        scene.render.image_settings.color_mode = "RGBA"
        scene.render.use_motion_blur = True
        scene.render.motion_blur_shutter = 1.0
        cam.data.dof.use_dof = False
        scene.render.filepath = os.path.join(out, name + "-drone.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:])
