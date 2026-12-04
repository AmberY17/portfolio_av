"""Rides 2–6 cabins, one GLB + baked AO map each.

Run:  tools/bpyenv/bin/python tools/blender/cabins.py tools/out [ride ...]
Writes cabin-<ride>.glb and cabin-<ride>-ao.png for each ride (2..6). Then ship:
  npx gltf-transform meshopt tools/out/cabin-N.glb public/models/cabin-N.glb
  python3 -c "from PIL import Image; Image.open('tools/out/cabin-N-ao.png').convert('L').save('public/models/cabin-N-ao.webp', quality=80)"
Layouts match the easter-egg anchors in src/tour/eggs.ts (LAYOUT), given there in three.js
coordinates; v3() converts. Blender: +X right, +Y forward, +Z up.
"""
import math
import os
import sys
import bpy  # noqa: F401  (loads mathutils)
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from cablib import (reset, v3, materials, box, span, tube, capsule, sphere, glass, device, empty,
                    part, Frame, seat, rider, bake_export, rad)

args = [a for a in sys.argv[1:] if not a.endswith('.py')]
OUT = args[0] if args else 'tools/out'
WHICH = [int(a) for a in args[1:]] or [2, 3, 4, 5, 6]


def minus(a, b, cuts):
    """[a, b] minus the (lo, hi) cuts, as a list of intervals."""
    out = [(a, b)]
    for lo, hi in cuts:
        nxt = []
        for x, y in out:
            if hi <= x or lo >= y:
                nxt.append((x, y))
                continue
            if lo > x:
                nxt.append((x, lo))
            if hi < y:
                nxt.append((hi, y))
        out = nxt
    return [(x, y) for x, y in out if y - x > 0.02]


def shell(M, hw, y0, y1, floor, roof, belt, wins, doors=None, front='glass', rear='wall', glass_roof=False, t=0.06):
    """Floor, walls with window openings, pillars, roof. wins: {side: [(a, b, glass?)]} along Y.
    doors: {side: [(a, b)]} leave a full-height gap (the door is built separately)."""
    doors = doors or {}
    span('floor', (-hw - t, y0, floor - 0.06), (hw + t, y1, floor), M['floor'], bevel=0.01)
    for s in (-1, 1):
        x0, x1 = sorted((s * hw, s * (hw + t)))
        dcut = doors.get(s, [])
        for k, (a, b) in enumerate(minus(y0, y1, dcut)):
            span(f'wlow{s}{k}', (x0, a, floor), (x1, b, floor + 0.26), M['door_low'], bevel=0.015)
            span(f'wmid{s}{k}', (x0 - s * 0.004, a, floor + 0.26), (x1, b, belt - 0.03), M['fabric'], bevel=0.015)
            span(f'ledge{s}{k}', (x0 - s * 0.03 if s > 0 else x0, a, belt - 0.035), (x1 if s > 0 else x1 + 0.03, b, belt), M['trim'], bevel=0.012)
        # above the belt: pillars at every opening edge, solid panels where there is no window
        cuts = [(a, b) for a, b, _ in wins.get(s, [])] + dcut
        for k, (a, b) in enumerate(minus(y0, y1, cuts)):
            span(f'wup{s}{k}', (x0, a, belt), (x1, b, roof), M['trim'], bevel=0.015)
        # one pillar per opening edge; edges closer than 15 cm share a wider pillar
        edges = sorted(y for c in cuts for y in c if y0 + 0.05 < y < y1 - 0.05)
        groups = []
        for y in edges:
            if groups and y - groups[-1][-1] < 0.15:
                groups[-1].append(y)
            else:
                groups.append([y])
        for k, gr in enumerate(groups):
            lo, hi = gr[0] - 0.045, gr[-1] + 0.045
            box(f'pillar{s}{k}', (t + 0.01, hi - lo, roof - belt), (s * (hw + t / 2), (lo + hi) / 2, (roof + belt) / 2), M['trim'], bevel=0.02)
        for k, (a, b, g) in enumerate(wins.get(s, [])):
            if g:
                x = s * (hw + t / 2)
                glass(f'glass{s}{k}', (x, a, belt), (x, b, belt), (x, b, roof - 0.02), (x, a, roof - 0.02), M['glass'])
        tube(f'rail{s}', (s * (hw - 0.01), y0 + 0.05, roof - 0.04), (s * (hw - 0.01), y1 - 0.05, roof - 0.04), 0.04, M['trim'])
        # soft light strip along the ceiling edge
        span(f'strip{s}', (s * (hw - 0.07) - 0.006, y0 + 0.4, roof - 0.075), (s * (hw - 0.07) + 0.006, y1 - 0.4, roof - 0.067), M['glow'], bevel=0, bake=False)
    for name, y, kind, d in (('front', y1, front, 1), ('rear', y0, rear, -1)):
        ya, yb = sorted((y, y + d * t))
        span(f'{name}low', (-hw - t, ya, floor), (hw + t, yb, belt), M['door_low' if name == 'front' else 'fabric'], bevel=0.015)
        span(f'{name}ledge', (-hw, ya - (0.03 if d > 0 else 0), belt - 0.035), (hw, yb + (0.03 if d < 0 else 0), belt), M['trim'], bevel=0.012)
        if kind == 'glass':
            yy = y + d * t / 2
            glass(f'glass_{name}', (-hw, yy, belt), (hw, yy, belt), (hw, yy, roof - 0.02), (-hw, yy, roof - 0.02), M['glass'])
            tube(f'header_{name}', (-hw, y, roof - 0.04), (hw, y, roof - 0.04), 0.045, M['trim'])
        else:
            span(f'{name}up', (-hw - t, ya, belt), (hw + t, yb, roof), M['trim'], bevel=0.015)
    if glass_roof:
        for k, y in enumerate((y0 + 0.08, (y0 + y1) / 2, y1 - 0.08)):
            span(f'roofbar{k}', (-hw - t, y - 0.07, roof), (hw + t, y + 0.07, roof + 0.06), M['trim'], bevel=0.015)
        for s in (-1, 1):
            span(f'roofside{s}', (s * (hw + t) - 0.12, y0, roof) if s > 0 else (-hw - t, y0, roof), (s * (hw + t), y1, roof + 0.06) if s > 0 else (-hw - t + 0.12, y1, roof + 0.06), M['trim'], bevel=0.015)
        glass('glass_roof', (-hw, y0, roof + 0.03), (hw, y0, roof + 0.03), (hw, y1, roof + 0.03), (-hw, y1, roof + 0.03), M['glass'])
    else:
        span('headliner', (-hw - t, y0, roof), (hw + t, y1, roof + 0.05), M['trim'], bevel=0.02)


