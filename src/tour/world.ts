// The outside world: an invented route streamed in chunks along a path, plus traffic and road events.
import * as THREE from 'three';
import { Batch, KitBatch, T, BLOBS, mat, vehicleGeometry, personGeometry, CLOTH, type VehicleKind } from './geo';
import { rng, clamp, type Rng } from './util';

// ------------------------------------------------------------------ path
export interface Seg { len: number; k: number } // k = curvature (1/R); negative turns right

interface PathSeg extends Seg { s0: number; x0: number; z0: number; h0: number }
export interface Pose { x: number; z: number; h: number }

export class Path {
  segs: PathSeg[] = [];
  constructor(spec: Seg[]) {
    let x = 0, z = 0, h = 0, s = 0;
    for (const sg of [...spec, { len: 100000, k: 0 }]) {
      this.segs.push({ ...sg, s0: s, x0: x, z0: z, h0: h });
      const e = this.raw(this.segs[this.segs.length - 1], sg.len);
      x = e.x; z = e.z; h = e.h; s += sg.len;
    }
  }
  private raw(g: PathSeg, u: number): Pose {
    if (g.k === 0) return { x: g.x0 - Math.sin(g.h0) * u, z: g.z0 - Math.cos(g.h0) * u, h: g.h0 };
    const h = g.h0 + g.k * u;
    return { x: g.x0 + (Math.cos(h) - Math.cos(g.h0)) / g.k, z: g.z0 - (Math.sin(h) - Math.sin(g.h0)) / g.k, h };
  }
  seg(s: number) {
    let i = 0;
    while (i < this.segs.length - 1 && this.segs[i + 1].s0 <= s) i++;
    return this.segs[i];
  }
  at(s: number, d = 0): Pose {
    const g = this.seg(Math.max(0, s));
    const p = this.raw(g, Math.max(0, s) - g.s0);
    if (s < 0) { p.x += -Math.sin(p.h) * s; p.z += -Math.cos(p.h) * s; }
    p.x += Math.cos(p.h) * d;
    p.z += -Math.sin(p.h) * d;
    return p;
  }
  k(s: number) { return this.seg(Math.max(0, s)).k; }
  /** World matrix of a frame on the path: local -Z along the road, +X to the right. */
  frame(s: number, d = 0, y = 0, yaw = 0) {
    const p = this.at(s, d);
    return mat(p.x, y, p.z, p.h + yaw);
  }
}

// ------------------------------------------------------------------ scene description
export type Kind = 'city' | 'suburb' | 'forest' | 'coast' | 'bridge' | 'downtown';

export interface SceneSpec {
  kind: Kind;
  grey: boolean;
  seed: number;
  path: Seg[];
  lane: number;          // lateral offset of our lane (right of centre)
  roadHalf: number;
  gaps: [number, number][]; // no roadside buildings (intersections, plazas)
  crossings: number[];   // zebra crossings at these s
  intersections: number[];
  tunnel?: [number, number];
  clear?: [number, number]; // no parked cars here (our own spot, the landing camera)
  bannerAt?: number;
}

const PAL = {
  facade: ['#F6E7D2', '#ecd7b8', '#D9A066', '#c98a5c', '#b5714f', '#7A4E3A', '#e8cfae', '#d7b38c', '#9c6a4e', '#efe0c8'],
  trim: ['#fbf3e6', '#e9dcc7', '#5c3d2e', '#243B4A'],
  awning: ['#E4572E', '#243B4A', '#D9A066', '#5f7f4a', '#7A4E3A', '#F6E7D2'],
  cars: ['#E4572E', '#243B4A', '#F6E7D2', '#7A4E3A', '#D9A066', '#8a9aa0', '#e9e4dc', '#2b2b2b', '#5f7f4a', '#b9b2a8'],
  green: ['#4f7a3a', '#5e8a40', '#3f6b35', '#6b8f3f', '#557f3c'],
  produce: ['#c8402e', '#e58a3a', '#e8c35a', '#7a9a42', '#a8382c', '#f0a64a'],
};
const GREY = { ground: '#b5ada2', road: '#77716b', walk: '#c9c1b6', bld: ['#c8c0b5', '#bdb4a8', '#d2cbc1', '#b3aa9e'], tree: '#9fa58f', dark: '#6d665f' };

// ------------------------------------------------------------------ materials (shared)
export const MATS = {
  solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.35 }),
  lit: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  kit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 }),
  water: new THREE.MeshStandardMaterial({ color: '#2f5a6b', roughness: 0.12, metalness: 0.1 }),
};

