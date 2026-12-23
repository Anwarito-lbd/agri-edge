"""Build the airframe in Blender, at full scale, from `airframe_spec.py`.

    # headless -- writes four PNG views and a .blend
    blender -b -P mechanical/blender_airframe.py -- --out runs/airframe

    # or paste into Blender's Text Editor and press Run Script

WHY GENERATE IT RATHER THAN MODEL IT
------------------------------------
The point of this model is to answer mechanical questions that have numeric
answers: does a leg appear in the corner of the frame, do the propeller discs
clear each other, where does the camera actually look. A hand-modelled drone
looks the part and answers none of them, because nothing connects the shape to
the constraint. Here every dimension comes from `airframe_spec.py`, so changing
the wheelbase moves the motors, re-checks the tip gap, and redraws the view
pyramid together.

The view pyramid is the object worth having. It is the real
`IMX708 / Camera Module 3` field of view, drawn as geometry, so "is this in
frame" stops being a judgement call and becomes something you look at.

WHAT IT DOES NOT TOUCH
----------------------
Everything is created inside a collection named `AgriEdge_Airframe`, and only
that collection is cleared on a re-run. Nothing else in an open scene is
modified. Re-running it is safe.
"""

from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import airframe_spec as spec  # noqa: E402

COLLECTION = "AgriEdge_Airframe"

# name: (rgba, metallic, roughness). Real-world finishes, except the yellow,
# which marks what a person must see or reach: blade tips, straps, connector.
MATERIALS = {
    "carbon":    ((0.022, 0.024, 0.028, 1.0), 0.0, 0.36),
    "plastic":   ((0.030, 0.032, 0.036, 1.0), 0.0, 0.55),
    "rubber":    ((0.016, 0.016, 0.018, 1.0), 0.0, 0.85),
    "alloy":     ((0.560, 0.580, 0.610, 1.0), 1.0, 0.34),
    "alloy_dark": ((0.070, 0.078, 0.092, 1.0), 1.0, 0.38),
    "copper":    ((0.720, 0.270, 0.090, 1.0), 1.0, 0.36),
    "steel":     ((0.420, 0.430, 0.450, 1.0), 1.0, 0.28),
    "shell":     ((0.800, 0.815, 0.830, 1.0), 0.0, 0.42),
    "navy":      ((0.009, 0.046, 0.138, 1.0), 0.0, 0.42),
    "yellow":    ((0.890, 0.520, 0.004, 1.0), 0.0, 0.45),
    "red":       ((0.480, 0.018, 0.018, 1.0), 0.0, 0.50),
    "pcb":       ((0.012, 0.165, 0.070, 1.0), 0.0, 0.48),
    "gold":      ((0.780, 0.520, 0.160, 1.0), 1.0, 0.32),
    "glass":     ((0.006, 0.010, 0.026, 1.0), 0.0, 0.05),
    "disc":      ((0.620, 0.660, 0.720, 0.10), 0.0, 0.50),
    "fov":       ((0.980, 0.660, 0.080, 0.24), 0.0, 0.60),
    "ground":    ((0.560, 0.650, 0.740, 1.0), 0.0, 0.90),
    "cg":        ((0.900, 0.250, 0.550, 1.0), 0.0, 0.50),
}

# Guides are geometry you measure against, not parts of the aircraft. They show
# in the square-on drawings and stay out of the product view.
GUIDES = ("Disc.", "FOV.", "CG.")


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def material(name: str) -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    rgba, metallic, roughness = MATERIALS[name]
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Alpha"].default_value = rgba[3]
    mat.diffuse_color = rgba
    if rgba[3] < 1.0 and hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    return mat


def collection() -> bpy.types.Collection:
    col = bpy.data.collections.get(COLLECTION)
    if col is None:
        col = bpy.data.collections.new(COLLECTION)
        bpy.context.scene.collection.children.link(col)
    else:
        # Only ours. An open scene keeps everything else it had.
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    return col


def add(col, name, mats, bm, loc=(0, 0, 0), rot=(0, 0, 0), smooth_deg=35.0):
    """Turn a bmesh into an object. `mats` is one material name or a list."""
    limit = math.radians(smooth_deg)
    bm.normal_update()
    for edge in bm.edges:
        edge.smooth = len(edge.link_faces) == 2 and edge.calc_face_angle(0.0) < limit
    for face in bm.faces:
        face.smooth = smooth_deg > 0
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in [mats] if isinstance(mats, str) else mats:
        mesh.materials.append(material(m))
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    col.objects.link(obj)
    return obj


def box(col, name, mat, size, loc, rot=(0, 0, 0), bevel=0.0, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments,
                        profile=0.5, affect="EDGES", clamp_overlap=True)
    return add(col, name, mat, bm, loc, rot)


