"""Exterior kit: the landing sedan and pod, the parts that come off, driverless traffic,
and clay-style faceless people.

Run:  tools/bpyenv/bin/python tools/blender/kit.py <out_dir> [--preview]
Writes kit.glb. With --preview, also renders kit-traffic.png and kit-landing.png (Cycles, CPU).

Blender axes: +X right, +Y forward, +Z up (glTF turns +Y forward into -Z). Everything is built
at the origin, standing on the ground, facing +Y. Material names are roles that the runtime
recolours: paint, paint2, glass, trim, tire, hub, lamp, tail, sensor, seat, metal,
skin, hair, top, bottom, shoes.

Export names:
  v_<kind>      traffic: pod, single, shuttle, courier, truck, bot
  p_<pose>_<n>  pedestrians: stand_a, stand_b, walk_a, walk_b, phone_a
  L_sedan, L_pod, L_seats, L_wheel   landing car shells (the sweep swaps sedan for pod)
  part_<name>   parts that come off the sedan, origin at their centre
  drv_body, drv_head, drv_upper, drv_fore   the seated driver (arms are posed at runtime)
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

args = [a for a in sys.argv[1:] if not a.endswith('.py')]
PREVIEW = '--preview' in args
args = [a for a in args if not a.startswith('--')]
OUT = args[-1] if args else 'tools/out'
os.makedirs(OUT, exist_ok=True)
rad = math.radians

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------------------------------------------------------------- materials
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c]


def mat(name, color, rough=0.6, metal=0.0, emit=0.0, alpha=1.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*srgb(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat:
        b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*srgb(color), 1)
        b.inputs['Emission Strength'].default_value = emit
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    return m


M = dict(
    paint=mat('paint', '#E4572E', 0.38, coat=0.5),
    paint2=mat('paint2', '#F1E4D1', 0.5),
    glass=mat('glass', '#18232b', 0.05, alpha=0.62),
    trim=mat('trim', '#2b2826', 0.7),
    tire=mat('tire', '#272321', 0.85),
    hub=mat('hub', '#d6cdc0', 0.4, 0.2),
    lamp=mat('lamp', '#fff3dc', 0.3, emit=3.0),
    tail=mat('tail', '#d2391f', 0.3, emit=2.0),
    sensor=mat('sensor', '#1c252b', 0.2, 0.2),
    seat=mat('seat', '#7A4E3A', 0.6),
    metal=mat('metal', '#8d8984', 0.35, 0.8),
    skin=mat('skin', '#c48d68', 0.65),
    hair=mat('hair', '#2a1d17', 0.7),
    top=mat('top', '#efe4d3', 0.9),
    bottom=mat('bottom', '#2c4657', 0.9),
    shoes=mat('shoes', '#2a2220', 0.7),
)

CUTTERS = []


# ---------------------------------------------------------------- mesh helpers
def from_bm(name, bm, m, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    me.materials.append(M[m])
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return o


def soften(o, bevel, seg=3, angle=30, weighted=True):
    if bevel > 0:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = bevel
        b.segments = seg
        b.limit_method = 'ANGLE'
        b.angle_limit = rad(angle)
        b.use_clamp_overlap = True
        b.harden_normals = weighted
        return o
    if weighted:
        w = o.modifiers.new('wn', 'WEIGHTED_NORMAL')
        w.keep_sharp = True
        w.weight = 50
    return o


def prism(name, prof, w, m, bevel=0.08, seg=3, top=1.0, arches=(), angle=30):
    """Side profile [(y, z), ...] extruded across X. The profile runs from the front bottom,
    over the top to the rear, and the closing edge is the bottom. Wheel arches (y, z, r) are
    cut into that bottom edge as arcs. `top` narrows the shape linearly with height
    (tumblehome), which keeps every face planar."""
    prof = list(prof)
    arch_of = [-1] * len(prof)
    zb = min(prof[0][1], prof[-1][1])
    for k, (yw, zc, r) in enumerate(sorted(arches)):
        a = math.asin(max(-1.0, min(1.0, (zb - zc) / r)))
        n = 14
        for i in range(n + 1):
            f = (math.pi - a) + (a - (math.pi - a)) * i / n
            prof.append((yw + r * math.cos(f), zc + r * math.sin(f)))
            arch_of.append(k)
    z0, z1 = min(z for _, z in prof), max(z for _, z in prof)

    def x(z, s):
        return s * w / 2 * (1 + (top - 1) * (z - z0) / (z1 - z0))

    bm = bmesh.new()
    L = [bm.verts.new((x(z, -1), y, z)) for y, z in prof]
    R = [bm.verts.new((x(z, 1), y, z)) for y, z in prof]
    n = len(prof)
    caps = [bm.faces.new(L), bm.faces.new(list(reversed(R)))]
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((L[i], L[j], R[j], R[i]))
        if arch_of[i] >= 0 and arch_of[i] == arch_of[j]:
            f.material_index = 1     # dark wheel-well lining
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if arches:
        bmesh.ops.triangulate(bm, faces=caps, quad_method='BEAUTY', ngon_method='BEAUTY')
    o = from_bm(name, bm, m)
    if arches:
        o.data.materials.append(M['trim'])
    return soften(o, bevel, seg, angle)


def halfw(w, top, z0, z1, z):
    return w / 2 * (1 + (top - 1) * (z - z0) / (z1 - z0))


def rbox(name, size, loc, m, bevel=0.05, seg=3, rot=(0, 0, 0), weighted=True):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    o = from_bm(name, bm, m)
    o.location = loc
    o.rotation_euler = [rad(a) for a in rot]
    return soften(o, bevel, seg, 30, weighted)


def bar(name, p0, p1, tx, ty, m, bevel=0.02):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * tx, v.co.y * ty, (v.co.z + 0.5) * d.length))
    o = from_bm(name, bm, m)
    o.location = p0
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return soften(o, bevel, 2, 30)


def cyl(name, loc, r, depth, m, axis='Z', verts=20, bevel=0.0, seg=2):
    rot = {'X': (0, rad(90), 0), 'Y': (rad(90), 0, 0), 'Z': (0, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(M[m])
    for p in o.data.polygons:
        p.use_smooth = True
    return soften(o, bevel, seg, 40)


def ball(name, loc, r, m, scale=(1, 1, 1), seg=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(M[m])
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def tcap(name, p0, p1, r0, r1, m, seg=10, rings=3):
    """Tapered capsule from p0 (radius r0) to p1 (radius r1)."""
    p0, p1 = Vector(p0), Vector(p1)
    ax = p1 - p0
    L = ax.length
    ax.normalize()
    u = ax.orthogonal().normalized()
    v = ax.cross(u)
    prof = [(r0 * math.cos(a), r0 * math.sin(a)) for a in (-math.pi / 2 + math.pi / 2 * i / rings for i in range(1, rings + 1))]
    prof += [(r1 * math.cos(a), L + r1 * math.sin(a)) for a in (math.pi / 2 * i / rings for i in range(0, rings))]
    bm = bmesh.new()
    bot = bm.verts.new(p0 - ax * r0)
    top = bm.verts.new(p1 + ax * r1)
    rings_v = [[bm.verts.new(p0 + ax * off + (u * math.cos(t) + v * math.sin(t)) * rr)
                for t in (2 * math.pi * k / seg for k in range(seg))] for rr, off in prof]
    for k in range(seg):
        k2 = (k + 1) % seg
        bm.faces.new((bot, rings_v[0][k2], rings_v[0][k]))
        for a, b in zip(rings_v, rings_v[1:]):
            bm.faces.new((a[k], a[k2], b[k2], b[k]))
        bm.faces.new((rings_v[-1][k], rings_v[-1][k2], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return from_bm(name, bm, m)


def join(name, objs, origin=None):
    """Apply modifiers, join, bake transforms. origin='bounds' moves the pivot to the centre."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = o.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if origin == 'bounds':
        bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
    return o