def downlights(M, ys, xs, z):
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            sphere(f'dl{i}{j}', 0.035, (x, y, z), M['glow'], scale=(1, 1, 0.25), bake=False)


def eye(p):
    empty('eye', p)
    return p


# ---------------------------------------------------------------- ride 2: Ford shuttle
def ride2(M):
    """Low-floor shuttle. The rider faces backward; door and ramp on the right behind them."""
    hw, y0, y1, floor, roof, belt = 1.0, -2.1, 2.3, 0.32, 2.15, 0.95
    D = (-1.05, 0.05)                       # door opening (three z -0.05..1.05)
    shell(M, hw, y0, y1, floor, roof, belt,
          {-1: [(-2.0, -0.85, True), (-0.75, 0.95, True), (1.05, 2.2, True)],
           1: [(-2.0, -1.15, True), (0.15, 1.05, True), (1.15, 2.2, True)]},
          doors={1: [D]}, front='glass', rear='glass')
    E = eye(v3(-0.45, 1.45, -0.55))
    hz = 0.63
    for x in (-0.45, 0.45):
        seat(f'seat{x}', Frame((x, 0.42, 0), 180), hz, floor, M)
    rider(Frame((-0.45, 0.42, 0), 180), hz, floor, M)
    # rear bench facing forward, low back so the rear window stays clear
    span('rbench_base', (-0.95, y0 + 0.06, floor), (0.95, y0 + 0.62, 0.48), M['dark'], bevel=0.03)
    for k, x in enumerate((-0.62, 0, 0.62)):
        box(f'rbench{k}', (0.6, 0.55, 0.12), (x, y0 + 0.36, 0.54), M['leather'], bevel=0.05, seg=5)
        box(f'rback{k}', (0.6, 0.12, 0.42), (x, y0 + 0.14, 0.82), M['leather'], rot=(8, 0, 0), bevel=0.05, seg=5)
    # fold-out table on a pedestal
    box('table', (1.4, 0.55, 0.04), v3(0, 0.86, 0.1), M['wood'], bevel=0.018, seg=4)
    tube('table_leg', (0, -0.1, floor), (0, -0.1, 0.84), 0.035, M['metal'])
    tube('table_foot', (0, -0.1, floor), (0, -0.1, floor + 0.02), 0.16, M['dark'], verts=28)
    # booking calendar on a clipboard (the card)
    device('main', 0.32, 0.22, v3(-0.42, 0.98, 0.18), E, M, depth=0.008, scr='paper', margin=0.014)
    box('pen', (0.012, 0.14, 0.012), (0.05, -0.05, 0.885), M['console'], rot=(0, 0, 30), bevel=0.005)
    box('cup', (0.07, 0.07, 0.1), (0.3, -0.2, 0.93), M['top'], bevel=0.03, seg=4)
    # status display hanging from the ceiling at the rear
    span('st_arm', (-0.02, y0 + 0.3, roof - 0.2), (0.02, y0 + 0.34, roof), M['metal'], bevel=0.005)
    device('status', 0.6, 0.096, (0, y0 + 0.3, roof - 0.27), E, M, depth=0.03)
    # grab poles at the door, overhead rails, stop buttons
    for y in (D[0] - 0.08, D[1] + 0.08):
        tube(f'pole{y}', (0.86, y, floor), (0.86, y, roof), 0.02, M['metal'], bake=False)
        box(f'stop{y}', (0.05, 0.05, 0.08), (0.84, y, 1.3), M['door_low'], bevel=0.012, bake=False)
        sphere(f'stopb{y}', 0.016, (0.84, y - 0.026, 1.3), M['glow'], bake=False)
    for x in (-0.55, 0.55):
        tube(f'orail{x}', (x, y0 + 0.4, roof - 0.16), (x, y1 - 0.6, roof - 0.16), 0.018, M['metal'], bake=False)
        for y in (y0 + 0.5, 0, y1 - 0.7):
            tube(f'ohang{x}{y}', (x, y, roof - 0.16), (x, y, roof), 0.01, M['metal'], bake=False)
    downlights(M, (-1.4, -0.3, 0.9), (0,), roof - 0.005)
    # door + ramp (moving parts)
    a, b = D
    dp = [span('d_low', (0.99, a, floor), (1.05, b, belt), M['door_low'], bevel=0.015),
          span('d_ledge', (0.97, a, belt - 0.03), (1.05, b, belt), M['trim'], bevel=0.01),
          span('d_top', (0.99, a, roof - 0.12), (1.05, b, roof), M['trim'], bevel=0.015),
          span('d_post0', (0.99, a, belt), (1.05, a + 0.06, roof), M['trim'], bevel=0.01),
          span('d_post1', (0.99, b - 0.06, belt), (1.05, b, roof), M['trim'], bevel=0.01),
          span('d_mid', (0.99, (a + b) / 2 - 0.02, belt), (1.05, (a + b) / 2 + 0.02, roof), M['trim'], bevel=0.008),
          span('d_handle', (0.96, a + 0.12, 1.0), (0.99, a + 0.16, 1.25), M['metal'], bevel=0.008),
          glass('d_glass', (1.02, a + 0.05, belt), (1.02, b - 0.05, belt), (1.02, b - 0.05, roof - 0.12), (1.02, a + 0.05, roof - 0.12), M['glass'])]
    part('part_door', dp, Vector((1.02, (a + b) / 2, floor)))
    rp = [span('r_plate', (0.08, a + 0.05, floor - 0.1), (0.98, b - 0.05, floor - 0.07), M['dark'], bevel=0.008),
          span('r_edge', (0.93, a + 0.05, floor - 0.1), (0.98, b - 0.05, floor - 0.068), M['strap'], bevel=0.004)]
    part('part_ramp', rp, Vector((0.08, (a + b) / 2, floor - 0.085)))


