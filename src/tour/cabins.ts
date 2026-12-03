// Cabins: ride 1 is the Blender-built pod with baked ambient occlusion;
// rides 2–6 are greybox (rough grey shapes) for pacing in milestone 1.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Drive } from './world';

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
  /** Ride-specific scripted bits (ramp, door). */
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

// ------------------------------------------------------------------ ride 1: Blender pod
export async function loadPod(base = '/models/'): Promise<Cabin> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, ao] = await Promise.all([
    loader.loadAsync(base + 'cabin-pod.glb'),
    new THREE.TextureLoader().loadAsync(base + 'cabin-pod-ao.webp'),
  ]);
  ao.flipY = false;
  ao.colorSpace = THREE.NoColorSpace;
  ao.channel = 0;
  const root = gltf.scene;
  const glows: THREE.MeshBasicMaterial[] = [];
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffb35c', toneMapped: false });
  glows.push(glowMat);
  const screenMat = new THREE.MeshBasicMaterial({ color: '#0b1217' });
  const glass = glassMat();
  let tablet!: THREE.Mesh, status!: THREE.Mesh, orb: THREE.Mesh | undefined;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = (m.material as THREE.Material).name;
    if (name === 'glass') { m.material = glass; m.renderOrder = 5; return; }
    if (name === 'screen') m.material = screenMat;
    else if (name === 'glow') m.material = glowMat;
    else {
      const sm = m.material as THREE.MeshStandardMaterial;
      sm.aoMap = ao;
      sm.aoMapIntensity = 1;
      sm.envMapIntensity = 0.55;
      m.castShadow = true;
      m.receiveShadow = true;
    }
    if (o.name === 'screen_tablet') tablet = m;
    if (o.name === 'screen_status') status = m;
    if (o.name === 'orb_ring') orb = m;
  });
  const g = new THREE.Group();
  g.add(root);
  const eyeNode = root.getObjectByName('eye')!;
  root.updateMatrixWorld(true);
  const eye = new THREE.Vector3().setFromMatrixPosition(eyeNode.matrixWorld);
  if (orb) { orb.material = new THREE.MeshBasicMaterial({ color: '#ffb35c', toneMapped: false }); glows.push(orb.material as THREE.MeshBasicMaterial); }
  return { group: g, eye, yaw: 0, pitch: -0.2, screen: quadOf(tablet, g), status: quadOf(status, g), glows, orb };
}

// ------------------------------------------------------------------ greybox kit
const G = {
  shell: new THREE.MeshStandardMaterial({ color: '#c9c2b8', roughness: 0.9 }),
  dark: new THREE.MeshStandardMaterial({ color: '#8e877e', roughness: 0.8 }),
  seat: new THREE.MeshStandardMaterial({ color: '#a89e92', roughness: 0.8 }),
  legs: new THREE.MeshStandardMaterial({ color: '#7d8a92', roughness: 0.9 }),
  screen: new THREE.MeshBasicMaterial({ color: '#0b1217' }),
  paper: new THREE.MeshStandardMaterial({ color: '#f3ead9', roughness: 0.95 }),
};

