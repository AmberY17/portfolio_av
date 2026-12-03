// Landing: a conventional car loses its driving parts (exploded view, no labels),
// reshapes into the ride-1 pod, and the driver opens a book.
import * as THREE from 'three';
import { loft, loftIndex, SEDAN, POD, Limb, elbow } from './geo';
import { easeInOut, easeOut, range, lerp, clamp } from './util';

const N = 110, M = 72;

function bodyGeometry() {
  const a = loft(SEDAN, N, M), b = loft(POD, N, M);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setIndex(loftIndex(N, M));
  g.computeVertexNormals();
  const colA = new Float32Array(a.mask.length * 3), colB = new Float32Array(b.mask.length * 3);
  a.mask.forEach((m, i) => { colA[i * 3] = m; colA[i * 3 + 1] = a.trim[i]; colA[i * 3 + 2] = a.arch[i]; });
  b.mask.forEach((m, i) => { colB[i * 3] = m; colB[i * 3 + 1] = b.trim[i]; colB[i * 3 + 2] = b.arch[i]; });
  g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
  const pod = new THREE.BufferGeometry();
  pod.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  pod.setIndex(loftIndex(N, M));
  pod.computeVertexNormals();
  g.morphAttributes.position = [pod.attributes.position as THREE.BufferAttribute];
  g.morphAttributes.normal = [pod.attributes.normal as THREE.BufferAttribute];
  g.morphAttributes.color = [new THREE.BufferAttribute(colB, 3)];
  return g;
}

function paintMaterial(side: THREE.Side) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#E4572E', roughness: 0.32, metalness: 0.12, clearcoat: 0.9, clearcoatRoughness: 0.12,
    vertexColors: true, transparent: true, side, envMapIntensity: 1.1,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', /* glsl */`
        float gm = 0.0, tm = 0.0, am = 0.0;
        #ifdef USE_COLOR
          gm = smoothstep(0.47, 0.53, vColor.r);
          tm = smoothstep(0.47, 0.53, vColor.g);
          am = smoothstep(0.47, 0.53, vColor.b);
        #endif
        vec3 inside = vec3(0.17, 0.13, 0.11);
        vec3 paint = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.032), max(tm * 0.85, am));
        diffuseColor.rgb = ${side === THREE.FrontSide ? 'true' : 'false'} ? mix(paint, vec3(0.05, 0.08, 0.1), gm) : mix(inside, vec3(0.05, 0.08, 0.1), gm);
        diffuseColor.a = mix(1.0, 0.3, gm);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.8, max(tm, am)), 0.04, gm);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, gm);');
  };
  return m;
}

const std = (color: string, rough = 0.6, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true, ...extra });

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  return o;
}

interface Part { obj: THREE.Group; dir: THREE.Vector3; home: THREE.Vector3; mats: THREE.Material[] }

function wheel(r: number) {
  const g = new THREE.Group();
  const prof = [] as THREE.Vector2[];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / 12;
    prof.push(new THREE.Vector2(r * 0.72 + Math.cos(a) * r * 0.28, Math.sin(a) * 0.11));
  }
  const tire = new THREE.Mesh(new THREE.LatheGeometry(prof, 28).rotateZ(Math.PI / 2), std('#1c1c1e', 0.9));
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.2, 24).rotateZ(Math.PI / 2), std('#8c8780', 0.3, 0.8));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.23, 12).rotateZ(Math.PI / 2), std('#3a3a3a', 0.4, 0.6));
  const spin = new THREE.Group();
  for (const o of [tire, rim, hub]) { o.castShadow = true; spin.add(o); }
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.03, r * 0.95, 0.07), std('#5f5a54', 0.35, 0.7));
    sp.rotation.x = (i / 5) * Math.PI * 2;
    sp.position.x = 0.105;
    spin.add(sp);
  }
  g.add(spin);
  return g;
}