def wheel(tag, x, y, r, w, out):
    s = 1 if x > 0 else -1
    out.append(cyl(f'{tag}_t', (x, y, r), r, w, 'tire', 'X', 20, bevel=r * 0.3, seg=2))
    out.append(cyl(f'{tag}_h', (x + s * 0.014, y, r), r * 0.56, w, 'hub', 'X', 16, bevel=0.02, seg=2))
    out.append(cyl(f'{tag}_c', (x + s * 0.024, y, r), r * 0.17, w, 'trim', 'X', 10, bevel=0.01, seg=1))


def wheels(tag, xs, ys, r, w, out):
    for x in xs:
        for y in ys:
            wheel(tag, x, y, r, w, out)


# ---------------------------------------------------------------- vehicles
def greenhouse(tag, prof, w, top, out, pillars, roof=None, pillar_m='paint'):
    """Glass prism with bars on its edges. pillars: list of (y0, z0, y1, z1, depth)."""
    out.append(prism(f'{tag}_glass', prof, w, 'glass', bevel=0.09, seg=3, top=top))
    z0, z1 = min(z for _, z in prof), max(z for _, z in prof)
    for (y0, za, y1, zb, d) in pillars:
        for s in (-1, 1):
            out.append(bar(f'{tag}_pl', (s * (halfw(w, top, z0, z1, za) + 0.008), y0, za),
                           (s * (halfw(w, top, z0, z1, zb) + 0.008), y1, zb), 0.055, d, pillar_m))
    if roof:
        (yc, ln, th, m) = roof
        out.append(rbox(f'{tag}_roof', (w * top + 0.07, ln, th), (0, yc, z1 + th / 2 - 0.02), m, bevel=min(0.06, th * 0.45), seg=3))


