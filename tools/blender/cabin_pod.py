"""Ride 1 cabin: 2-seat autonomous pod, front row, facing forward.

Run:  tools/bpyenv/bin/python tools/blender/cabin_pod.py <out_dir>
Writes cabin-pod.glb (geometry + materials) and cabin-pod-ao.png (baked ambient occlusion,
mapped to the single UV set of the joined 'cabin' mesh).

Blender axes: +X right, +Y forward, +Z up. The glTF exporter turns +Y forward into -Z.
"""
import math
import sys
import os
import bpy
from mathutils import Vector

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else 'tools/out'
os.makedirs(OUT, exist_ok=True)
rad = math.radians

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------------------------------------------------------------- materials
def mat(name, color, rough=0.8, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    c = tuple(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    # sRGB hex to linear for the node
    lin = tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)
    bsdf.inputs['Base Color'].default_value = (*lin, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        e = tuple(int(emit[i:i + 2], 16) / 255 for i in (1, 3, 5))
        bsdf.inputs['Emission Color'].default_value = (*e, 1)
        bsdf.inputs['Emission Strength'].default_value = strength
    return m


M = {
    'trim': mat('trim', '#ece3d6', 0.9),
    'fabric': mat('fabric', '#e2d3bd', 0.95),
    'door_low': mat('door_low', '#a07a5e', 0.85),
    'leather': mat('leather', '#7A4E3A', 0.55),
    'wood': mat('wood', '#9a6a45', 0.6),
    'floor': mat('floor', '#3b302a', 1.0),
    'console': mat('console', '#2b3a45', 0.55),
    'dark': mat('dark', '#1f2326', 0.6),
    'trousers': mat('trousers', '#2c4657', 0.9),
    'top': mat('top', '#efe4d3', 0.95),
    'shoes': mat('shoes', '#2a2220', 0.7),
    'device': mat('device', '#2a2d30', 0.35, 0.6),
    'screen': mat('screen', '#0d1418', 0.15),
    'glow': mat('glow', '#ffb35c', 0.5, 0, '#ffb35c', 4.0),
    'glass': mat('glass', '#c9d6dc', 0.05),
}


# ---------------------------------------------------------------- helpers
BAKE = []      # joined into one AO-baked mesh
EXTRA = []     # exported as-is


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
        b.width = bevel
        b.segments = seg
        b.limit_method = 'NONE'
    return finish(o, m, bake)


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


def capsule(name, p0, p1, r, m, sx=1.0, bake=True):
    """Tube with sphere ends, unioned visually (overlapping parts are fine for AO)."""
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
    scene.collection.objects.link(o)
    return finish(o, m, bake, smooth=False)


def plane(name, w, h, loc, rot_x, m):
    """Screen plane in local XZ, facing -Y (toward the rider) before rotation.
    The runtime reads the 4 corners from this mesh to place HTML on it."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [], [(0, 1, 2, 3)])
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location = loc
    o.rotation_euler = (rad(rot_x), 0, 0)
    scene.collection.objects.link(o)
    return finish(o, m, bake=False, smooth=False)


def empty(name, loc):
    o = bpy.data.objects.new(name, None)
    o.location = loc
    scene.collection.objects.link(o)
    EXTRA.append(o)


# ---------------------------------------------------------------- shell
FLOOR = 0.32
ROOF = 1.82
HW = 0.80          # interior half width
box('floor', (1.66, 2.34, 0.06), (0, 0.13, FLOOR - 0.03), M['floor'], bevel=0.01)
for sx in (-1, 1):
    x = sx * (HW + 0.03)
    box(f'door{sx}', (0.06, 2.25, 0.70), (x, 0.13, FLOOR + 0.35), M['fabric'], bevel=0.02)
    box(f'doorlow{sx}', (0.07, 2.22, 0.26), (x - sx * 0.005, 0.13, FLOOR + 0.13), M['door_low'], bevel=0.02)
    box(f'ledge{sx}', (0.10, 2.25, 0.04), (sx * (HW - 0.01), 0.13, 1.0), M['trim'], bevel=0.015)
    box(f'armrest{sx}', (0.10, 0.72, 0.07), (sx * (HW - 0.07), -0.17, 0.80), M['leather'], bevel=0.03, seg=4)
    box(f'pull{sx}', (0.05, 0.22, 0.035), (sx * (HW - 0.04), 0.30, 0.90), M['dark'], bevel=0.012)
    tube(f'speaker{sx}', (sx * (HW + 0.005), 0.62, 0.52), (sx * (HW - 0.012), 0.62, 0.52), 0.075, M['dark'], verts=28)
    # A-pillar, B-pillar, roof rail
    tube(f'apillar{sx}', (sx * 0.785, 1.24, 0.96), (sx * 0.785, 0.66, 1.80), 0.045, M['trim'])
    box(f'bpillar{sx}', (0.07, 0.12, 0.86), (sx * 0.80, -0.88, 1.40), M['trim'], bevel=0.025)
    tube(f'rail{sx}', (sx * 0.785, 0.66, 1.80), (sx * 0.785, -1.0, 1.80), 0.042, M['trim'])
    # rear quarter panel behind the B-pillar
    box(f'quarter{sx}', (0.06, 0.18, 0.82), (sx * (HW + 0.02), -0.99, 1.40), M['trim'], bevel=0.02)

box('rearwall', (1.66, 0.06, 1.52), (0, -1.06, FLOOR + 0.76), M['trim'], bevel=0.02)
box('headliner', (1.62, 1.70, 0.05), (0, -0.17, ROOF + 0.025), M['trim'], bevel=0.025)
tube('header', (-0.785, 0.66, 1.80), (0.785, 0.66, 1.80), 0.042, M['trim'])
sphere('readlight', 0.04, (0, 0.18, ROOF + 0.005), M['glow'], scale=(1, 1, 0.25), bake=False)

# front shelf (no dashboard) + footwell wall
box('footwall', (1.62, 0.10, 0.55), (0, 1.22, FLOOR + 0.27), M['door_low'], bevel=0.02)
box('shelf', (1.60, 0.42, 0.11), (0, 1.05, 0.885), M['wood'], bevel=0.045, seg=5)
box('shelfband', (1.52, 0.02, 0.05), (0, 0.835, 0.865), M['fabric'], bevel=0.01)
box('strip', (1.40, 0.012, 0.008), (0, 0.836, 0.835), M['glow'], bevel=0, bake=False)
# voice orb (ride 1 accessibility: voice command)
sphere('orb', 0.028, (0.32, 0.96, 0.955), M['dark'], bake=False)
bpy.ops.mesh.primitive_torus_add(major_radius=0.042, minor_radius=0.004, location=(0.32, 0.96, 0.944))
ring = bpy.context.active_object
ring.name = 'orb_ring'
finish(ring, M['glow'], bake=False)
# status display: slim slab on the shelf, tilted toward the rider
box('statusbody', (0.48, 0.022, 0.095), (0, 1.02, 0.985), M['device'], rot=(-20, 0, 0), bevel=0.008)
n = Vector((0, -math.cos(rad(20)), math.sin(rad(20))))
plane('screen_status', 0.45, 0.072, Vector((0, 1.02, 0.985)) + n * 0.0115, -20, M['screen'])

# ---------------------------------------------------------------- seats + console
for sx in (-1, 1):
    x = sx * 0.38
    box(f'seatbase{sx}', (0.44, 0.50, 0.30), (x, -0.30, FLOOR + 0.17), M['dark'], bevel=0.03)
    box(f'cushion{sx}', (0.54, 0.64, 0.13), (x, -0.27, 0.68), M['leather'], bevel=0.055, seg=5)
    box(f'back{sx}', (0.54, 0.13, 0.86), (x, -0.66, 1.15), M['leather'], rot=(12, 0, 0), bevel=0.055, seg=5)
    box(f'headrest{sx}', (0.34, 0.11, 0.20), (x, -0.78, 1.66), M['leather'], rot=(12, 0, 0), bevel=0.045, seg=5)
    for bx in (-0.24, 0.24):   # side bolsters
        box(f'bolster{sx}{bx}', (0.07, 0.15, 0.62), (x + bx, -0.60, 1.08), M['leather'], rot=(12, 0, 0), bevel=0.03, seg=4)
box('console', (0.17, 0.95, 0.32), (0, -0.15, FLOOR + 0.16), M['console'], bevel=0.03)
box('consoletop', (0.19, 0.97, 0.03), (0, -0.15, FLOOR + 0.335), M['leather'], bevel=0.012)
for cy in (0.12, 0.22):        # cup holders (easter egg target later)
    tube(f'cup{cy}', (0, cy, FLOOR + 0.355), (0, cy, FLOOR + 0.30), 0.04, M['dark'], verts=24)
for sx in (-1, 1):
    box(f'mat{sx}', (0.56, 0.70, 0.012), (sx * 0.38, 0.55, FLOOR + 0.006), M['dark'], bevel=0.004)

# ---------------------------------------------------------------- rider (faceless figure, left seat)
RX = -0.38
for lx in (-0.095, 0.095):
    x = RX + lx
    capsule(f'thigh{lx}', (x, -0.33, 0.83), (x, 0.20, 0.87), 0.082, M['trousers'])
    capsule(f'shin{lx}', (x, 0.22, 0.86), (x, 0.38, 0.45), 0.062, M['trousers'])
    box(f'shoe{lx}', (0.10, 0.25, 0.09), (x, 0.47, FLOOR + 0.06), M['shoes'], bevel=0.035, seg=4)
capsule('torso', (RX, -0.43, 0.86), (RX, -0.50, 1.24), 0.15, M['top'])

# tablet on the lap, tilted to face the eye
TC = Vector((RX, 0.08, 0.985))
TILT = -47.8
tn = Vector((0, -math.cos(rad(-TILT)), math.sin(rad(-TILT))))
box('tablet', (0.262, 0.011, 0.182), TC, M['device'], rot=(TILT, 0, 0), bevel=0.007, seg=3)
plane('screen_tablet', 0.240, 0.160, TC + tn * 0.0063, TILT, M['screen'])

# ---------------------------------------------------------------- glass
for sx in (-1, 1):
    x = sx * 0.815
    v = [(x, -0.85, 1.0), (x, 1.22, 1.0), (x, 0.68, 1.79), (x, -0.85, 1.79)]
    poly(f'glass_side{sx}', v, [(0, 1, 2, 3)], M['glass'])
poly('glass_front', [(-0.78, 1.255, 0.945), (0.78, 1.255, 0.945), (0.78, 0.67, 1.81), (-0.78, 0.67, 1.81)], [(0, 1, 2, 3)], M['glass'])

empty('eye', (RX, -0.40, 1.50))

# ---------------------------------------------------------------- join + bake AO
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
bpy.ops.uv.smart_project(angle_limit=rad(66), island_margin=0.006)
bpy.ops.object.mode_set(mode='OBJECT')

SIZE = 2048
img = bpy.data.images.new('cabin_ao', SIZE, SIZE, alpha=False)
for m in cabin.data.materials:
    node = m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = img
    m.node_tree.nodes.active = node

for o in EXTRA:
    if o.type == 'MESH':
        o.hide_render = True   # glass/screens must not occlude the AO rays

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get('AO_SAMPLES', '96'))
if scene.world is None:
    scene.world = bpy.data.worlds.new('World')
scene.world.light_settings.distance = 0.55
bpy.ops.object.select_all(action='DESELECT')
cabin.select_set(True)
bpy.context.view_layer.objects.active = cabin
bpy.ops.object.bake(type='AO', margin=8)
img.filepath_raw = os.path.join(OUT, 'cabin-pod-ao.png')
img.file_format = 'PNG'
img.save()

for m in cabin.data.materials:
    for node in [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE']:
        m.node_tree.nodes.remove(node)
for o in EXTRA:
    if o.type == 'MESH':
        o.hide_render = False

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, 'cabin-pod.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
print('DONE triangles~', tris)
