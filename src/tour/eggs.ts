// Easter eggs: clickable things in and around the car. Each one glows on hover (on touch screens it
// glows once when it first appears), counts toward "Found n/11", and some open a small panel.
// Content comes from `eggs` in src/content/site.ts (placeholders until Amber sends her notes).
import * as THREE from 'three';
import type { Cabin } from './cabins';
import type { UI } from './rides';
import type { Drive } from './world';
import type { Sound } from './audio';
import { eggs as notes, rides as content } from '../content/site';

export const EGG_IDS = ['window', 'pullover', 'dog', 'keychain', 'wave', 'sundial', 'fog', 'book', 'drink', 'radio', 'glovebox'] as const;
export type EggId = (typeof EGG_IDS)[number];
const LABEL: Record<EggId, string> = {
  window: 'Window switch', pullover: '“Pull over” button', dog: 'The dog in the car ahead', keychain: 'Keychain',
  wave: 'The pedestrian', sundial: 'Sun dial', fog: 'Fogged window', book: 'Door pocket', drink: 'Cup holder',
  radio: 'Radio', glovebox: 'Glovebox',
};

export interface EggHost {
  ui: UI;
  sound: Sound;
  /** Set the time of day; returns the hour now shown. */
  cycleHour(): number;
  /** Pause the tour while a panel is open; returns a function that restores it. */
  hold(): () => void;
  touch: boolean;
}

interface Spot {
  id: EggId;
  label: string;
  targets: THREE.Object3D[];
  glow: THREE.MeshStandardMaterial[];
  hit(at?: THREE.Intersection): void;
  /** Pointer drags on this spot draw instead of turning the view. */
  draw?(uv: THREE.Vector2, first: boolean): void;
  born: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const M = (c: THREE.ColorRepresentation, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
};
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };
const STORE = 'av-eggs';

export class Eggs {
  spots: Spot[] = [];
  found: Set<EggId>;
  private ticks: ((dt: number, drive: Drive, t: number) => void)[] = [];
  private hover: Spot | null = null;
  private ray = new THREE.Raycaster();
  private resume: (() => void) | null = null;
  private keysFor = -1;
  private el = {
    panel: document.querySelector<HTMLElement>('#egg')!, title: document.querySelector<HTMLElement>('#egg-title')!,
    eyebrow: document.querySelector<HTMLElement>('#egg-eyebrow')!, body: document.querySelector<HTMLElement>('#egg-body')!,
    close: document.querySelector<HTMLButtonElement>('#egg-close')!, count: document.querySelector<HTMLElement>('#found')!,
    countN: document.querySelector<HTMLElement>('#found .n')!, keys: document.querySelector<HTMLElement>('#egg-keys')!,
  };