// ------------------------------------------------------------------ ribbons
function ribbon(b: Batch, path: Path, s0: number, s1: number, d0: number, d1: number, y0: number, y1: number, color: string, step = 2) {
  const pos: number[] = [];
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, c = s0 + ((s1 - s0) * (i + 1)) / n;
    const lim = (s: number, d: number) => {
      const k = path.k(s);
      if (k !== 0 && Math.sign(d) === -Math.sign(k)) return Math.sign(d) * Math.min(Math.abs(d), 0.9 / Math.abs(k));
      return d;
    };
    const p = (s: number, d: number, y: number) => { const q = path.at(s, lim(s, d)); return [q.x, y, q.z]; };
    const A = p(a, d0, y0), B = p(a, d1, y1), C = p(c, d0, y0), D = p(c, d1, y1);
    // a horizontal band (y0 == y1) or a vertical wall (d0 == d1)
    pos.push(...A, ...B, ...C, ...C, ...B, ...D);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // make sure horizontal bands face up
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  if (y0 === y1 && nrm.getY(0) < 0) {
    const p2 = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p2.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const t = p2.getComponent(i + 1, k); p2.setComponent(i + 1, k, p2.getComponent(i + 2, k)); p2.setComponent(i + 2, k, t);
      }
    }
    g.computeVertexNormals();
  }
  b.add(g, new THREE.Matrix4(), color);
}

function dashes(b: Batch, path: Path, s0: number, s1: number, d: number, w: number, on: number, off: number, color: string) {
  const start = Math.ceil(s0 / (on + off)) * (on + off);
  for (let s = start; s < s1; s += on + off) ribbon(b, path, s, Math.min(s + on, s1), d - w / 2, d + w / 2, 0.012, 0.012, color, on);
}

const inGap = (spec: SceneSpec, s: number, pad = 0) => spec.gaps.some(([a, c]) => s > a - pad && s < c + pad);

// ------------------------------------------------------------------ city pieces
function building(b: Batch, gl: Batch, lit: Batch, P: THREE.Matrix4, sd: number, w: number, floors: number, r: Rng, grey: boolean, depth = 10) {
  const H = floors * 3.2 + 1.0;
  const facade = grey ? r.pick(GREY.bld) : r.pick(PAL.facade);
  const trim = grey ? GREY.walk : r.pick(PAL.trim);
  b.box(mat((sd * depth) / 2, H / 2, 0, 0, depth, H, w - 0.12), facade, P);
  if (grey) return;
  // shopfront, fascia, awning
  gl.box(mat(-sd * 0.02, 1.5, 0, 0, 0.06, 2.3, w * 0.78), '#33424c', P);
  b.box(mat(-sd * 0.06, 2.95, 0, 0, 0.12, 0.45, w * 0.92), trim, P);
  if (r.chance(0.75)) b.box(mat(-sd * 0.72, 2.85, 0, 0, 1.45, 0.06, w * 0.82, 0, sd * 0.26), r.pick(PAL.awning), P);
  if (r.chance(0.5)) lit.box(mat(-sd * 0.06, 1.5, 0, 0, 0.01, 2.0, w * 0.7), '#ffcf8a', P);
  // upper windows
  const nW = Math.max(1, Math.floor((w - 0.8) / 2.1));
  const gap = w / nW;
  for (let f = 1; f < floors; f++) {
    const y = 3.2 * f + 1.7;
    for (let i = 0; i < nW; i++) {
      const z = -w / 2 + gap * (i + 0.5);
      gl.box(mat(-sd * 0.03, y, z, 0, 0.06, 1.45, 0.95), '#2c3a44', P);
      b.box(mat(-sd * 0.08, y - 0.8, z, 0, 0.16, 0.08, 1.12), trim, P);
      if (r.chance(0.35)) lit.box(mat(-sd * 0.065, y, z, 0, 0.01, 1.3, 0.82), r.chance(0.5) ? '#ffd59a' : '#ffbf73', P);
    }
  }
  b.box(mat(-sd * 0.12, H - 0.18, 0, 0, 0.5, 0.36, w + 0.04), trim, P);
}

function tree(b: Batch, P: THREE.Matrix4, r: Rng, grey: boolean, scale = 1) {
  const s = scale * r.range(0.85, 1.2);
  b.add(T.cyl, mat(0, 1.25 * s, 0, 0, 0.24 * s, 2.5 * s, 0.24 * s), grey ? GREY.dark : '#5a4334', P);
  const n = r.int(2, 3);
  for (let i = 0; i < n; i++) {
    b.add(r.pick(BLOBS), mat(r.range(-0.6, 0.6) * s, (3.3 + r.range(0, 1.1)) * s, r.range(-0.6, 0.6) * s, r.range(0, 6), 2.6 * s, 2.2 * s, 2.6 * s),
      grey ? GREY.tree : r.pick(PAL.green), P);
  }
}