# ---------------------------------------------------------------- ride 3: Arctic Wolf glass-roof lounger
def ride3(M):
    """Reclined seats under a glass roof; the dashboard tablet sits on a swing arm."""
    hw, y0, y1, floor, roof, belt = 0.85, -1.8, 1.6, 0.30, 1.6, 0.82
    shell(M, hw, y0, y1, floor, roof, belt,
          {-1: [(-1.7, -0.1, True), (-0.04, 1.48, False)],      # left front: egg window (fog)
           1: [(-1.7, -0.1, True), (0.0, 1.5, True)]},
          front='glass', rear='wall', glass_roof=True)
    R = 50                                       # recline from vertical
    d = Vector((0, -math.sin(rad(R)), math.cos(rad(R))))    # up the backrest
    n = Vector((0, math.cos(rad(R)), math.sin(rad(R))))     # out of the backrest
    for x in (-0.4, 0.4):
        H = Vector((x, -0.12, 0.6))              # hip on the cushion
        box(f'lbase{x}', (0.46, 0.9, 0.22), (x, -0.05, floor + 0.11), M['dark'], bevel=0.03)
        box(f'lpan{x}', (0.56, 0.62, 0.12), (x, 0.02, 0.53), M['leather'], rot=(6, 0, 0), bevel=0.05, seg=5)
        bc = H + d * 0.42 - n * 0.13
        box(f'lback{x}', (0.56, 0.12, 0.98), bc, M['leather'], rot=(R, 0, 0), bevel=0.05, seg=5)
        box(f'lpillow{x}', (0.36, 0.1, 0.16), H + d * 0.66 - n * 0.02, M['fabric'], rot=(R, 0, 0), bevel=0.045, seg=5)
        box(f'lleg{x}', (0.56, 0.56, 0.1), (x, 0.58, 0.46), M['leather'], rot=(-14, 0, 0), bevel=0.045, seg=5)
        box(f'lfoot{x}', (0.4, 0.3, 0.2), (x, 0.62, floor + 0.08), M['dark'], bevel=0.03)
        for s in (-1, 1):
            box(f'larm{x}{s}', (0.07, 0.6, 0.08), (x + s * 0.31, -0.18, 0.7), M['leather'], rot=(10, 0, 0), bevel=0.03, seg=4)
    # the rider, lying back: torso along the backrest, legs on the leg rest
    x = -0.4
    H = Vector((x, -0.12, 0.62 + 0.05))
    S = H + d * 0.44
    capsule('torso', H + n * 0.08, S + n * 0.08, 0.15, M['top'])
    for lx in (-0.095, 0.095):
        K = Vector((x + lx, 0.3, 0.66))
        F = Vector((x + lx, 0.78, 0.55))
        capsule(f'thigh{lx}', Vector((x + lx, -0.08, 0.66)), K, 0.082, M['trousers'])
        capsule(f'shin{lx}', K, F, 0.062, M['trousers'])
        box(f'shoe{lx}', (0.1, 0.09, 0.22), (x + lx, 0.86, 0.66), M['shoes'], rot=(-10, 0, 0), bevel=0.035, seg=4)
    E = eye(S + d * 0.2 + n * 0.17)
    # centre console with a swing arm to the tablet
    box('console', (0.17, 1.1, 0.3), (0, -0.05, floor + 0.15), M['console'], bevel=0.03)
    box('consoletop', (0.19, 1.12, 0.03), (0, -0.05, floor + 0.315), M['leather'], bevel=0.012)
    T = v3(-0.4, 1.07, 0.1)
    tube('arm0', (0, -0.2, floor + 0.3), (-0.06, -0.12, 0.95), 0.02, M['metal'])
    tube('arm1', (-0.06, -0.12, 0.95), (T.x + 0.05, T.y + 0.07, T.z - 0.03), 0.016, M['metal'])
    sphere('armjoint', 0.026, (-0.06, -0.12, 0.95), M['metal'])
    device('main', 0.26, 0.17, T, E, M)
    # dash ledge at the windshield (radio and status sit on it)
    span('dash', (-hw, 1.28, belt - 0.12), (hw, y1, belt + 0.002), M['wood'], bevel=0.03)
    span('dashface', (-hw, 1.26, floor), (hw, 1.3, belt - 0.12), M['door_low'], bevel=0.015)
    span('st_arm', (-0.02, y1 - 0.1, roof - 0.12), (0.02, y1 - 0.06, roof), M['metal'], bevel=0.005)
    device('status', 0.46, 0.074, (0, y1 - 0.08, roof - 0.17), E, M, depth=0.02)
    span('footstrip', (-hw + 0.05, 1.255, floor + 0.08), (hw - 0.05, 1.262, floor + 0.09), M['glow'], bevel=0, bake=False)


