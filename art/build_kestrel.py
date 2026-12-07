# Build the survey ship Kestrel-9 in Blender from primitives and write it out as the small binary
# mesh the game's 3D view loads (game/assets/kestrel.bin). Run inside Blender:
#   exec(open(r"<repo>/art/build_kestrel.py").read())
# The ship points along +X, its ring antennas stand out along +/-Y, and +Z is up. Every part has
# one flat colour; the fourth colour channel marks glowing parts (cockpit, engine, beacons).
import bmesh
import bpy
import math
import os
import struct

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) if "__file__" in globals() else r"E:\赏金猎人\space-game\farwake-survey"
OUT = os.path.join(REPO, "game", "assets", "kestrel.bin")

# name: (r, g, b, glow)
PAINT = {
    "hull": (0.80, 0.85, 0.90, 0.0),
    "hull_dark": (0.33, 0.39, 0.46, 0.0),
    "stripe": (1.00, 0.62, 0.20, 0.0),
    "cockpit": (0.31, 0.89, 1.00, 1.0),
    "ring": (0.62, 0.70, 0.78, 0.0),
    "ring_glow": (0.31, 0.89, 1.00, 0.8),
    "engine": (0.20, 0.23, 0.28, 0.0),
    "engine_glow": (0.55, 0.80, 1.00, 1.0),
    "beacon_red": (1.00, 0.25, 0.25, 1.0),
    "beacon_green": (0.30, 1.00, 0.50, 1.0),
    "radiator": (0.16, 0.19, 0.23, 0.0),
    "foil": (0.86, 0.66, 0.30, 0.0),
    "window": (0.55, 0.95, 1.00, 0.9),
    "nozzle": (0.42, 0.44, 0.48, 0.0),
}

parts = []  # (object, paint name)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()


def add(obj, paint):
    parts.append((obj, paint))
    return obj


