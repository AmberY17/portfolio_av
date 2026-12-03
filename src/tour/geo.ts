// Geometry helpers: batched vertex-coloured scenery, lofted car bodies, faceless figures.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp, type Rng } from './util';

const strip = (g: THREE.BufferGeometry) => {
  g.deleteAttribute('uv');
  return g.index ? g : g;
};

/** Unit templates (position + normal only, so they merge). */
export const T = {
  box: strip(new THREE.BoxGeometry(1, 1, 1)),
  cyl: strip(new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1)),
  cyl16: strip(new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1)),
  cone: strip(new THREE.ConeGeometry(0.5, 1, 9, 1)),
  ico: strip(new THREE.IcosahedronGeometry(0.5, 1)),
  sphere: strip(new THREE.SphereGeometry(0.5, 14, 10)),
  plane: strip(new THREE.PlaneGeometry(1, 1)),
};

/** Lumpy foliage blobs, a few variants. */
export const BLOBS = [0, 1, 2, 3].map((v) => {
  const g = new THREE.IcosahedronGeometry(0.5, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    tmp.fromBufferAttribute(p, i);
    const n = Math.sin(tmp.x * 9 + v) * Math.sin(tmp.y * 8 + v * 2) * Math.sin(tmp.z * 10 - v) * 0.12
      + Math.sin(tmp.x * 23 + tmp.z * 17 + v) * 0.035;
    tmp.multiplyScalar(1 + n);
    p.setXYZ(i, tmp.x, tmp.y, tmp.z);
  }
  g.computeVertexNormals();
  return strip(g);
});

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Matrix from position, Y rotation, scale (and optional X/Z rotation). */
export function mat(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
}

export class Batch {
  parts: THREE.BufferGeometry[] = [];
  private col = new THREE.Color();

  add(geo: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation, parent?: THREE.Matrix4) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(parent ? _m.multiplyMatrices(parent, m) : m);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    this.col.set(color);
    for (let i = 0; i < n; i++) { arr[i * 3] = this.col.r; arr[i * 3 + 1] = this.col.g; arr[i * 3 + 2] = this.col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    this.parts.push(g);
    return this;
  }

  /** Add a geometry that already has a colour attribute. */
  addColored(g: THREE.BufferGeometry, m: THREE.Matrix4, parent?: THREE.Matrix4) {
    const c = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(parent ? _m.multiplyMatrices(parent, m) : m);
    if (c.attributes.uv) c.deleteAttribute('uv');
    this.parts.push(c);
    return this;
  }

  box(m: THREE.Matrix4, color: THREE.ColorRepresentation, parent?: THREE.Matrix4) { return this.add(T.box, m, color, parent); }