def v_pod(tag='v_pod', lights=True):
    o = []
    W = 1.9
    o.append(prism(f'{tag}_body', [(1.86, 0.24), (1.92, 0.55), (1.88, 0.9), (1.7, 1.06), (-1.7, 1.06),
                                   (-1.88, 0.9), (-1.92, 0.55), (-1.86, 0.24)],
                   W, 'paint', bevel=0.17, seg=4, arches=[(1.38, 0.36, 0.44), (-1.38, 0.36, 0.44)]))
    g = [(1.76, 1.02), (1.42, 1.84), (-1.42, 1.84), (-1.76, 1.02)]
    greenhouse(tag, g, W - 0.1, 0.9, o,
               [(1.75, 1.04, 1.41, 1.84, 0.16), (-1.75, 1.04, -1.41, 1.84, 0.16)],
               roof=(0, 3.02, 0.2, 'paint2'))
    for sx in (-1, 1):
        for sy in (-1, 1):
            o.append(rbox(f'{tag}_sp', (0.18, 0.22, 0.22), (sx * 0.87, sy * 1.42, 1.95), 'sensor', bevel=0.08, seg=3))
        o.append(rbox(f'{tag}_seam', (0.012, 0.025, 0.66), (sx * W / 2, 0.0, 0.66), 'trim', bevel=0.005, seg=1))
    if lights:
        o.append(rbox(f'{tag}_lf', (1.45, 0.04, 0.05), (0, 1.91, 0.74), 'lamp', bevel=0.02, seg=2))
        o.append(rbox(f'{tag}_lr', (1.45, 0.04, 0.05), (0, -1.91, 0.74), 'tail', bevel=0.02, seg=2))
    wheels(tag, (-0.83, 0.83), (-1.38, 1.38), 0.36, 0.26, o)
    return o


def v_single(tag='v_single'):
    o = []
    W = 1.12
    o.append(prism(f'{tag}_body', [(1.18, 0.26), (1.23, 0.5), (1.08, 0.72), (0.6, 0.8), (-0.95, 0.84),
                                   (-1.18, 0.7), (-1.23, 0.46), (-1.15, 0.26)],
                   W, 'paint', bevel=0.14, seg=4, arches=[(0.76, 0.3, 0.36), (-0.76, 0.3, 0.36)]))
    o.append(prism(f'{tag}_glass', [(1.02, 0.7), (0.42, 1.48), (-0.5, 1.5), (-0.98, 0.8)], 1.0, 'glass', bevel=0.2, seg=4, top=0.78))
    o.append(rbox(f'{tag}_roof', (0.72, 0.86, 0.06), (0, -0.04, 1.51), 'paint2', bevel=0.025, seg=2))
    o.append(ball(f'{tag}_dome', (0, -0.12, 1.57), 0.09, 'sensor', (1, 1, 0.7)))
    o.append(rbox(f'{tag}_lf', (0.8, 0.04, 0.05), (0, 1.2, 0.6), 'lamp', bevel=0.02, seg=2))
    o.append(rbox(f'{tag}_lr', (0.8, 0.04, 0.05), (0, -1.21, 0.62), 'tail', bevel=0.02, seg=2))
    wheels(tag, (-0.5, 0.5), (-0.76, 0.76), 0.3, 0.2, o)
    return o


def v_shuttle(tag='v_shuttle'):
    o = []
    W = 2.06
    o.append(prism(f'{tag}_body', [(2.36, 0.28), (2.43, 0.6), (2.38, 0.95), (-2.38, 0.95), (-2.43, 0.6), (-2.36, 0.28)],
                   W, 'paint', bevel=0.16, seg=4, arches=[(1.72, 0.36, 0.47), (-1.72, 0.36, 0.47)]))
    greenhouse(tag, [(2.41, 0.92), (2.33, 2.22), (-2.33, 2.22), (-2.41, 0.92)], W - 0.08, 0.96, o,
               [(2.4, 0.94, 2.33, 2.22, 0.12), (-2.4, 0.94, -2.33, 2.22, 0.12),
                (0.72, 0.94, 0.72, 2.22, 0.08), (-0.72, 0.94, -0.72, 2.22, 0.08)],
               roof=(0, 4.8, 0.34, 'paint2'))
    for y in (2.05, -2.05):
        o.append(cyl(f'{tag}_lidar', (0, y, 2.6), 0.12, 0.13, 'sensor', verts=20, bevel=0.03))
    o.append(rbox(f'{tag}_lf', (1.6, 0.04, 0.06), (0, 2.43, 0.78), 'lamp', bevel=0.02, seg=2))
    o.append(rbox(f'{tag}_lr', (1.6, 0.04, 0.06), (0, -2.43, 0.78), 'tail', bevel=0.02, seg=2))
    wheels(tag, (-0.88, 0.88), (-1.72, 1.72), 0.36, 0.28, o)
    return o