function pine(b: Batch, P: THREE.Matrix4, r: Rng, grey: boolean) {
  const s = r.range(0.8, 1.5);
  b.add(T.cyl, mat(0, 1 * s, 0, 0, 0.25 * s, 2 * s, 0.25 * s), grey ? GREY.dark : '#4a3628', P);
  const g = grey ? GREY.tree : r.pick(['#3f6b35', '#355c2e', '#4f7a3a']);
  b.add(T.cone, mat(0, 4 * s, 0, 0, 3.4 * s, 5 * s, 3.4 * s), g, P);
  b.add(T.cone, mat(0, 6.2 * s, 0, 0, 2.4 * s, 3.8 * s, 2.4 * s), g, P);
}

function lamp(b: Batch, glow: Batch, P: THREE.Matrix4, sd: number) {
  b.add(T.cyl, mat(0, 2.8, 0, 0, 0.14, 5.6, 0.14), '#2f3a40', P);
  b.box(mat(-sd * 0.7, 5.55, 0, 0, 1.5, 0.08, 0.1), '#2f3a40', P);
  glow.box(mat(-sd * 1.35, 5.45, 0, 0, 0.6, 0.12, 0.3), '#fff2dc', P);
}

function stall(b: Batch, P: THREE.Matrix4, r: Rng) {
  const canopy = r.pick(['#F6E7D2', '#E4572E', '#D9A066', '#5f7f4a']);
  b.box(mat(0, 0.85, 0, 0, 0.9, 0.08, 2.3), '#a8784f', P);
  b.box(mat(0, 0.45, 0, 0, 0.8, 0.8, 2.1), '#7A4E3A', P);
  for (let i = 0; i < 3; i++) {
    const z = -0.7 + i * 0.7;
    b.box(mat(-0.05, 0.99, z, 0, 0.5, 0.2, 0.55), '#8a5a3c', P);
    const col = r.pick(PAL.produce);
    for (let k = 0; k < 6; k++) b.add(T.ico, mat(-0.05 + r.range(-0.18, 0.18), 1.12, z + r.range(-0.2, 0.2), 0, 0.16, 0.16, 0.16), col, P);
  }
  for (const z of [-1.1, 1.1]) for (const x of [-0.45, 0.45]) b.box(mat(x, 1.2, z, 0, 0.05, 2.4, 0.05), '#3b302a', P);
  b.box(mat(0, 2.42, 0, 0, 1.4, 0.06, 2.6, 0, 0.12), canopy, P);
}

// ------------------------------------------------------------------ chunk builder
export interface Chunk { group: THREE.Group; i: number }

export const CHUNK = 30;

/** Keep the line of sight from the red light to the billboard open (ride 6). */
const nearBanner = (spec: SceneSpec, s: number) => spec.bannerAt !== undefined && s > spec.bannerAt - 18 && s < spec.bannerAt + 6;