  build(material: THREE.Material, shadows = true) {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    if (!g) return null;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

// ------------------------------------------------------------------ lofted car bodies
export interface Profile {
  L: number; z0: number; t: number[]; yb: number[]; yt: number[]; w: number[]; tw: number[];
  wheels: [number, number]; wr: number; // wheel centres as fractions of L, wheel radius
  glass: (t: number, cx: number, cy: number, y: number, ytop: number) => number;
}

const table = (ts: number[], vs: number[], t: number) => {
  let i = 0;
  while (i < ts.length - 2 && ts[i + 1] <= t) i++;
  const k = Math.min(1, Math.max(0, (t - ts[i]) / (ts[i + 1] - ts[i])));
  const s = k * k * (3 - 2 * k);
  return lerp(vs[i], vs[i + 1], s);
};

export const SEDAN: Profile = {
  L: 4.55, z0: -2.45, wheels: [0.17, 0.8], wr: 0.34,
  t: [0, 0.02, 0.06, 0.14, 0.24, 0.31, 0.38, 0.45, 0.5, 0.6, 0.68, 0.74, 0.8, 0.88, 0.95, 0.985, 1],
  yb: [0.5, 0.36, 0.3, 0.28, 0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.27, 0.28, 0.29, 0.31, 0.36, 0.48],
  yt: [0.6, 0.74, 0.79, 0.83, 0.87, 0.93, 1.1, 1.3, 1.38, 1.4, 1.37, 1.22, 1.03, 0.99, 0.97, 0.92, 0.72],
  w: [0.55, 0.8, 0.87, 0.9, 0.91, 0.91, 0.91, 0.91, 0.91, 0.91, 0.91, 0.91, 0.91, 0.9, 0.87, 0.78, 0.55],
  tw: [0.95, 0.95, 0.95, 0.95, 0.94, 0.9, 0.78, 0.7, 0.68, 0.68, 0.68, 0.72, 0.86, 0.93, 0.95, 0.95, 0.95],
  glass(t, cx, _cy, y, ytop) {
    if (y < 0.97) return 0;
    if (t > 0.315 && t < 0.495) return Math.abs(cx) < 0.8 ? 1 : 0;
    if (t >= 0.495 && t < 0.7) return ytop - y < 0.06 || Math.abs(t - 0.6) < 0.012 ? 0 : 1;
    if (t >= 0.7 && t < 0.795) return Math.abs(cx) < 0.8 ? 1 : 0;
    return 0;
  },
};

export const POD: Profile = {
  L: 3.25, z0: -1.9, wheels: [0.16, 0.85], wr: 0.37,
  t: [0, 0.02, 0.06, 0.12, 0.185, 0.25, 0.32, 0.385, 0.5, 0.7, 0.85, 0.93, 0.97, 0.99, 1],
  yb: [0.48, 0.36, 0.31, 0.29, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.29, 0.31, 0.36, 0.46],
  yt: [0.66, 0.78, 0.86, 0.92, 0.98, 1.25, 1.6, 1.88, 1.92, 1.92, 1.9, 1.84, 1.72, 1.55, 1.3],
  w: [0.62, 0.84, 0.9, 0.92, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.93, 0.92, 0.9, 0.84, 0.62],
  tw: [0.95, 0.95, 0.94, 0.9, 0.88, 0.86, 0.86, 0.88, 0.88, 0.88, 0.88, 0.88, 0.9, 0.93, 0.95],
  glass(t, cx, _cy, y, ytop) {
    if (y < 0.97) return 0;
    if (t > 0.19 && t < 0.39) return Math.abs(cx) < 0.86 ? 1 : 0;
    if (t >= 0.39 && t < 0.93) return ytop - y < 0.06 || Math.abs(t - 0.855) < 0.014 ? 0 : 1;
    if (t >= 0.93 && t < 0.985) return Math.abs(cx) < 0.8 ? 1 : 0;
    return 0;
  },
};

/** Loft a car shell. Returns positions (with caps) and masks per vertex:
 *  mask = glass, trim = dark lower band, arch = wheel well. */
export function loft(p: Profile, N: number, M: number) {
  const pos: number[] = [];
  const mask: number[] = [];
  const trim: number[] = [];
  const arch: number[] = [];
  const n = 5;
  const wz = p.wheels.map((f) => p.z0 + f * p.L);
  for (let i = 0; i < N; i++) {
    const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / (N - 1));
    const z = p.z0 + t * p.L;
    const yb = table(p.t, p.yb, t), yt = table(p.t, p.yt, t), w = table(p.t, p.w, t), tw = table(p.t, p.tw, t);
    const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
    for (let j = 0; j < M; j++) {
      const phi = (2 * Math.PI * j) / M;
      const c = Math.cos(phi), s = Math.sin(phi);
      const cx = Math.sign(c) * Math.abs(c) ** (2 / n);
      const cy = Math.sign(s) * Math.abs(s) ** (2 / n);
      const k = cy > 0 ? lerp(1, tw, cy) : lerp(1, 0.94, -cy);
      const x = cx * w * k, y = yc + cy * hh;
      pos.push(x, y, z);
      mask.push(Math.min(p.glass(t, cx, cy, y + 0.03, yt), Math.min(1, Math.max(0, 0.5 + (y - 0.97) / 0.04))));
      // continuous ramps so the 0.5 iso-line is smooth after interpolation
      trim.push(Math.min(1, Math.max(0, 0.5 + (yb + 0.13 - y) / 0.05)));
      const side = Math.abs(cx) > 0.55 ? 1 : 0;
      const dw = Math.min(...wz.map((c) => Math.hypot(z - c, y - p.wr)));
      arch.push(side * Math.min(1, Math.max(0, 0.5 + (p.wr + 0.09 - dw) / 0.05)));
    }
  }
  // cap centres
  for (const i of [0, N - 1]) {
    const t = i === 0 ? 0 : 1;
    pos.push(0, (table(p.t, p.yb, t) + table(p.t, p.yt, t)) / 2, p.z0 + t * p.L);
    mask.push(0); trim.push(1); arch.push(0);
  }
  return { pos, mask, trim, arch };
}

export function loftIndex(N: number, M: number) {
  const idx: number[] = [];
  for (let i = 0; i < N - 1; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * M + j, b = (i + 1) * M + j, c = i * M + ((j + 1) % M), d = (i + 1) * M + ((j + 1) % M);
      idx.push(a, c, b, b, c, d);
    }
  }
  const c0 = N * M, c1 = N * M + 1;
  for (let j = 0; j < M; j++) {
    idx.push(c0, (j + 1) % M, j);
    idx.push(c1, (N - 1) * M + j, (N - 1) * M + ((j + 1) % M));
  }
  return idx;
}