def v_courier(tag='v_courier'):
    o = []
    W = 1.14
    o.append(prism(f'{tag}_body', [(1.42, 0.28), (1.46, 0.92), (1.26, 1.74), (-1.36, 1.8), (-1.46, 1.42), (-1.44, 0.28)],
                   W, 'paint2', bevel=0.16, seg=4, arches=[(1.0, 0.3, 0.39), (-1.0, 0.3, 0.39)]))
    o.append(rbox(f'{tag}_band', (W + 0.012, 2.62, 0.13), (0, -0.02, 0.98), 'paint', bevel=0.03, seg=2))
    o.append(rbox(f'{tag}_face', (0.88, 0.04, 0.5), (0, 1.375, 1.33), 'glass', bevel=0.04, seg=2, rot=(13.7, 0, 0)))
    for s in (-1, 1):
        for y in (0.42, -0.58):
            o.append(rbox(f'{tag}_door', (0.02, 0.9, 0.56), (s * 0.57, y, 1.38), 'paint2', bevel=0.008, seg=1))
    o.append(cyl(f'{tag}_lidar', (0, -0.2, 1.86), 0.14, 0.12, 'sensor', verts=20, bevel=0.02))
    o.append(ball(f'{tag}_dome', (0, -0.2, 1.92), 0.12, 'sensor', (1, 1, 0.6)))
    o.append(rbox(f'{tag}_lf', (0.8, 0.04, 0.05), (0, 1.465, 0.72), 'lamp', bevel=0.02, seg=2))
    o.append(rbox(f'{tag}_lr', (0.8, 0.04, 0.05), (0, -1.455, 0.72), 'tail', bevel=0.02, seg=2))
    wheels(tag, (-0.5, 0.5), (-1.0, 1.0), 0.3, 0.2, o)
    return o


def v_truck(tag='v_truck'):
    o = []
    W = 2.45
    o.append(prism(f'{tag}_body', [(3.55, 0.42), (3.62, 1.6), (3.5, 2.55), (3.2, 2.82), (-3.55, 2.84),
                                   (-3.62, 2.5), (-3.62, 0.42)],
                   W, 'paint2', bevel=0.22, seg=4, arches=[(2.5, 0.5, 0.6), (-1.95, 0.5, 0.6), (-2.98, 0.5, 0.6)]))
    o.append(rbox(f'{tag}_band', (W + 0.012, 6.95, 0.34), (0, 0, 0.78), 'paint', bevel=0.05, seg=2))
    o.append(rbox(f'{tag}_face', (2.0, 0.05, 0.2), (0, 3.585, 2.05), 'glass', bevel=0.04, seg=2, rot=(8, 0, 0)))
    for s in (-1, 1):
        o.append(rbox(f'{tag}_sp', (0.2, 0.24, 0.26), (s * 1.12, 3.3, 2.72), 'sensor', bevel=0.08, seg=3))
    o.append(rbox(f'{tag}_lf', (1.9, 0.04, 0.07), (0, 3.625, 1.2), 'lamp', bevel=0.02, seg=2))
    o.append(rbox(f'{tag}_lr', (2.0, 0.04, 0.08), (0, -3.625, 0.9), 'tail', bevel=0.02, seg=2))
    wheels(tag, (-1.0, 1.0), (2.5, -1.95, -2.98), 0.5, 0.36, o)
    return o


def v_bot(tag='v_bot'):
    o = []
    o.append(rbox(f'{tag}_body', (0.56, 0.72, 0.34), (0, 0, 0.33), 'paint2', bevel=0.09, seg=3))
    o.append(rbox(f'{tag}_lid', (0.5, 0.66, 0.06), (0, 0, 0.52), 'paint', bevel=0.03, seg=2))
    o.append(rbox(f'{tag}_face', (0.4, 0.02, 0.06), (0, 0.36, 0.4), 'glass', bevel=0.008, seg=1))
    o.append(rbox(f'{tag}_lf', (0.3, 0.02, 0.025), (0, 0.362, 0.3), 'lamp', bevel=0.006, seg=1))
    o.append(cyl(f'{tag}_pole', (-0.2, -0.28, 0.86), 0.007, 0.68, 'trim', verts=6))
    o.append(rbox(f'{tag}_flag', (0.006, 0.17, 0.11), (-0.2, -0.2, 1.13), 'paint', bevel=0.0))
    for y in (0.24, 0.0, -0.24):
        wheel(tag, -0.27, y, 0.085, 0.07, o)
        wheel(tag, 0.27, y, 0.085, 0.07, o)
    return o


# ---------------------------------------------------------------- people
def head(tag, c, hair, out, front=0.62):
    c = Vector(c)
    out.append(ball(f'{tag}_skull', c, 0.105, 'skin', (0.92, 0.98, 1.1), seg=18, rings=12))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.113, location=(0, 0, 0))
    h = bpy.context.active_object
    h.name = f'{tag}_hair'
    h.scale = (0.95, 1.02, 1.12)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bm = bmesh.new()
    bm.from_mesh(h.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0.0),
                           plane_no=(0, -front, 1), clear_inner=True)
    bm.to_mesh(h.data)
    bm.free()
    h.location = c
    h.data.materials.append(M['hair'])
    for p in h.data.polygons:
        p.use_smooth = True
    out.append(h)
    if hair == 'bun':
        out.append(ball(f'{tag}_bun', c + Vector((0, -0.07, 0.1)), 0.056, 'hair'))
    elif hair == 'long':
        out.append(tcap(f'{tag}_long', c + Vector((0, -0.055, 0.02)), c + Vector((0, -0.07, -0.2)), 0.098, 0.08, 'hair'))
    elif hair == 'pony':
        out.append(tcap(f'{tag}_pony', c + Vector((0, -0.11, 0.03)), c + Vector((0, -0.14, -0.15)), 0.036, 0.024, 'hair'))