function buildChunk(spec: SceneSpec, path: Path, i: number): THREE.Group {
  const r = rng(spec.seed * 1000 + i + 7);
  const s0 = i * CHUNK, s1 = s0 + CHUNK;
  const b = new Batch(), gl = new Batch(), lit = new Batch(), glow = new Batch(), kb = new KitBatch();
  const grey = spec.grey;
  const RH = spec.roadHalf;
  const road = grey ? GREY.road : '#4b4744';
  const walk = grey ? GREY.walk : '#cdbca6';
  const kind = spec.kind;

  // --- ground + road
  const bridge = kind === 'bridge' && s0 >= 30;
  ribbon(b, path, s0, s1, -RH, RH, 0, 0, road);
  if (kind === 'city' || kind === 'downtown' || kind === 'suburb') {
    const W = kind === 'suburb' ? 2.2 : 4;
    for (const sd of [-1, 1]) {
      ribbon(b, path, s0, s1, sd * RH, sd * RH, 0, 0.15, grey ? GREY.dark : '#a99a88');
      ribbon(b, path, s0, s1, sd * RH, sd * (RH + W), 0.15, 0.15, walk);
      const far = kind === 'downtown' && sd > 0 ? 17 : 46;
      ribbon(b, path, s0, s1, sd * (RH + W), sd * far, 0.15, 0.15, kind === 'suburb' ? (grey ? GREY.ground : '#7f9a55') : walk);
    }
    if (kind === 'downtown') ribbon(b, path, s0, s1, 17, 17, 0.15, -1.6, GREY.dark);
  } else if (kind === 'forest') {
    for (const sd of [-1, 1]) ribbon(b, path, s0, s1, sd * RH, sd * 60, 0.02, 0.02, grey ? GREY.ground : '#6f8a4a');
  } else if (kind === 'coast') {
    ribbon(b, path, s0, s1, -RH, -60, 0.02, 0.02, grey ? GREY.ground : '#8a9a5a');
    ribbon(b, path, s0, s1, RH, RH + 3, 0.02, 0.02, grey ? GREY.ground : '#9a9a6a');
    ribbon(b, path, s0, s1, RH + 3, RH + 3, 0.02, -3.2, GREY.dark);
    for (let s = s0; s < s1; s += 3) b.box(mat(0, 0.45, 0, 0, 0.12, 0.9, 0.12), '#d8d2c8', path.frame(s, RH + 0.6));
    ribbon(b, path, s0, s1, RH + 0.55, RH + 0.55, 0.62, 0.82, '#d8d2c8');
  } else if (bridge) {
    for (const sd of [-1, 1]) {
      ribbon(b, path, s0, s1, sd * RH, sd * (RH + 1.6), 0.15, 0.15, walk);
      ribbon(b, path, s0, s1, sd * (RH + 1.6), sd * (RH + 1.6), 0.15, 1.2, grey ? GREY.bld[1] : '#d6cbbb');
      ribbon(b, path, s0, s1, -RH - 1.6, RH + 1.6, -0.6, -0.6, grey ? GREY.dark : '#7a6f66');
    }
  } else if (kind === 'bridge') {
    for (const sd of [-1, 1]) ribbon(b, path, s0, s1, sd * RH, sd * 40, 0.02, 0.02, grey ? GREY.ground : '#7f9a55');
  }

  // --- markings
  const mk = grey ? '#d9d3ca' : '#efe3cd';
  if (kind === 'forest') {
    ribbon(b, path, s0, s1, -0.35, 0.35, 0.01, 0.01, grey ? GREY.dark : '#3a3734');
    dashes(b, path, s0, s1, 3.6, 0.14, 3, 9, mk);
    dashes(b, path, s0, s1, -3.6, 0.14, 3, 9, mk);
    ribbon(b, path, s0, s1, 7.0, 7.12, 0.012, 0.012, mk);
    ribbon(b, path, s0, s1, -7.12, -7.0, 0.012, 0.012, mk);
  } else {
    const yel = grey ? mk : '#D9A066';
    ribbon(b, path, s0, s1, -0.2, -0.08, 0.012, 0.012, yel);
    ribbon(b, path, s0, s1, 0.08, 0.2, 0.012, 0.012, yel);
    if (kind === 'city' || kind === 'downtown') {
      dashes(b, path, s0, s1, 3.4, 0.12, 2, 4, mk);
      dashes(b, path, s0, s1, -3.4, 0.12, 2, 4, mk);
    }
  }
  for (const c of spec.crossings) {
    if (c + 4 < s0 || c - 4 > s1) continue;
    for (let d = -RH + 0.6; d < RH; d += 1.2) {
      const a = Math.max(s0, c - 1.6), e = Math.min(s1, c + 1.6);
      if (e > a) ribbon(b, path, a, e, d, d + 0.6, 0.014, 0.014, mk, 4);
    }
    if (c - 3.4 >= s0 && c - 3.4 < s1) ribbon(b, path, c - 3.6, c - 3.2, 0.2, RH, 0.014, 0.014, mk, 1);
  }

  // --- intersections: cross street
  for (const x of spec.intersections) {
    const cz = x + 9; // centre of the cross street
    if (cz < s0 || cz >= s1) continue;
    const F = path.frame(cz);
    b.box(mat(0, 0.005, 0, Math.PI / 2, 12, 0.01, 120), road, F);
    for (const sd of [-1, 1]) {
      b.box(mat(0, 0.075, sd * 8, Math.PI / 2, 4, 0.15, 120), walk, F);
      for (const side of [-1, 1]) {
        const r2 = rng(spec.seed + x + sd * 3 + side);
        for (let k = 0; k < 3; k++) {
          const w = r2.range(7, 11), dist = 14 + k * 11;
          const P = mat(side * dist, 0, sd * 10.2, -sd * Math.PI / 2);
          const PP = F.clone().multiply(P);
          building(b, gl, lit, PP, 1, w, r2.int(2, 5), r2, grey, 9);
        }
      }
    }
  }

  // --- roadside rows
  const sides = [-1, 1];
  if (kind === 'city' || kind === 'downtown' || kind === 'suburb') {
    for (const sd of sides) {
      const front = sd * (RH + (kind === 'suburb' ? 11 : 4.1));
      if (kind === 'downtown' && sd > 0) continue; // waterfront side
      let s = s0 + r.range(0, 2);
      while (s < s1) {
        const w = kind === 'suburb' ? r.range(9, 13) : r.range(6.5, 11.5);
        if (!inGap(spec, s + w / 2, 3)) {
          const P = path.frame(s + w / 2, front);
          if (kind === 'suburb') {
            const c = grey ? r.pick(GREY.bld) : r.pick(PAL.facade);
            b.box(mat(sd * 4, 2.2, 0, 0, 8, 4.4, w - 3), c, P);
            b.box(mat(sd * 4, 4.9, 0, 0, 5.9, 1.4, w - 2.6, 0, 0), grey ? GREY.dark : '#7A4E3A', P);
          } else {
            const floors = kind === 'downtown' ? r.int(5, 9) : r.int(2, 5);
            building(b, gl, lit, P, sd, w, floors, r, grey);
          }
        }
        s += w;
      }
      // back-row skyline
      if (kind !== 'suburb') {
        for (let k = 0; k < 2; k++) {
          const s2 = s0 + r.range(0, CHUNK);
          const h = kind === 'downtown' ? r.range(30, 80) : r.range(16, 40);
          b.box(mat(0, h / 2, 0, 0, r.range(10, 18), h, r.range(10, 16)), grey ? r.pick(GREY.bld) : r.pick(['#d9c3a3', '#c9a988', '#b59a80', '#e3d2bb']),
            path.frame(s2, sd * r.range(30, 60)));
        }
      }
    }
    // trees, lamps, stalls, parked cars, people
    for (const sd of sides) {
      const treeD = sd * (RH + (kind === 'suburb' ? 1.1 : 1.3));
      for (let s = Math.ceil(s0 / 11) * 11; s < s1; s += 11) {
        if (inGap(spec, s, 2) || (kind === 'downtown' && sd > 0 && r.chance(0.3))) continue;
        // keep the line of sight to the billboard open
        if (sd > 0 && nearBanner(spec, s)) continue;
        tree(b, path.frame(s + r.range(-1, 1), treeD), r, grey);
      }
      for (let s = Math.ceil(s0 / 24) * 24 + 5; s < s1; s += 24) {
        if (inGap(spec, s, 1) || (sd > 0 && nearBanner(spec, s))) continue;
        lamp(b, glow, path.frame(s, sd * (RH + 0.45)), sd);
      }
      if (kind === 'city' && !grey) {
        for (let s = Math.ceil(s0 / 13) * 13 + 6; s < s1; s += 13) {
          if (inGap(spec, s, 3) || !r.chance(0.55)) continue;
          stall(b, path.frame(s, sd * (RH + 2.6)), r);
        }
      }
      if (kind !== 'suburb') {
        for (let s = s0 + 3; s < s1; s += 6.4) {
          if (inGap(spec, s, 6) || !r.chance(0.4)) continue;
          if ((sd > 0 && kind === 'downtown') || (spec.clear && s > spec.clear[0] && s < spec.clear[1])) continue;
          kb.put(vehicleGeometry(pickKind(r, PARKED), r, grey), mat(0, 0, 0, sd > 0 ? 0 : Math.PI), path.frame(s, sd * (RH - 1.1)));
        }
      }
      const people = kind === 'suburb' ? 1 : 3;
      for (let k = 0; k < people; k++) {
        const s = s0 + r.range(0, CHUNK);
        if (inGap(spec, s, 1)) continue;
        const P = path.frame(s, sd * (RH + r.range(1.8, 3.6)), 0.15, r.chance(0.5) ? 0 : Math.PI);
        kb.put(personGeometry(r, r.chance(0.5) ? 'walk' : 'stand', grey), mat(0, 0, 0), P);
      }
      if (kind !== 'suburb' && r.chance(0.35)) {
        const s = s0 + r.range(2, CHUNK - 2);
        if (!inGap(spec, s, 2)) kb.put(vehicleGeometry('bot', r, grey), mat(0, 0, 0, r.chance(0.5) ? 0 : Math.PI), path.frame(s, sd * (RH + r.range(1.2, 2.4)), 0.15));
      }
    }
  } else if (kind === 'forest' || kind === 'coast' || kind === 'bridge') {
    const tunnel = spec.tunnel;
    for (const sd of sides) {
      if (kind === 'coast' && sd > 0) continue;
      if (bridge) continue;
      const n = kind === 'forest' ? 12 : 6;
      for (let k = 0; k < n; k++) {
        const s = s0 + r.range(0, CHUNK);
        if (tunnel && s > tunnel[0] - 6 && s < tunnel[1] + 6 && kind === 'forest') continue;
        const d = sd * (RH + r.range(4, kind === 'forest' ? 38 : 30));
        if (kind === 'forest' || r.chance(0.4)) pine(b, path.frame(s, d), r, grey);
        else tree(b, path.frame(s, d), r, grey);
      }
      if (kind === 'coast') {
        for (let k = 0; k < 2; k++) {
          const h = r.range(10, 26);
          b.add(T.ico, mat(0, h * 0.3, 0, r.range(0, 6), r.range(16, 30), h, r.range(16, 28)), grey ? r.pick(GREY.bld) : '#a89a7a', path.frame(s0 + r.range(0, CHUNK), -RH - r.range(14, 30)));
        }
      }
    }
    if (kind === 'forest') {
      for (const d of [-RH, RH]) for (let s = s0; s < s1; s += 4) b.box(mat(0, 0.4, 0, 0, 0.12, 0.8, 0.12), '#bdb7ad', path.frame(s, d));
      if (tunnel && s1 > tunnel[0] && s0 < tunnel[1]) {
        const a = Math.max(s0, tunnel[0]), e = Math.min(s1, tunnel[1]);
        for (const sd of sides) ribbon(b, path, a, e, sd * (RH + 0.5), sd * (RH + 0.5), 0, 6.5, grey ? GREY.bld[2] : '#b8ab9a');
        ribbon(b, path, a, e, -RH - 0.5, RH + 0.5, 6.5, 6.5, grey ? GREY.bld[1] : '#a89c8c');
        ribbon(b, path, a, e, -RH - 1, RH + 1, 8.5, 8.5, grey ? GREY.tree : '#5e8a40');
        for (let s = Math.ceil(a / 12) * 12; s < e; s += 12) glow.box(mat(0, 6.3, 0, 0, 0.3, 0.08, 1.6), '#ffd9a0', path.frame(s, 0));
      }
    }
    if (bridge) {
      for (const tw of [120, 330]) {
        if (tw < s0 || tw >= s1) continue;
        for (const sd of sides) b.box(mat(0, 18, 0, 0, 1.6, 40, 2.2), grey ? GREY.bld[0] : '#b9573b', path.frame(tw, sd * (RH + 2.6), -2));
        b.box(mat(0, 34, 0, 0, 2 * RH + 7, 1.6, 2), grey ? GREY.bld[0] : '#b9573b', path.frame(tw, 0, 0));
      }
      for (let s = s0; s < s1; s += 6) {
        const tw = s < 225 ? 120 : 330;
        const dist = Math.abs(s - tw);
        const top = 36 - Math.min(dist, 100) * 0.3;
        for (const sd of sides) b.box(mat(0, top / 2, 0, 0, 0.06, top, 0.06), '#e9e2d6', path.frame(s, sd * (RH + 2.6)));
      }
    }
  }
  // harbour / coast distance props
  if (kind === 'bridge' || kind === 'downtown') {
    for (let k = 0; k < 2; k++) {
      const sd = kind === 'downtown' ? 1 : r.chance(0.5) ? 1 : -1;
      const P = path.frame(s0 + r.range(0, CHUNK), sd * r.range(60, 160), -1);
      if (r.chance(0.5)) b.box(mat(0, 0.8, 0, r.range(0, 3), 3, 1.6, 9), grey ? GREY.bld[r.int(0, 3)] : r.pick(['#e8e0d4', '#c96f4e', '#4f6a7a']), P);
      else { b.box(mat(0, 14, 0, 0, 1.4, 28, 1.4), '#c9a988', P); b.box(mat(0, 27, 5, 0, 1, 1, 14), '#c9a988', P); }
    }
  }
  if (kind === 'downtown') {
    for (let s = Math.ceil(s0 / 4) * 4; s < s1; s += 4) b.box(mat(0, 0.6, 0, 0, 0.08, 1, 0.08), '#2f3a40', path.frame(s, 16.8, 0.15));
    ribbon(b, path, s0, s1, 16.75, 16.85, 1.12, 1.12, '#2f3a40');
  }

  const g = new THREE.Group();
  for (const [batch, m, sh] of [[b, MATS.solid, true], [kb, MATS.kit, true], [gl, MATS.glass, false], [lit, MATS.lit, false], [glow, MATS.glow, false]] as const) {
    const mesh = batch.build(m, sh);
    if (mesh) { mesh.name = m === MATS.lit ? 'lit' : ''; g.add(mesh); }
  }
  return g;
}