/** Static car body with paint/glass baked into vertex colours (for traffic and parked cars). */
const carCache = new Map<string, THREE.BufferGeometry>();
export function carGeometry(paint: string, profile: Profile = SEDAN) {
  const key = paint + profile.L;
  const hit = carCache.get(key);
  if (hit) return hit;
  const N = 34, M = 28;
  const { pos, mask, trim } = loft(profile, N, M);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(loftIndex(N, M));
  g.computeVertexNormals();
  const pc = new THREE.Color(paint), gc = new THREE.Color('#26323b'), tc = new THREE.Color('#2a2826');
  const col = new Float32Array((pos.length / 3) * 3);
  for (let i = 0; i < pos.length / 3; i++) {
    const c = mask[i] >= 0.5 ? gc : trim[i] >= 0.5 ? tc : pc;
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const b = new Batch();
  b.addColored(g, new THREE.Matrix4());
  const wz = [profile.z0 + profile.L * 0.17, profile.z0 + profile.L * 0.8];
  for (const z of wz) for (const x of [-0.8, 0.8]) {
    b.add(T.cyl16, mat(x, 0.33, z, 0, 0.66, 0.24, 0.66, 0, Math.PI / 2), '#1d1d1f');
    b.add(T.cyl, mat(x * 1.02, 0.33, z, 0, 0.4, 0.22, 0.4, 0, Math.PI / 2), '#b9b4ad');
  }
  // lights
  b.add(T.box, mat(0, 0.66, profile.z0 + 0.06, 0, 1.3, 0.07, 0.05), '#f3eee4');
  b.add(T.box, mat(0, 0.86, profile.z0 + profile.L - 0.08, 0, 1.3, 0.07, 0.05), '#b8321e');
  const merged = mergeGeometries(b.parts, false)!;
  carCache.set(key, merged);
  return merged;
}

// ------------------------------------------------------------------ faceless figures
export const SKIN = ['#d9b08c', '#c48d68', '#8d5a3f', '#e8c4a2', '#a8714e'];
export const CLOTH = ['#243B4A', '#E4572E', '#F6E7D2', '#7A4E3A', '#D9A066', '#5f7f4a', '#3d5a6c', '#c9b8a3'];

/** Standing pedestrian, merged into a batch. Origin at the feet, facing -Z. */
export function figure(b: Batch, parent: THREE.Matrix4, r: Rng, pose: 'stand' | 'walk' = 'stand') {
  const skin = r.pick(SKIN), top = r.pick(CLOTH), legs = r.pick(['#243B4A', '#2b2b2b', '#7A4E3A', '#c9b8a3', '#3d5a6c']);
  const h = r.range(0.92, 1.06);
  const stride = pose === 'walk' ? 0.22 : 0;
  b.add(T.cyl, mat(-0.1, 0.45 * h, stride, 0, 0.15, 0.9 * h, 0.15, stride * 0.8), legs, parent);
  b.add(T.cyl, mat(0.1, 0.45 * h, -stride, 0, 0.15, 0.9 * h, 0.15, -stride * 0.8), legs, parent);
  b.add(T.sphere, mat(0, 1.2 * h, 0, 0, 0.44, 0.7 * h, 0.28), top, parent);
  b.add(T.cyl, mat(-0.25, 1.15 * h, 0, 0, 0.11, 0.6 * h, 0.11, 0, 0.12), top, parent);
  b.add(T.cyl, mat(0.25, 1.15 * h, 0, 0, 0.11, 0.6 * h, 0.11, 0, -0.12), top, parent);
  b.add(T.sphere, mat(0, 1.66 * h, 0, 0, 0.21, 0.26, 0.22), skin, parent);
  if (r.chance(0.6)) b.add(T.sphere, mat(0, 1.71 * h, 0.03, 0, 0.23, 0.2, 0.24), r.pick(['#2a1d17', '#4a3226', '#1b1b1b', '#8a6a4a']), parent);
}

/** Capsule mesh oriented between two points (used for the posed driver). */
export class Limb {
  mesh: THREE.Mesh;
  private up = new THREE.Vector3(0, 1, 0);
  constructor(public radius: number, material: THREE.Material) {
    this.mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, 1, 6, 12), material);
    this.mesh.castShadow = true;
  }
  set(a: THREE.Vector3, b: THREE.Vector3) {
    const d = _p.subVectors(b, a);
    const len = d.length();
    this.mesh.position.addVectors(a, b).multiplyScalar(0.5);
    this.mesh.quaternion.setFromUnitVectors(this.up, d.normalize());
    this.mesh.scale.set(1, Math.max(0.001, len), 1);
    // keep the end caps round: capsule length is 1 + 2r, so compensate
    this.mesh.scale.y = Math.max(0.001, len) / 1;
  }
}

/** Two-bone IK: elbow position for shoulder S, hand H, bone lengths a, b, bending toward pole. */
export function elbow(S: THREE.Vector3, H: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, out: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(H, S);
  const len = Math.min(d.length(), a + b - 1e-3);
  const dir = d.normalize();
  const x = (a * a - b * b + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  return out.copy(S).addScaledVector(dir, x).addScaledVector(side, h);
}