def arm(tag, S, E, W, out):
    out.append(tcap(f'{tag}_ua', S, E, 0.054, 0.047, 'top'))
    out.append(tcap(f'{tag}_fa', E, W, 0.047, 0.04, 'top'))
    d = (Vector(W) - Vector(E)).normalized()
    out.append(tcap(f'{tag}_hand', Vector(W) + d * 0.015, Vector(W) + d * 0.075, 0.04, 0.036, 'skin'))


def leg(tag, H, K, A, out, heel=0.0):
    out.append(tcap(f'{tag}_th', H, K, 0.08, 0.066, 'bottom'))
    out.append(tcap(f'{tag}_sh', K, A, 0.064, 0.05, 'bottom'))
    out.append(rbox(f'{tag}_shoe', (0.105, 0.25, 0.085), (A[0], A[1] + 0.05, max(0.045, A[2] - 0.05)), 'shoes',
                    bevel=0.038, seg=2, rot=(heel, 0, 0), weighted=False))


POSES = {
    'stand': dict(legs=[((-0.09, 0, 0.86), (-0.095, 0.01, 0.48), (-0.1, 0, 0.1)), ((0.09, 0, 0.86), (0.095, 0.01, 0.48), (0.1, 0, 0.1))],
                  arms=[((-0.2, 0, 1.36), (-0.235, -0.02, 1.1), (-0.25, 0.02, 0.86)), ((0.2, 0, 1.36), (0.235, -0.02, 1.1), (0.25, 0.02, 0.86))]),
    'walk': dict(legs=[((-0.09, 0, 0.86), (-0.09, 0.16, 0.5), (-0.09, 0.2, 0.1)), ((0.09, 0, 0.86), (0.09, -0.05, 0.47), (0.09, -0.25, 0.14))],
                 arms=[((-0.2, 0, 1.36), (-0.225, -0.1, 1.1), (-0.235, -0.15, 0.87)), ((0.2, 0, 1.36), (0.225, 0.1, 1.1), (0.235, 0.24, 0.92))],
                 heel=(0, 22)),
    'phone': dict(legs=[((-0.09, 0, 0.86), (-0.095, 0.01, 0.48), (-0.1, 0, 0.1)), ((0.09, 0, 0.86), (0.095, 0.01, 0.48), (0.1, 0, 0.1))],
                  arms=[((-0.2, 0, 1.36), (-0.235, -0.02, 1.1), (-0.25, 0.02, 0.86)), ((0.2, 0, 1.36), (0.23, 0.04, 1.1), (0.1, 0.24, 1.2))]),
}
# waving: the right arm raised, two frames the runtime flips between
_STAND = POSES['stand']
POSES['wave_a'] = dict(legs=_STAND['legs'], arms=[_STAND['arms'][0], ((0.2, 0, 1.36), (0.37, 0.03, 1.5), (0.33, 0.06, 1.79))])
POSES['wave_b'] = dict(legs=_STAND['legs'], arms=[_STAND['arms'][0], ((0.2, 0, 1.36), (0.37, 0.03, 1.5), (0.47, 0.06, 1.74))])


def person(tag, pose, hair):
    o = []
    P = POSES[pose]
    for i, (H, K, A) in enumerate(P['legs']):
        leg(f'{tag}_l{i}', H, K, A, o, heel=P.get('heel', (0, 0))[i])
    o.append(rbox(f'{tag}_pelvis', (0.34, 0.21, 0.2), (0, 0, 0.9), 'bottom', bevel=0.08, seg=3, weighted=False))
    o.append(rbox(f'{tag}_torso', (0.38, 0.22, 0.5), (0, 0, 1.14), 'top', bevel=0.1, seg=3, weighted=False))
    o.append(tcap(f'{tag}_neck', (0, 0, 1.36), (0, 0.005, 1.48), 0.048, 0.046, 'skin'))
    for i, (S, E, Wr) in enumerate(P['arms']):
        arm(f'{tag}_a{i}', S, E, Wr, o)
    if pose == 'phone':
        o.append(rbox(f'{tag}_phone', (0.07, 0.012, 0.13), (0.09, 0.31, 1.24), 'trim', bevel=0.01, seg=1, rot=(-20, 0, 0)))
    head(tag, (0, 0.01, 1.6), hair, o)
    return join(tag, o)


# The seated driver: origin at the hip centre, facing +Y. Shoulders at (+-0.2, -0.05, 0.5).
SHOULDER = (0.2, -0.05, 0.5)
NECK = (0, -0.05, 0.62)
UPPER, FORE = 0.27, 0.25


