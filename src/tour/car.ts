// Landing: a conventional car loses its driving parts (exploded view, no labels), a sensor
// sweep turns the sedan into the ride-1 pod, and the driver lets go and opens a book.
// Models come from tools/blender/kit.py (Blender +Y forward = three -Z).
import * as THREE from 'three';
import { kitNode, elbow } from './geo';
import { easeInOut, easeOut, range, lerp, clamp } from './util';

const easeIn = (t: number) => t * t * t;
const back = (t: number) => { const c = 1.4; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
/** Blender (x, y, z) to three. */
const B = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

const HIP = B(-0.38, -0.2, 0.5);
const UPPER = 0.27, FORE = 0.25;
const WHEEL_R = 0.35;

// name, start time, direction (car space), distance
const PARTS: [string, number, [number, number, number], number][] = [
  ['mirror_l', 0.5, [-0.25, 1, -0.35], 1.1],
  ['mirror_r', 0.5, [0.2, 1, -0.2], 1.1],
  ['wipers', 0.72, [-0.2, 1, -0.6], 1.2],
  ['exhaust', 0.94, [-0.2, 0.15, 1], 1.3],
  ['tank', 1.16, [-0.25, 0.35, 1], 1.4],
  ['engine', 1.38, [-0.2, 0.9, -0.7], 1.4],
  ['pedals', 1.6, [-0.3, 1, -0.4], 1.2],
  ['shifter', 1.82, [-0.2, 1, 0.15], 1.2],
  ['dash', 2.04, [-0.25, 1, -0.3], 1.3],
  ['wheel', 2.26, [-0.3, 1, 0.3], 1.3],
];
const SWEEP: [number, number] = [3.0, 4.6];

interface Part { obj: THREE.Object3D; home: THREE.Vector3; dir: THREE.Vector3; dist: number; t0: number; spin: THREE.Vector3 }

function cloneWithMaterials(name: string, map: (m: THREE.Material) => THREE.Material) {
  const o = kitNode(name).clone();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = map(m.material as THREE.Material);
    m.castShadow = true;
    m.receiveShadow = true;
  });
  return o;
}

/** Wrap a kit clone so it can be moved, turned and scaled about `pivot` without touching its
 *  own transform (which carries the mesh dequantisation from the compressed file). */
function wrap(obj: THREE.Object3D, pivot?: THREE.Vector3) {
  const g = new THREE.Group();
  const c = pivot ?? new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
  g.position.copy(c);
  const inner = new THREE.Group();
  inner.position.copy(c).negate();
  inner.add(obj);
  g.add(inner);
  return g;
}

function glassFor(clip: THREE.Plane[]) {
  return new THREE.MeshPhysicalMaterial({
    color: '#22313b', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.55,
    depthWrite: false, clippingPlanes: clip, envMapIntensity: 1.2,
  });
}