# ---------------------------------------------------------------- ride 4: 1Password facing seats
BLOCKS = ['#E4572E', '#D9A066', '#243B4A', '#F6E7D2', '#7A4E3A']


def ride4(M):
    """Back row of a people mover: facing seats, a table with a block build, a wheelchair bay."""
    hw, y0, y1, floor, roof, belt = 1.05, -1.9, 2.0, 0.28, 2.1, 0.95
    shell(M, hw, y0, y1, floor, roof, belt,
          {-1: [(-1.78, -0.05, False), (0.05, 1.9, True)],      # left rear: egg window (rolls down)
           1: [(-1.8, -0.62, True), (-0.52, 0.55, True), (0.65, 1.9, True)]},
          front='glass', rear='wall')
    E = eye(v3(-0.4, 1.42, 1.12))
    hz = 0.6
    seat('seat_r', Frame((-0.4, -0.99, 0), 0), hz, floor, M)
    rider(Frame((-0.4, -0.99, 0), 0), hz, floor, M)
    for x in (-0.4, 0.4):
        seat(f'seat_f{x}', Frame((x, 0.95, 0), 180), hz, floor, M)
    # table
    box('table', (1.2, 0.5, 0.045), (0, -0.2, 0.7575), M['wood'], bevel=0.018, seg=4)
    tube('table_leg', (0, -0.2, floor), (0, -0.2, 0.74), 0.035, M['metal'])
    tube('table_foot', (0, -0.2, floor), (0, -0.2, floor + 0.02), 0.16, M['dark'], verts=28)
    # the block build: a little stepped tower plus a few loose pieces
    bm = [M[f'b{i}'] for i in range(5)]
    k = 0
    for row, cols in enumerate(((0, 1, 2), (0.5, 1.5), (1,))):
        for c in cols:
            box(f'blk{k}', (0.08, 0.08, 0.06), (0.17 + c * 0.085, -0.08, 0.81 + row * 0.061), bm[k % 5], bevel=0.008, seg=2)
            k += 1
    for j, (bx, by, rz) in enumerate(((0.08, -0.33, 20), (0.22, -0.4, -12), (0.5, -0.1, 35))):
        box(f'loose{j}', (0.08, 0.08, 0.06), (bx, by, 0.81), bm[(j + 2) % 5], rot=(0, 0, rz), bevel=0.008, seg=2)
    # the card on a small tablet stand
    S = v3(-0.3, 0.9, 0.25)
    device('main', 0.30, 0.20, S, E, M)
    span('stand', (S.x - 0.05, S.y + 0.02, 0.78), (S.x + 0.05, S.y + 0.1, 0.84), M['dark'], bevel=0.01)
    # status hanging over the windshield
    span('st_arm', (-0.02, 1.83, roof - 0.15), (0.02, 1.87, roof), M['metal'], bevel=0.005)
    device('status', 0.7, 0.112, (0, 1.85, roof - 0.25), E, M, depth=0.03)
    # wheelchair bay (right rear): marked floor, tie-down tracks, grab rail, fold-up seat
    span('bay', (0.18, -1.8, floor), (0.98, -0.62, floor + 0.006), M['bay'], bevel=0)
    tube('bay_wheel', (0.58, -1.3, floor + 0.008), (0.58, -1.3, floor + 0.01), 0.13, M['top'], verts=32, caps=True)
    tube('bay_wheel_in', (0.58, -1.3, floor + 0.009), (0.58, -1.3, floor + 0.012), 0.1, M['bay'], verts=32, caps=True)
    sphere('bay_head', 0.05, (0.6, -0.94, floor + 0.01), M['top'], scale=(1, 1, 0.1))
    span('bay_back', (0.56, -1.2, floor + 0.006), (0.6, -0.98, floor + 0.012), M['top'], bevel=0)
    span('bay_seat', (0.6, -1.2, floor + 0.006), (0.78, -1.16, floor + 0.012), M['top'], bevel=0)
    for x in (0.28, 0.88):
        span(f'track{x}', (x - 0.025, -1.78, floor), (x + 0.025, -0.64, floor + 0.015), M['metal'], bevel=0.004)
        for y in (-1.7, -0.72):
            box(f'tie{x}{y}', (0.06, 0.08, 0.05), (x, y, floor + 0.04), M['dark'], bevel=0.01)
            box(f'strap{x}{y}', (0.03, 0.14, 0.006), (x, y + (0.1 if y < -1 else -0.1), floor + 0.02), M['strap'], bevel=0)
    tube('bay_rail', (0.98, -1.7, 0.85), (0.98, -0.72, 0.85), 0.018, M['metal'], bake=False)
    for y in (-1.7, -0.72):
        tube(f'bay_railpost{y}', (0.98, y, 0.85), (1.04, y, 0.85), 0.014, M['metal'], bake=False)
    box('foldseat', (0.44, 0.07, 0.46), (0.98, -1.2, 0.72), M['leather'], rot=(0, 0, 90), bevel=0.03, seg=4)
    # right door (closed): seams and a handle on the lower wall
    for y in (-0.52, 0.55):
        span(f'door_seam{y}', (1.045 - 0.052, y - 0.006, floor + 0.02), (1.045 - 0.048, y + 0.006, belt - 0.04), M['dark'], bevel=0)
    span('door_handle', (0.96, 0.32, 0.86), (0.99, 0.46, 0.89), M['metal'], bevel=0.008)
    downlights(M, (-1.2, 0.2, 1.4), (-0.45, 0.45), roof - 0.005)


