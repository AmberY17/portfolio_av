"""Shared cabin-building helpers: materials, primitives, seats, the faceless rider,
and the join + AO bake + GLB export step.

Blender axes: +X right, +Y forward, +Z up. The glTF exporter turns +Y forward into -Z,
so a three.js point (x, y, z) is the Blender point (x, -z, y): use v3() for that.

Runtime naming contract (src/tour/cabins.ts loadCabin):
  material 'glass'  -> replaced by the shared glass material
  material 'screen' -> flat dark screen (HTML is projected over it)
  material 'glow'   -> unlit glow, brightened at night
  object 'screen_main' / 'screen_status' -> quads that carry the HTML card and status line
  object 'eye'      -> camera position
  objects 'part_*'  -> moving parts, exported separately (not in the baked mesh)
"""
import math
import os
import bpy
from mathutils import Vector, Euler

rad = math.radians
BAKE = []      # joined into one AO-baked mesh
EXTRA = []     # exported as-is


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    BAKE.clear()
    EXTRA.clear()


def v3(x, y, z):
    """three.js coordinates to Blender coordinates."""
    return Vector((x, -z, y))


# ---------------------------------------------------------------- materials
def mat(name, color, rough=0.8, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    c = tuple(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    lin = tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
    bsdf.inputs['Base Color'].default_value = (*lin, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        e = tuple(int(emit[i:i + 2], 16) / 255 for i in (1, 3, 5))
        bsdf.inputs['Emission Color'].default_value = (*e, 1)
        bsdf.inputs['Emission Strength'].default_value = strength
    return m


def materials(extra=None):
    """The shared palette (same tones as the ride 1 pod), plus any per-ride extras."""
    M = {
        'trim': mat('trim', '#ece3d6', 0.9),
        'fabric': mat('fabric', '#e2d3bd', 0.95),
        'door_low': mat('door_low', '#a07a5e', 0.85),
        'leather': mat('leather', '#7A4E3A', 0.55),
        'wood': mat('wood', '#9a6a45', 0.6),
        'floor': mat('floor', '#3b302a', 1.0),
        'console': mat('console', '#2b3a45', 0.55),
        'dark': mat('dark', '#1f2326', 0.6),
        'metal': mat('metal', '#b9b3aa', 0.3, 0.8),
        'trousers': mat('trousers', '#2c4657', 0.9),
        'top': mat('top', '#efe4d3', 0.95),
        'shoes': mat('shoes', '#2a2220', 0.7),
        'device': mat('device', '#2a2d30', 0.35, 0.6),
        'screen': mat('screen', '#0d1418', 0.15),
        'paper': mat('paper', '#f3ead9', 0.95),
        'glow': mat('glow', '#ffb35c', 0.5, 0, '#ffb35c', 4.0),
        'glass': mat('glass', '#c9d6dc', 0.05),
    }
    for k, v in (extra or {}).items():
        M[k] = mat(k, *v) if isinstance(v, tuple) else mat(k, v)
    return M


# ---------------------------------------------------------------- primitives
def finish(o, m, bake=True, smooth=True):
    o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    (BAKE if bake else EXTRA).append(o)
    return o


def box(name, size, loc, m, rot=(0, 0, 0), bevel=0.02, seg=3, bake=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=tuple(rad(r) for r in rot))
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width = min(bevel, min(size) * 0.49)
        b.segments = seg
        b.limit_method = 'NONE'
        # keep flat faces flat: smooth normals bent across long thin faces send AO rays into neighbours
        b.harden_normals = True
    return finish(o, m, bake)


def span(name, a, b, m, bevel=0.02, seg=3, bake=True):
    """Axis-aligned box between two corners."""
    a, b = Vector(a), Vector(b)
    size = tuple(abs(b[i] - a[i]) for i in range(3))
    return box(name, size, (a + b) / 2, m, bevel=bevel, seg=seg, bake=bake)


def tube(name, p0, p1, r, m, verts=16, caps=True, bake=True):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length, location=(p0 + p1) / 2,
                                        end_fill_type='NGON' if caps else 'NOTHING')
    o = bpy.context.active_object
    o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return finish(o, m, bake)


def capsule(name, p0, p1, r, m, bake=True):
    t = tube(name, p0, p1, r, m, verts=20, caps=False, bake=bake)
    for i, p in enumerate((p0, p1)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=r, location=p)
        s = bpy.context.active_object
        s.name = f'{name}_end{i}'
        finish(s, m, bake)
    return t


def sphere(name, r, loc, m, scale=(1, 1, 1), bake=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, bake)


def poly(name, verts, faces, m, bake=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return finish(o, m, bake, smooth=False)


def glass(name, a, b, c, d, m):
    return poly(name, [tuple(a), tuple(b), tuple(c), tuple(d)], [(0, 1, 2, 3)], m)


def plane(name, w, h, loc, rot_x, m, face=None):
    """Screen plane in local XZ, facing -Y before rotation. With face, it turns to look at that point.
    The runtime reads the 4 corners of this mesh to place HTML on it."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [], [(0, 1, 2, 3)])
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location = loc
    if face is not None:
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = (Vector(loc) - Vector(face)).to_track_quat('Y', 'Z')
    else:
        o.rotation_euler = (rad(rot_x), 0, 0)
    bpy.context.scene.collection.objects.link(o)
    return finish(o, m, bake=False, smooth=False)


def device(name, w, h, loc, face, M, depth=0.011, scr='screen', margin=0.011):
    """A slab with a screen plane on its face, turned toward `face`."""
    loc = Vector(loc)
    q = (loc - Vector(face)).to_track_quat('Y', 'Z')
    n = q @ Vector((0, -1, 0))
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w + margin * 2, depth, h + margin * 2)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = q
    b = o.modifiers.new('bevel', 'BEVEL')
    b.width = min(0.007, depth * 0.45)
    b.segments = 3
    finish(o, M['device'] if scr == 'screen' else M['dark'])
    return plane(f'screen_{name}', w, h, loc + n * (depth / 2 + 0.0006), 0, M[scr], face=loc + n)


def empty(name, loc):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    EXTRA.append(o)
    return o


def join(name, objs):
    """Join loose objects into one (for moving parts)."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


def part(name, objs, origin):
    """A moving part: joined, origin at `origin` (the hinge or slide point), kept out of the bake."""
    for o in objs:
        if o in BAKE:
            BAKE.remove(o)
        if o in EXTRA:
            EXTRA.remove(o)
    o = join(name, objs)
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    EXTRA.append(o)
    return o


# ---------------------------------------------------------------- frames, seats, rider
class Frame:
    """A local frame on the floor plan: origin plus heading (degrees, 0 = facing +Y)."""

    def __init__(self, origin, heading=0.0):
        self.o = Vector(origin)
        self.h = heading
        self.rz = Euler((0, 0, rad(heading))).to_matrix()

    def p(self, x, y, z):
        return self.o + self.rz @ Vector((x, y, z))

    def r(self, rx=0.0, ry=0.0):
        return (rx, ry, self.h)


def seat(name, F, hz, floor, M, cover='leather', recline=12, width=0.54, back=0.86, head=True):
    """Pod-style seat. F origin = cushion centre on the floor plan; hz = cushion height."""
    box(f'{name}_base', (0.44, 0.50, hz - 0.065 - floor), F.p(0, -0.03, (floor + hz - 0.065) / 2), M['dark'], rot=F.r(), bevel=0.03)
    box(f'{name}_cushion', (width, 0.64, 0.13), F.p(0, 0, hz), M[cover], rot=F.r(), bevel=0.055, seg=5)
    bz = hz + 0.065 + back / 2 - 0.03
    by = -0.39 - math.sin(rad(recline)) * (back / 2 - 0.1)
    box(f'{name}_back', (width, 0.13, back), F.p(0, by, bz), M[cover], rot=F.r(recline), bevel=0.055, seg=5)
    for bx in (-1, 1):
        box(f'{name}_bolster{bx}', (0.07, 0.15, back * 0.72), F.p(bx * (width / 2 - 0.03), by + 0.06, bz - 0.04), M[cover], rot=F.r(recline), bevel=0.03, seg=4)
    if head:
        tz = hz + 0.065 + back + 0.07
        box(f'{name}_head', (0.34, 0.11, 0.20), F.p(0, by - math.sin(rad(recline)) * (back / 2 + 0.07), tz), M[cover], rot=F.r(recline), bevel=0.045, seg=5)


def rider(F, hz, floor, M, knee=0.08, torso=True):
    """Faceless seated figure, same build as the pod's. F origin = cushion centre."""
    for lx in (-0.095, 0.095):
        k = F.p(lx, 0.46, hz + knee)
        capsule(f'thigh{lx}', F.p(lx, -0.06, hz + 0.15), k, 0.082, M['trousers'])
        foot = F.p(lx, 0.62, floor + 0.13)
        capsule(f'shin{lx}', k, foot, 0.062, M['trousers'])
        box(f'shoe{lx}', (0.10, 0.25, 0.09), F.p(lx, 0.70, floor + 0.06), M['shoes'], rot=F.r(), bevel=0.035, seg=4)
    if torso:
        capsule('torso', F.p(0, -0.16, hz + 0.18), F.p(0, -0.23, hz + 0.56), 0.15, M['top'])


# ---------------------------------------------------------------- bake + export
def bake_export(name, out, size=1024, samples=None, distance=0.55):
    os.makedirs(out, exist_ok=True)
    scene = bpy.context.scene
    bpy.ops.object.select_all(action='DESELECT')
    for o in BAKE:
        o.select_set(True)
    bpy.context.view_layer.objects.active = BAKE[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    cabin = bpy.context.active_object
    cabin.name = 'cabin'

    me = cabin.data
    while len(me.uv_layers) > 0:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=rad(66), island_margin=0.008)
    bpy.ops.object.mode_set(mode='OBJECT')

    if not os.environ.get('NOBAKE'):
        img = bpy.data.images.new(f'{name}_ao', size, size, alpha=False)
        for m in cabin.data.materials:
            node = m.node_tree.nodes.new('ShaderNodeTexImage')
            node.image = img
            m.node_tree.nodes.active = node
        for o in EXTRA:
            if o.type == 'MESH':
                o.hide_render = True   # glass, screens and moving parts must not occlude the AO rays
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = samples or int(os.environ.get('AO_SAMPLES', '128'))
        if scene.world is None:
            scene.world = bpy.data.worlds.new('World')
        scene.world.light_settings.distance = distance
        bpy.ops.object.select_all(action='DESELECT')
        cabin.select_set(True)
        bpy.context.view_layer.objects.active = cabin
        bpy.ops.object.bake(type='AO', margin=6)
        img.filepath_raw = os.path.join(out, f'{name}-ao.png')
        img.file_format = 'PNG'
        img.save()
        for m in cabin.data.materials:
            for node in [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE']:
                m.node_tree.nodes.remove(node)
        for o in EXTRA:
            if o.type == 'MESH':
                o.hide_render = False

    # only the baked mesh keeps UVs: the runtime puts the AO map on anything that has them
    for o in EXTRA:
        if o.type == 'MESH':
            while len(o.data.uv_layers) > 0:
                o.data.uv_layers.remove(o.data.uv_layers[0])
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(out, f'{name}.glb'),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
    print(f'DONE {name} triangles~', tris)