// ------------------------------------------------------------------ the car's motion
export interface Hold { s: number; on: boolean; decel?: number }

export class Drive {
  s = 0; v = 0; a = 0;
  d: number; dTarget: number; dVel = 0;
  cruise = 9;
  running = false;
  holds: Hold[] = [];
  constructor(public path: Path, lane: number) { this.d = this.dTarget = lane; }

  update(dt: number) {
    if (!this.running) { this.a = 0; return; }
    let target = this.cruise;
    for (let ahead = 0; ahead <= 32; ahead += 4) {
      const k = Math.abs(this.path.k(this.s + ahead));
      if (k > 0) target = Math.min(target, Math.sqrt(2.4 / k) + ahead * 0.12);
    }
    let hard = false;
    for (const h of this.holds) {
      if (!h.on) continue;
      const dist = h.s - this.s;
      if (dist < -1) continue;
      const dec = h.decel ?? 2.0;
      if (dec > 4) hard = true;
      target = Math.min(target, Math.sqrt(2 * dec * Math.max(0, dist - 0.1)));
    }
    const up = 1.9 * dt, down = (hard ? 9 : 4.2) * dt;
    const nv = clamp(target, Math.max(0, this.v - down), this.v + up);
    this.a = (nv - this.v) / Math.max(dt, 1e-3);
    this.v = nv;
    this.s += nv * dt;
    // lane changes: critically damped spring, ~3 s
    const w = 1.6;
    this.dVel += ((this.dTarget - this.d) * w * w - 2 * w * this.dVel) * dt;
    this.d += this.dVel * dt;
  }
  /** Heading correction while moving sideways. */
  yaw() { return this.v > 0.3 ? -Math.atan2(this.dVel, this.v) : 0; }
}

