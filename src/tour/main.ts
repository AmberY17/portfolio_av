// The tour engine: a self-driving timeline → story beats, blink between rides, camera, HTML on 3D surfaces.
// The timeline position `y` is measured in the old scroll units (vh): landing 0–100, then each ride's vh.
import * as THREE from 'three';
import { Sky, localHour } from './sky';
import { World } from './world';
import { LandingCar } from './car';
import { loadKit } from './geo';
import { type Look, RIDES, type Ctx, type UI } from './rides';
import { loadPod, type Cabin, type Quad } from './cabins';
import { rides as content } from '../content/site';
import { Eggs, cabinEggs, type EggHost } from './eggs';
import { Sound } from './audio';
import { easeInOut, easeOut, range, clamp, lerp, damp, prefersReducedMotion, isTouch } from './util';

const LAND = 100; // landing section (fly-in from the side view into the POV)
const END = 130;  // after the last ride (getting out + the end card)
const RIDE_SECS = [32, 18, 18, 18, 18, 24]; // seconds per ride; the tour stops while a card is zoomed in
const LAND_SECS = 3.4, END_SECS = 5;
const DEG = Math.PI / 180;

interface Runtime { i: number; world: World; cabin: Cabin; ctx: Ctx; tick: (dt: number, c: Ctx) => void }

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

export function boot() {
  const t = new Tour();
  t.start().catch((err) => {
    console.error(err);
    location.replace('/minimal?from=tour');
  });
}

