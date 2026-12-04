// Ride scripts: scene, cabin, scroll beats (zooms, looks) and road events.
import * as THREE from 'three';
import { World, type SceneSpec, type Hold, type Drive } from './world';
import { loadCabin, loadPod, type Cabin } from './cabins';
import { rides as content } from '../content/site';
import { dog, type Eggs } from './eggs';
import { kitGeometry } from './geo';
import { MATS } from './world';
import { isTouch } from './util';

export interface UI {
  status(text: string, tone?: 'calm' | 'alert' | 'info'): void;
  caption(text: string, who?: 'you' | 'car' | 'sr'): void;
  announce(text: string): void;
  orb(on: boolean): void;
  haptic(): void;
}

export interface Ctx { world: World; drive: Drive; cabin: Cabin; ui: UI; eggs: Eggs; p: number; t: number }

export interface Look { p: number; yaw: number; pitch?: number; /** 0..1: lean toward the right window */ lean?: number }

export interface RideDef {
  vh: number;
  scene: SceneSpec;
  cabin: () => Promise<Cabin> | Cabin;
  /** Card pages by progress (ride 1 shows the intro first). */
  pages?: { p: number; page: number }[];
  looks?: Look[];
  /** Called once when the ride becomes visible; returns the per-frame event updater. */
  start(c: Ctx): (dt: number, c: Ctx) => void;
}

// ------------------------------------------------------------------ props
const lampMat = (c: string) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });

class TrafficLight {
  group = new THREE.Group();
  private lamps: Record<'r' | 'y' | 'g', THREE.MeshBasicMaterial[]> = { r: [], y: [], g: [] };
  constructor(world: World, s: number, d: number) {
    const pole = new THREE.MeshStandardMaterial({ color: '#2f3a40', roughness: 0.6 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.group) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
    };
    add(new THREE.CylinderGeometry(0.09, 0.11, 5.4, 10), pole, 0, 2.7, 0);
    const armLen = Math.abs(d) - 1.2;
    add(new THREE.BoxGeometry(armLen, 0.1, 0.1), pole, -Math.sign(d) * armLen / 2, 5.2, 0);
    for (const [hx, hy] of [[-Math.sign(d) * (armLen - 0.4), 4.75], [-Math.sign(d) * 0.3, 2.9]] as const) {
      const head = new THREE.Group();
      head.position.set(hx, hy, 0.12);
      add(new THREE.BoxGeometry(0.34, 0.95, 0.22), pole, 0, 0, 0, head);
      (['r', 'y', 'g'] as const).forEach((k, i) => {
        const m = lampMat('#222');
        this.lamps[k].push(m);
        const lens = add(new THREE.CircleGeometry(0.11, 20), m, 0, 0.3 - i * 0.3, 0.115, head);
        lens.castShadow = false;
        add(new THREE.BoxGeometry(0.3, 0.03, 0.14), pole, 0, 0.42 - i * 0.3, 0.17, head);
      });
      this.group.add(head);
    }
    const p = world.path.at(s, d);
    this.group.position.set(p.x, 0.15, p.z);
    this.group.rotation.y = p.h;
    world.root.add(this.group);
  }
  set(state: 'r' | 'y' | 'g') {
    const on = { r: '#ff4a2a', y: '#ffb347', g: '#5dffa0' } as const;
    (['r', 'y', 'g'] as const).forEach((k) => this.lamps[k].forEach((m) => m.color.set(k === state ? on[k] : '#2a2522')));
  }
}

/** Red light at a stop line; optional release condition (ride 6 waits for the banner look). */
function redLight(c: Ctx, s: number, opts: { release?: (c: Ctx) => boolean; maxWait?: number; cross?: boolean; lead?: ReturnType<World['car']>; wait?: number; farSide?: boolean } = {}) {
  const tl = new TrafficLight(c.world, s - 3.8, (opts.farSide ? -1 : 1) * (c.world.spec.roadHalf + 0.6));
  // with a car already waiting at the line, stop behind it
  const hold: Hold = { s: s - 3.6 - (opts.lead ? 6.4 : 0), on: false };
  c.drive.holds.push(hold);
  let state: 'g' | 'y' | 'r' | 'go' = 'g', timer = 0;
  let crossCar: ReturnType<World['car']> | null = null;
  tl.set('g');
  return (dt: number, c: Ctx) => {
    const dist = hold.s - c.drive.s;
    if (state === 'g' && c.drive.running && dist < 36 && dist > 5) {
      state = 'y'; timer = 0; hold.on = true; tl.set('y');
      c.ui.status('Slowing for a red light', 'info');
    } else if (state === 'y') {
      timer += dt;
      if (timer > 1.3) { state = 'r'; timer = 0; tl.set('r'); }
    } else if (state === 'r') {
      if (c.drive.v < 0.1) {
        timer += dt;
        c.ui.status('Waiting for green', 'calm');
        if (!crossCar && opts.cross !== false) {
          crossCar = c.world.car(s + 9 - 2.6, 40);
          crossCar.yaw = Math.PI / 2;
        }
      }
      const released = opts.release ? opts.release(c) || timer > (opts.maxWait ?? 16) : timer > (opts.wait ?? 3.4);
      if (released && c.drive.v < 0.1) {
        state = 'go'; tl.set('g'); hold.on = false;
        c.ui.status('Green light. Continuing', 'calm');
      }
    }
    if (state === 'go' && opts.lead) opts.lead.v = Math.min(11, opts.lead.v + 3 * dt);
    if (crossCar) {
      crossCar.d -= 11 * dt;
      c.world.place(crossCar);
      if (crossCar.d < -60) { c.world.root.remove(crossCar.mesh); crossCar = null; }
    }
  };
}