// ------------------------------------------------------------------ movers (traffic, pedestrians)
interface Mover { mesh: THREE.Object3D; s: number; d: number; v: number; yaw: number; kind: string }

type Mix = [VehicleKind, number][];
const PARKED: Mix = [['pod', 0.4], ['single', 0.25], ['courier', 0.22], ['shuttle', 0.13]];
const TRAFFIC: Record<string, Mix> = {
  city: [['pod', 0.35], ['single', 0.2], ['courier', 0.2], ['shuttle', 0.2], ['truck', 0.05]],
  suburb: [['pod', 0.4], ['courier', 0.3], ['single', 0.2], ['shuttle', 0.1]],
  highway: [['truck', 0.3], ['pod', 0.3], ['shuttle', 0.15], ['courier', 0.15], ['single', 0.1]],
};
function pickKind(r: Rng, mix: Mix): VehicleKind {
  let x = r.range(0, mix.reduce((a, [, w]) => a + w, 0));
  for (const [k, w] of mix) if ((x -= w) <= 0) return k;
  return mix[0][0];
}

function moverVehicle(kind: VehicleKind, r: Rng, grey: boolean, paint?: string) {
  const m = new THREE.Mesh(vehicleGeometry(kind, r, grey, paint), MATS.kit);
  m.castShadow = true;
  return m;
}