  constructor(private host: EggHost) {
    let saved: string[] = [];
    try { saved = JSON.parse(localStorage.getItem(STORE) ?? '[]'); } catch { /* private mode */ }
    this.found = new Set(saved.filter((s): s is EggId => (EGG_IDS as readonly string[]).includes(s)));
    this.el.close.addEventListener('click', () => this.closePanel());
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.isOpen) this.closePanel(); });
    this.count();
  }

  get isOpen() { return this.el.panel.classList.contains('on'); }

  /** Drop the previous ride's spots (their objects go with the old cabin and world). */
  reset() {
    this.spots = [];
    this.ticks = [];
    this.hover = null;
    this.closePanel();
  }

  add(id: EggId, targets: THREE.Object3D[], hit: Spot['hit'], opts: { glow?: THREE.MeshStandardMaterial[]; draw?: Spot['draw']; label?: string } = {}) {
    const glow = opts.glow ?? [];
    for (const m of glow) { m.emissive = new THREE.Color('#ffb35c'); m.emissiveIntensity = 0; }
    const s: Spot = { id, label: opts.label ?? LABEL[id], targets, glow, hit, draw: opts.draw, born: performance.now() };
    this.spots.push(s);
    this.keysFor = -1;
    return s;
  }

  tick(fn: (dt: number, drive: Drive, t: number) => void) { this.ticks.push(fn); }

  mark(id: EggId) {
    if (this.found.has(id)) return;
    this.found.add(id);
    try { localStorage.setItem(STORE, JSON.stringify([...this.found])); } catch { /* private mode */ }
    this.count(true);
    if (this.found.size === EGG_IDS.length) this.host.ui.caption('You found all 11. Thanks for poking around!', 'car');
  }

  private count(bump = false) {
    this.el.countN.textContent = String(this.found.size);
    this.el.count.setAttribute('aria-label', `Found ${this.found.size} of ${EGG_IDS.length} hidden things`);
    this.el.count.classList.toggle('all', this.found.size === EGG_IDS.length);
    if (bump) { this.el.count.classList.remove('bump'); void this.el.count.offsetWidth; this.el.count.classList.add('bump'); }
  }

  show(on: boolean) { this.el.count.classList.toggle('on', on); }

  /** Buttons for keyboard and screen-reader users, one per spot in this ride. */
  syncKeys(ride: number) {
    if (this.keysFor === ride) return;
    this.keysFor = ride;
    this.el.keys.replaceChildren(...this.spots.map((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = s.label;
      b.addEventListener('click', () => {
        if (s.draw) { drawSmiley(s.draw); this.mark(s.id); }
        else s.hit();
      });
      return b;
    }));
  }

  // ------------------------------------------------------------ pointer
  pick(ndc: THREE.Vector2, camera: THREE.Camera) {
    this.ray.setFromCamera(ndc, camera);
    let best: { s: Spot; hit: THREE.Intersection } | null = null;
    for (const s of this.spots) {
      const h = this.ray.intersectObjects(s.targets, true)[0];
      if (h && (!best || h.distance < best.hit.distance)) best = { s, hit: h };
    }
    return best;
  }

  setHover(s: Spot | null) { this.hover = s; }

  update(dt: number, drive: Drive, t: number) {
    const now = performance.now();
    for (const s of this.spots) {
      let g = this.hover === s ? 0.35 + Math.sin(now / 160) * 0.12 : 0;
      // touch screens: one soft pulse when a spot first appears, until it is found
      if (this.host.touch && !this.found.has(s.id)) {
        const a = (now - s.born) / 1000;
        if (a > 0.6 && a < 3.2) g = Math.max(g, Math.sin(((a - 0.6) / 2.6) * Math.PI) * 0.45);
      }
      for (const m of s.glow) m.emissiveIntensity = g;
    }
    for (const f of this.ticks) f(dt, drive, t);
  }

  // ------------------------------------------------------------ panel
  open(id: EggId, title: string, html: string) {
    this.el.eyebrow.textContent = `Found ${this.found.size} of ${EGG_IDS.length}`;
    this.el.title.textContent = title;
    this.el.body.innerHTML = html;
    this.el.panel.dataset.egg = id;
    if (!this.isOpen) {
      this.el.panel.classList.add('on');
      this.resume = this.host.hold();
    }
    this.el.close.focus({ preventScroll: true });
  }

  closePanel() {
    if (!this.isOpen) return;
    this.el.panel.classList.remove('on');
    this.resume?.();
    this.resume = null;
  }
}

// ------------------------------------------------------------------ props
function radioProp() {
  const g = new THREE.Group();
  const body = M('#243B4A', 0.5);
  const dial = M('#E4572E', 0.4);
  g.add(box(0.2, 0.075, 0.09, body, 0, 0, 0));
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 16).rotateX(Math.PI / 2), dial);
  knob.position.set(0.062, 0, 0.048);
  g.add(knob);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.026), new THREE.MeshBasicMaterial({ color: '#ffcf8a', toneMapped: false }));
  screen.position.set(-0.035, 0.012, 0.0455);
  g.add(screen);
  for (let k = 0; k < 4; k++) g.add(box(0.07, 0.003, 0.002, M('#16222b'), -0.035, -0.012 - k * 0.006, 0.0455));
  return { g, glow: [body, dial], screen };
}