// ------------------------------------------------------------------ helpers
const PED = { skin: '#c48d68', top: '#E4572E', bottom: '#243B4A', hair: '#2a1d17', shoes: '#2a2220' };
const poses = new Map<string, THREE.BufferGeometry>();
const pose = (name: string) => { let g = poses.get(name); if (!g) poses.set(name, (g = kitGeometry(name, PED))); return g; };
const setPose = (m: THREE.Mesh, name: string) => { const g = pose(name); if (m.geometry !== g) m.geometry = g; };
const stopName = (i: number) => content[i]?.stop ?? 'your stop';

function voiceStart(c: Ctx, then: () => void) {
  let t = 0, stage = 0;
  return (dt: number, c: Ctx) => {
    t += dt;
    if (stage === 0) { c.ui.caption('“Let’s go.”', 'you'); c.ui.orb(true); stage = 1; }
    else if (stage === 1 && t > 1.4) { c.ui.caption(`“Starting your ride. First stop: ${stopName(0)}.”`, 'car'); stage = 2; }
    else if (stage === 2 && t > 2.4) { c.ui.orb(false); then(); stage = 3; }
  };
}

const base = (kind: SceneSpec['kind'], seed: number, extra: Partial<SceneSpec> = {}): SceneSpec => ({
  kind, grey: false, seed, path: [], lane: 1.7, roadHalf: 5.5, gaps: [], crossings: [], intersections: [], ...extra,
});

