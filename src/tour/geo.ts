// Geometry helpers: batched vertex-coloured scenery, and the Blender kit (vehicles, people).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type Rng } from './util';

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

// ------------------------------------------------------------------ the Blender kit
// tools/blender/kit.py builds vehicles and people; material names are colour roles.

let kitRoot: THREE.Object3D | null = null;

export async function loadKit(url = '/models/kit.glb') {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const g = await loader.loadAsync(url);
  kitRoot = g.scene;
  kitRoot.updateMatrixWorld(true);
}

export function kitNode(name: string): THREE.Object3D {
  const o = kitRoot?.getObjectByName(name);
  if (!o) throw new Error(`kit: missing ${name}`);
  return o;
}

export type Palette = Partial<Record<string, THREE.ColorRepresentation>>;
interface KitBase { geo: THREE.BufferGeometry; ranges: { start: number; count: number; role: string; color: THREE.Color }[] }
const kitBases = new Map<string, KitBase>();
const _c = new THREE.Color();

function floatAttr(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); }
  return new THREE.BufferAttribute(out, 3);
}

/** Merged geometry of a kit node in its parent's space, with the vertex range of each material role.
 *  Blender applied every object's transform before export, so a node's own TRS is only meshopt's
 *  dequantization (size and offset): keep it in the geometry. */
function kitBase(name: string): KitBase {
  const hit = kitBases.get(name);
  if (hit) return hit;
  const node = kitNode(name);
  const inv = node.parent ? node.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const parts: THREE.BufferGeometry[] = [];
  const ranges: KitBase['ranges'] = [];
  let start = 0;
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', floatAttr(m.geometry.attributes.position));
    g.setAttribute('normal', floatAttr(m.geometry.attributes.normal));
    if (m.geometry.index) g.setIndex(Array.from(m.geometry.index.array));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const mt = m.material as THREE.MeshStandardMaterial;
    const count = g.attributes.position.count;
    ranges.push({ start, count, role: mt.name.replace(/\.\d+$/, ''), color: mt.color.clone() });
    start += count;
    parts.push(g);
  });
  const geo = mergeGeometries(parts, false)!;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(start * 3), 3));
  geo.computeBoundingSphere();
  const base = { geo, ranges };
  kitBases.set(name, base);
  return base;
}

/** A fresh indexed geometry for a kit node, coloured per material role from the palette
 *  (or the material's own colour). `grey` turns it into a greybox stand-in. */
export function kitGeometry(name: string, pal: Palette = {}, grey = false): THREE.BufferGeometry {
  const { geo, ranges } = kitBase(name);
  const g = geo.clone();
  const col = g.attributes.color.array as Float32Array;
  for (const r of ranges) {
    if (pal[r.role] !== undefined) _c.set(pal[r.role]!); else _c.copy(r.color);
    if (grey) { const l = 0.25 + 0.6 * (_c.r * 0.3 + _c.g * 0.55 + _c.b * 0.15); _c.setRGB(l, l * 0.96, l * 0.9); }
    for (let i = r.start; i < r.start + r.count; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  }
  return g;
}

/** A batch of indexed kit geometries (vehicles, people). Takes ownership of the geometry. */
export class KitBatch extends Batch {
  put(geo: THREE.BufferGeometry, m: THREE.Matrix4, parent?: THREE.Matrix4) {
    this.parts.push(geo.applyMatrix4(parent ? _m.multiplyMatrices(parent, m) : m));
    return this;
  }
}

// ------------------------------------------------------------------ traffic and people
export type VehicleKind = 'pod' | 'single' | 'shuttle' | 'courier' | 'truck' | 'bot';
export const VEHICLE_LENGTH: Record<VehicleKind, number> = { pod: 3.84, single: 2.46, shuttle: 4.86, courier: 2.92, truck: 7.24, bot: 0.72 };
export const PAINT = ['#E4572E', '#243B4A', '#D9A066', '#7A4E3A', '#5f7f4a', '#3d5a6c', '#c9b8a3', '#e9e4dc', '#b5452b', '#8a9aa0'];
const TRIM2 = ['#F1E4D1', '#e9e4dc', '#2b2b2b', '#c9b8a3'];

export function vehicleGeometry(kind: VehicleKind, r: Rng, grey = false, paint?: string) {
  const p = paint ?? r.pick(PAINT);
  // a small set of colourways per kind keeps the cache (and memory) small
  const p2 = kind === 'truck' || kind === 'courier' || kind === 'bot' ? '#F1E4D1' : TRIM2[PAINT.indexOf(p) % TRIM2.length] ?? '#F1E4D1';
  return kitGeometry(`v_${kind}`, { paint: p, paint2: p2 }, grey);
}

export const SKIN = ['#d9b08c', '#c48d68', '#8d5a3f', '#e8c4a2', '#a8714e'];
export const CLOTH = ['#243B4A', '#E4572E', '#F6E7D2', '#7A4E3A', '#D9A066', '#5f7f4a', '#3d5a6c', '#c9b8a3'];
const BOTTOMS = ['#243B4A', '#2b2b2b', '#7A4E3A', '#c9b8a3', '#3d5a6c'];
const HAIR = ['#2a1d17', '#4a3226', '#1b1b1b', '#8a6a4a'];
const POSES = { stand: ['p_stand_a', 'p_stand_b', 'p_phone_a'], walk: ['p_walk_a', 'p_walk_b'] };

export function personGeometry(r: Rng, pose: 'stand' | 'walk', grey = false) {
  return kitGeometry(r.pick(POSES[pose]), {
    skin: r.pick(SKIN), top: r.pick(CLOTH), bottom: r.pick(BOTTOMS), hair: r.pick(HAIR), shoes: '#2a2220',
  }, grey);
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