def driver():
    o = []
    for s in (-1, 1):
        o.append(tcap('d_th', (s * 0.09, 0, 0), (s * 0.1, 0.42, 0.04), 0.082, 0.066, 'bottom'))
        o.append(tcap('d_sh', (s * 0.1, 0.42, 0.04), (s * 0.1, 0.52, -0.26), 0.064, 0.05, 'bottom'))
        o.append(rbox('d_shoe', (0.105, 0.25, 0.085), (s * 0.1, 0.58, -0.3), 'shoes', bevel=0.038, seg=2, weighted=False))
    o.append(rbox('d_pelvis', (0.34, 0.24, 0.18), (0, -0.02, 0.04), 'bottom', bevel=0.08, seg=3, weighted=False))
    o.append(rbox('d_torso', (0.38, 0.22, 0.5), (0, -0.05, 0.29), 'top', bevel=0.1, seg=3, rot=(-6, 0, 0), weighted=False))
    o.append(tcap('d_neck', (0, -0.05, 0.5), NECK, 0.048, 0.046, 'skin'))
    body = join('drv_body', o)
    h = []
    head('d', (0, 0.01, 0.11), 'bun', h)
    hd = join('drv_head', h)
    hd.location = NECK
    up = join('drv_upper', [tcap('d_ua', (0, 0, 0), (0, 0, UPPER), 0.054, 0.047, 'top')])
    fa = [tcap('d_fa', (0, 0, 0), (0, 0, FORE), 0.047, 0.04, 'top'),
          tcap('d_hand', (0, 0, FORE + 0.015), (0, 0, FORE + 0.08), 0.04, 0.036, 'skin')]
    fore = join('drv_fore', fa)
    return body, hd, up, fore


# ---------------------------------------------------------------- landing car
# Shared layout (Blender coords, car origin on the ground): wheels at y +-1.42, r 0.35.
HIP = (-0.38, -0.2, 0.5)
SEDAN_GLASS = [(0.98, 0.89), (0.06, 1.43), (-0.82, 1.45), (-1.48, 0.93)]