# ---------------------------------------------------------------- ride 5: 1Password II side lounge
def ride5(M):
    """Side-facing lounge: bench on the left wall, side table with laptop and lunch, shelf with an award."""
    hw, y0, y1, floor, roof, belt = 1.05, -2.0, 2.0, 0.30, 2.1, 0.95
    shell(M, hw, y0, y1, floor, roof, belt,
          {-1: [(-1.9, -0.1, True), (0.1, 1.9, True)],
           1: [(-1.25, 1.88, True)]},
          front='glass', rear='wall')
    E = eye(v3(-0.75, 1.45, 0))
    hz = 0.58
    span('bench_base', (-1.0, -1.32, floor), (-0.36, 1.32, hz - 0.065), M['dark'], bevel=0.03)
    for k, (a, b) in enumerate(((-1.3, -0.44), (-0.43, 0.43), (0.44, 1.3))):
        box(f'bcush{k}', (0.64, b - a, 0.13), (-0.66, (a + b) / 2, hz), M['leather'], bevel=0.05, seg=5)
        box(f'bback{k}', (0.13, b - a, 0.7), (-0.96, (a + b) / 2, hz + 0.065 + 0.33), M['leather'], rot=(0, -10, 0), bevel=0.05, seg=5)
    for y in (-1.36, 1.36):
        box(f'barm{y}', (0.66, 0.08, 0.3), (-0.68, y, hz + 0.08), M['wood'], bevel=0.03)
    box('pillow', (0.12, 0.36, 0.3), (-0.84, -0.85, hz + 0.26), M['fabric'], rot=(0, -14, 8), bevel=0.05, seg=5)
    rider(Frame((-0.62, 0, 0), -90), hz, floor, M, knee=0.02)
    # side table on two legs at the far end, clear of the rider's feet
    span('table', (-0.325, -0.45, 0.74), (0.225, 0.45, 0.78), M['wood'], bevel=0.015)
    for y in (-0.4, 0.4):
        tube(f'tleg{y}', (0.19, y, floor), (0.19, y, 0.74), 0.022, M['metal'])
    span('tfoot', (0.16, -0.42, floor), (0.22, 0.42, floor + 0.025), M['metal'], bevel=0.006)
    # laptop: base on the table, screen facing the rider
    L = v3(-0.05, 0.88, 0.12)
    device('main', 0.30, 0.19, L, E, M, depth=0.008, margin=0.012)
    box('lap_base', (0.22, 0.33, 0.014), (L.x - 0.175, L.y, 0.787), M['device'], rot=(0, 0, 0), bevel=0.005)
    # lunch box (slides on hard braking)
    lp = [box('lunch', (0.18, 0.14, 0.055), v3(-0.02, 0.8075, -0.3), M['lunch'], bevel=0.012, seg=3),
          box('lunch_lid', (0.185, 0.145, 0.018), v3(-0.02, 0.844, -0.3), M['b2'], bevel=0.006),
          box('lunch_band', (0.03, 0.15, 0.08), v3(-0.02, 0.82, -0.3), M['b0'], bevel=0.004)]
    part('part_lunch', lp, v3(-0.02, 0.78, -0.3))
    # right wall: shelf with the award, a framed print, the large-text status
    span('shelf', (0.9, -1.15, 0.94), (hw, -0.08, 0.97), M['wood'], bevel=0.008)
    for y in (-1.05, -0.18):
        span(f'shelfbr{y}', (1.0, y - 0.015, 0.86), (hw, y + 0.015, 0.94), M['metal'], bevel=0.004)
    A = v3(0.95, 1.0, 0.6)
    box('award_base', (0.1, 0.08, 0.035), (A.x, A.y, 0.988), M['wood'], bevel=0.008)
    box('award', (0.055, 0.03, 0.17), (A.x, A.y, 1.09), M['award'], rot=(0, 0, 0), bevel=0.012, seg=2)
    box('award_plate', (0.002, 0.05, 0.016), (A.x - 0.041, A.y, 0.988), M['metal'], bevel=0)
    span('print_frame', (1.035, -1.85, 1.15), (hw, -1.35, 1.75), M['dark'], bevel=0.006)
    span('print', (1.03, -1.81, 1.19), (1.036, -1.39, 1.71), M['paper'], bevel=0)
    for k, c in enumerate(('b0', 'b1', 'b2')):
        sphere(f'print_dot{k}', 0.07 - k * 0.012, (1.028, -1.7 + k * 0.13, 1.35 + (k % 2) * 0.14), M[c], scale=(0.05, 1, 1))
    # large-text status hanging from the ceiling in the rider's eyeline
    span('st_arm', (0.68, -0.02, 1.76), (0.72, 0.02, roof), M['metal'], bevel=0.005)
    device('status', 0.9, 0.144, (0.7, 0, 1.67), E, M, depth=0.03)
    span('rug', (-0.4, -1.0, floor), (0.6, 1.0, floor + 0.008), M['rug'], bevel=0.004)
    downlights(M, (-1.2, 0, 1.2), (0.3,), roof - 0.005)