function add(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  o.receiveShadow = true;
  g.add(o);
  return o;
}
const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Box shell with window openings: floor, roof (or glass roof), pillars, low walls. */
function shell(g: THREE.Group, o: { hw: number; z0: number; z1: number; floor: number; roof: number; belt: number; glassRoof?: boolean; rearWindow?: boolean }) {
  const { hw, z0, z1, floor, roof, belt } = o;
  const L = z1 - z0, zc = (z0 + z1) / 2;
  add(g, B(hw * 2 + 0.1, 0.06, L), G.dark, 0, floor - 0.03, zc);
  for (const s of [-1, 1]) {
    add(g, B(0.06, belt - floor, L), G.shell, s * hw, (belt + floor) / 2, zc);
    for (const z of [z0 + 0.06, z1 - 0.06, zc]) add(g, B(0.08, roof - belt, 0.1), G.shell, s * hw, (roof + belt) / 2, z);
  }
  if (o.glassRoof) {
    for (const z of [z0 + 0.1, z1 - 0.1]) add(g, B(hw * 2, 0.06, 0.2), G.shell, 0, roof, z);
    for (const s of [-1, 1]) add(g, B(0.2, 0.06, L), G.shell, s * (hw - 0.1), roof, zc);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 - 0.2, L - 0.2).rotateX(Math.PI / 2), glassMat());
    gl.position.set(0, roof, zc);
    g.add(gl);
  } else add(g, B(hw * 2 + 0.1, 0.06, L), G.shell, 0, roof, zc);
  // front lower wall + rear wall
  add(g, B(hw * 2, belt - floor, 0.06), G.shell, 0, (belt + floor) / 2, z0);
  if (o.rearWindow) add(g, B(hw * 2, belt - floor, 0.06), G.shell, 0, (belt + floor) / 2, z1);
  else add(g, B(hw * 2, roof - floor, 0.06), G.shell, 0, (roof + floor) / 2, z1);
}

function legs(g: THREE.Group, hip: THREE.Vector3, dir: number, recline = 0) {
  for (const dx of [-0.1, 0.1]) {
    const knee = new THREE.Vector3(hip.x + dx, hip.y + 0.05 + recline * 0.1, hip.z + dir * 0.48);
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.42, 4, 10), G.legs);
    th.position.set(hip.x + dx, (hip.y + knee.y) / 2, (hip.z + knee.z) / 2);
    th.rotation.x = (Math.PI / 2) * dir;
    g.add(th);
    if (!recline) {
      const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.36, 4, 10), G.legs);
      sh.position.set(knee.x, knee.y - 0.24, knee.z + dir * 0.06);
      g.add(sh);
    }
  }
}

function seat(g: THREE.Group, x: number, y: number, z: number, face: number, recline = 0.2) {
  // face: +1 means the occupant faces -Z (forward)
  add(g, B(0.52, 0.12, 0.55), G.seat, x, y, z);
  add(g, B(0.52, 0.8, 0.12), G.seat, x, y + 0.42, z + face * 0.3, face * recline);
}

function screenPlane(g: THREE.Group, w: number, h: number, pos: THREE.Vector3, rot: THREE.Euler, m: THREE.Material = G.screen, bezel = 0.015) {
  const holder = new THREE.Group();
  holder.position.copy(pos);
  holder.rotation.copy(rot);
  add(holder, B(w + bezel * 2, h + bezel * 2, 0.012), G.dark, 0, 0, -0.007);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  p.position.z = 0.0001;
  holder.add(p);
  g.add(holder);
  return p;
}

function statusBar(g: THREE.Group, z: number, y = 0.98, w = 0.5) {
  return screenPlane(g, w, w * 0.16, new THREE.Vector3(0, y, z), new THREE.Euler(-0.35, 0, 0));
}

const facing = (from: THREE.Vector3, to: THREE.Vector3) => {
  const o = new THREE.Object3D();
  o.position.copy(from);
  o.lookAt(to);
  return o.rotation.clone();
};