def lathe(col, name, mat, profile, loc, rot=(0, 0, 0), segments=32):
    """Revolve (radius, height) points about Z. Everything round is one of these."""
    bm = bmesh.new()
    rings = []
    for radius, z in profile:
        if radius < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((radius * math.cos(2 * math.pi * k / segments),
                                        radius * math.sin(2 * math.pi * k / segments), z))
                          for k in range(segments)])
    for lower, upper in zip(rings, rings[1:]):
        for k in range(segments):
            n = (k + 1) % segments
            quad = [lower[k % len(lower)], lower[n % len(lower)],
                    upper[n % len(upper)], upper[k % len(upper)]]
            unique = list(dict.fromkeys(quad))
            if len(unique) >= 3:
                bm.faces.new(unique)
    for ring, flip in ((rings[0], True), (rings[-1], False)):
        if len(ring) > 1:
            bm.faces.new(ring[::-1] if flip else ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(col, name, mat, bm, loc, rot)


def cyl(col, name, mat, radius, depth, loc, rot=(0, 0, 0), verts=24, bevel=0.0):
    h, b = depth / 2.0, bevel
    profile = [(radius - b, -h), (radius, -h + b), (radius, h - b), (radius - b, h)] if b \
        else [(radius, -h), (radius, h)]
    return lathe(col, name, mat, profile, loc, rot, verts)


def tube(col, name, mat, start, end, radius, verts=20):
    a, b = Vector(start), Vector(end)
    d = b - a
    rot = d.to_track_quat("Z", "Y").to_euler()
    return cyl(col, name, mat, radius, d.length, (a + b) / 2, rot, verts)


def wire(col, name, mat, points, radius, resolution=5):
    """A cable through the given points."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = resolution
    curve.bevel_depth = radius
    curve.bevel_resolution = 1
    curve.use_fill_caps = True
    spline = curve.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for p, xyz in zip(spline.points, points):
        p.co = (*xyz, 1.0)
    spline.use_endpoint_u = True
    spline.order_u = 3
    return _from_curve(col, name, mat, curve)


def sheet(col, name, mat, outline, holes, thickness, z, bevel=0.0003):
    """A flat plate cut from sheet: one outline, any number of holes."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = thickness / 2.0 - bevel
    curve.bevel_depth = bevel
    curve.bevel_resolution = 0
    for loop in [outline, *holes]:
        spline = curve.splines.new("POLY")
        spline.points.add(len(loop) - 1)
        for p, (x, y) in zip(spline.points, loop):
            p.co = (x, y, 0.0, 1.0)
        spline.use_cyclic_u = True
    obj = _from_curve(col, name, mat, curve)
    obj.location = (0, 0, z)
    return obj


def _from_curve(col, name, mat, curve):
    tmp = bpy.data.objects.new(name + ".tmp", curve)
    bpy.context.scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    evaluated = tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())
    bm = bmesh.new()
    bm.from_mesh(evaluated.to_mesh())
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(curve)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return add(col, name, mat, bm)


def label(col, name, mat, text, size, loc, rot):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = text
    curve.size = size
    curve.align_x, curve.align_y = "CENTER", "CENTER"
    curve.extrude = 0.0002
    curve.resolution_u = 2
    obj = _from_curve(col, name, mat, curve)
    obj.location, obj.rotation_euler = loc, rot
    return obj


def circle(cx, cy, radius, n=20):
    return [(cx + radius * math.cos(2 * math.pi * k / n),
             cy + radius * math.sin(2 * math.pi * k / n)) for k in range(n)]


def rounded_rect(length, width, radius, cx=0.0, cy=0.0, n=6):
    out = []
    for sx, sy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ox, oy = cx + sx * (length / 2 - radius), cy + sy * (width / 2 - radius)
        for k in range(n + 1):
            a = math.radians(start + 90.0 * k / n)
            out.append((ox + radius * math.cos(a), oy + radius * math.sin(a)))
    return out


# ---------------------------------------------------------------------------
# the aircraft
# ---------------------------------------------------------------------------


# (fraction of radius, chord in metres), smoothed between the points.
BLADE_CHORD = ((0.0, 0.013), (0.07, 0.014), (0.18, 0.027), (0.32, 0.035), (0.55, 0.031),
               (0.80, 0.023), (0.93, 0.017), (0.985, 0.010), (1.0, 0.004))