# ---------------------------------------------------------------- ride 6: Lindy front row + exterior
def ride6(M):
    """Front row facing forward, sketchbook on the knees; the right door slides open at the end.
    Has an outer body, because the last shot steps outside and looks back at the car."""
    hw, y0, y1, floor, roof, belt = 0.85, -1.3, 1.4, 0.32, 1.75, 1.0
    D = (-0.75, 0.6)
    shell(M, hw, y0, y1, floor, roof, belt,
          {-1: [(-1.2, -0.8, True), (-0.7, 1.35, True)],
           1: [(-1.2, -0.85, True), (0.7, 1.35, True)]},
          doors={1: [D]}, front='glass', rear='wall')
    E = eye(v3(-0.38, 1.45, 0.35))
    hz = 0.63
    for x in (-0.38, 0.38):
        seat(f'seat{x}', Frame((x, -0.22, 0), 0), hz, floor, M)
    rider(Frame((-0.38, -0.22, 0), 0), hz, floor, M, knee=0.14)
    box('console', (0.17, 0.8, 0.32), (0, -0.1, floor + 0.16), M['console'], bevel=0.03)
    box('consoletop', (0.19, 0.82, 0.03), (0, -0.1, floor + 0.335), M['leather'], bevel=0.012)
    # dash: wood top, face for the glovebox lid (eggs hinge at y 0.992), footwell wall
    span('dash', (-hw, 1.0, 0.82), (hw, y1, 0.93), M['door_low'], bevel=0.03)
    span('dashtop', (-hw, 1.02, 0.925), (hw, y1, 0.943), M['wood'], bevel=0.012)
    span('glovehouse', (0.15, 1.0, 0.62), (0.66, 1.3, 0.83), M['door_low'], bevel=0.02)
    span('footwall', (-hw, 1.3, floor), (hw, 1.36, 0.83), M['door_low'], bevel=0.015)
    span('dashstrip', (-hw + 0.05, 0.996, 0.9), (0.1, 1.0, 0.908), M['glow'], bevel=0, bake=False)
    device('status', 0.45, 0.072, (0, 1.12, 1.01), E, M, depth=0.02)
    # sketchbook resting on the knees (the card)
    device('main', 0.30, 0.21, v3(-0.38, 0.96, -0.1), E, M, depth=0.012, scr='paper', margin=0.012)
    tube('pencil', (-0.2, 0.0, 0.93), (-0.12, 0.1, 0.94), 0.005, M['b1'], verts=8)
    # sliding door on the right
    a, b = D
    dp = [span('d_low', (hw, a, floor - 0.12), (hw + 0.07, b, belt), M['paint'], bevel=0.02),
          span('d_in', (hw - 0.02, a + 0.04, floor + 0.05), (hw, b - 0.04, belt - 0.04), M['fabric'], bevel=0.015),
          span('d_ledge', (hw - 0.03, a, belt - 0.03), (hw + 0.07, b, belt), M['trim'], bevel=0.01),
          span('d_top', (hw, a, roof - 0.08), (hw + 0.07, b, roof), M['paint'], bevel=0.015),
          span('d_post0', (hw, a, belt), (hw + 0.07, a + 0.06, roof), M['paint'], bevel=0.01),
          span('d_post1', (hw, b - 0.06, belt), (hw + 0.07, b, roof), M['paint'], bevel=0.01),
          span('d_handle', (hw - 0.05, b - 0.2, 0.9), (hw - 0.02, b - 0.1, 0.93), M['metal'], bevel=0.008),
          glass('d_glass', (hw + 0.035, a + 0.05, belt), (hw + 0.035, b - 0.05, belt), (hw + 0.035, b - 0.05, roof - 0.08), (hw + 0.035, a + 0.05, roof - 0.08), M['glass'])]
    part('part_door', dp, Vector((hw + 0.035, (a + b) / 2, floor)))
    # ---- outer body
    o = hw + 0.06
    for s in (-1, 1):
        cuts = [D] if s > 0 else []
        for k, (ya, yb) in enumerate(minus(y0 - 0.3, y1 + 0.75, cuts)):
            span(f'skin{s}{k}', (min(s * o, s * (o + 0.025)), ya, 0.58), (max(s * o, s * (o + 0.025)), yb, belt), M['paint'], bevel=0.02)
        span(f'sill{s}', (min(s * o, s * (o + 0.03)), y0 + 0.57, 0.2), (max(s * o, s * (o + 0.03)), y1, 0.58), M['body_dark'], bevel=0.02)
        for k, y in enumerate((y0 + 0.2, y1 + 0.35)):
            # wheels sit outboard of the cabin walls so they never show inside
            tube(f'tyre{s}{k}', (s * (o - 0.04), y, 0.33), (s * (o + 0.16), y, 0.33), 0.33, M['tyre'], verts=32)
            tube(f'hub{s}{k}', (s * (o + 0.16), y, 0.33), (s * (o + 0.17), y, 0.33), 0.19, M['metal'], verts=24)
            span(f'arch{s}{k}', (min(s * (o - 0.02), s * (o + 0.19)), y - 0.4, 0.64), (max(s * (o - 0.02), s * (o + 0.19)), y + 0.4, 0.72), M['body_dark'], bevel=0.02)
        span(f'mirror{s}', (min(s * o, s * (o + 0.14)), y1 - 0.1, 1.08), (max(s * o, s * (o + 0.14)), y1 - 0.02, 1.18), M['paint'], bevel=0.025)
    span('roofskin', (-o - 0.02, y0 - 0.05, roof + 0.05), (o + 0.02, y1 + 0.05, roof + 0.1), M['paint'], bevel=0.04, seg=4)
    span('hood', (-o - 0.02, y1 + 0.062, 0.58), (o + 0.02, y1 + 0.75, belt - 0.04), M['paint'], bevel=0.08, seg=5)
    span('nose_low', (-hw, y1 + 0.062, 0.25), (hw, y1 + 0.62, 0.66), M['body_dark'], bevel=0.02)
    span('bumper_f', (-o, y1 + 0.6, 0.2), (o, y1 + 0.8, 0.6), M['body_dark'], bevel=0.06, seg=4)
    span('bumper_r', (-o, y0 - 0.32, 0.2), (o, y0 - 0.1, 0.62), M['body_dark'], bevel=0.06, seg=4)
    span('tail', (-o - 0.02, y0 - 0.32, 0.58), (o + 0.02, y0 - 0.062, roof + 0.06), M['paint'], bevel=0.06, seg=4)
    span('belly', (-o, y0 - 0.1, 0.18), (o, y1 + 0.6, 0.3), M['body_dark'], bevel=0.02)
    for s in (-1, 1):
        span(f'lamp_f{s}', (s * 0.55 - 0.18, y1 + 0.74, 0.74), (s * 0.55 + 0.18, y1 + 0.765, 0.8), M['glow'], bevel=0.01, bake=False)
        span(f'lamp_r{s}', (s * 0.55 - 0.2, y0 - 0.335, 0.9), (s * 0.55 + 0.2, y0 - 0.31, 0.96), M['tail'], bevel=0.01, bake=False)


EXTRAS = {
    'b0': BLOCKS[0], 'b1': BLOCKS[1], 'b2': BLOCKS[2], 'b3': BLOCKS[3], 'b4': BLOCKS[4],
    'bay': ('#3d6a8a', 0.7), 'strap': ('#e0b23a', 0.8), 'lunch': ('#D9A066', 0.6),
    'award': ('#E4572E', 0.35, 0.5), 'rug': ('#5b4a3e', 1.0),
    'paint': ('#d6633f', 0.35), 'body_dark': ('#2a2725', 0.7), 'tyre': ('#1a1a1a', 0.9),
    'tail': ('#c22a1a', 0.4, 0, '#ff3a20', 2.0),
}
BUILD = {2: ride2, 3: ride3, 4: ride4, 5: ride5, 6: ride6}
for r in WHICH:
    reset()
    M = materials(EXTRAS)
    BUILD[r](M)
    bake_export(f'cabin-{r}', OUT, size=int(os.environ.get('AO_SIZE', '1024')))