function switchProp(onWall: boolean) {
  const g = new THREE.Group();
  const base = M('#2b2b2b', 0.5);
  const rocker = M('#F1E4D1', 0.45);
  if (onWall) {
    g.add(box(0.014, 0.06, 0.11, base));
    const r = box(0.012, 0.036, 0.06, rocker, 0.012, 0, 0);
    r.rotation.z = 0.25;
    g.add(r);
  } else {
    g.add(box(0.11, 0.014, 0.06, base));
    g.add(box(0.06, 0.012, 0.036, rocker, 0, 0.012, 0));
  }
  // a larger invisible target, easier to hit with a finger
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.18), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(hit);
  return { g, glow: [base, rocker] };
}

/** Canvas fog: wiped where the pointer draws, slowly forms again. */
class Fog {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  private last: THREE.Vector2 | null = null;
  private acc = 0;
  constructor(aspect: number) {
    this.canvas.width = 512;
    this.canvas.height = Math.round(512 / aspect);
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.fillStyle = 'rgba(236,240,242,0.42)';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
  }
  draw(uv: THREE.Vector2, first: boolean) {
    const p = new THREE.Vector2(uv.x * this.canvas.width, (1 - uv.y) * this.canvas.height);
    const c = this.ctx;
    c.globalCompositeOperation = 'destination-out';
    c.lineCap = c.lineJoin = 'round';
    c.lineWidth = 22;
    c.beginPath();
    const from = first || !this.last ? p : this.last;
    c.moveTo(from.x, from.y);
    c.lineTo(p.x + 0.01, p.y);
    c.stroke();
    c.globalCompositeOperation = 'source-over';
    this.last = p;
    this.tex.needsUpdate = true;
  }
  update(dt: number) {
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    // fog forms again over about 20 s
    this.ctx.fillStyle = 'rgba(236,240,242,0.012)';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.tex.needsUpdate = true;
  }
}

function drawSmiley(draw: (uv: THREE.Vector2, first: boolean) => void) {
  const pts = (n: number, f: (k: number) => [number, number]) => Array.from({ length: n }, (_, k) => new THREE.Vector2(...f(k / (n - 1))));
  const stroke = (p: THREE.Vector2[]) => p.forEach((v, k) => draw(v, k === 0));
  stroke(pts(28, (t) => [0.5 + 0.22 * Math.cos(t * Math.PI * 2), 0.55 + 0.3 * Math.sin(t * Math.PI * 2)]));
  stroke(pts(3, (t) => [0.42, 0.66 + t * 0.001]));
  stroke(pts(3, (t) => [0.58, 0.66 + t * 0.001]));
  stroke(pts(10, (t) => [0.4 + t * 0.2, 0.46 - Math.sin(t * Math.PI) * 0.08]));
}

// ------------------------------------------------------------------ per-cabin layout (cabin space)
interface Pane { x: number; y0: number; y1: number; z0: number; z1: number }
interface Layout { pane: Pane; sw: [number, number, number]; radio: [number, number, number]; radioRy?: number }
const LAYOUT: Layout[] = [
  { pane: { x: -0.81, y0: 1.0, y1: 1.79, z0: -1.22, z1: 0.85 }, sw: [-0.77, 0.975, -0.32], radio: [0.55, 0.97, -0.9] },
  { pane: { x: -0.97, y0: 0.95, y1: 2.08, z0: -2.15, z1: -0.17 }, sw: [-0.955, 1.02, -0.45], radio: [0.38, 0.92, 0.22], radioRy: Math.PI },
  { pane: { x: -0.82, y0: 0.82, y1: 1.56, z0: -1.48, z1: 0.04 }, sw: [-0.805, 0.88, 0.4], radio: [0.45, 0.86, -1.52] },
  { pane: { x: -1.02, y0: 0.95, y1: 2.04, z0: 0.05, z1: 1.78 }, sw: [-1.005, 1.0, 0.8], radio: [0.45, 0.845, 0.38] },
  { pane: { x: 1.02, y0: 0.95, y1: 2.04, z0: -1.88, z1: -0.06 }, sw: [-0.28, 0.79, -0.12], radio: [0.97, 1.015, 0.25], radioRy: -Math.PI / 2 },
  { pane: { x: -0.82, y0: 1.0, y1: 1.7, z0: 0.0, z1: 1.2 }, sw: [-0.805, 1.04, 0.12], radio: [-0.52, 0.98, -1.15] },
];