function moverPerson(r: Rng, grey: boolean) {
  const m = new THREE.Mesh(personGeometry(r, 'walk', grey), MATS.kit);
  m.castShadow = true;
  return m;
}

// ------------------------------------------------------------------ world
export class World {
  root = new THREE.Group();
  path: Path;
  drive: Drive;
  chunks = new Map<number, THREE.Group>();
  movers: Mover[] = [];
  water?: THREE.Mesh;
  ground: THREE.Mesh;
  lights: THREE.Object3D[] = [];
  t = 0;
  private r: Rng;
  private litOn = 0;

  constructor(public spec: SceneSpec) {
    this.path = new Path(spec.path);
    this.drive = new Drive(this.path, spec.lane);
    this.r = rng(spec.seed * 77);
    const gcol = spec.grey ? GREY.ground : spec.kind === 'forest' ? '#6f8a4a' : spec.kind === 'suburb' ? '#7f9a55' : '#b39a7c';
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(1400, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: gcol, roughness: 1 }));
    this.ground.position.y = spec.kind === 'coast' || spec.kind === 'bridge' || spec.kind === 'downtown' ? -40 : -0.02;
    this.ground.receiveShadow = true;
    this.root.add(this.ground);
    if (spec.kind === 'coast' || spec.kind === 'bridge' || spec.kind === 'downtown') {
      this.water = new THREE.Mesh(new THREE.CircleGeometry(1400, 48).rotateX(-Math.PI / 2), MATS.water);
      this.water.position.y = spec.kind === 'bridge' ? -12 : spec.kind === 'coast' ? -3 : -1.4;
      this.root.add(this.water);
      if (spec.kind === 'bridge') {
        // approach ground before the bridge starts
        const land = new THREE.Mesh(new THREE.PlaneGeometry(200, 120).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: spec.grey ? GREY.ground : '#7f9a55', roughness: 1 }));
        land.position.set(0, 0.0, 30);
        this.root.add(land);
      }
    }
  }

  /** Build everything around s right away (during a blink). */
  prime(s: number) {
    for (let i = Math.floor((s - 40) / CHUNK); i <= Math.floor((s + 240) / CHUNK); i++) this.ensure(i);
  }

  private ensure(i: number) {
    if (i < -2 || this.chunks.has(i)) return false;
    const g = buildChunk(this.spec, this.path, i);
    this.chunks.set(i, g);
    this.root.add(g);
    return true;
  }

  update(dt: number, night: number) {
    this.t += dt;
    const s = this.drive.s;
    // stream: at most one new chunk per frame
    const lo = Math.floor((s - 40) / CHUNK), hi = Math.floor((s + 240) / CHUNK);
    for (let i = lo; i <= hi; i++) if (this.ensure(i)) break;
    for (const [i, g] of this.chunks) {
      if (i < lo - 1) {
        this.root.remove(g);
        g.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
        this.chunks.delete(i);
      }
    }
    if (night !== this.litOn) {
      this.litOn = night;
      for (const g of this.chunks.values()) g.children.forEach((c) => { if (c.name === 'lit') c.visible = night > 0.25; });
      MATS.lit.color.setScalar(night > 0.25 ? 1 : 0);
      MATS.glow.color.setScalar(0.55 + night * 1.2);
    } else {
      for (const g of this.chunks.values()) g.children.forEach((c) => { if (c.name === 'lit') c.visible = night > 0.25; });
    }
    // centre ground + water under the car
    const p = this.path.at(s);
    this.ground.position.x = p.x; this.ground.position.z = p.z;
    if (this.water) { this.water.position.x = p.x; this.water.position.z = p.z; }
    this.updateMovers(dt);
  }

  // traffic: oncoming cars, and a follower behind us (seen when facing backward)
  oncoming = true;
  follower = false;
  private updateMovers(dt: number) {
    const s = this.drive.s;
    const oncomingLane = this.spec.kind === 'forest' ? -3.6 : -this.spec.lane;
    if (this.oncoming && this.drive.running && this.movers.filter((m) => m.kind === 'on').length < 3 && this.r.chance(dt * 0.5)) {
      const mix = TRAFFIC[this.spec.kind === 'suburb' ? 'suburb' : this.spec.kind === 'city' || this.spec.kind === 'downtown' ? 'city' : 'highway'];
      const m: Mover = { mesh: moverVehicle(pickKind(this.r, mix), this.r, this.spec.grey), s: s + 160 + this.r.range(0, 60), d: oncomingLane, v: -this.r.range(8, 11), yaw: Math.PI, kind: 'on' };
      this.add(m);
    }
    if (this.follower && !this.movers.some((m) => m.kind === 'follow')) {
      this.add({ mesh: moverVehicle(this.r.chance(0.6) ? 'pod' : 'single', this.r, this.spec.grey), s: s - 16, d: this.drive.d, v: this.drive.v, yaw: 0, kind: 'follow' });
    }
    for (const m of [...this.movers]) {
      if (m.kind === 'follow') {
        const gap = s - m.s;
        const want = clamp(this.drive.v + (gap - 13) * 0.6, 0, 14);
        m.v += clamp(want - m.v, -5 * dt, 2.5 * dt);
        m.d += (this.drive.d - m.d) * Math.min(1, dt * 0.8);
      }
      m.s += m.v * dt;
      this.place(m);
      if (m.s < s - 60 || m.s > s + 400) { this.root.remove(m.mesh); (m.mesh as THREE.Mesh).geometry?.dispose(); this.movers.splice(this.movers.indexOf(m), 1); }
    }
  }

  add(m: Mover) { this.movers.push(m); this.root.add(m.mesh); this.place(m); return m; }
  place(m: Mover) {
    const p = this.path.at(m.s, m.d);
    m.mesh.position.set(p.x, 0, p.z);
    m.mesh.rotation.set(0, p.h + m.yaw, 0);
  }
  person(s: number, d: number, yaw: number): Mover {
    return this.add({ mesh: moverPerson(this.r, this.spec.grey), s, d, v: 0, yaw, kind: 'person' });
  }
  car(s: number, d: number, color?: string, kind: VehicleKind = 'pod'): Mover {
    return this.add({ mesh: moverVehicle(kind, this.r, this.spec.grey, color), s, d, v: 0, yaw: 0, kind: 'prop' });
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !(m.geometry as any).__shared) m.geometry.dispose();
    });
  }
}

export { CLOTH };