class Tour {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.06, 2400);
  vehicle = new THREE.Group();
  sky!: Sky;
  car!: LandingCar;
  rt: Runtime | null = null;
  pod: Promise<Cabin> | null = null;
  private hapticAt = -1e9;
  private last = performance.now();
  reduced = prefersReducedMotion();
  touch = isTouch();

  starts: number[] = [];
  endStart = 0;
  total = 0;
  vhPx = 800;
  lastW = 0;

  cur = -1;
  building = false;
  blink = { phase: 'idle' as 'idle' | 'close' | 'swap' | 'hold' | 'open', t: 0 };
  landingT = 0;
  landingFast = false;
  y = 0;
  ySm = 0;
  paused = false;
  pending: { y: number; rebuild: boolean } | null = null;
  userYaw = 0;
  userPitch = 0;
  dragging = false;
  lastLook = 0;
  debugTs = Number(new URLSearchParams(location.search).get('ts') ?? 1); // debug: time scale
  headPitch = 0;
  headZ = 0;
  povFov = 62;
  landFov = 30;
  orbOn = false;
  landBlink = 0;
  statusText = '';
  sound = new Sound();
  eggs!: Eggs;
  eggHost!: EggHost;
  hour = localHour();
  focusOn = false;   // the visitor clicked the info object: zoomed in, tour stopped
  focusV = 0;
  private focusWas = false;
  private readOnce = (() => { try { return localStorage.getItem('av-read') === '1'; } catch { return false; } })();
  private ndcV = new THREE.Vector2();

  el = {
    screens: [] as HTMLElement[], status: $('#status'), statusTxt: $('#status .txt'), banner: $('#banner'),
    hero: $('#hero'), route: [] as HTMLButtonElement[], fill: $('.route-fill'), hint: $('#hint'),
    ctl: $('#ctl'), play: $<HTMLButtonElement>('#play'), next: $<HTMLButtonElement>('#next'), nextLbl: $('#next .lbl'),
    captions: $('#captions'), sr: $('#sr'), lids: $('#lids'), lidT: $('.lid--top'), lidB: $('.lid--bot'),
    veil: $('#veil'), veilBar: $('.veil-bar span'), end: $('#end'), again: $('#again'), track: $('#track'),
    sound: $<HTMLButtonElement>('#sound'),
  };

  ui: UI = {
    status: (text, tone = 'calm') => {
      if (text === this.statusText) return;
      this.statusText = text;
      this.el.statusTxt.textContent = text;
      this.el.status.dataset.tone = tone;
    },
    caption: (text, who = 'car') => {
      const cap = document.createElement('p');
      cap.className = 'cap';
      const label = { you: 'You', car: 'Car', sr: 'Screen reader' }[who];
      cap.innerHTML = `<b>${label}</b>`;
      cap.append(text);
      const box = this.el.captions;
      while (box.children.length > 1) box.firstElementChild!.remove();
      box.append(cap);
      setTimeout(() => cap.classList.add('out'), 3400);
      setTimeout(() => cap.remove(), 3700);
    },
    announce: (text) => {
      this.el.sr.textContent = '';
      requestAnimationFrame(() => (this.el.sr.textContent = text));
    },
    orb: (on) => (this.orbOn = on),
    haptic: () => {
      try { navigator.vibrate?.([25, 60, 25]); } catch { /* not allowed */ }
      // the same signal for eyes: cabin lights blink twice and the status line pulses
      this.hapticAt = performance.now();
      this.el.status.classList.remove('buzz');
      void this.el.status.offsetWidth;
      this.el.status.classList.add('buzz');
    },
  };

  async start() {
    const canvas = $<HTMLCanvasElement>('#gl');
    if (!canvas.getContext('webgl2')) throw new Error('WebGL2 unavailable');
    this.el.screens = [...document.querySelectorAll<HTMLElement>('.screen')];
    this.el.route = [...document.querySelectorAll<HTMLButtonElement>('.route button')];

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.touch, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, this.touch ? 1.5 : 1.75));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.localClippingEnabled = true;

    this.sky = new Sky(this.scene, this.touch ? 1024 : 2048);
    this.sky.set(this.hour, r);
    this.el.hero.classList.toggle('night', this.sky.state.night > 0.5);
    this.environment();
    this.progress(0.15);
    this.eggHost = {
      ui: this.ui, sound: this.sound, touch: this.touch,
      hold: () => { const was = this.paused; this.setPaused(true); return () => this.setPaused(was); },
    };
    this.eggs = new Eggs(this.eggHost);
    await loadKit();
    this.car = new LandingCar();
    this.scene.add(this.vehicle);
    this.vehicle.add(this.camera);
    this.vehicle.add(this.car.group);

    this.resize(true);
    addEventListener('resize', () => this.resize(false));
    this.progress(0.3);
    this.pod = loadPod();
    await this.build(0);
    this.progress(1);
    this.wire();
    r.setAnimationLoop(() => this.frame());
    setTimeout(() => this.el.veil.classList.add('gone'), 150);
    if (this.reduced) { this.landingT = this.car.duration; this.setPaused(true); }
    const lt = new URLSearchParams(location.search).get('lt'); // debug: start the landing at this time
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __tour: this, __THREE: THREE });
    if (lt) { this.landingT = Number(lt); this.car.set(this.landingT); }
  }

  private progress(v: number) { this.el.veilBar.style.transform = `scaleX(${v})`; }

  private environment() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(this.sky.dome.geometry, this.sky.dome.material));
    this.scene.environment?.dispose();
    this.scene.environment = pm.fromScene(envScene, 0.02, 0.1, 2000).texture;
    this.scene.environmentIntensity = 0.6;
    pm.dispose();
  }

  private wire() {
    this.el.play.addEventListener('click', () => this.togglePlay());
    this.el.next.addEventListener('click', () => this.next());
    this.el.route.forEach((b, i) => b.addEventListener('click', () => this.go(this.starts[i] + 1, true)));
    this.el.again.addEventListener('click', () => { this.landingT = 0; this.landingFast = false; this.go(0, true); });
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); }
      else if (e.key === 'ArrowRight') this.next();
      else if (e.key === 'ArrowLeft') this.prev();
    });
    // habit scrolling: a gentle note, once in a while
    let hintTimer = 0;
    addEventListener('wheel', () => {
      if (this.el.end.classList.contains('on')) return;
      this.el.hint.style.opacity = '1';
      clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => (this.el.hint.style.opacity = '0'), 2400);
    }, { passive: true });
    // drag to look around; click things; draw on the fogged window
    const gl = this.renderer.domElement;
    let px = 0, py = 0, sx = 0, sy = 0, t0 = 0;
    let drawing: ReturnType<Eggs['pick']> = null;
    gl.addEventListener('pointerdown', (e) => {
      gl.setPointerCapture(e.pointerId);
      px = sx = e.clientX; py = sy = e.clientY; t0 = e.timeStamp;
      const hit = this.inside() ? this.eggs.pick(this.toNdc(e), this.camera) : null;
      if (hit?.s.draw && hit.hit.uv) { drawing = hit; hit.s.draw(hit.hit.uv, true); return; }
      this.dragging = true;
      gl.classList.add('drag');
    });
    gl.addEventListener('pointermove', (e) => {
      if (drawing) {
        const hit = this.eggs.pick(this.toNdc(e), this.camera);
        if (hit?.s === drawing.s && hit.hit.uv) drawing.s.draw!(hit.hit.uv, false);
        return;
      }
      if (!this.dragging) {
        if (e.pointerType !== 'mouse') return;
        const hit = this.inside() ? this.eggs.pick(this.toNdc(e), this.camera) : null;
        const over = !this.focusOn && this.overCard(e);
        this.eggs.setHover(this.focusOn ? null : hit?.s ?? null);
        gl.classList.toggle('point', over || (!!hit && !this.focusOn));
        if (this.rt) this.el.screens[this.rt.i].classList.toggle('hover', over);
        return;
      }
      const k = 2.4 / Math.max(innerWidth, innerHeight);
      this.userYaw = clamp(this.userYaw + (e.clientX - px) * k, -2.2, 2.2);
      this.userPitch = clamp(this.userPitch + (e.clientY - py) * k, -0.55, 0.55);
      px = e.clientX; py = e.clientY;
      this.lastLook = performance.now();
    });
    const up = (e: PointerEvent) => {
      if (drawing) { drawing = null; return; }
      const wasDrag = this.dragging;
      this.dragging = false;
      gl.classList.remove('drag');
      this.lastLook = performance.now();
      const click = wasDrag && e.type === 'pointerup' && Math.hypot(e.clientX - sx, e.clientY - sy) < 7 && e.timeStamp - t0 < 600;
      if (click) this.click(e);
    };
    gl.addEventListener('pointerup', up);
    gl.addEventListener('pointercancel', up);
    gl.addEventListener('pointerleave', () => { if (!this.dragging) { this.eggs.setHover(null); gl.classList.remove('point'); } });
    this.el.sound.addEventListener('click', () => { this.sound.set(!this.sound.on); this.syncSound(); });
    document.addEventListener('av-sound', () => this.syncSound());
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.focusOn && !this.eggs.isOpen) this.setFocus(false); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.renderer.setAnimationLoop(null);
      else { this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame()); }
    });
  }

  private toNdc(e: PointerEvent) { return this.ndcV.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); }
  private inside() { return !!this.rt && this.rt.cabin.group.visible && this.y >= LAND * 0.7 && !this.el.end.classList.contains('on'); }

  /** Is the pointer over the ride's info object (the card in 3D)? */
  private overCard(e: PointerEvent) {
    if (!this.inside() || this.y < LAND) return false;
    const r = this.el.screens[this.rt!.i].getBoundingClientRect();
    return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
  }

  private click(e: PointerEvent) {
    if (this.eggs.isOpen) { this.eggs.closePanel(); return; }
    // zoomed in on the card: a click outside it zooms back out
    if (this.focusOn) { if (!this.overCard(e)) this.setFocus(false); return; }
    const hit = this.inside() ? this.eggs.pick(this.toNdc(e), this.camera) : null;
    if (hit && !hit.s.draw) { hit.s.hit(hit.hit); return; }
    if (this.overCard(e)) this.setFocus(true);
  }

  /** Zoom in on the ride's info object (the tour stops) or back out (it carries on as it was). */
  private setFocus(on: boolean, paused?: boolean) {
    if (on === this.focusOn) { if (paused !== undefined) this.setPaused(paused); return; }
    this.focusOn = on;
    if (on) {
      this.focusWas = this.paused;
      this.setPaused(true);
      if (!this.readOnce) { this.readOnce = true; try { localStorage.setItem('av-read', '1'); } catch { /* private mode */ } }
    } else this.setPaused(paused ?? this.focusWas);
  }

  /** The play/pause button: while zoomed in, it zooms out and plays. */
  private togglePlay() {
    if (this.focusOn) this.setFocus(false, false);
    else this.setPaused(!this.paused);
  }

  private syncSound() {
    this.el.sound.setAttribute('aria-pressed', String(this.sound.on));
    this.el.sound.setAttribute('aria-label', this.sound.on ? 'Turn sound off' : 'Turn sound on');
  }

  private setPaused(v: boolean) {
    this.paused = v;
    this.el.play.setAttribute('aria-pressed', String(v));
    this.el.play.setAttribute('aria-label', v ? 'Play the ride' : 'Pause the ride');
  }

  /** Jump on the timeline behind a blink. `rebuild` restarts the ride even if it is the current one. */
  private go(y: number, rebuild = false) {
    this.pending = { y, rebuild };
    if (this.blink.phase === 'idle') { this.blink.phase = 'close'; this.blink.t = 0; }
  }

  private next() {
    if (this.focusOn) this.setFocus(false, false);
    if (this.y < LAND) {
      if (this.landingT < this.car.duration) this.landingFast = true;
      else this.go(LAND + 1, true);
      return;
    }
    this.go(this.cur < RIDES.length - 1 ? this.starts[this.cur + 1] + 1 : this.endStart, this.cur === RIDES.length - 1 ? false : true);
  }

  private prev() {
    if (this.y < LAND) return;
    const into = this.y - this.starts[this.cur];
    if (into > RIDES[this.cur].vh * 0.1 || this.cur === 0) this.go(this.starts[this.cur] + 1, true);
    else this.go(this.starts[this.cur - 1] + 1, true);
  }

  /** Timeline speed (units per second) at position y. */
  private speed(y: number) {
    if (y < LAND) return this.landingT < this.car.duration + 0.8 ? 0 : LAND / LAND_SECS;
    if (y >= this.endStart) return END / END_SECS;
    const i = this.rideAt(y);
    return RIDES[i].vh / RIDE_SECS[i];
  }

  // ---------------------------------------------------------------- layout
  private resize(force: boolean) {
    const w = innerWidth, h = innerHeight;
    const aspect = w / h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;
    this.povFov = aspect >= 1 ? 62 : clamp((2 * Math.atan(Math.tan(31 * DEG) / aspect)) / DEG, 62, 92);
    this.landFov = aspect >= 1 ? 30 : 60;
    this.camera.updateProjectionMatrix();
    // ignore mobile URL-bar height jitter
    if (force || w !== this.lastW || Math.abs(h - this.vhPx) / this.vhPx > 0.25) {
      this.lastW = w;
      this.vhPx = h;
      let y = LAND;
      this.starts = RIDES.map((d) => { const s = y; y += d.vh; return s; });
      this.endStart = y;
      this.total = y + END;
      }
    const compact = aspect < 0.85;
    this.el.screens.forEach((s) => s.classList.toggle('compact', compact));
  }

  private rideAt(y: number) {
    let i = 0;
    for (let k = 1; k < this.starts.length; k++) if (y >= this.starts[k]) i = k;
    return i;
  }

  // ---------------------------------------------------------------- rides
  private async build(i: number) {
    if (this.rt) {
      this.scene.remove(this.rt.world.root);
      this.rt.world.dispose();
      this.vehicle.remove(this.rt.cabin.group);
    }
    this.eggs.reset();
    if (this.focusOn) this.setFocus(false);
    this.focusV = 0;
    const def = RIDES[i];
    const world = new World(def.scene);
    const cabin = i === 0 ? await this.pod! : await def.cabin();
    cabin.act?.('reset', 0);
    void RIDES[i + 1]?.cabin(); // warm the next cabin while this ride plays
    this.vehicle.add(cabin.group);
    this.scene.add(world.root);
    const ctx: Ctx = { world, drive: world.drive, cabin, ui: this.ui, eggs: this.eggs, p: 0, t: 0 };
    cabinEggs(i, cabin, this.eggs, this.eggHost);
    this.statusText = '';
    this.ui.status(`Heading to ${content[i].stop}`, 'calm');
    const tick = def.start(ctx);
    world.prime(world.drive.s);
    this.rt = { i, world, cabin, ctx, tick };
    this.cur = i;
    this.car.group.visible = i === 0;
    if (i === 0 && this.landingT >= this.car.duration) this.car.set(this.car.duration);
    // screens: only this ride's, sized to the object's aspect
    this.el.screens.forEach((s, k) => {
      s.style.visibility = 'hidden';
      if (k !== i) return;
      const [tl, tr, , bl] = cabin.screen;
      s.style.height = `${1440 / (tl.distanceTo(tr) / tl.distanceTo(bl))}px`;
      s.dataset.page = '0';
    });
    this.el.status.classList.toggle('large', i === 4);
    if (def.scene.bannerAt) this.makeBanner(world, def.scene.bannerAt);
    this.el.route.forEach((b, k) => {
      b.toggleAttribute('aria-current', false);
      if (k === i) b.setAttribute('aria-current', 'step');
      b.classList.toggle('done', k < i);
    });
  }

  private makeBanner(world: World, s: number) {
    const W = 9, H = 3;
    // square to the rider waiting at the red light, framed by the door window, below the roofline
    const center = world.path.at(s - 3.2, 12);
    const look = world.path.at(s - 3.2, 1.8);
    const g = new THREE.Group();
    g.position.set(center.x, 3.55, center.z);
    g.lookAt(look.x, 3.55, look.z);
    const post = new THREE.MeshStandardMaterial({ color: '#2f3a40', roughness: 0.6 });
    for (const x of [-3, 3]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.25, 3.55, 0.25), post);
      p.position.set(x, -1.78, -0.2); p.castShadow = true; g.add(p);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, H + 0.3, 0.2), post);
    board.position.z = -0.12; board.castShadow = true;
    g.add(board);
    // the face is a texture in the world (not an HTML overlay), so the cabin hides it like any real sign
    const tex = this.bannerTexture();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.85,
    }));
    face.position.z = 0.001;
    g.add(face);
    world.root.add(g);
  }

  /** Draw the billboard from the hidden #banner element's text and styles. */
  private bannerTexture() {
    const c = document.createElement('canvas');
    c.width = 1800; c.height = 600;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const draw = () => {
      const x = c.getContext('2d')!;
      const el = this.el.banner;
      x.fillStyle = getComputedStyle(el).backgroundColor || '#E4572E';
      x.fillRect(0, 0, c.width, c.height);
      const ps = [...el.querySelectorAll('p')].map((p) => ({ p, cs: getComputedStyle(p) }));
      const lines = ps.map(({ p, cs }) => ({ text: p.textContent ?? '', size: parseFloat(cs.fontSize), top: parseFloat(cs.marginTop) || 0, cs }));
      const total = lines.reduce((h, l, k) => h + l.size * (k ? 1.2 : 0.95) + l.top, 0);
      let y = (c.height - total) / 2;
      x.textBaseline = 'top';
      for (const [k, l] of lines.entries()) {
        y += l.top;
        let size = l.size;
        const font = (sz: number) => `${l.cs.fontWeight} ${sz}px ${l.cs.fontFamily}`;
        x.font = font(size);
        (x as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = k === 0 ? `${-0.03 * size}px` : '0px';
        const w = x.measureText(l.text).width;
        if (w > 1620) { size *= 1620 / w; x.font = font(size); }
        x.fillStyle = l.cs.color;
        x.fillText(l.text, 90, y);
        y += l.size * (k ? 1.2 : 0.95);
      }
      tex.needsUpdate = true;
    };
    draw();
    void document.fonts?.ready.then(draw);
    return tex;
  }

  // ---------------------------------------------------------------- blink
  private lids(v: number) {
    if (this.reduced) {
      this.el.lids.style.background = `rgba(5,8,10,${v})`;
      return;
    }
    this.el.lidT.style.transform = `translateY(${-101 + 101 * v}%)`;
    this.el.lidB.style.transform = `translateY(${101 - 101 * v}%)`;
  }

  private updateBlink(dt: number) {
    const b = this.blink;
    if (b.phase === 'close') {
      b.t = Math.min(1, b.t + dt / 0.24);
      this.lids(easeInOut(b.t));
      if (b.t >= 1) {
        b.phase = 'swap';
        const jump = this.pending;
        this.pending = null;
        if (jump) this.y = this.ySm = jump.y;
        if (jump && jump.y < LAND) this.landingT = Math.min(this.landingT, jump.y > 0 ? this.car.duration : 0);
        const target = this.rideAt(this.y);
        if (target === this.cur && !jump?.rebuild) { b.phase = 'hold'; b.t = 0; return; }
        this.building = true;
        this.build(target).then(() => {
          this.building = false;
          b.phase = 'hold'; b.t = 0;
        });
      }
    } else if (b.phase === 'hold') {
      b.t += dt / 0.12;
      if (b.t >= 1) { b.phase = 'open'; b.t = 0; }
    } else if (b.phase === 'open') {
      b.t = Math.min(1, b.t + dt / 0.42);
      this.lids(1 - easeOut(b.t));
      if (b.t >= 1) b.phase = 'idle';
    }
  }

  // ---------------------------------------------------------------- per frame
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000) * this.debugTs;
    this.last = now;
    const busy = this.blink.phase !== 'idle' || this.building;
    if (!this.paused && !busy) this.y = Math.min(this.total, this.y + this.speed(this.y) * dt);
    const y = this.y;
    this.ySm = y;
    const sdt = this.paused ? 0 : dt;

    const target = this.rideAt(y);
    if (target !== this.cur && this.blink.phase === 'idle' && !this.building) { this.blink.phase = 'close'; this.blink.t = 0; }
    this.updateBlink(dt);
    if (this.blink.phase === 'idle') this.lids(this.landBlink);
    const rt = this.rt;
    // while the next ride loads behind closed eyes, the old one must not run on (its events would fire)
    if (!rt || this.building) return;
    const i = rt.i;
    const def = RIDES[i];
    const p = clamp((this.ySm - this.starts[i]) / def.vh, 0, 1);
    rt.ctx.p = p;
    rt.ctx.t += sdt;

    // landing sequence (plays on its own; scrolling fast-forwards it)
    let land = 1;
    if (i === 0) {
      if (this.landingT < this.car.duration + 0.8 && !this.paused) {
        this.landingT = Math.min(this.car.duration + 0.8, this.landingT + dt * (this.landingFast ? 7 : 1));
        this.car.set(Math.min(this.landingT, this.car.duration));
      }
      land = range(this.ySm, 0, LAND);
    }

    rt.tick(sdt, rt.ctx);
    const drive = rt.world.drive;
    drive.update(sdt);
    rt.world.update(sdt, this.sky.state.night);
    rt.cabin.update?.(sdt, drive, rt.ctx.t);
    this.eggs.update(dt, drive, rt.ctx.t);
    this.focusV = damp(this.focusV, this.focusOn ? 1 : 0, 4, dt);
    const pose = rt.world.path.at(drive.s, drive.d);
    this.vehicle.position.set(pose.x, 0, pose.z);
    this.vehicle.rotation.y = pose.h + drive.yaw();
    if (i === 0) this.car.spin(drive.s);

    const zoom = this.placeCamera(rt, p, land, dt, y);
    this.scene.updateMatrixWorld();
    this.sky.follow(this.camera.getWorldPosition(this.tmpV), this.vehicle.position);

    // cabin glow: strips brighter at night, voice orb pulses while listening
    const night = this.sky.state.night;
    rt.cabin.glows.forEach((m, k) => {
      const base = 0.45 + night * 0.9;
      const hp = (performance.now() - this.hapticAt) / 1000;
      const buzz = hp < 1.1 ? 1 + 1.6 * Math.max(0, Math.sin(hp * Math.PI * 3.6)) : 1;
      const pulse = (k === 1 && this.orbOn ? 1 + Math.sin(rt.ctx.t * 9) * 0.6 : 1) * buzz;
      m.color.setRGB(1 * base * pulse, 0.7 * base * pulse, 0.36 * base * pulse);
    });

    this.dom(rt, p, zoom, land, y);
    this.renderer.render(this.scene, this.camera);
  }

  private look(p: number) {
    const ks = RIDES[this.cur].looks;
    const at = (l: Look) => ({ yaw: l.yaw, pitch: l.pitch ?? 0, lean: l.lean ?? 0 });
    if (!ks?.length) return { yaw: 0, pitch: 0, lean: 0 };
    if (p <= ks[0].p) return at(ks[0]);
    for (let k = 0; k < ks.length - 1; k++) {
      const a = at(ks[k]), b = at(ks[k + 1]);
      if (p <= ks[k + 1].p) {
        const t = easeInOut(range(p, ks[k].p, ks[k + 1].p));
        return { yaw: lerp(a.yaw, b.yaw, t), pitch: lerp(a.pitch, b.pitch, t), lean: lerp(a.lean, b.lean, t) };
      }
    }
    return at(ks[ks.length - 1]);
  }

  /** Which page of the ride's card shows at progress p (ride 1 starts with the intro). */
  private pageAt(p: number) {
    let page = 0;
    for (const pg of RIDES[this.cur].pages ?? []) if (p >= pg.p) page = pg.page;
    return page;
  }

  /** Camera pose that frames a quad (in vehicle space). */
  private fit(q: Quad, fill = 0.88, lift = 0) {
    const [tl, tr, br, bl] = q;
    const c = tl.clone().add(tr).add(br).add(bl).multiplyScalar(0.25);
    const u = tr.clone().sub(tl), v = tl.clone().sub(bl);
    const w = u.length(), h = v.length();
    u.normalize(); v.normalize();
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    const tanV = Math.tan((this.povFov * DEG) / 2);
    const dist = Math.max(h / 2 / tanV, w / 2 / (tanV * this.camera.aspect)) / fill;
    // lift: move the card up by this fraction of the view height (room for the controls below)
    const pos = c.addScaledVector(n, dist).addScaledVector(v, -lift * 2 * dist * tanV);
    const m = new THREE.Matrix4().makeBasis(u, new THREE.Vector3().crossVectors(n, u), n);
    return { pos, q: new THREE.Quaternion().setFromRotationMatrix(m) };
  }

  private placeCamera(rt: Runtime, p: number, land: number, dt: number, y: number) {
    const cab = rt.cabin, drive = rt.world.drive, cam = this.camera;
    const L = this.look(p);
    this.headPitch = damp(this.headPitch, this.reduced ? 0 : clamp(drive.a * 0.011, -0.1, 0.04), 5, dt);
    this.headZ = damp(this.headZ, this.reduced ? 0 : clamp(drive.a * 0.006, -0.06, 0.02), 5, dt);
    const bob = this.reduced ? 0 : Math.sin(rt.ctx.t * 11) * 0.0012 * clamp(drive.v / 9);
    const pos = cab.eye.clone().add(this.tmpV.set(0, bob, this.headZ));
    // leaning toward the window to look up at something (the roof would hide it otherwise)
    if (L.lean) pos.add(this.tmpV.set(0.33, -0.07, -0.1).multiplyScalar(L.lean));
    const zNow = this.focusV;
    if (!this.dragging && (zNow > 0.01 || performance.now() - this.lastLook > 6000)) {
      this.userYaw = damp(this.userYaw, 0, 2.5, dt);
      this.userPitch = damp(this.userPitch, 0, 2.5, dt);
    }
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(cab.pitch + L.pitch + this.headPitch + this.userPitch, cab.yaw + L.yaw + this.userYaw, 0, 'YXZ'));
    let fov = this.povFov;

    const page = this.pageAt(p);
    const z = easeInOut(this.focusV);
    if (z > 0) {
      const f = this.fit(cab.screen, this.camera.aspect < 0.85 ? 0.9 : 0.8, 0.045);
      pos.lerp(f.pos, z);
      quat.slerp(f.q, z);
    }

    // getting out at the end of the last ride
    if (rt.i === RIDES.length - 1) {
      const e = easeInOut(range(y, this.starts[rt.i] + RIDES[rt.i].vh * 0.92, this.endStart + 24));
      if (e > 0) {
        const out = new THREE.Vector3(2.6, 1.7, -2.2);
        const m = new THREE.Matrix4().lookAt(out, new THREE.Vector3(0, 1.1, 0.4), new THREE.Vector3(0, 1, 0));
        pos.lerp(out, e);
        quat.slerp(this.tmpQ.setFromRotationMatrix(m), e);
      }
    }

    let inside = true;
    if (rt.i === 0 && land < 1) {
      // dolly toward the driver's window, blink, open our eyes in the driver's seat, turn to face forward
      const tanV = Math.tan((this.landFov * DEG) / 2);
      const dist = cam.aspect >= 1 ? clamp(Math.max(3.3 / (tanV * cam.aspect), 1.9 / tanV), 8, 12) : clamp(2.7 / (tanV * cam.aspect), 6.5, 8.6);
      const P0 = new THREE.Vector3(-dist, 1.35, -0.25);
      const aim0 = new THREE.Vector3(0, cam.aspect >= 1 ? 1.45 : 1.8, -0.25);
      // come up to the driver's window from a little above, looking down at the rider and the book
      // (at head height the door hides everything below the shoulders)
      const W = new THREE.Vector3(-1.75, cab.eye.y + 0.32, cab.eye.z - 0.15);
      const read = cab.eye.clone().add(new THREE.Vector3(0, -0.38, -0.12));
      if (land < 0.64) {
        const a = easeInOut(range(land, 0, 0.64));
        const P = P0.clone().lerp(W, a);
        const aim = aim0.clone().lerp(read, a);
        quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(P, aim, new THREE.Vector3(0, 1, 0)));
        pos.copy(P);
        inside = false;
      } else {
        const left = new THREE.Quaternion().setFromEuler(new THREE.Euler(cab.pitch - 0.08, Math.PI / 2 - 0.75, 0, 'YXZ'));
        quat.copy(left.slerp(quat, easeInOut(range(land, 0.7, 1))));
      }
      fov = lerp(this.landFov, this.povFov, easeInOut(range(land, 0.25, 0.64)));
      this.car.clearGlass(easeInOut(range(land, 0.2, 0.55)));
      this.landBlink = clamp(1 - Math.abs(land - 0.64) / 0.07);
    } else this.landBlink = 0;
    this.car.inside(inside);
    cab.group.visible = inside;
    if (rt.i === 0) this.car.group.visible = true;

    cam.position.copy(pos);
    cam.quaternion.copy(quat);
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.el.screens[rt.i].dataset.page = String(page);
    return z;
  }

  // ---------------------------------------------------------------- DOM
  private ndc = new THREE.Vector3();

  /** Map an element of size bw×bh onto a 3D quad with a CSS homography. */
  private project(el: HTMLElement, q: Quad, obj: THREE.Object3D, bw: number, bh: number, show: boolean) {
    if (!show) { el.style.visibility = 'hidden'; return; }
    const W = innerWidth, H = innerHeight;
    const pts: number[] = [];
    for (const c of q) {
      const v = this.ndc.copy(c).applyMatrix4(obj.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
      if (v.z > -0.02) { el.style.visibility = 'hidden'; return; }
      v.applyMatrix4(this.camera.projectionMatrix);
      pts.push(((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H);
    }
    const [x0, y0, x1, y1, x2, y2, x3, y3] = pts;
    // facing check (screen-space winding)
    const area = (x1 - x0) * (y3 - y0) - (y1 - y0) * (x3 - x0);
    if (area <= 0) { el.style.visibility = 'hidden'; return; }
    // unit square -> quad (Heckbert), corners TL(0,0) TR(1,0) BR(1,1) BL(0,1)
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(dx3) < 1e-6 && Math.abs(dy3) < 1e-6) {
      a = x1 - x0; b = x2 - x1; c = x0; d = y1 - y0; e = y2 - y1; f = y0; g = 0; h = 0;
    } else {
      const den = dx1 * dy2 - dx2 * dy1;
      g = (dx3 * dy2 - dx2 * dy3) / den;
      h = (dx1 * dy3 - dx3 * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
    }
    el.style.transform = `matrix3d(${a / bw},${d / bw},0,${g / bw},${b / bh},${e / bh},0,${h / bh},0,0,1,0,${c},${f},0,1)`;
    el.style.visibility = 'visible';
  }

  private domState = { hero: -1, label: '', end: false, fill: -1, invite: false };

  private dom(rt: Runtime, _p: number, zoom: number, land: number, y: number) {
    const inside = rt.cabin.group.visible;
    const scr = this.el.screens[rt.i];
    this.project(scr, rt.cabin.screen, rt.cabin.group, 1440, parseFloat(scr.style.height) || 960, inside);
    if (rt.cabin.status) this.project(this.el.status, rt.cabin.status, rt.cabin.group, 1500, 240, inside && zoom < 0.98);
    else this.el.status.style.visibility = 'hidden';

    const s = this.domState;
    const hero = rt.i === 0 ? 1 - range(y, 3, 40) : 0;
    if (Math.abs(hero - s.hero) > 0.005) { s.hero = hero; this.el.hero.style.opacity = String(hero); this.el.hero.style.visibility = hero > 0 ? 'visible' : 'hidden'; }
    const last = RIDES.length - 1;
    const label = y < LAND ? 'Skip intro' : y >= this.endStart ? 'Finish' : rt.i < last ? 'Next stop' : 'Finish';
    if (label !== s.label) { s.label = label; this.el.nextLbl.textContent = label; }
    // until the visitor has opened a card once, the card pulses softly to say it can be clicked
    const invite = !this.readOnce && !this.focusOn && y >= LAND && zoom < 0.05;
    if (invite !== s.invite) { s.invite = invite; this.el.screens.forEach((el) => el.classList.toggle('invite', invite)); }
    scr.classList.toggle('zoomed', zoom > 0.5);
    const end = rt.i === RIDES.length - 1 && y > this.endStart + 8;
    this.eggs.show(y >= LAND && !end);
    this.eggs.syncKeys(rt.i);
    if (end !== s.end) { s.end = end; this.el.end.classList.toggle('on', end); this.el.ctl.classList.toggle('off', end); }
    const fill = clamp((y - this.starts[0]) / (this.endStart - this.starts[0]));
    if (Math.abs(fill - s.fill) > 0.002) { s.fill = fill; this.el.fill.style.transform = `scaleX(${fill})`; }
    void land;
  }
}
