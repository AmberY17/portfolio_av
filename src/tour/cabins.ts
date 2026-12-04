// Cabins: one Blender-built interior per ride (tools/blender/cabin_pod.py and cabins.py),
// each with a baked ambient-occlusion map. Naming contract: see tools/blender/cablib.py.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Drive } from './world';
import { clamp, range } from './util';

export type Quad = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]; // TL, TR, BR, BL

export interface Cabin {
  group: THREE.Group;
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  screen: Quad;
  status?: Quad;
  glows: THREE.MeshBasicMaterial[];
  orb?: THREE.Mesh;
  update?(dt: number, drive: Drive, t: number): void;
  /** Ride-specific scripted bits: 'ramp', 'door', and 'reset' (rest pose, on every visit). */
  act?(name: string, t: number): void;
}

const quadOf = (o: THREE.Mesh, root: THREE.Object3D): Quad => {
  o.geometry.computeBoundingBox();
  const b = o.geometry.boundingBox!;
  root.updateMatrixWorld(true);
  const m = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(o.matrixWorld);
  return [
    new THREE.Vector3(b.min.x, b.max.y, 0), new THREE.Vector3(b.max.x, b.max.y, 0),
    new THREE.Vector3(b.max.x, b.min.y, 0), new THREE.Vector3(b.min.x, b.min.y, 0),
  ].map((v) => v.applyMatrix4(m)) as Quad;
};

const glassMat = () => new THREE.MeshPhysicalMaterial({
  color: '#d5e3e8', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 0.9,
});

// ------------------------------------------------------------------ loader
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<Cabin>>();

/** Load a cabin once; later calls reuse it (the eggs rebuild their own props each visit). */
export function loadCabin(name: string, view: { yaw?: number; pitch?: number } = {}, base = '/models/'): Promise<Cabin> {
  let c = cache.get(name);
  if (!c) { c = build(name, view, base); cache.set(name, c); }
  return c;
}
export const loadPod = () => loadCabin('pod', { pitch: -0.2 });

async function build(name: string, view: { yaw?: number; pitch?: number }, base: string): Promise<Cabin> {
  const [gltf, ao] = await Promise.all([
    loader.loadAsync(`${base}cabin-${name}.glb`),
    new THREE.TextureLoader().loadAsync(`${base}cabin-${name}-ao.webp`).catch(() => null),
  ]);
  if (ao) { ao.flipY = false; ao.colorSpace = THREE.NoColorSpace; ao.channel = 0; }
  const root = gltf.scene;
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffb35c', toneMapped: false });
  const glows = [glowMat];
  const screenMat = new THREE.MeshBasicMaterial({ color: '#0b1217' });
  const glass = glassMat();
  const plain = new Map<THREE.Material, THREE.Material>(); // copies without the AO map, for unbaked parts
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.name === 'glass') { m.material = glass; m.renderOrder = 5; return; }
    if (mat.name === 'screen') { m.material = screenMat; return; }
    if (mat.name === 'glow') { m.material = glowMat; return; }
    mat.envMapIntensity = 0.55;
    m.castShadow = m.receiveShadow = true;
    if (ao && m.geometry.attributes.uv) { mat.aoMap = ao; mat.aoMapIntensity = 1; }
    else if (ao) {
      m.receiveShadow = false; // moving parts and thin rails: no AO, and self-shadowing shows acne
      if (!plain.has(mat)) { const c = mat.clone(); c.aoMap = null; plain.set(mat, c); }
      m.material = plain.get(mat)!;
    }
  });
  const g = new THREE.Group();
  g.add(root);
  root.updateMatrixWorld(true);
  const node = (n: string) => root.getObjectByName(n);
  const eye = new THREE.Vector3().setFromMatrixPosition(node('eye')!.matrixWorld);
  const screen = (node('screen_main') ?? node('screen_tablet')) as THREE.Mesh;
  const status = node('screen_status') as THREE.Mesh | undefined;
  const orb = node('orb_ring') as THREE.Mesh | undefined;
  if (orb) { orb.material = new THREE.MeshBasicMaterial({ color: '#ffb35c', toneMapped: false }); glows.push(orb.material as THREE.MeshBasicMaterial); }
  const cab: Cabin = {
    group: g, eye, yaw: view.yaw ?? 0, pitch: view.pitch ?? -0.2,
    screen: quadOf(screen, g), status: status ? quadOf(status, g) : undefined, glows, orb,
  };

  // moving parts keep their exported position as the rest pose
  const part = (n: string) => { const o = node(n); return o ? { o, p: o.position.clone(), r: o.rotation.clone() } : null; };
  const door = part('part_door'), ramp = part('part_ramp'), lunch = part('part_lunch');
  cab.act = (what, t) => {
    if (what === 'reset') {
      for (const q of [door, ramp, lunch]) if (q) { q.o.position.copy(q.p); q.o.rotation.copy(q.r); q.o.visible = true; }
      if (ramp) cab.act!('ramp', 0);
    }
    if (what === 'ramp' && ramp && door) {
      // t = 0: ramp down to the road, door open; t = 1: ramp stowed under the floor, door shut
      const tilt = 1 - range(t, 0, 0.25), out = 1 - range(t, 0.2, 0.65);
      ramp.o.position.x = ramp.p.x + 0.95 * out;
      ramp.o.rotation.z = -0.24 * tilt;
      ramp.o.visible = out > 0.01;
      const open = 1 - range(t, 0.55, 1);
      door.o.position.x = door.p.x + 0.07 * clamp(open * 4);
      door.o.position.z = door.p.z + 1.12 * open;
    }
    if (what === 'door' && door) {
      door.o.position.x = door.p.x + 0.1 * clamp(t * 4);
      door.o.position.z = door.p.z + 0.95 * range(t, 0.2, 1);
    }
  };
  if (lunch) {
    // inertia: the lunch box slides forward on hard braking
    let v = 0;
    cab.update = (dt, drive) => {
      if (drive.a < -5) v = Math.min(0.9, v - drive.a * dt * 0.12);
      v *= Math.exp(-dt * 5);
      lunch.o.position.z = Math.max(lunch.p.z - 0.18, lunch.o.position.z - v * dt);
    };
  }
  cab.act('reset', 0);
  return cab;
}