/** Build the cabin's easter eggs for ride i (0-based) and register them. */
export function cabinEggs(i: number, cab: Cabin, eggs: Eggs, host: EggHost) {
  const L = LAYOUT[i];
  const g = cab.group;
  // the pod is reused across visits: rebuild its props each time
  g.getObjectByName('eggs')?.removeFromParent();
  const root = new THREE.Group();
  root.name = 'eggs';
  g.add(root);
  const ride = content[i];

  // ---- window: rolls down; road and wind sound come in
  const P = L.pane;
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(P.y0 + 0.005));
  let pane: THREE.Object3D;
  const extraPanes: THREE.Object3D[] = [];
  const podGlass = i === 0 ? g.getObjectByName('glass_side-1') as THREE.Mesh | undefined : undefined;
  if (podGlass) {
    const m = (podGlass.userData.base ??= podGlass.material) as THREE.MeshPhysicalMaterial;
    const mat = m.clone();
    mat.opacity = 0.24;
    mat.clippingPlanes = [clip];
    podGlass.material = mat;
    podGlass.position.y = podGlass.userData.y0 ??= podGlass.position.y;
    pane = podGlass;
  } else {
    const pg = new THREE.Group();
    const w = P.z1 - P.z0, h = P.y1 - P.y0;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshPhysicalMaterial({
      color: '#cfe0e6', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [clip],
    }));
    glass.rotation.y = Math.PI / 2;
    glass.renderOrder = 5;
    pg.add(glass);
    const seal = box(0.025, 0.022, w, M('#2b2b2b', 0.7), 0, h / 2 - 0.011, 0);
    (seal.material as THREE.Material).clippingPlanes = [clip];
    pg.add(seal);
    pg.position.set(P.x, (P.y0 + P.y1) / 2, (P.z0 + P.z1) / 2);
    root.add(pg);
    pane = pg;
  }
  const paneY = pane.position.y;
  const extraY = extraPanes.map((o) => o.position.y);
  let winT = 0, winTo = 0;
  const sw = switchProp(Math.abs(L.sw[0]) > 0.6);
  sw.g.position.set(...L.sw);
  root.add(sw.g);
  eggs.add('window', [sw.g], () => {
    winTo = winTo ? 0 : 1;
    eggs.mark('window');
    host.ui.caption(winTo ? (host.sound.on ? 'Window down. Fresh air.' : 'Window down. Turn the sound on to hear the road.') : 'Window up.', 'car');
  }, { glow: sw.glow });

  // ---- fog on the window (ride 3), drawn with a finger or the cursor
  let fog: Fog | null = null;
  if (i === 2) {
    const w = P.z1 - P.z0, h = P.y1 - P.y0;
    fog = new Fog(w / h);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
      map: fog.tex, transparent: true, depthWrite: false, clippingPlanes: [clip], side: THREE.DoubleSide,
    }));
    plane.rotation.y = Math.PI / 2;
    plane.position.x = 0.012;
    plane.renderOrder = 6;
    pane.add(plane);
    const f = fog;
    eggs.add('fog', [plane], () => {}, { draw: (uv, first) => { f.draw(uv, first); eggs.mark('fog'); } });
  }

  // ---- radio: every ride
  const rd = radioProp();
  rd.g.position.set(...L.radio);
  rd.g.rotation.y = L.radioRy ?? 0;
  root.add(rd.g);
  const radioPanel = () => {
    const songs = notes.songs.map((s) => `<li><b>${esc(s.title)}</b> <span>${esc(s.artist)}</span>${s.url ? ` <a href="${esc(s.url)}" target="_blank" rel="noopener">Listen</a>` : ''}</li>`).join('');
    eggs.open('radio', 'Radio', `<p>${host.sound.radio ? 'Playing a little tune your browser makes as it goes.' : 'The radio is off.'}</p>
      <p class="egg-sub">Amber’s favourites</p><ol class="egg-list">${songs}</ol>
      <button type="button" class="egg-btn" data-radio>${host.sound.radio ? 'Turn the radio off' : 'Turn the radio on'}</button>`);
    document.querySelector<HTMLButtonElement>('#egg [data-radio]')!.addEventListener('click', () => {
      setRadio(!host.sound.radio);
      radioPanel();
    });
  };
  const setRadio = (on: boolean) => {
    if (on && !host.sound.on) host.sound.set(true);
    host.sound.setRadio(on);
    document.dispatchEvent(new CustomEvent('av-sound'));
  };
  eggs.add('radio', [rd.g], () => {
    if (!host.sound.radio) setRadio(true);
    eggs.mark('radio');
    radioPanel();
  }, { glow: rd.glow });

  // ---- one more per ride
  let extra: ((dt: number, drive: Drive, t: number) => void) | null = null;
  if (i === 0) {
    // "Pull over" button on the dash
    const b = new THREE.Group();
    const base = M('#2b2b2b', 0.5), cap = M('#E4572E', 0.35);
    b.add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.014, 24), base));
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.016, 24), cap);
    top.position.y = 0.012;
    b.add(top);
    b.position.set(-0.36, 0.94, -0.93);
    root.add(b);
    let n = 0, press = 0;
    eggs.add('pullover', [b], () => {
      press = 1;
      const facts = notes.pullOver.facts;
      host.ui.caption(n === 0 ? notes.pullOver.refuse : `Since you asked: ${facts[(n - 1) % facts.length]}`, 'car');
      n++;
      eggs.mark('pullover');
    }, { glow: [base, cap] });
    extra = (dt) => { press = Math.max(0, press - dt * 5); top.position.y = 0.012 - press * 0.008; };
  } else if (i === 1) {
    // keychain hanging on the wall; swings with the car
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.83, 12), M('#c9c0b4', 0.3, 0.8));
    pole.position.set(-0.84, 1.235, 0.3);
    root.add(pole);
    const hook = new THREE.Group();
    hook.position.set(-0.815, 1.36, 0.3);
    root.add(hook);
    hook.add(box(0.03, 0.02, 0.02, M('#8a9aa0', 0.3, 0.8)));
    hook.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.12), new THREE.MeshBasicMaterial({ visible: false })), 0, -0.06, 0));
    const swing = new THREE.Group();
    hook.add(swing);
    const metal = M('#c9c0b4', 0.3, 0.9);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 8, 20), metal);
    ring.position.y = -0.03;
    swing.add(ring);
    const charms = ['#E4572E', '#243B4A', '#D9A066', '#5f7f4a', '#3d5a6c', '#7A4E3A'].map((c, k) => {
      const m = M(c, 0.5);
      const ch = box(0.026, 0.034, 0.008, m, (k - 2.5) * 0.012, -0.075 - (k % 2) * 0.012, 0.012);
      ch.rotation.z = (k - 2.5) * 0.12;
      swing.add(ch);
      return m;
    });
    let ang = 0, vel = 0;
    extra = (dt, drive) => {
      // a pendulum pushed by the car's acceleration (the rider faces backward)
      vel += (-drive.a * 0.09 - ang * 14) * dt;
      vel *= Math.exp(-dt * 1.6);
      ang += vel * dt;
      swing.rotation.x = ang;
    };
    eggs.add('keychain', [hook], () => {
      vel += 1.6;
      eggs.mark('keychain');
      const items = content.map((r) => `<li><b>${esc(r.company)}</b> <span>${esc(notes.souvenirs[r.id] ?? '')}</span></li>`).join('');
      eggs.open('keychain', 'Keychain', `<p>One souvenir from every stop.</p><ul class="egg-list">${items}</ul>`);
    }, { glow: [metal, ...charms] });
  } else if (i === 2) {
    // sun dial under the front roof bar: turns the time of day
    const d = new THREE.Group();
    d.position.set(-0.66, 1.54, -0.5);
    root.add(d);
    const face = M('#F1E4D1', 0.5), gn = M('#E4572E', 0.4);
    d.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.012, 32), face));
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const tick = box(0.004, 0.003, 0.016, M('#7A4E3A'), Math.sin(a) * 0.066, -0.007, Math.cos(a) * 0.066);
      tick.rotation.y = a;
      d.add(tick);
    }
    const hand = new THREE.Group();
    hand.position.y = -0.008;
    const tri = box(0.008, 0.03, 0.06, gn, 0, -0.012, 0.024);
    hand.add(tri);
    d.add(hand);
    let spin = 0;
    extra = (dt) => { hand.rotation.y += (spin - hand.rotation.y) * Math.min(1, dt * 5); };
    eggs.add('sundial', [d], () => {
      const h = host.cycleHour();
      spin -= Math.PI / 2;
      eggs.mark('sundial');
      const name = h < 10 ? 'Morning' : h < 15 ? 'Noon' : h < 19 ? 'Golden hour' : 'Night';
      host.ui.caption(`${name}. Turn the dial again for the next time of day.`, 'car');
    }, { glow: [face, gn] });
  } else if (i === 3) {
    // door pocket with the book from the landing
    const pk = new THREE.Group();
    pk.position.set(-1.0, 0.76, 0.2);
    root.add(pk);
    const fabric = M('#7A4E3A', 0.9);
    pk.add(box(0.04, 0.2, 0.34, fabric, 0.02, 0, 0));
    const cover = M('#E4572E', 0.6);
    const book = box(0.024, 0.2, 0.15, cover, 0.008, 0.07, -0.04);
    book.rotation.x = 0.12;
    pk.add(book);
    pk.add(box(0.02, 0.19, 0.004, M('#F6E7D2', 0.9), 0.008, 0.07, 0.035));
    eggs.add('book', [pk], () => {
      eggs.mark('book');
      const b = notes.book;
      eggs.open('book', 'Door pocket', `<p>The book from the start of the ride.</p>
        <p class="egg-big">${esc(b.title)}</p><p class="egg-sub">${esc(b.author)}</p><p>${esc(b.note)}</p>`);
    }, { glow: [fabric, cover] });
  } else if (i === 4) {
    // cup holder on the side table, with a little steam
    const cupG = new THREE.Group();
    cupG.position.set(-0.22, 0.78, 0.36);
    root.add(cupG);
    const holder = M('#2b2b2b', 0.6), cup = M('#F6E7D2', 0.7), sleeve = M('#243B4A', 0.8);
    const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.008, 8, 24).rotateX(Math.PI / 2), holder);
    ringM.position.y = 0.03;
    cupG.add(ringM);
    cupG.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.11, 20), cup), 0, 0.055, 0));
    cupG.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.0415, 0.037, 0.04, 20), sleeve), 0, 0.06, 0));
    cupG.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.012, 20), cup), 0, 0.114, 0));
    const steamM = new THREE.SpriteMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    const puffs = [0, 1, 2].map((k) => { const s = new THREE.Sprite(steamM.clone()); s.scale.setScalar(0.04); cupG.add(s); return { s, k }; });
    extra = (_dt, _d, t) => {
      for (const { s, k } of puffs) {
        const a = ((t * 0.35 + k / 3) % 1);
        s.position.set(Math.sin(t * 2 + k) * 0.012, 0.13 + a * 0.14, 0);
        s.scale.setScalar(0.03 + a * 0.05);
        (s.material as THREE.SpriteMaterial).opacity = Math.sin(a * Math.PI) * 0.25;
      }
    };
    eggs.add('drink', [cupG], () => {
      eggs.mark('drink');
      eggs.open('drink', 'Cup holder', `<p class="egg-big">${esc(notes.drink.name)}</p><p>${esc(notes.drink.note)}</p>`);
    }, { glow: [cup, sleeve] });
  } else if (i === 5) {
    // glovebox in the dash: the lid drops open
    const hinge = new THREE.Group();
    hinge.position.set(0.4, 0.83, -0.992);
    root.add(hinge);
    const lidM = M('#6f675e', 0.7);
    const lid = box(0.42, 0.1, 0.018, lidM, 0, 0.05, 0);
    hinge.add(lid);
    const handle = M('#2b2b2b', 0.5);
    hinge.add(box(0.08, 0.012, 0.012, handle, 0, 0.085, 0.014));
    root.add(box(0.38, 0.085, 0.06, M('#1b1b1b', 0.9), 0.4, 0.875, -1.03));
    root.add(box(0.12, 0.016, 0.08, M('#E4572E', 0.6), 0.33, 0.84, -1.03));
    root.add(box(0.09, 0.03, 0.05, M('#D9A066', 0.6), 0.48, 0.85, -1.03));
    let openT = 0, openTo = 0;
    extra = (dt) => { openT += (openTo - openT) * Math.min(1, dt * 6); hinge.rotation.x = openT * 1.35; };
    eggs.add('glovebox', [hinge], () => {
      openTo = 1;
      eggs.mark('glovebox');
      const list = (xs: string[]) => `<ul class="egg-list">${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      eggs.open('glovebox', 'Glovebox', `<p class="egg-sub">Hobbies</p>${list(notes.hobbies)}<p class="egg-sub">Fun facts</p>${list(notes.facts)}`);
    }, { glow: [lidM, handle] });
  }

  eggs.tick((dt, drive, t) => {
    winT += (winTo - winT) * Math.min(1, dt * 1.6);
    pane.position.y = paneY - winT * (P.y1 - P.y0 - 0.02);
    extraPanes.forEach((o, k) => (o.position.y = extraY[k] - winT * (P.y1 - P.y0 - 0.02)));
    host.sound.update(drive.v, winT);
    fog?.update(dt);
    rd.screen.material.color.set(host.sound.radio ? '#ffcf8a' : '#3a3026');
    extra?.(dt, drive, t);
  });
  void ride;
}

// ------------------------------------------------------------------ the dog in the car ahead (ride 1)
export function dog() {
  const g = new THREE.Group();
  const fur = M('#D9A066', 0.9), dark = M('#7A4E3A', 0.9), nose = M('#1b1b1b', 0.4), tongue = M('#e86f7a', 0.6);
  const head = new THREE.Group();
  g.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), fur));
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 10), fur);
  snout.scale.set(1, 0.8, 1.2);
  snout.position.set(0, -0.03, 0.12);
  head.add(snout);
  head.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), nose), 0, -0.005, 0.2));
  const tg = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), tongue);
  tg.scale.set(1, 0.4, 1.4);
  tg.position.set(0.02, -0.085, 0.15);
  head.add(tg);
  for (const s of [-1, 1]) {
    head.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), nose), s * 0.05, 0.04, 0.11));
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), dark);
    ear.scale.set(0.45, 1.2, 0.8);
    ear.position.set(s * 0.12, -0.02, -0.01);
    ear.name = s < 0 ? 'earL' : 'earR';
    head.add(ear);
  }
  // a larger invisible target around the head, easier to hit
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(hit);
  const paw = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), fur);
  paw.scale.set(1, 0.6, 1.3);
  paw.position.set(0.05, -0.17, 0.08);
  g.add(paw);
  // a heart that pops up when you say hi
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#E4572E';
  x.font = '52px system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('♥', 32, 36);
  const heart = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, depthWrite: false }));
  heart.scale.setScalar(0.22);
  g.add(heart);
  let joy = 0;
  return {
    g, hit, glow: [fur, dark],
    hi() { joy = 1; },
    update(dt: number, t: number) {
      joy = Math.max(0, joy - dt / 2.2);
      const wig = joy > 0 ? Math.sin(t * 22) * 0.35 * joy : Math.sin(t * 1.3) * 0.08;
      head.rotation.z = wig;
      head.rotation.y = Math.sin(t * 0.7) * 0.2;
      (head.getObjectByName('earL')!).rotation.z = -0.2 - Math.abs(Math.sin(t * 9)) * 0.4 * joy;
      (head.getObjectByName('earR')!).rotation.z = 0.2 + Math.abs(Math.sin(t * 9)) * 0.4 * joy;
      heart.position.set(0, 0.2 + (1 - joy) * 0.25, 0);
      (heart.material as THREE.SpriteMaterial).opacity = joy > 0 ? Math.min(1, joy * 2.5) : 0;
    },
  };
}