// ------------------------------------------------------------------ the six rides
export const RIDES: RideDef[] = [
  // 1 — Reebee: front row, tablet, city market street, red light, voice command
  {
    vh: 560,
    scene: base('city', 11, {
      grey: false, roadHalf: 5.6, lane: 1.75, path: [], gaps: [[50, 78]], crossings: [57], intersections: [58], clear: [-16, 16],
    }),
    cabin: () => loadPod(),
    pages: [{ p: 0, page: 0 }, { p: 0.3, page: 1 }],
    start(c) {
      c.drive.d = c.drive.dTarget = 4.45;   // parked at the curb for the landing
      c.drive.running = false;
      c.world.oncoming = false;
      c.ui.status('Ready when you are. Say “Let’s go”', 'calm');
      let voice: ((dt: number, c: Ctx) => void) | null = null;
      // a car waiting at the red light, with a dog looking out of the window at us
      const lead = c.world.car(62 - 3.6, 1.75, '#5f7f4a', 'pod');
      const pup = dog();
      pup.g.position.set(-1.07, 1.5, 0.55);
      pup.g.rotation.y = 0.3;
      lead.mesh.add(pup.g);
      c.eggs.add('dog', [pup.hit], () => { pup.hi(); c.eggs.mark('dog'); c.ui.caption('The dog says hi back.', 'car'); }, { glow: pup.glow });
      c.eggs.tick((dt, _d, t) => pup.update(dt, t));
      const light = redLight(c, 62, { lead, wait: 6 });
      let tip = false;
      let announced = false;
      return (dt, c) => {
        if (!voice && c.p > 0.25) {
          voice = voiceStart(c, () => {
            c.drive.running = true; c.drive.dTarget = 1.75; c.world.oncoming = true;
            c.ui.status(`Heading to ${stopName(0)}`, 'calm');
          });
        }
        voice?.(dt, c);
        light(dt, c);
        if (!tip && c.p > 0.07) { tip = true; c.ui.caption(`Tip: ${isTouch() ? 'tap' : 'click'} the tablet to read it. Other things in the car are clickable too.`, 'car'); }
        if (!announced && c.drive.s > 90) { announced = true; c.ui.status(`Arriving at ${stopName(0)} soon`, 'calm'); }
      };
    },
  },
  // 2 — Ford: facing backward, calendar, suburbs, pedestrian crossing, low-floor ramp
  {
    vh: 360,
    scene: base('suburb', 22, { roadHalf: 4.6, lane: 2.0, gaps: [[40, 52]], crossings: [46] }),
    cabin: () => loadCabin('2', { yaw: Math.PI, pitch: -0.2 }),
    looks: [{ p: 0, yaw: 0.95, pitch: -0.12 }, { p: 0.12, yaw: 0.95, pitch: -0.12 }, { p: 0.22, yaw: 0 }],
    start(c) {
      c.world.follower = true;
      c.drive.running = false;
      c.ui.status('Ramp retracting', 'info');
      c.ui.caption('Low-floor ramp: step-free boarding', 'car');
      let t = 0, ped: ReturnType<World['person']> | null = null, walking = false, stood = false, waveT = 0;
      const hold: Hold = { s: 46 - 3.4, on: false };
      c.drive.holds.push(hold);
      return (dt, c) => {
        t += dt;
        c.cabin.act?.('ramp', Math.min(1, t / 2));
        if (t > 2.1 && !c.drive.running) { c.drive.running = true; c.drive.v = 0; c.ui.status(`Heading to ${stopName(1)}`, 'calm'); }
        if (!ped && c.drive.s > 5) {
          ped = c.world.person(46, 6.2, Math.PI / 2);
          // one look for every pose, so walking, standing and waving match
          const m = ped.mesh as THREE.Mesh;
          m.geometry.dispose();
          m.geometry = pose('p_walk_b');
          const mat = MATS.kit.clone();
          m.material = mat;
          const pd = ped;
          // she is small from the shuttle: a larger invisible target
          const hit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 1.2), new THREE.MeshBasicMaterial({ visible: false }));
          hit.position.y = 1;
          m.add(hit);
          c.eggs.add('wave', [hit], () => {
            waveT = 2.6;
            c.eggs.mark('wave');
            c.ui.caption('She waves back.', 'car');
            if (!walking || pd.d < -5.8) pd.yaw = Math.atan2(-(c.drive.d - pd.d), c.drive.s - pd.s);
          }, { glow: [mat] });
        }
        if (ped) {
          const dist = 46 - c.drive.s;
          const m = ped.mesh as THREE.Mesh;
          if (!walking && dist < 30) { walking = true; hold.on = true; c.ui.status('Pedestrian crossing. Yielding', 'alert'); }
          // she crosses, then stops on the far sidewalk and watches the shuttle go
          if (walking && ped.d > -5.9 && waveT <= 0) { ped.d -= 1.6 * dt; c.world.place(ped); }
          else if (walking && ped.d <= -5.9 && !stood) { stood = true; ped.yaw = -Math.PI / 2; c.world.place(ped); setPose(m, 'p_stand_c'); }
          if (waveT > 0) {
            waveT -= dt;
            setPose(m, waveT <= 0 ? (stood || !walking ? 'p_stand_c' : 'p_walk_b') : (waveT * 4) % 1 < 0.5 ? 'p_wave_a' : 'p_wave_b');
            c.world.place(ped);
          }
          if (hold.on && ped.d < -0.4) { hold.on = false; c.ui.status('Crossing clear. Continuing', 'calm'); }
        }
      };
    },
  },
  // 3 — Arctic Wolf: reclined under a glass roof, dashboard, forest highway, lane change, screen reader
  {
    vh: 360,
    scene: base('forest', 33, { roadHalf: 7.2, lane: 5.4, tunnel: [150, 260] }),
    cabin: () => loadCabin('3', { pitch: 0.02 }),
    start(c) {
      c.drive.cruise = 12; c.drive.v = 12; c.drive.running = true;
      const truck = c.world.car(55, 5.4, '#c9c0b4', 'truck');
      truck.v = 6.5;
      let stage = 0;
      return (dt, c) => {
        truck.s += truck.v * dt; c.world.place(truck);
        const gap = truck.s - c.drive.s;
        if (stage === 0 && gap < 32) {
          stage = 1;
          const msg = 'Changing lanes to the left to pass a slower vehicle';
          c.ui.status('Changing lanes: left', 'info');
          c.ui.caption(msg, 'sr');
          c.ui.announce(msg);
        } else if (stage === 1 && gap < 26) {
          stage = 2; c.drive.dTarget = 1.8;
        } else if (stage === 2 && gap < -14) {
          stage = 3; c.ui.status(`Cruising to ${stopName(2)}`, 'calm'); c.ui.announce('Lane change complete');
        }
        if (stage < 2 && gap < 14) c.drive.v = Math.min(c.drive.v, truck.v + 1);
      };
    },
  },
  // 4 — 1Password 2025: back row, facing seats, blocks, coast road, right turn, wheelchair bay
  {
    vh: 360,
    scene: base('coast', 44, { roadHalf: 4.2, lane: 1.9, path: [{ len: 46, k: 0 }, { len: (Math.PI / 2) * 12, k: -1 / 12 }] }),
    cabin: () => loadCabin('4', { pitch: -0.22 }),
    // a look at the wheelchair bay beside the rider, then forward
    looks: [{ p: 0, yaw: -1.2, pitch: -0.42 }, { p: 0.1, yaw: -1.2, pitch: -0.42 }, { p: 0.2, yaw: 0 }],
    start(c) {
      c.drive.running = true; c.drive.v = 7;
      c.ui.caption('Wheelchair bay with tie-downs, next to the door', 'car');
      let stage = 0;
      return (_dt, c) => {
        const s = c.drive.s;
        if (stage === 0 && s > 22) { stage = 1; c.ui.status('Turning right', 'info'); }
        else if (stage === 1 && s > 46 + 19) { stage = 2; c.ui.status(`Coast road to ${stopName(3)}`, 'calm'); }
      };
    },
  },
  // 5 — 1Password 2026: side-facing lounge, laptop + lunch, bridge, urgent stop, large text
  {
    vh: 360,
    scene: base('bridge', 55, { roadHalf: 5.4, lane: 1.8 }),
    cabin: () => loadCabin('5', { yaw: -Math.PI / 2, pitch: -0.25 }),
    start(c) {
      c.drive.running = true; c.drive.v = 9;
      const lead = c.world.car(26, 1.8, '#243B4A');
      lead.v = 9;
      const hold: Hold = { s: 0, on: true, decel: 2.2 };
      c.drive.holds.push(hold);
      let stage = 0, t = 0;
      return (dt, c) => {
        t += dt;
        if (stage === 0 && lead.s > 70) { stage = 1; hold.decel = 8.5; }
        if (stage === 1) { lead.v = Math.max(0, lead.v - 11 * dt); if (lead.v === 0) { stage = 2; t = 0; c.ui.status('Hard stop: car ahead braked', 'alert'); } }
        if (stage === 2 && t > 1.8) { stage = 3; c.ui.status('All clear. Continuing', 'calm'); hold.decel = 2.2; }
        if (stage === 3) lead.v = Math.min(9, lead.v + 2.5 * dt);
        lead.s += lead.v * dt;
        c.world.place(lead);
        hold.s = lead.s - 6.5;
      };
    },
  },
  // 6 — Lindy: front row, sketchbook, downtown waterfront, banner, pull over, haptic arrival
  {
    vh: 460,
    scene: base('downtown', 66, { roadHalf: 7, lane: 1.8, crossings: [], bannerAt: 34 }),
    cabin: () => loadCabin('6', { pitch: -0.2 }),
    looks: [{ p: 0.04, yaw: 0 }, { p: 0.13, yaw: -1.4, pitch: 0.3, lean: 1 }, { p: 0.28, yaw: -1.4, pitch: 0.3, lean: 1 }, { p: 0.36, yaw: 0 }],
    start(c) {
      c.drive.running = true; c.drive.v = 9;
      // the light stands on the far side so its pole does not cut across the billboard
      const light = redLight(c, 34, { release: (c) => c.p > 0.33, maxWait: 30, cross: false, farSide: true });
      let stage = 0;
      let pullHold: Hold | null = null;
      let tDoor = 0;
      return (dt, c) => {
        light(dt, c);
        if (stage === 0 && c.p > 0.8) {
          stage = 1;
          c.ui.status('Finding a spot to pull over', 'info');
          c.drive.dTarget = 5.4;
          pullHold = { s: c.drive.s + Math.max(22, c.drive.v * 3.2), on: true };
          c.drive.holds.push(pullHold);
        }
        if (stage === 1 && pullHold && c.drive.v < 0.05 && c.drive.s > pullHold.s - 1) {
          stage = 2; c.ui.status('You have arrived', 'calm'); c.ui.haptic();
        }
        if (stage === 2) { tDoor = Math.min(1, tDoor + dt / 1.2); c.cabin.act?.('door', tDoor); }
      };
    },
  },
];

export const bannerSpot = (spec: SceneSpec) => spec.bannerAt;