export class LandingCar {
  group = new THREE.Group();
  private front: THREE.Mesh;
  private back: THREE.Mesh;
  private parts: Part[] = [];
  private wheels: { g: THREE.Group; a: THREE.Vector3; b: THREE.Vector3; ra: number; rb: number }[] = [];
  private sedanOnly: THREE.Object3D[] = [];
  private podOnly: THREE.Object3D[] = [];
  private seats = new THREE.Group();
  private rearBench: THREE.Mesh;
  private driver = new THREE.Group();
  private head = new THREE.Group();
  private book = new THREE.Group();
  private bookL = new THREE.Group();
  private bookR = new THREE.Group();
  private arms: { up: Limb; fore: Limb; hand: THREE.Mesh; sh: THREE.Vector3; side: number }[] = [];
  readonly duration = 6.9;

  constructor() {
    const geo = bodyGeometry();
    this.back = new THREE.Mesh(geo, paintMaterial(THREE.BackSide));
    this.front = new THREE.Mesh(geo, paintMaterial(THREE.FrontSide));
    this.back.renderOrder = 1; this.front.renderOrder = 2;
    this.front.castShadow = true;
    this.group.add(this.back, this.front);

    // wheels
    const wz = (p: typeof SEDAN, t: number) => p.z0 + p.L * t;
    for (const [ta, tb] of [[0.17, 0.16], [0.8, 0.85]]) for (const x of [-1, 1]) {
      const g = wheel(0.34);
      if (x > 0) g.rotation.y = Math.PI;
      const a = new THREE.Vector3(x * 0.84, 0.34, wz(SEDAN, ta)), b = new THREE.Vector3(x * 0.87, 0.37, wz(POD, tb));
      this.wheels.push({ g, a, b, ra: 0.34, rb: 0.37 });
      this.group.add(g);
    }

    // sedan-only details
    const lamp = std('#fff6e6', 0.2, 0, { emissive: new THREE.Color('#fff1d6'), emissiveIntensity: 0.6 });
    const tail = std('#b8321e', 0.3, 0, { emissive: new THREE.Color('#9b2a19'), emissiveIntensity: 0.5 });
    for (const x of [-0.62, 0.62]) {
      this.sedanOnly.push(mesh(new THREE.BoxGeometry(0.34, 0.1, 0.06), lamp, x, 0.7, -2.43));
      this.sedanOnly.push(mesh(new THREE.BoxGeometry(0.34, 0.09, 0.06), tail, x, 0.86, 2.06));
    }
    this.sedanOnly.push(mesh(new THREE.BoxGeometry(0.7, 0.14, 0.05), std('#2a2a2a', 0.5), 0, 0.55, -2.45));
    // pod-only details: light bars, roof sensor pods
    const bar = std('#fff3df', 0.2, 0, { emissive: new THREE.Color('#ffe6bf'), emissiveIntensity: 1.2 });
    this.podOnly.push(mesh(new THREE.BoxGeometry(1.5, 0.05, 0.05), bar, 0, 0.74, -1.88));
    this.podOnly.push(mesh(new THREE.BoxGeometry(1.5, 0.05, 0.05), std('#c23a22', 0.3, 0, { emissive: new THREE.Color('#a32a17'), emissiveIntensity: 0.8 }), 0, 1.0, 1.33));
    const sensor = std('#1f2a31', 0.25, 0.3);
    this.podOnly.push(mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.12, 20), sensor, 0, 1.98, -0.1));
    for (const [x, z] of [[-0.74, -0.55], [0.74, -0.55], [-0.74, 0.95], [0.74, 0.95]]) {
      this.podOnly.push(mesh(new THREE.SphereGeometry(0.065, 14, 10), sensor, x, 1.9, z));
    }
    for (const o of [...this.sedanOnly, ...this.podOnly]) this.group.add(o);

    // seats
    const leather = std('#7A4E3A', 0.55);
    leather.transparent = false;
    for (const x of [-0.38, 0.38]) {
      this.seats.add(mesh(new THREE.BoxGeometry(0.5, 0.12, 0.55), leather, x, 0.45, 0.38));
      this.seats.add(mesh(new THREE.BoxGeometry(0.5, 0.75, 0.12), leather, x, 0.85, 0.7, 0.2));
    }
    this.rearBench = mesh(new THREE.BoxGeometry(1.3, 0.6, 0.15), std('#7A4E3A', 0.55), 0, 0.75, 1.35, 0.2);
    this.group.add(this.seats, this.rearBench);

    this.buildParts();
    this.buildDriver();
    this.set(0);
  }

  private part(dir: [number, number, number], build: (g: THREE.Group, m: (c: string, r?: number, mt?: number) => THREE.Material) => void) {
    const g = new THREE.Group();
    const mats: THREE.Material[] = [];
    build(g, (c, r = 0.6, mt = 0) => { const x = std(c, r, mt); mats.push(x); return x; });
    this.group.add(g);
    this.parts.push({ obj: g, dir: new THREE.Vector3(...dir).normalize(), home: g.position.clone(), mats });
  }

  private buildParts() {
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    // 1 mirrors
    this.part([-1, 0.8, -0.3], (g, m) => {
      const mm = m('#E4572E', 0.35);
      for (const x of [-1, 1]) { g.add(mesh(box(0.08, 0.13, 0.2), mm, x * 1.0, 1.02, -0.62, 0, x * 0.3)); g.add(mesh(box(0.12, 0.04, 0.05), mm, x * 0.93, 1.0, -0.6)); }
    });
    // 2 wipers
    this.part([-0.6, 1, -0.4], (g, m) => {
      const k = m('#1d1f21', 0.5);
      g.add(mesh(box(0.62, 0.02, 0.03), k, -0.3, 1.01, -1.0, 0, 0.18));
      g.add(mesh(box(0.62, 0.02, 0.03), k, 0.32, 1.01, -1.0, 0, 0.18));
    });
    // 3 exhaust
    this.part([-0.8, 0.3, 1], (g, m) => {
      const k = m('#9a958e', 0.35, 0.8);
      g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 12).rotateX(Math.PI / 2), k, -0.45, 0.27, 1.8));
      g.add(mesh(box(0.28, 0.16, 0.45), m('#5d5853', 0.5, 0.6), -0.45, 0.3, 1.2));
    });
    // 4 fuel tank
    this.part([-1, 0.7, 0.2], (g, m) => g.add(mesh(box(0.8, 0.26, 0.55), m('#4b5257', 0.5, 0.4), 0, 0.42, 1.1)));
    // 5 engine
    this.part([-0.5, 1, -0.4], (g, m) => {
      const blk = m('#59606a', 0.45, 0.6);
      g.add(mesh(box(0.62, 0.34, 0.62), blk, 0, 0.55, -1.75));
      for (let i = 0; i < 4; i++) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 12), m('#D9A066', 0.4, 0.5), -0.2 + i * 0.13, 0.76, -1.75));
      g.add(mesh(box(0.5, 0.08, 0.2), m('#2b2b2b', 0.6), 0, 0.74, -1.5));
    });
    // 6 pedals
    this.part([-1, 0.9, 0], (g, m) => {
      const k = m('#2b2b2b', 0.5, 0.4);
      for (const dx of [-0.14, 0, 0.12]) g.add(mesh(box(0.07, 0.12, 0.02), k, -0.38 + dx, 0.48, -0.88, -0.4));
    });
    // 7 gear shifter
    this.part([-0.9, 1, 0.1], (g, m) => {
      g.add(mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.22, 10), m('#2b2b2b', 0.5, 0.5), 0, 0.68, -0.32));
      g.add(mesh(new THREE.SphereGeometry(0.04, 14, 10), m('#7A4E3A', 0.5), 0, 0.8, -0.32));
    });
    // 8 dashboard
    this.part([-0.6, 1, -0.2], (g, m) => {
      const d = m('#2f3438', 0.7);
      g.add(mesh(box(1.55, 0.2, 0.45), d, 0, 0.92, -0.78));
      g.add(mesh(box(0.42, 0.12, 0.18), d, -0.38, 1.06, -0.66));
      g.add(mesh(box(0.3, 0.07, 0.01), m('#D9A066', 0.4), -0.38, 1.06, -0.57));
    });
    // 9 steering wheel (last: the driver lets go)
    this.part([-0.7, 1, 0.1], (g, m) => {
      const k = m('#26292b', 0.45);
      const w = new THREE.Group();
      w.add(mesh(new THREE.TorusGeometry(0.18, 0.022, 10, 36), k, 0, 0, 0));
      for (const a of [0, 2.2, -2.2]) w.add(mesh(box(0.025, 0.17, 0.018), k, Math.sin(a) * 0.085, -Math.cos(a) * 0.085, 0, 0, 0, -a));
      w.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 16).rotateX(Math.PI / 2), k, 0, 0, 0));
      w.position.set(-0.38, 0.98, -0.32);
      w.rotation.x = -0.45;
      g.add(w);
      g.add(mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.38, 10), k, -0.38, 0.9, -0.5, 1.12));
    });
  }

  private buildDriver() {
    const clay = new THREE.MeshStandardMaterial({ color: '#d9b08c', roughness: 0.7 });
    const top = new THREE.MeshStandardMaterial({ color: '#efe4d3', roughness: 0.95 });
    const legs = new THREE.MeshStandardMaterial({ color: '#2c4657', roughness: 0.9 });
    const hair = new THREE.MeshStandardMaterial({ color: '#2a1d17', roughness: 0.8 });
    const d = this.driver;
    const torso = new Limb(0.15, top); torso.set(new THREE.Vector3(0, 0.08, 0), new THREE.Vector3(0, 0.36, -0.03));
    torso.mesh.scale.x = 1.15;
    d.add(torso.mesh);
    const neck = new Limb(0.045, clay); neck.set(new THREE.Vector3(0, 0.46, -0.04), new THREE.Vector3(0, 0.56, -0.06));
    d.add(neck.mesh);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 18), clay);
    skull.scale.set(0.92, 1.12, 1.02);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.106, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    cap.scale.set(0.95, 1.13, 1.06);
    cap.rotation.x = 0.35;
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), hair);
    bun.position.set(0, 0.07, 0.09);
    this.head.add(skull, cap, bun);
    this.head.position.set(0, 0.66, -0.07);
    d.add(this.head);
    for (const x of [-0.1, 0.1]) {
      const th = new Limb(0.075, legs); th.set(new THREE.Vector3(x, 0.02, -0.02), new THREE.Vector3(x, 0.07, -0.45)); d.add(th.mesh);
      const sh = new Limb(0.06, legs); sh.set(new THREE.Vector3(x, 0.07, -0.45), new THREE.Vector3(x, -0.36, -0.6)); d.add(sh.mesh);
    }
    for (const side of [-1, 1]) {
      const up = new Limb(0.05, top), fore = new Limb(0.042, top);
      const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.06, 4, 10), clay);
      d.add(up.mesh, fore.mesh, hand);
      this.arms.push({ up, fore, hand, sh: new THREE.Vector3(side * 0.19, 0.43, -0.02), side });
    }
    // the book
    const cover = new THREE.MeshStandardMaterial({ color: '#243B4A', roughness: 0.7, transparent: true });
    const pages = new THREE.MeshStandardMaterial({ color: '#f6efe2', roughness: 0.9, transparent: true });
    for (const [grp, sgn] of [[this.bookL, -1], [this.bookR, 1]] as const) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.19, 0.008), cover);
      c.position.x = sgn * 0.065;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.012), pages);
      p.position.set(sgn * 0.062, 0, -0.008);
      grp.add(c, p);
      this.book.add(grp);
    }
    d.add(this.book);
    d.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.group.add(d);
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  /** Pose everything for landing time T (seconds). */
  set(T: number) {
    // parts: lift, then drift away and fade
    this.parts.forEach((p, i) => {
      const t0 = 0.6 + i * 0.34;
      const lift = easeInOut(range(T, t0, t0 + 0.5));
      const away = easeOut(range(T, t0 + 0.35, t0 + 1.05));
      p.obj.position.copy(p.home).addScaledVector(p.dir, lift * 0.3 + away * 1.4);
      p.obj.rotation.set(away * 0.25 * p.dir.y, away * 0.4 * p.dir.x, 0);
      const op = 1 - away;
      p.mats.forEach((m) => { m.opacity = op; m.depthWrite = op > 0.6; });
      p.obj.scale.setScalar(lerp(1, 0.94, away));
      p.obj.visible = op > 0.01;
    });
    const morph = easeInOut(range(T, 4.1, 5.7));
    this.front.morphTargetInfluences![0] = morph;
    this.back.morphTargetInfluences![0] = morph;
    for (const w of this.wheels) {
      w.g.position.lerpVectors(w.a, w.b, morph);
      w.g.scale.setScalar(lerp(w.ra, w.rb, morph) / w.ra);
    }
    const fadeA = 1 - range(morph, 0.1, 0.6), fadeB = range(morph, 0.55, 1);
    for (const o of this.sedanOnly) { const m = (o as THREE.Mesh).material as THREE.Material; m.opacity = fadeA; o.visible = fadeA > 0.01; }
    this.podOnly.forEach((o, i) => {
      const m = (o as THREE.Mesh).material as THREE.Material;
      m.opacity = fadeB; o.visible = fadeB > 0.01;
      if (i >= 2) o.scale.setScalar(lerp(0.9, 1, fadeB));
    });
    // seats and driver rise into the pod's higher seating position
    this.seats.position.set(0, morph * 0.3, -morph * 0.05);
    (this.rearBench.material as THREE.Material).opacity = 1 - range(morph, 0, 0.5);
    this.rearBench.visible = morph < 0.5;
    this.driver.position.set(-0.38, lerp(0.52, 0.82, morph), lerp(0.42, 0.37, morph));

    // hands: wheel -> lap -> book
    const release = easeInOut(range(T, 3.25, 3.85));
    const read = easeOut(range(T, 5.4, 6.4));
    const open = easeOut(range(T, 5.9, 6.8));
    this.arms.forEach((a) => {
      const wheel = this.tmpA.set(a.side * 0.15, 0.5, -0.66);
      const lap = this.tmpB.set(a.side * 0.13, 0.12, -0.3);
      const hand = wheel.clone().lerp(lap, release).lerp(new THREE.Vector3(a.side * 0.1, 0.3, -0.36), read);
      const el = elbow(a.sh, hand, 0.29, 0.27, new THREE.Vector3(a.side * 0.8, -1, 0.4), new THREE.Vector3());
      a.up.set(a.sh, el);
      a.fore.set(el, hand);
      a.hand.position.copy(hand);
      a.hand.quaternion.copy(a.fore.mesh.quaternion);
    });
    this.book.position.set(0, 0.32, -0.38);
    this.book.rotation.set(-0.75, 0, 0);
    this.book.visible = read > 0.01;
    this.book.scale.setScalar(lerp(0.9, 1, read));
    this.bookL.rotation.y = lerp(1.45, 0.25, open);
    this.bookR.rotation.y = lerp(-1.45, -0.25, open);
    this.head.rotation.x = -0.28 * read;
  }

  /** Hide the driver's head and the shell once the camera is inside. */
  inside(v: boolean) {
    this.front.visible = this.back.visible = !v;
    this.driver.visible = !v;
    this.seats.visible = !v;
    for (const o of this.podOnly) o.visible = !v && (((o as THREE.Mesh).material as THREE.Material).opacity > 0.01);
    for (const w of this.wheels) w.g.visible = !v;
  }

  spin(distance: number) {
    for (const w of this.wheels) w.g.children[0].rotation.x = -distance / w.rb;
  }

  static clampT(T: number) { return clamp(T, 0, 6.9); }
}