def landing():
    sed = []
    W = 1.82
    sed.append(prism('s_body', [(2.30, 0.26), (2.35, 0.54), (2.25, 0.75), (1.98, 0.86), (0.95, 0.94), (-1.45, 0.97),
                                (-2.16, 0.93), (-2.33, 0.75), (-2.36, 0.5), (-2.28, 0.26)],
                     W, 'paint', bevel=0.1, seg=4, arches=[(1.38, 0.35, 0.42), (-1.38, 0.35, 0.42)], angle=25))
    greenhouse('s', SEDAN_GLASS, W - 0.16, 0.8, sed,
               [(0.97, 0.9, 0.07, 1.42, 0.09), (-0.3, 0.92, -0.33, 1.44, 0.09), (-0.86, 1.43, -1.45, 0.95, 0.16)],
               roof=(-0.38, 1.0, 0.08, 'paint'))
    for s in (-1, 1):
        sed.append(rbox('s_head', (0.36, 0.08, 0.12), (s * 0.6, 2.27, 0.66), 'lamp', bevel=0.03, seg=2))
        sed.append(rbox('s_tail', (0.38, 0.06, 0.1), (s * 0.62, -2.33, 0.8), 'tail', bevel=0.025, seg=2))
        sed.append(rbox('s_handle', (0.012, 0.12, 0.025), (s * 0.915, -0.05, 0.82), 'trim', bevel=0.008, seg=1))
    sed.append(rbox('s_grille', (0.72, 0.06, 0.14), (0, 2.33, 0.5), 'trim', bevel=0.03, seg=2))
    sed.append(rbox('s_bench', (1.4, 0.5, 0.14), (0, -1.15, 0.38), 'seat', bevel=0.06, seg=2))
    sed.append(rbox('s_bback', (1.4, 0.13, 0.6), (0, -1.42, 0.72), 'seat', bevel=0.06, seg=2, rot=(-12, 0, 0)))
    join('L_sedan', sed)

    pod = v_pod('pd')
    drop = [p for p in pod if p.name.split('.')[0] in ('pd_t', 'pd_h', 'pd_c', 'pd_body')]
    pod = [p for p in pod if p not in drop]
    for p in drop:
        bpy.data.objects.remove(p, do_unlink=True)
    # an open cabin, so the rider is not inside a solid block: the body dips to the floor between
    # the dash and the back block, and door panels close the sides
    pod.append(prism('pd_tub', [(1.86, 0.24), (1.92, 0.55), (1.88, 0.9), (1.7, 1.06), (1.0, 1.06), (1.0, 0.42),
                                (-0.9, 0.42), (-0.9, 1.06), (-1.7, 1.06), (-1.88, 0.9), (-1.92, 0.55), (-1.86, 0.24)],
                     1.9, 'paint', bevel=0.17, seg=4, arches=[(1.38, 0.36, 0.44), (-1.38, 0.36, 0.44)]))
    for s in (-1, 1):
        pod.append(rbox('pd_door', (0.07, 1.96, 0.8), (s * 0.925, 0.05, 0.67), 'paint', bevel=0.03, seg=2))
    pod.append(rbox('pd_shelf', (1.6, 0.32, 0.05), (0, 1.0, 0.92), 'paint2', bevel=0.02, seg=2))
    pod.append(rbox('pd_status', (0.5, 0.02, 0.1), (0, 1.12, 0.99), 'lamp', bevel=0.008, seg=1))
    pod.append(rbox('pd_back', (1.6, 0.5, 0.5), (0, -1.15, 0.55), 'paint2', bevel=0.08, seg=2))
    join('L_pod', pod)

    seats = []
    for x in (-0.38, 0.38):
        seats.append(rbox('st_b', (0.5, 0.5, 0.12), (x, -0.2, 0.38), 'seat', bevel=0.05, seg=2))
        seats.append(rbox('st_k', (0.5, 0.13, 0.7), (x, -0.5, 0.76), 'seat', bevel=0.05, seg=2, rot=(-12, 0, 0)))
    join('L_seats', seats)

    w = []
    wheel('lw', 0.0, 0.0, 0.35, 0.24, w)
    lw = join('L_wheel', w)
    lw.location = (0, 0, 0)

    # parts that come off, each with its pivot at its centre
    P = {}
    for s, nm in ((-1, 'mirror_l'), (1, 'mirror_r')):
        P[nm] = [rbox('m', (0.07, 0.17, 0.12), (s * 1.0, 0.6, 1.0), 'paint', bevel=0.03, seg=2),
                 bar('ma', (s * 0.9, 0.64, 0.95), (s * 0.99, 0.61, 0.98), 0.03, 0.04, 'trim', 0.008)]
    P['wipers'] = [bar('w', (-0.6, 0.86, 0.92), (-0.08, 0.9, 0.96), 0.02, 0.03, 'trim', 0.006),
                   bar('w', (0.06, 0.86, 0.92), (0.58, 0.9, 0.96), 0.02, 0.03, 'trim', 0.006)]
    P['exhaust'] = [cyl('e', (-0.45, -2.0, 0.28), 0.05, 0.7, 'metal', 'Y', 14, 0.01),
                    rbox('mf', (0.28, 0.5, 0.16), (-0.45, -1.45, 0.3), 'metal', bevel=0.05, seg=2)]
    P['tank'] = [rbox('t', (0.8, 0.5, 0.24), (0.0, -1.0, 0.36), 'trim', bevel=0.07, seg=2)]
    eng = [rbox('eb', (0.62, 0.58, 0.32), (0, 1.75, 0.55), 'metal', bevel=0.05, seg=2),
           rbox('ei', (0.5, 0.16, 0.07), (0, 1.5, 0.74), 'trim', bevel=0.02, seg=1)]
    for i in range(4):
        eng.append(cyl('ec', (-0.19 + i * 0.127, 1.82, 0.74), 0.05, 0.1, 'hub', 'Z', 14, 0.01))
    P['engine'] = eng
    P['pedals'] = [rbox('pd', (0.06, 0.02, 0.1), (x, 0.48, 0.27), 'trim', bevel=0.008, seg=1, rot=(30, 0, 0)) for x in (-0.5, -0.38, -0.26)]
    P['shifter'] = [cyl('sf', (0, 0.15, 0.6), 0.015, 0.22, 'trim', 'Z', 8), ball('sk', (0, 0.15, 0.72), 0.04, 'seat')]
    P['dash'] = [rbox('db', (1.6, 0.4, 0.2), (0, 0.66, 0.85), 'trim', bevel=0.06, seg=2),
                 rbox('dn', (0.42, 0.16, 0.12), (-0.38, 0.5, 0.97), 'trim', bevel=0.04, seg=2),
                 rbox('dg', (0.3, 0.01, 0.07), (-0.38, 0.418, 0.98), 'lamp', bevel=0.004, seg=1)]
    bpy.ops.mesh.primitive_torus_add(major_radius=0.18, minor_radius=0.024, major_segments=32, minor_segments=10)
    tor = bpy.context.active_object
    tor.data.materials.append(M['trim'])
    for p in tor.data.polygons:
        p.use_smooth = True
    sw = [tor, cyl('swh', (0, 0, 0), 0.05, 0.04, 'trim', 'Z', 14, 0.01),
          bar('sws', (-0.17, 0, 0), (0.17, 0, 0), 0.02, 0.025, 'trim', 0.006),
          bar('sws', (0, 0, 0), (0, -0.17, 0), 0.02, 0.025, 'trim', 0.006)]
    wheel_obj = join('sw_tmp', sw)
    wheel_obj.rotation_euler = (rad(65), 0, 0)
    wheel_obj.location = (-0.38, 0.2, 0.95)
    P['wheel'] = [wheel_obj, bar('col', (-0.38, 0.2, 0.95), (-0.38, 0.5, 0.82), 0.035, 0.035, 'trim', 0.01)]
    for nm, objs in P.items():
        join(f'part_{nm}', objs, origin='bounds')


# ---------------------------------------------------------------- build
for kind, fn in (('pod', v_pod), ('single', v_single), ('shuttle', v_shuttle), ('courier', v_courier),
                 ('truck', v_truck), ('bot', v_bot)):
    join(f'v_{kind}', fn(f'v_{kind}'))
for name, pose, hair in (('stand_a', 'stand', 'short'), ('stand_b', 'stand', 'bun'), ('walk_a', 'walk', 'short'),
                         ('walk_b', 'walk', 'long'), ('phone_a', 'phone', 'pony'), ('stand_c', 'stand', 'long'),
                         ('wave_a', 'wave_a', 'long'), ('wave_b', 'wave_b', 'long')):
    person(f'p_{name}', pose, hair)
driver()
landing()
for c in CUTTERS:
    bpy.data.objects.remove(c, do_unlink=True)

KIT = [o for o in scene.objects if o.type == 'MESH' and o.name.split('_')[0] in ('v', 'p', 'L', 'part', 'drv')]
for o in KIT:
    o.data.name = o.name