function sweepTexture() {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 32, 0);
  g.addColorStop(0, 'rgba(255,214,160,0)');
  g.addColorStop(0.5, 'rgba(255,236,205,1)');
  g.addColorStop(1, 'rgba(255,214,160,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 128);
  for (let y = 0; y < 128; y += 4) { x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, y, 32, 1); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class LandingCar {
  group = new THREE.Group();
  readonly duration = 6.6;
  private shell = new THREE.Group();
  private clipSedan = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private clipPod = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
  private sedan: THREE.Object3D;
  private pod: THREE.Object3D;
  private parts: Part[] = [];
  private wheels: THREE.Group[] = [];
  private driver = new THREE.Group();
  private head!: THREE.Object3D;
  private arms: { up: THREE.Object3D; fore: THREE.Object3D; sh: THREE.Vector3; side: number }[] = [];
  private book = new THREE.Group();
  private bookL = new THREE.Group();
  private bookR = new THREE.Group();
  private sweep = new THREE.Group();
  private sweepMats: THREE.Material[] = [];
  private glass: THREE.MeshPhysicalMaterial[] = [];

  constructor() {
    const own = (clip: THREE.Plane[]) => (m: THREE.Material) => {
      if (m.name.startsWith('glass')) { const g = glassFor(clip); this.glass.push(g); return g; }
      const c = m.clone();
      c.clippingPlanes = clip;
      return c;
    };
    this.sedan = cloneWithMaterials('L_sedan', own([this.clipSedan]));
    this.pod = cloneWithMaterials('L_pod', own([this.clipPod]));
    this.shell.add(this.sedan, this.pod, cloneWithMaterials('L_seats', (m) => m));
    for (const z of [-1.38, 1.38]) for (const x of [-0.83, 0.83]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, WHEEL_R, z);
      const w = wrap(cloneWithMaterials('L_wheel', (m) => m), new THREE.Vector3(0, WHEEL_R, 0));
      w.position.set(0, 0, 0);
      const holder = new THREE.Group();
      if (x > 0) holder.rotation.y = Math.PI;
      holder.add(w);
      pivot.add(holder);
      this.wheels.push(pivot);
      this.shell.add(pivot);
    }
    this.group.add(this.shell);

    for (const [name, t0, d, dist] of PARTS) {
      const obj = wrap(cloneWithMaterials(`part_${name}`, (m) => { const c = m.clone(); c.transparent = false; return c; }));
      this.group.add(obj);
      const r = Math.sin(t0 * 91.7);
      this.parts.push({ obj, home: obj.position.clone(), dir: new THREE.Vector3(...d).normalize(), dist, t0, spin: new THREE.Vector3(r * 0.9, 0.6 + r * 0.4, -r * 0.5) });
    }

    this.buildDriver();
    this.buildSweep();
    this.set(0);
  }

  private buildDriver() {
    const d = this.driver;
    d.position.copy(HIP);
    // a light top, so the rider reads against the dark cabin and the tinted glass
    const top = new THREE.MeshStandardMaterial({ color: '#E9C89A', roughness: 0.8 });
    const outfit = (m: THREE.Material) => (m.name.replace(/\.\d+$/, '') === 'top' ? top : m);
    d.add(cloneWithMaterials('drv_body', outfit));
    this.head = wrap(cloneWithMaterials('drv_head', outfit), B(0, -0.05, 0.62));
    d.add(this.head);
    for (const side of [-1, 1]) {
      const up = wrap(cloneWithMaterials('drv_upper', outfit), new THREE.Vector3());
      const fore = wrap(cloneWithMaterials('drv_fore', outfit), new THREE.Vector3());
      d.add(up, fore);
      this.arms.push({ up, fore, sh: B(side * 0.2, -0.05, 0.5), side });
    }
    // the book: two halves hinged at the spine; pages face +Z, covers -Z
    const cover = new THREE.MeshStandardMaterial({ color: '#243B4A', roughness: 0.7 });
    const pages = new THREE.MeshStandardMaterial({ color: '#f6efe2', roughness: 0.9 });
    for (const [grp, sgn] of [[this.bookL, -1], [this.bookR, 1]] as const) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.19, 0.008), cover);
      c.position.set(sgn * 0.065, 0, -0.004);
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.18, 0.012), pages);
      p.position.set(sgn * 0.063, 0, 0.006);
      c.castShadow = p.castShadow = true;
      grp.add(c, p);
      this.book.add(grp);
    }
    d.add(this.book);
    this.group.add(d);
  }

  private buildSweep() {
    const tex = sweepTexture();
    const bar = new THREE.MeshBasicMaterial({ color: '#ffe2bd', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const halo = new THREE.SpriteMaterial({ map: tex, color: '#ffcf96', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const sheet = new THREE.MeshBasicMaterial({ map: tex, color: '#ffd6a6', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), sheet);
    plane.position.y = 1.1;
    const line = new THREE.Group();
    for (const [w, h, x, y] of [[2.25, 0.03, 0, 1.12], [2.25, 0.03, 0, -1.12], [0.03, 2.25, 1.12, 0], [0.03, 2.25, -1.12, 0]]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), bar);
      e.position.set(x, y, 0);
      line.add(e);
    }
    line.position.y = 1.1;
    const sprite = new THREE.Sprite(halo);
    sprite.scale.set(0.9, 2.6, 1);
    sprite.position.y = 1.1;
    this.sweep.add(plane, line, sprite);
    this.sweepMats = [bar, halo, sheet];
    this.group.add(this.sweep);
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  /** Pose everything for landing time T (seconds). */
  set(T: number) {
    for (const p of this.parts) {
      const out = back(range(T, p.t0, p.t0 + 0.7));
      const drift = range(T, p.t0 + 0.7, p.t0 + 1.4);
      const gone = easeIn(range(T, p.t0 + 0.75, p.t0 + 1.2));
      p.obj.position.copy(p.home).addScaledVector(p.dir, p.dist * (out + drift * 0.25));
      const a = range(T, p.t0, p.t0 + 1.4);
      p.obj.rotation.set(p.spin.x * a, p.spin.y * a, p.spin.z * a);
      p.obj.scale.setScalar(Math.max(0.0001, 1 - gone));
      p.obj.visible = gone < 0.999;
    }

    // sensor sweep, front (-Z) to back (+Z)
    const sw = easeInOut(range(T, SWEEP[0], SWEEP[1]));
    const zp = lerp(-2.55, 2.55, sw);
    this.group.updateWorldMatrix(true, false);
    this.clipSedan.set(this.tmpA.set(0, 0, 1), -zp).applyMatrix4(this.group.matrixWorld);
    this.clipPod.set(this.tmpA.set(0, 0, -1), zp).applyMatrix4(this.group.matrixWorld);
    this.sedan.visible = sw < 1;
    this.pod.visible = sw > 0;
    this.sweep.position.z = zp;
    const glow = range(T, SWEEP[0] - 0.15, SWEEP[0] + 0.1) * (1 - range(T, SWEEP[1] - 0.1, SWEEP[1] + 0.2));
    this.sweep.visible = glow > 0.001;
    this.sweepMats.forEach((m, i) => { m.opacity = glow * [0.85, 0.55, 0.1][i]; });

    // hands: wheel -> lap -> book; the book rests on the lap from the start
    const release = easeInOut(range(T, 2.25, 2.8));
    const read = easeInOut(range(T, 4.7, 5.6));
    const open = easeOut(range(T, 5.2, 6.3));
    this.arms.forEach((a) => {
      const wheel = this.tmpA.set(a.side * 0.15, 0.48, -0.42);
      const lap = this.tmpB.set(a.side * 0.12, 0.14, -0.26);
      const hold = this.tmpC.set(a.side * 0.115, 0.33, -0.36);
      const hand = wheel.lerp(lap, release).lerp(hold, read);
      const el = elbow(a.sh, hand, UPPER, FORE, new THREE.Vector3(a.side * 0.6, -1, 0.3), new THREE.Vector3());
      a.up.position.copy(a.sh);
      a.up.quaternion.setFromUnitVectors(this.up, el.clone().sub(a.sh).normalize());
      a.fore.position.copy(el);
      a.fore.quaternion.setFromUnitVectors(this.up, hand.clone().sub(el).normalize());
    });
    this.book.position.set(0, lerp(0.15, 0.37, read), lerp(-0.27, -0.38, read));
    this.book.rotation.set(lerp(-Math.PI / 2, -0.72, read), 0, 0);
    this.bookL.rotation.y = lerp(Math.PI - 0.03, 0.28, open);
    this.bookR.rotation.y = lerp(0, -0.28, open);
    this.head.rotation.x = -0.3 * read;
  }

  /** Clear the tinted glass (0 = tinted, 1 = nearly clear) as the camera comes up to the window. */
  clearGlass(v: number) {
    for (const g of this.glass) g.opacity = 0.55 - 0.45 * v;
  }

  /** Hide the car once the camera is inside the cabin model. */
  inside(v: boolean) {
    this.shell.visible = !v;
    this.driver.visible = !v;
  }

  spin(distance: number) {
    for (const w of this.wheels) w.rotation.x = -distance / WHEEL_R;
  }

  static clampT(T: number) { return clamp(T, 0, 6.6); }
}