// ------------------------------------------------------------------ rides 2–6
export function greybox(ride: number): Cabin {
  const g = new THREE.Group();
  const glows: THREE.MeshBasicMaterial[] = [];
  let eye: THREE.Vector3, yaw = 0, pitch = -0.18;
  let scr: THREE.Mesh, st: THREE.Mesh | undefined;
  const parts: Record<string, THREE.Object3D> = {};

  if (ride === 2) {
    // Ford: shuttle, rider faces backward toward traffic behind; fold-out table with a booking calendar
    shell(g, { hw: 1.0, z0: -2.3, z1: 2.1, floor: 0.32, roof: 2.15, belt: 0.95, rearWindow: true });
    eye = new THREE.Vector3(-0.45, 1.45, -0.55);
    yaw = Math.PI; pitch = -0.2;
    seat(g, -0.45, 0.62, -0.75, -1);
    seat(g, 0.45, 0.62, -0.75, -1);
    legs(g, new THREE.Vector3(-0.45, 0.78, -0.65), 1);
    add(g, B(1.4, 0.04, 0.55), G.dark, 0, 0.86, 0.1);
    scr = screenPlane(g, 0.32, 0.22, new THREE.Vector3(-0.42, 0.98, 0.18), facing(new THREE.Vector3(-0.42, 0.98, 0.18), eye), G.paper, 0.01);
    st = statusBar(g, 2.0, 1.05, 0.6);
    st.parent!.rotation.set(-0.3, Math.PI, 0);
    // low-floor ramp at the side door (accessibility)
    parts.ramp = add(g, B(0.9, 0.03, 1.0), G.dark, 1.45, 0.2, -1.4, 0, 0, 0.3);
    parts.door = add(g, B(0.06, 1.2, 1.0), G.shell, 1.0, 1.55, -1.4);
  } else if (ride === 3) {
    // Arctic Wolf: reclined under a glass roof, holding a dashboard tablet above the chest
    shell(g, { hw: 0.85, z0: -1.6, z1: 1.8, floor: 0.3, roof: 1.6, belt: 0.82, glassRoof: true });
    eye = new THREE.Vector3(-0.4, 1.02, 0.55);
    pitch = 0.18;
    add(g, B(0.56, 0.14, 1.5), G.seat, -0.4, 0.55, 0.25, 0.12);
    add(g, B(0.56, 0.14, 1.5), G.seat, 0.4, 0.55, 0.25, 0.12);
    add(g, B(0.56, 0.6, 0.14), G.seat, -0.4, 0.85, 1.1, 1.1);
    legs(g, new THREE.Vector3(-0.4, 0.72, 0.35), -1, 1);
    const p = new THREE.Vector3(-0.4, 1.12, 0.12);
    scr = screenPlane(g, 0.26, 0.17, p, facing(p, eye));
    st = statusBar(g, -1.45, 0.92);
  } else if (ride === 4) {
    // 1Password 2025: back row, facing seats; extension built from blocks; wheelchair bay
    shell(g, { hw: 1.05, z0: -2.0, z1: 1.9, floor: 0.28, roof: 2.1, belt: 0.95 });
    eye = new THREE.Vector3(-0.4, 1.42, 1.05);
    pitch = -0.22;
    seat(g, -0.4, 0.6, 1.25, 1); seat(g, 0.4, 0.6, 1.25, 1);
    seat(g, -0.4, 0.6, -0.85, -1); seat(g, 0.4, 0.6, -0.85, -1);
    legs(g, new THREE.Vector3(-0.4, 0.76, 1.15), -1);
    add(g, B(1.2, 0.05, 0.6), G.dark, 0, 0.78, 0.2);
    const blocks = ['#E4572E', '#D9A066', '#243B4A', '#F6E7D2', '#7A4E3A'];
    for (let i = 0; i < 9; i++) {
      add(g, B(0.08, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: blocks[i % 5], roughness: 0.6 }), 0.2 + (i % 3) * 0.09, 0.84 + Math.floor(i / 3) * 0.062, 0.05 + (i % 2) * 0.05);
    }
    const p = new THREE.Vector3(-0.3, 0.9, 0.25);
    scr = screenPlane(g, 0.3, 0.2, p, facing(p, eye), G.screen);
    st = statusBar(g, -1.9, 1.6, 0.7);
    st.parent!.rotation.set(0.05, 0, 0);
    // wheelchair bay: open floor area with tie-downs on the right
    add(g, B(0.8, 0.005, 1.1), new THREE.MeshStandardMaterial({ color: '#3d6a8a' }), 0.55, 0.285, 2.6);
    for (const z of [2.2, 3.0]) for (const x of [0.25, 0.85]) add(g, B(0.05, 0.03, 0.12), G.dark, x, 0.3, z);
    g.children.slice(-5).forEach((c) => (c.position.z -= 1.8));
  } else if (ride === 5) {
    // 1Password 2026: side-facing lounge, laptop + lunch on a side table, award on a shelf
    shell(g, { hw: 1.05, z0: -2.0, z1: 2.0, floor: 0.3, roof: 2.1, belt: 0.95 });
    eye = new THREE.Vector3(-0.75, 1.32, 0);
    yaw = -Math.PI / 2; pitch = -0.25;
    add(g, B(0.5, 0.15, 2.6), G.seat, -0.78, 0.6, 0);
    add(g, B(0.12, 0.7, 2.6), G.seat, -1.0, 0.95, 0);
    for (const z of [-0.1, 0.1]) {
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.42, 4, 10), G.legs);
      th.position.set(-0.5, 0.78, z); th.rotation.z = Math.PI / 2; g.add(th);
    }
    add(g, B(0.55, 0.04, 0.9), G.dark, -0.05, 0.76, 0);
    const p = new THREE.Vector3(-0.05, 0.92, 0.12);
    const laptop = new THREE.Group();
    add(laptop, B(0.34, 0.015, 0.24), G.dark, 0, -0.12, 0.1);
    g.add(laptop);
    laptop.position.copy(p);
    scr = screenPlane(g, 0.3, 0.19, p, facing(p, eye));
    laptop.rotation.copy(scr.parent!.rotation);
    parts.lunch = add(g, B(0.18, 0.07, 0.14), new THREE.MeshStandardMaterial({ color: '#D9A066' }), -0.02, 0.815, -0.3);
    add(g, B(0.08, 0.22, 0.08), new THREE.MeshStandardMaterial({ color: '#E4572E', metalness: 0.4, roughness: 0.4 }), 0.95, 1.08, 0.6);
    add(g, B(0.12, 0.03, 1.0), G.dark, 0.98, 0.96, 0.6);
    st = statusBar(g, 0.98, 1.6, 0.7);
    st.parent!.position.set(0.98, 1.65, -0.4);
    st.parent!.rotation.set(0, -Math.PI / 2, 0);
  } else {
    // Lindy: front row facing forward, sketchbook on the lap; the door opens at the end
    shell(g, { hw: 0.85, z0: -1.4, z1: 1.3, floor: 0.32, roof: 1.75, belt: 1.0 });
    eye = new THREE.Vector3(-0.38, 1.45, 0.35);
    pitch = -0.2;
    seat(g, -0.38, 0.65, 0.35, 1); seat(g, 0.38, 0.65, 0.35, 1);
    legs(g, new THREE.Vector3(-0.38, 0.8, 0.3), -1);
    add(g, B(1.7, 0.12, 0.4), G.dark, 0, 0.88, -1.2);
    const p = new THREE.Vector3(-0.38, 0.96, -0.1);
    scr = screenPlane(g, 0.3, 0.21, p, facing(p, eye), G.paper, 0.012);
    st = statusBar(g, -1.15, 1.0);
    parts.door = add(g, B(0.06, 0.7, 1.0), G.shell, 0.86, 1.36, 0.2);
  }

  const cab: Cabin = { group: g, eye, yaw, pitch, screen: quadOf(scr, g), status: st ? quadOf(st, g) : undefined, glows };
  let lunchV = 0;
  cab.update = (dt, drive) => {
    // inertia: loose objects slide forward on hard braking
    if (parts.lunch) {
      if (drive.a < -5) lunchV = Math.min(0.9, lunchV + -drive.a * dt * 0.12);
      lunchV *= Math.exp(-dt * 5);
      parts.lunch.position.z = Math.max(-0.48, parts.lunch.position.z - lunchV * dt);
    }
  };
  cab.act = (name, t) => {
    if (name === 'ramp' && parts.ramp) {
      parts.ramp.position.x = 1.45 - t * 0.5;
      parts.ramp.visible = t < 0.98;
      parts.door!.position.y = 1.55 - t * 1.0;
    }
    if (name === 'door' && parts.door) {
      parts.door.position.z = 0.2 + t * 0.9;
    }
  };
  if (parts.door && ride === 2) cab.act('ramp', 0);
  return cab;
}