def _smooth(points, t):
    for (t0, v0), (t1, v1) in zip(points, points[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            return v0 + (v1 - v0) * u * u * (3 - 2 * u)
    return points[-1][1]


def blade(col, name, radius, spin, loc, azimuth):
    """One propeller blade, lofted. `spin` is +1 for counter-clockwise from above.

    15 x 5 in: at every station the chord is set to the helix the pitch
    describes, so the root is steep and the tip nearly flat.
    """
    pitch = 5.0 * spec.IN_TO_M
    stations = [k / 20 for k in range(18)] + [0.88, 0.92, 0.955, 0.98, 0.993, 1.0]
    chords = [_smooth(BLADE_CHORD, t) for t in stations]
    section = [(-0.50, 0.00), (-0.42, 0.055), (-0.22, 0.085), (0.05, 0.080), (0.30, 0.045),
               (0.50, 0.004), (0.50, -0.004), (0.25, 0.004), (0.00, 0.010), (-0.30, -0.012)]
    bm = bmesh.new()
    rings = []
    for t, chord in zip(stations, chords):
        r = max(t * radius, 0.004)
        twist = min(math.atan2(pitch, 2.0 * math.pi * r), math.radians(24.0))
        thick = 1.7 if t < 0.1 else 1.15 - 0.35 * t
        ring = []
        for c, h in section:
            y, z = -c * chord, h * chord * thick     # leading edge towards +y
            yy = y * math.cos(twist) - z * math.sin(twist)
            zz = y * math.sin(twist) + z * math.cos(twist)
            ring.append(bm.verts.new((r, yy * spin, zz)))
        rings.append(ring)
    n = len(section)
    for i, (lo, hi) in enumerate(zip(rings, rings[1:])):
        for k in range(n):
            face = bm.faces.new((lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
            face.material_index = 1 if stations[i] >= 0.85 else 0
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1]).material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(col, name, ["carbon", "yellow"], bm, loc, (0, 0, azimuth), smooth_deg=50)


def motor(col, i, loc, height):
    """A 3508-class outrunner: fixed base and windings, spinning bell above."""
    x, y, z = loc
    lathe(col, f"Motor.{i}.Base", "alloy_dark",
          [(0.0135, 0), (0.0150, 0.0015), (0.0205, 0.0035), (0.0205, 0.0055), (0.0080, 0.0060)],
          (x, y, z))
    lathe(col, f"Motor.{i}.Stator", "copper", [(0.0170, 0.0058), (0.0170, 0.0100)], (x, y, z), segments=24)
    lathe(col, f"Motor.{i}.Bell", "alloy_dark",
          [(0.0195, 0.0085), (0.0211, 0.0092), (0.0211, 0.0235), (0.0196, 0.0258),
           (0.0125, 0.0282), (0.0070, 0.0290)], (x, y, z), segments=40)
    lathe(col, f"Motor.{i}.Ring", "alloy", [(0.02125, 0.0215), (0.02125, 0.0232)], (x, y, z), segments=40)
    for k in range(6):
        a = math.radians(60 * k)
        box(col, f"Motor.{i}.Vent.{k}", "rubber", (0.0085, 0.0034, 0.0014),
            (x + 0.0145 * math.cos(a), y + 0.0145 * math.sin(a), z + 0.0271), rot=(0, math.radians(17), a))
    cyl(col, f"Motor.{i}.Shaft", "steel", 0.0030, height - 0.026, (x, y, z + (height + 0.026) / 2 + 0.006), verts=12)
    # hub clamp: plate below the blades, spinner nut above
    cyl(col, f"Motor.{i}.Hub", "alloy_dark", 0.0110, height - 0.0325, (x, y, z + (height + 0.0245) / 2), bevel=0.0008)


def build(af: spec.Airframe, mass: spec.MassBudget) -> dict:
    col = collection()
    r = af.rotors
    plate_t = 0.003
    top_z = 0.0
    bot_z = -af.plate_gap_m
    half_l, half_w = af.body_length_m / 2, af.body_width_m / 2
    arm_r = af.arm_diameter_m / 2
    arm_z = af.arm_axis_z_m
    prop_z = af.prop_plane_z_m

    # --- body: two carbon plates with a gap --------------------------------
    outline = rounded_rect(af.body_length_m, af.body_width_m, 0.034, n=8)
    screws = [(sx * half_l * 0.72, sy * half_w * 0.66) for sx in (-1, 1) for sy in (-1, 1)]
    slots = [rounded_rect(0.044, 0.010, 0.0049, 0, sy * half_w * 0.70) for sy in (-1, 1)]
    ends = [rounded_rect(0.012, 0.052, 0.0055, sx * half_l * 0.86, 0) for sx in (-1, 1)]
    sheet(col, "Plate.Top", "carbon", outline, slots + ends, plate_t, top_z)
    sheet(col, "Plate.Bottom", "carbon", outline, slots + ends + [circle(0, 0, 0.016, 24)], plate_t, bot_z)
    for k, (sx, sy) in enumerate(screws):
        cyl(col, f"Standoff.{k}", "alloy", 0.0045, af.plate_gap_m - plate_t, (sx, sy, arm_z), verts=6)
        for z, name in ((top_z + 0.0026, "Top"), (bot_z - 0.0026, "Bottom")):
            cyl(col, f"Standoff.{k}.Screw{name}", "steel", 0.0036, 0.0026, (sx, sy, z), verts=12, bevel=0.0004)

    # --- arms, clamps, motors, propellers ----------------------------------
    motors = spec.motor_positions(af)
    for i, (mx, my, mz) in enumerate(motors, start=1):
        ang = math.atan2(my, mx)
        ux, uy = math.cos(ang), math.sin(ang)
        end = r.arm_radius_m + 0.0195
        tube(col, f"Arm.{i}", "carbon", (ux * 0.045, uy * 0.045, arm_z), (ux * end, uy * end, arm_z), arm_r, 28)
        cyl(col, f"Arm.{i}.Cap", "plastic", arm_r + 0.0024, 0.004, (ux * end, uy * end, arm_z),
            rot=(0, math.pi / 2, ang), bevel=0.0010)
        for k, d in enumerate((0.062, 0.106)):
            box(col, f"Arm.{i}.Clamp.{k}", "alloy_dark", (0.013, 0.036, af.plate_gap_m - plate_t),
                (ux * d, uy * d, arm_z), rot=(0, 0, ang), bevel=0.0018)
        # motor mount: split clamp round the tube, seat on top of it
        cyl(col, f"Arm.{i}.Mount", "alloy_dark", arm_r + 0.0032, 0.036, (mx, my, arm_z),
            rot=(0, math.pi / 2, ang), verts=28, bevel=0.0010)
        cyl(col, f"Arm.{i}.Seat", "alloy_dark", 0.0215, af.motor_mount_m,
            (mx, my, mz - af.motor_mount_m / 2), verts=32, bevel=0.0008)
        motor(col, i, (mx, my, mz), af.motor_height_m)
        # Three phase wires, under the tube and in through the clamp.
        for k, off in enumerate((-0.0042, 0.0, 0.0042)):
            px, py = -uy * off, ux * off
            inner, outer = 0.112, r.arm_radius_m - 0.022
            low = arm_z - arm_r - 0.0014
            wire(col, f"Wire.Phase.{i}.{k}", "rubber",
                 [(mx + px - ux * 0.013, my + py - uy * 0.013, mz + 0.004),
                  (ux * outer + px * 2.6, uy * outer + py * 2.6, arm_z + 0.004),
                  (ux * (outer - 0.012) + px, uy * (outer - 0.012) + py, low),
                  (ux * (inner + 0.03) + px, uy * (inner + 0.03) + py, low),
                  (ux * inner + px, uy * inner + py, low),
                  (ux * 0.070 + px, uy * 0.070 + py, low - 0.002)], 0.0014, 4)
        for k, d in enumerate((0.165, 0.245)):
            cyl(col, f"Wire.Tie.{i}.{k}", "plastic", arm_r + 0.0024, 0.0035, (ux * d, uy * d, arm_z - 0.0010),
                rot=(0, math.pi / 2, ang), verts=20)
        # ArduPilot X: front-right and rear-left turn counter-clockwise.
        # x is the nose and y is left, so 45 deg is front-left.
        spin = -1 if i in (1, 3) else 1
        for b in range(r.blades):
            blade(col, f"Blade.{i}.{b}", r.prop_diameter_m / 2, spin, (mx, my, prop_z),
                  ang + math.radians(62) + b * 2 * math.pi / r.blades)
        lathe(col, f"Blade.{i}.Nut", "alloy", [(0.0090, 0.0040), (0.0090, 0.0065), (0.0062, 0.0110), (0, 0.0125)],
              (mx, my, prop_z), segments=24)
        # The swept disc. This is the object that answers "do they overlap".
        cyl(col, f"Disc.{i}", "disc", r.prop_diameter_m / 2, 0.001, (mx, my, prop_z), verts=64)

    # --- energy: 6S pack on top, two straps, one connector -----------------
    bz = top_z + plate_t / 2 + 0.002
    box(col, "Battery.Pad", "rubber", (0.150, 0.070, 0.002), (0, 0, bz - 0.001))
    box(col, "Battery.6S10Ah", "navy", (0.165, 0.075, 0.060), (0, 0, bz + 0.030), bevel=0.0055, segments=3)
    for sx in (-1, 1):
        box(col, f"Battery.Strap.{sx}", "yellow", (0.016, 0.0775, 0.0625), (sx * 0.044, 0, bz + 0.0300), bevel=0.0060, segments=3)
        box(col, f"Battery.Buckle.{sx}", "plastic", (0.020, 0.024, 0.003), (sx * 0.044, 0.010, bz + 0.0622), bevel=0.0010)
    label(col, "Battery.Label", "shell", "6S 10 Ah", 0.0145, (0, 0, bz + 0.0602), (0, 0, -math.pi / 2))
    box(col, "Battery.Connector", "yellow", (0.022, 0.016, 0.010), (-0.101, 0.012, bz + 0.012), bevel=0.0015)
    for k, (mat, off) in enumerate((("red", 0.004), ("rubber", -0.004))):
        y = 0.012 + off
        wire(col, f"Wire.Battery.{k}", mat,
             [(-0.080, y, bz + 0.046), (-0.094, y, bz + 0.046), (-0.112, y, bz + 0.034),
              (-0.113, y, bz + 0.016), (-0.104, y, bz + 0.012)], 0.0026)
        wire(col, f"Wire.Main.{k}", mat,
             [(-0.092, y, bz + 0.010), (-0.088, y, bz + 0.003), (-0.0945, y, top_z - 0.006),
              (-0.080, y, arm_z), (-0.040, y, arm_z - 0.008)], 0.0024)

    # --- avionics in the gap, radios and antennas on the top plate ---------
    box(col, "Avionics.Carrier", "plastic", (0.074, 0.046, 0.010), (0.004, 0, bot_z + 0.0135), bevel=0.0015)
    box(col, "Avionics.FlightController", "alloy_dark", (0.040, 0.040, 0.020), (0.004, 0, bot_z + 0.0285), bevel=0.0020)
    box(col, "Avionics.ESC", "pcb", (0.050, 0.060, 0.0016), (-0.042, 0, bot_z + 0.0060))
    for k in range(4):
        box(col, f"Avionics.ESC.Fet.{k}", "plastic", (0.010, 0.010, 0.003),
            (-0.056 + 0.026 * (k % 2), -0.018 + 0.036 * (k // 2), bot_z + 0.0083), bevel=0.0005)
    box(col, "Avionics.Telemetry", "plastic", (0.052, 0.022, 0.013), (-0.045, 0.060, top_z + 0.0082), bevel=0.0018)
    tube(col, "Avionics.Telemetry.Antenna", "rubber", (-0.074, 0.060, top_z + 0.010), (-0.092, 0.066, top_z + 0.128), 0.0042, 14)
    cyl(col, "Avionics.Telemetry.Sma", "gold", 0.0034, 0.008, (-0.0735, 0.060, top_z + 0.010), rot=(0, math.pi / 2, 0), verts=12)
    box(col, "Avionics.Receiver", "plastic", (0.032, 0.020, 0.010), (-0.052, -0.060, top_z + 0.0067), bevel=0.0015)
    for sy in (-1, 1):
        tube(col, f"Avionics.Receiver.Antenna.{sy}", "plastic", (-0.066, -0.060 + sy * 0.006, top_z + 0.008),
             (-0.112, -0.060 + sy * 0.034, top_z + 0.040), 0.0012, 8)

    # RTK antenna on a mast, forward and clear of the discs and the battery.
    gx, gy = 0.088, -0.050
    lathe(col, "GNSS.Foot", "alloy_dark", [(0.012, 0), (0.012, 0.004), (0.006, 0.008)], (gx, gy, top_z + 0.0015), segments=20)
    tube(col, "GNSS.Mast", "carbon", (gx, gy, top_z + 0.006), (gx, gy, top_z + 0.112), 0.0040, 14)
    lathe(col, "GNSS.Antenna", "shell",
          [(0.010, 0), (0.0285, 0.003), (0.0300, 0.006), (0.0300, 0.013), (0.0265, 0.0185), (0.0140, 0.0225), (0, 0.0235)],
          (gx, gy, top_z + 0.110), segments=40)
    lathe(col, "GNSS.Band", "navy", [(0.0303, 0.0085), (0.0303, 0.0108)], (gx, gy, top_z + 0.110), segments=40)
    wire(col, "Wire.GNSS", "rubber",
         [(gx, gy, top_z + 0.108), (gx + 0.007, gy, top_z + 0.080), (gx + 0.006, gy, top_z + 0.030),
          (gx + 0.012, gy + 0.018, top_z + 0.006), (gx + 0.007, gy + 0.042, top_z + 0.004), (gx + 0.006, 0, top_z - 0.010)], 0.0013)

    # --- compute payload, on isolators, under the body ---------------------
    pz = bot_z - af.payload_drop_m
    ex, ey, ez = af.enclosure_size_m
    lens_z = pz - af.lens_drop_from_payload_m
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * 0.062, sy * 0.050
            mid = (bot_z + pz) / 2
            h = af.payload_drop_m / 2
            lathe(col, f"Isolator.{sx}{sy}", "rubber",
                  [(0.0050, -0.014), (0.0095, -0.011), (0.0100, -0.005), (0.0066, 0), (0.0100, 0.005), (0.0095, 0.011), (0.0050, 0.014)],
                  (x, y, mid), segments=24)
            for sz in (-1, 1):
                cyl(col, f"Isolator.{sx}{sy}.Post.{sz}", "alloy", 0.0036, h - 0.013, (x, y, mid + sz * (h + 0.013) / 2), verts=6)
    wall = 0.0024
    outer = rounded_rect(ex, ey, 0.012)
    inner = rounded_rect(ex - 2 * wall, ey - 2 * wall, 0.012 - wall)
    sheet(col, "Enclosure.Lid", "carbon", rounded_rect(ex + 0.004, ey + 0.004, 0.013), [], 0.003, pz + 0.0005)
    sheet(col, "Enclosure.Wall", "shell", outer, [inner], ez - 0.004, pz - (ez - 0.004) / 2 - 0.0010, bevel=0.0006)
    ox, oy = af.camera_opening_m
    rx = 0.052
    sheet(col, "Enclosure.Floor", "shell", outer,
          [rounded_rect(ox, oy, 0.004), rounded_rect(0.020, 0.036, 0.003, rx, 0)], 0.003, pz - ez + 0.0015, bevel=0.0006)
    # A thin dark lip round the camera hole: this edge must stay out of frame.
    sheet(col, "Enclosure.Bezel", "plastic", rounded_rect(ox + 0.008, oy + 0.008, 0.007),
          [rounded_rect(ox, oy, 0.004)], 0.0014, pz - ez - 0.0006, bevel=0.0003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(col, f"Enclosure.Screw.{sx}{sy}", "steel", 0.0026, 0.0020, (sx * (ex / 2 - 0.010), sy * (ey / 2 - 0.010), pz - ez - 0.0006), verts=12)
    for sx in (-1, 1):
        for k in range(5):
            box(col, f"Enclosure.Vent.{sx}.{k}", "rubber", (0.0012, 0.040, 0.0030),
                (sx * (ex / 2 + 0.0001), 0, pz - 0.014 - 0.0068 * k), bevel=0.0005)
    for sy in (-1, 1):
        label(col, f"Enclosure.Name.{sy}", "navy", "agri-edge", 0.0205, (0, sy * (ey / 2 + 0.0001), pz - 0.027),
              (math.pi / 2, 0, 0 if sy < 0 else math.pi))

    # Pi 5 with its cooler up, the Hailo HAT below it.
    pi_z = pz - 0.0165
    box(col, "Pi5+HailoHAT", "pcb", (0.085, 0.056, 0.0016), (-0.010, 0, pi_z), bevel=0.0004)
    box(col, "Pi5+HailoHAT.Hat", "pcb", (0.065, 0.056, 0.0014), (-0.020, 0, pi_z - 0.0110), bevel=0.0004)
    box(col, "Pi5+HailoHAT.Module", "alloy", (0.022, 0.036, 0.0024), (-0.024, 0, pi_z - 0.0129), bevel=0.0005)
    box(col, "Pi5+HailoHAT.Header", "plastic", (0.051, 0.005, 0.0085), (-0.020, 0.0245, pi_z - 0.0055))
    box(col, "Pi5+HailoHAT.CoolerBase", "alloy", (0.046, 0.042, 0.0020), (-0.018, 0, pi_z + 0.0030))
    for k in range(9):
        box(col, f"Pi5+HailoHAT.Fin.{k}", "alloy", (0.024, 0.0010, 0.0085), (-0.029, -0.018 + 0.0045 * k, pi_z + 0.0080))
    cyl(col, "Pi5+HailoHAT.Fan", "plastic", 0.0125, 0.0080, (-0.004, 0, pi_z + 0.0080), verts=28, bevel=0.0008)
    for k, (y, w) in enumerate(((-0.018, 0.014), (0.000, 0.014), (0.0185, 0.016))):
        box(col, f"Pi5+HailoHAT.Port.{k}", "alloy", (0.018, w, 0.0125), (0.0265, y, pi_z + 0.0070), bevel=0.0005)
    box(col, "Regulator.5V6A", "pcb", (0.030, 0.050, 0.0016), (-0.056, 0, pz - 0.0440))
    for k in range(2):
        cyl(col, f"Regulator.5V6A.Cap.{k}", "navy", 0.0050, 0.0110, (-0.050, -0.012 + 0.024 * k, pz - 0.0375), verts=20, bevel=0.0005)
    box(col, "Regulator.5V6A.Coil", "plastic", (0.012, 0.012, 0.007), (-0.063, 0, pz - 0.0395), bevel=0.0010)

    # --- the camera, and what it can see -----------------------------------
    box(col, "Camera.IMX708", "pcb", (0.0240, 0.0250, 0.0012), (0, 0, lens_z + 0.0080), bevel=0.0003)
    box(col, "Camera.IMX708.Body", "plastic", (0.0110, 0.0110, 0.0055), (0, 0, lens_z + 0.0047), bevel=0.0008)
    lathe(col, "Camera.IMX708.Barrel", "alloy_dark", [(0.0046, 0.0022), (0.0046, 0.0004), (0.0038, 0.0), (0.0026, 0.0009)],
          (0, 0, lens_z), segments=28)
    lathe(col, "Camera.IMX708.Glass", "glass", [(0.0029, 0.0008), (0.0018, 0.0003), (0, 0.0001)], (0, 0, lens_z), segments=28)
    box(col, "Rangefinder", "plastic", (0.0185, 0.0345, 0.0190), (rx, 0, pz - ez + 0.0095), bevel=0.0015)
    for sy in (-1, 1):
        lathe(col, f"Rangefinder.Lens.{sy}", "glass", [(0.0068, -0.0004), (0.0060, -0.0012), (0, -0.0016)],
              (rx, sy * 0.0085, pz - ez), segments=28)
    build_fov(col, af, lens_z)

    # --- landing gear, between the arms ------------------------------------
    for i, (lx, ly, lz) in enumerate(spec.leg_positions(af), start=1):
        top = Vector((lx * 0.30, ly * 0.30, bot_z - 0.010))
        foot = Vector((lx, ly, lz + 0.012))
        az = math.atan2(ly, lx)
        tube(col, f"Leg.{i}", "carbon", top, foot, 0.0080, 20)
        box(col, f"Leg.{i}.Bracket", "alloy_dark", (0.034, 0.030, 0.011), (lx * 0.30, ly * 0.30, bot_z - 0.0070), rot=(0, 0, az), bevel=0.0020)
        tube(col, f"Leg.{i}.Collar", "alloy_dark", top + (foot - top) * 0.02, top + (foot - top) * 0.11, 0.0108, 20)
        lathe(col, f"Foot.{i}", "rubber",
              [(0.0120, 0), (0.0175, 0.0030), (0.0180, 0.0100), (0.0120, 0.0190), (0.0095, 0.0270)], (lx, ly, lz), segments=24)

    # --- the environment sensor: out in clean air, brief item 07 -----------
    boom_r, boom_z = 0.190, top_z + 0.075
    tube(col, "Boom.Environment.Post", "carbon", (-0.100, -0.030, top_z), (-0.100, -0.030, boom_z), 0.0035, 12)
    tube(col, "Boom.Environment", "carbon", (-0.094, -0.030, boom_z), (-boom_r, 0.0, boom_z), 0.0035, 12)
    shield = []
    for k in range(5):
        z = -0.020 + 0.0088 * k
        shield += [(0.0130, z), (0.0240, z - 0.0018), (0.0240, z - 0.0002), (0.0130, z + 0.0034)]
    lathe(col, "RadiationShield", "shell", [(0, -0.0215), *shield, (0.0180, 0.0215), (0.0090, 0.0260), (0, 0.0265)],
          (-boom_r, 0.0, boom_z), segments=36)

    # --- centre of gravity, marked ----------------------------------------
    lathe(col, "CG.target", "cg", [(0, -0.012), (0.0085, -0.0085), (0.012, 0), (0.0085, 0.0085), (0, 0.012)],
          (0, 0, bot_z + 0.010), segments=20)

    return {"collection": col, "lens_z": lens_z}


def build_fov(col, af: spec.Airframe, lens_z: float, to_z: float | None = None):
    """The viewing pyramid as real geometry, from the lens down to the ground.

    A rectangle, not a cone. The long axis lies ACROSS the aircraft (y), because
    the top of the image points at the nose; that is the convention
    `georeference.CameraMount` projects with, and what makes the swath the wide
    side of the picture. It was drawn along the nose until Dec 2026.
    """
    fov = spec.field_of_view()
    to_z = to_z if to_z is not None else -af.leg_height_m - af.plate_gap_m
    depth = lens_z - to_z
    fore = depth * math.tan(math.radians(fov.half_height_deg))
    side = depth * math.tan(math.radians(fov.half_width_deg))
    yaw = math.radians(af.leg_azimuth_deg + af.sensor_yaw_vs_gear_deg)

    bm = bmesh.new()
    apex = bm.verts.new((0.0, 0.0, lens_z))
    base = []
    for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        x, y = sx * fore, sy * side
        base.append(bm.verts.new((x * math.cos(yaw) - y * math.sin(yaw),
                                  x * math.sin(yaw) + y * math.cos(yaw), to_z)))
    for k in range(4):
        bm.faces.new((apex, base[k], base[(k + 1) % 4]))
    bm.faces.new(base[::-1])
    return add(col, "FOV.pyramid", "fov", bm, smooth_deg=0)


# ---------------------------------------------------------------------------
# presentation
# ---------------------------------------------------------------------------


def _area(col, name, loc, size, energy, target=(0, 0, -0.1), color=(1, 1, 1)):
    data = bpy.data.lights.new(name, "AREA")
    data.shape, data.size, data.energy, data.color = "DISK", size, energy, color
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    col.objects.link(obj)


def _use_gpu() -> bool:
    """Cycles on the GPU when there is one. The picture is the same either way."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == backend]
        if found:
            for d in prefs.devices:
                d.use = d.type == backend
            return True
    return False


def stage(af: spec.Airframe):
    """Ground, light and render settings. Only touched in headless runs."""
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "METERS"
    col = bpy.data.collections[COLLECTION]

    ground_z = -af.leg_height_m - af.plate_gap_m
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    add(col, "Ground", "ground", bm, (0, 0, ground_z))

    _area(col, "Light.Key", (1.3, -1.6, 2.2), 1.5, 40.0)
    _area(col, "Light.Fill", (-2.2, -0.9, 1.2), 2.4, 22.0, color=(0.86, 0.93, 1.0))
    _area(col, "Light.Rim", (-0.9, 2.2, 1.5), 1.2, 48.0)

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.device = "GPU" if _use_gpu() else "CPU"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1100
    scene.view_settings.view_transform = "Standard"    # keeps the yellow yellow
    scene.view_settings.exposure = -0.35
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.80, 0.87, 0.94, 1.0)
        bg.inputs[1].default_value = 0.95


# Direction the camera sits in, its rotation, and whether the view is
# orthographic. The three square-on views are ortho deliberately: a drawing that
# a part gets measured off must not have perspective in it.
#
# The rotations are written out rather than aimed with a Track To constraint or
# `to_track_quat`. Both were tried; in background mode the constraint is not
# evaluated before `render.render` and every frame came back empty -- a failure
# that looks identical to "the model did not build".
_R90 = math.radians(90.0)
VIEWS = {
    "iso":   ((1.0, -0.82, 0.50), None, False),              # aimed, below
    "front": ((1.0, 0.0, 0.0), (_R90, 0.0, _R90), True),     # facing the nose, looking -X
    "side":  ((0.0, -1.0, 0.0), (_R90, 0.0, 0.0), True),     # right side, looking +Y
    "top":   ((0.0, 0.0, 1.0), (0.0, 0.0, -_R90), True),     # looking -Z, nose up
}


def _model_extent(col) -> tuple[Vector, float, float]:
    """Centre, span and bounding radius, so framing is not hand-tuned.

    The radius matters more than the span: the views look at the model from
    several directions, and a box that is 0.84 m across is 1.26 m across its
    own diagonal. Framing on the span crops the corners off the top view.

    Excludes the ground plane, which is large and would push every view out
    until the aircraft was a speck.
    """
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    points = []
    for obj in col.objects:
        if obj.type != "MESH" or obj.name == "Ground" or obj.name.startswith(GUIDES):
            continue
        for corner in obj.bound_box:
            world = obj.matrix_world @ Vector(corner)
            points.append(world)
            for i in range(3):
                lo[i] = min(lo[i], world[i])
                hi[i] = max(hi[i], world[i])
    if not points:
        raise RuntimeError("Nothing was built -- no mesh to frame.")
    centre = (lo + hi) / 2.0
    radius = max((p - centre).length for p in points)
    return centre, max(hi[i] - lo[i] for i in range(3)), radius


def render_views(af: spec.Airframe, out_dir: str):
    col = bpy.data.collections[COLLECTION]
    scene = bpy.context.scene
    # Absolute, because Blender resolves a relative render path against the blend
    # file, not the working directory -- a relative path here silently lands the
    # renders at the drive root.
    out_dir = os.path.abspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)

    centre, span, radius = _model_extent(col)

    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.lens = 58.0
    cam = bpy.data.objects.new("RenderCam", cam_data)
    col.objects.link(cam)
    scene.camera = cam

    written = []
    for name, (direction, euler, ortho) in VIEWS.items():
        for obj in col.objects:
            if obj.name.startswith(GUIDES):
                obj.hide_render = not ortho
        cam.location = centre + Vector(direction).normalized() * radius * 4.1
        if euler is None:
            cam.rotation_euler = (centre - cam.location).to_track_quat("-Z", "Y").to_euler()
        else:
            cam.rotation_euler = euler
        cam_data.type = "ORTHO" if ortho else "PERSP"
        # ortho_scale spans the wider side of the picture, so scale by the aspect.
        cam_data.ortho_scale = radius * 2.06 * scene.render.resolution_x / scene.render.resolution_y
        bpy.context.view_layer.update()

        path = os.path.join(out_dir, f"airframe_{name}.png")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        _refuse_blank(path, name)
        written.append(path)
    return written


def _refuse_blank(path: str, name: str) -> None:
    """A render with one colour in it is a failure, and it looks like a success.

    The same shape as every other guard in this project: the expensive mistake
    is not the error, it is the confident empty output that gets filed as a
    result.
    """
    img = bpy.data.images.load(path)
    try:
        distinct = len({round(v, 2) for v in img.pixels})
    finally:
        bpy.data.images.remove(img)
    if distinct <= 8:
        raise RuntimeError(
            f"View '{name}' rendered as a single flat colour -- the model was "
            "not in frame, or the renderer produced nothing. Not writing this "
            "out as if it were a drawing."
        )


def main(argv):
    out_dir = "runs/airframe"
    if "--out" in argv:
        out_dir = argv[argv.index("--out") + 1]

    headless = bpy.app.background
    if headless:
        # Blender's startup file ships a 2 m Cube at the origin, which encloses
        # a 0.8 m aircraft. From inside it the model renders; from outside, the
        # cube's inner face fills the frame with flat grey and every view comes
        # back blank -- which reads exactly like "the model failed to build" and
        # cost an hour of looking in the wrong place. An empty scene, and only
        # in background mode, so an open project is never cleared.
        bpy.ops.wm.read_factory_settings(use_empty=True)

    af = spec.Airframe()
    mass = spec.MassBudget()
    build(af, mass)

    if headless:
        stage(af)
        written = render_views(af, out_dir)
        blend = os.path.join(out_dir, "agri_edge_airframe.blend")
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend))
        print("\n".join(["wrote " + p for p in written + [blend]]))

    # The verdict, printed next to the model it describes.
    for label, ok, detail in af.checks(mass):
        print(f"[{'PASS' if ok else 'FAIL'}] {label:<44} {detail}")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    main(args)