print('KIT', len(KIT), 'objects,', sum(len(o.data.polygons) for o in KIT), 'faces')
for o in sorted(KIT, key=lambda o: o.name):
    print(f'  {o.name:16s} {sum(len(p.vertices) - 2 for p in o.data.polygons):6d} tris')


# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
for o in KIT:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'kit.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_yup=True, export_cameras=False, export_lights=False,
                          export_texcoords=False)


# ---------------------------------------------------------------- previews
def ik(S, H, a, b, pole):
    d = H - S
    L = min(d.length, a + b - 1e-3)
    dv = d.normalized()
    x = (a * a - b * b + L * L) / (2 * L)
    h = math.sqrt(max(0.0, a * a - x * x))
    side = (pole - dv * pole.dot(dv)).normalized()
    return S + dv * x + side * h


def dup(name, loc, rz=0.0, color=None):
    src = bpy.data.objects[name]
    o = src.copy()
    o.hide_render = False
    scene.collection.objects.link(o)
    o.location = Vector(loc) + src.location
    o.rotation_euler = (0, 0, rad(rz))
    return o


def place_driver(base, rz, hands):
    """Seated driver at car origin `base`, hands at car-local points."""
    from mathutils import Matrix
    R = Matrix.Rotation(rad(rz), 4, 'Z')
    hip = Vector(HIP)
    for nm in ('drv_body', 'drv_head'):
        o = dup(nm, (0, 0, 0))
        o.location = Vector(base) + R @ (hip + bpy.data.objects[nm].location)
        o.rotation_euler = (0, 0, rad(rz))
    for i, s in enumerate((-1, 1)):
        S = hip + Vector((s * SHOULDER[0], SHOULDER[1], SHOULDER[2]))
        H = Vector(hands[i])
        E = ik(S, H, UPPER, FORE, Vector((s * 0.6, -0.3, -1)))
        Hn = E + (H - E).normalized() * FORE
        for nm, p, q in (('drv_upper', S, E), ('drv_fore', E, Hn)):
            o = dup(nm, (0, 0, 0))
            o.rotation_mode = 'QUATERNION'
            rot = Vector((0, 0, 1)).rotation_difference((q - p).normalized())
            o.rotation_quaternion = R.to_quaternion() @ rot
            o.location = Vector(base) + R @ p


def studio(cam_loc, look, lens, res, out):
    for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
        bpy.data.objects.remove(o, do_unlink=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = int(os.environ.get('SAMPLES', '48'))
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = res
    if scene.world is None:
        scene.world = bpy.data.worlds.new('W')
    bg = scene.world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*srgb('#f3dcc0'), 1)
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = rad(6)
    sun.data.color = (1.0, 0.86, 0.7)
    sun.rotation_euler = (rad(52), 0, rad(-40))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = lens
    cam.location = cam_loc
    d = Vector(look) - Vector(cam_loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.filepath = os.path.join(OUT, out)
    bpy.ops.render.render(write_still=True)


if PREVIEW:
    for o in KIT:
        o.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
    ground = bpy.context.active_object
    gm = mat('ground', '#d9c2a5', 0.9)
    ground.data.materials.append(gm)

    # 1. traffic lineup, three-quarter front view
    row = [('v_truck', -9.6, 0), ('v_shuttle', -4.6, 0), ('v_pod', -0.9, 0), ('v_single', 2.0, 0),
           ('v_courier', 4.3, 0), ('v_bot', 6.1, 0)]
    made = []
    for nm, x, y in row:
        made.append(dup(nm, (x, y, 0), 0))
    for i, nm in enumerate(('p_stand_a', 'p_walk_b', 'p_phone_a', 'p_stand_b', 'p_walk_a')):
        made.append(dup(nm, (-3.0 + i * 1.2, 4.2, 0), -20 + i * 12))
    studio((14.5, 13.5, 5.2), (-1.2, 1.0, 1.0), 40, (1800, 820), 'kit-traffic.png')
    for o in made:
        bpy.data.objects.remove(o, do_unlink=True)

    # 2. landing: sedan with driver on the wheel; pod with driver reading. Side view from -X.
    for nm, y in (('L_sedan', 3.4), ('L_pod', -3.4)):
        dup(nm, (0, y, 0))
        dup('L_seats', (0, y, 0))
        for wy in (-1.38, 1.38):
            for wx in (-0.83, 0.83):
                o = dup('L_wheel', (wx, y + wy, 0))
                if wx > 0:
                    o.rotation_euler = (0, 0, math.pi)
    for nm in [n for n in (o.name for o in KIT) if n.startswith('part_')]:
        o = dup(nm, (0, 3.4, 0))
    place_driver((0, 3.4, 0), 0, [(-0.38 - 0.15, 0.22, 0.98), (-0.38 + 0.15, 0.22, 0.98)])
    place_driver((0, -3.4, 0), 0, [(-0.38 - 0.08, 0.12, 0.86), (-0.38 + 0.08, 0.12, 0.86)])
    studio((-17.0, 0.0, 1.7), (0, 0, 0.95), 42, (1800, 700), 'kit-landing.png')
    print('PREVIEW written')