def hull():
    # A lofted hull: rings of points along X, scaled for a long narrow body with a pointed nose.
    stations = [(-2.6, 0.30, 0.22), (-2.3, 0.42, 0.30), (-1.2, 0.46, 0.34), (0.6, 0.40, 0.30), (1.8, 0.30, 0.24), (2.7, 0.14, 0.12), (3.3, 0.02, 0.02)]
    sides = 28
    mesh = bpy.data.meshes.new("hull")
    bm = bmesh.new()
    rings = []
    for x, ry, rz in stations:
        ring = []
        for k in range(sides):
            a = 2 * math.pi * k / sides
            ring.append(bm.verts.new((x, math.cos(a) * ry, math.sin(a) * rz)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            a, b = rings[i][k], rings[i][(k + 1) % sides]
            c, d = rings[i + 1][(k + 1) % sides], rings[i + 1][k]
            bm.faces.new((a, b, c, d))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("hull", mesh)
    bpy.context.collection.objects.link(obj)
    return add(obj, "hull")


def box(name, loc, size, paint, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    return add(obj, paint)


def cylinder(name, loc, radius, depth, paint, rot=(0, math.pi / 2, 0), verts=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return add(obj, paint)


def torus(name, loc, major, minor, paint, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=40, minor_segments=10, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return add(obj, paint)


def sphere(name, loc, radius, paint, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=10, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    return add(obj, paint)


def build():
    clear_scene()
    hull()
    # Cockpit canopy: a stretched glowing dome near the nose.
    sphere("cockpit", (1.95, 0, 0.16), 0.22, "cockpit", scale=(2.2, 0.75, 0.55))
    # Spine and orange identification stripe.
    box("spine", (-0.4, 0, 0.33), (2.8, 0.16, 0.08), "hull_dark")
    box("stripe_l", (-0.2, 0.41, 0.0), (2.2, 0.04, 0.10), "stripe")
    box("stripe_r", (-0.2, -0.41, 0.0), (2.2, 0.04, 0.10), "stripe")
    # Ring antennas on struts either side: the Kestrel's mark.
    for side, label in ((1, "l"), (-1, "r")):
        box(f"strut_{label}", (-0.5, side * 0.85, 0), (0.30, 0.80, 0.08), "hull_dark")
        torus(f"ring_{label}", (-0.5, side * 1.45, 0), 0.52, 0.07, "ring", rot=(0, 0, 0))
        torus(f"ring_glow_{label}", (-0.5, side * 1.45, 0.0), 0.52, 0.025, "ring_glow", rot=(0, 0, 0))
        sphere(f"beacon_{label}", (-0.5, side * 2.0, 0.05), 0.07, "beacon_green" if side < 0 else "beacon_red")
        box(f"fin_{label}", (-2.2, side * 0.42, 0.0), (0.6, 0.30, 0.05), "hull_dark", rot=(0, 0, side * 0.35))
    # Engine: a bell and its glowing throat at the stern.
    cylinder("engine", (-2.75, 0, 0), 0.26, 0.40, "engine")
    cylinder("engine_glow", (-2.97, 0, 0), 0.19, 0.05, "engine_glow")
    # Sensor mast with a dish on the dorsal spine.
    cylinder("mast", (0.2, 0, 0.52), 0.03, 0.40, "hull_dark", rot=(0, 0, 0), verts=8)
    sphere("dish", (0.2, 0, 0.74), 0.11, "ring", scale=(1, 1, 0.35))
    details()


def details():
    # Engine: a flared bell with a collar, and four small attitude thrusters round the stern.
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.34, radius2=0.22, depth=0.34, location=(-3.05, 0, 0), rotation=(0, math.pi / 2, 0))
    add(bpy.context.active_object, "nozzle")
    torus("engine_collar", (-2.62, 0, 0), 0.27, 0.035, "hull_dark", rot=(0, math.pi / 2, 0))
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        y, z = math.cos(a) * 0.3, math.sin(a) * 0.24
        cylinder(f"rcs_{k}", (-2.35, y, z), 0.045, 0.14, "nozzle", verts=10)
    # Twin propellant tanks slung under the struts, wrapped in gold foil, with dark end caps.
    for side, label in ((1, "l"), (-1, "r")):
        cylinder(f"tank_{label}", (-0.9, side * 0.62, -0.22), 0.16, 1.3, "foil", verts=24)
        sphere(f"tank_cap_f_{label}", (-0.25, side * 0.62, -0.22), 0.16, "hull_dark", scale=(0.6, 1, 1))
        sphere(f"tank_cap_b_{label}", (-1.55, side * 0.62, -0.22), 0.16, "hull_dark", scale=(0.6, 1, 1))
        for x in (-0.6, -1.2):
            torus(f"tank_band_{label}_{x}", (x, side * 0.62, -0.22), 0.165, 0.018, "hull_dark", rot=(0, math.pi / 2, 0))
        # Spokes inside each ring antenna.
        for k in range(4):
            a = k * math.pi / 4
            box(f"spoke_{label}_{k}", (-0.5, side * 1.45, 0), (1.0, 0.025, 0.025), "ring", rot=(0, 0, a))
        sphere(f"hub_{label}", (-0.5, side * 1.45, 0), 0.09, "hull_dark")
        # Cockpit window strip either side of the canopy.
        box(f"window_{label}", (1.55, side * 0.33, 0.12), (0.55, 0.02, 0.05), "window", rot=(0, 0, side * -0.12))
    # Radiator panels fanned out behind the mast, ribbed.
    for side, label in ((1, "l"), (-1, "r")):
        box(f"radiator_{label}", (-1.45, side * 0.55, 0.36), (1.0, 0.55, 0.02), "radiator", rot=(side * 0.35, 0, 0))
        for k in range(6):
            box(f"rib_{label}_{k}", (-1.85 + k * 0.16, side * 0.55, 0.37 + 0.0), (0.02, 0.56, 0.03), "hull_dark", rot=(side * 0.35, 0, 0))
    # Greebles along the spine: equipment boxes of a few sizes, fixed by a simple pattern.
    for k in range(9):
        x = -2.0 + k * 0.42
        w = 0.12 + 0.05 * ((k * 7) % 3)
        box(f"greeble_{k}", (x, 0.12 * (1 if k % 2 else -1), 0.36), (w, 0.08, 0.05 + 0.02 * (k % 3)), "hull_dark" if k % 3 else "hull")
    # A whip antenna on the nose and a small belly sensor pod.
    cylinder("whip", (3.6, 0, 0.02), 0.012, 0.7, "hull_dark", verts=6)
    sphere("belly_pod", (0.9, 0, -0.32), 0.12, "hull_dark", scale=(2.2, 1, 0.7))
    sphere("belly_lens", (1.15, 0, -0.38), 0.05, "window")


def export():
    """Triangulate every part and write: magic, triangle count, then per vertex 3 position, 3 normal floats and 4 colour bytes."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    records = []
    for obj, paint in parts:
        ev = obj.evaluated_get(depsgraph)
        mesh = ev.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        bm.normal_update()
        r, g, b, glow = PAINT[paint]
        color = bytes([int(r * 255), int(g * 255), int(b * 255), int(glow * 255)])
        mw = obj.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        smooth = paint in ("hull", "cockpit", "ring", "ring_glow", "dish", "foil", "nozzle")
        for face in bm.faces:
            for loop in face.loops:
                p = mw @ loop.vert.co
                n = (nm @ (loop.vert.normal if smooth else face.normal)).normalized()
                records.append(struct.pack("<6f", p.x, p.y, p.z, n.x, n.y, n.z) + color)
        bm.free()
        ev.to_mesh_clear()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "wb") as f:
        f.write(b"KSHP")
        f.write(struct.pack("<I", len(records) // 3))
        for rec in records:
            f.write(rec)
    return len(records) // 3


build()
TRIANGLES = export()
print(f"kestrel.bin: {TRIANGLES} triangles -> {OUT}")
