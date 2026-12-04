// Sound, all synthesized (no files, nothing to license): road and wind noise that grows when the
// window is down, and a soft generated radio tune. Off until the visitor turns it on.

const CHORDS = [ // Fmaj7, Em7, Dm7, Cmaj7 (MIDI)
  [53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59],
];
const BAR = 2.4; // seconds per chord (100 bpm, 4 beats)
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Sound {
  on = false;
  radio = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private road!: GainNode;
  private roadLp!: BiquadFilterNode;
  private music!: GainNode;
  private nextBar = 0;
  private bar = 0;
  private timer = 0;

  private init() {
    if (this.ctx) return this.ctx;
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // brown noise loop for road and wind
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    this.roadLp = ctx.createBiquadFilter();
    this.roadLp.type = 'lowpass'; this.roadLp.frequency.value = 400;
    this.road = ctx.createGain(); this.road.gain.value = 0;
    src.connect(this.roadLp).connect(this.road).connect(this.master);
    src.start();
    this.music = ctx.createGain(); this.music.gain.value = 0;
    this.music.connect(this.master);
    return ctx;
  }

  /** Turn all sound on or off. Must run inside a user gesture the first time. */
  set(on: boolean) {
    this.on = on;
    const ctx = this.init();
    if (on) void ctx.resume();
    this.master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.15);
  }

  setRadio(on: boolean) {
    this.radio = on;
    const ctx = this.init();
    this.music.gain.setTargetAtTime(on ? 0.22 : 0, ctx.currentTime, 0.4);
    if (on && !this.timer) {
      this.nextBar = ctx.currentTime + 0.1;
      this.timer = window.setInterval(() => this.schedule(), 200);
      this.schedule();
    }
  }

  /** Per frame: road noise follows speed; louder and brighter with the window down. */
  update(speed: number, windowDown: number) {
    if (!this.ctx || !this.on) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, speed / 12);
    this.road.gain.setTargetAtTime(0.05 + v * (0.08 + windowDown * 0.5), t, 0.3);
    this.roadLp.frequency.setTargetAtTime(300 + windowDown * 900 + v * 300, t, 0.3);
  }

  // a lookahead scheduler: soft pad chords, a plucked melody, a quiet pulse
  private schedule() {
    const ctx = this.ctx!;
    if (!this.radio) {
      if (ctx.currentTime > this.nextBar + 2) { clearInterval(this.timer); this.timer = 0; }
      return;
    }
    while (this.nextBar < ctx.currentTime + 0.6) {
      const t0 = this.nextBar, ch = CHORDS[this.bar % CHORDS.length];
      for (const m of ch) this.tone(hz(m), t0, BAR * 0.98, 'triangle', 0.05, 0.4);
      this.tone(hz(ch[0] - 12), t0, BAR * 0.5, 'sine', 0.12, 0.02);
      this.tone(hz(ch[0] - 12), t0 + BAR * 0.5, BAR * 0.45, 'sine', 0.1, 0.02);
      // melody: a few chord tones an octave up, gently varied per bar
      const steps = [0, 0.75, 1.5, 1.8];
      steps.forEach((s, k) => {
        if ((this.bar + k) % 3 === 2) return;
        const m = ch[(k + this.bar) % 4] + 12;
        this.tone(hz(m), t0 + s * (BAR / 4) * 1.6, 0.5, 'sine', 0.06, 0.005);
      });
      for (let b = 0; b < 4; b++) this.tone(55, t0 + b * (BAR / 4), 0.12, 'sine', b % 2 ? 0.05 : 0.11, 0.002);
      this.nextBar += BAR;
      this.bar++;
    }
  }

  private tone(f: number, t: number, dur: number, type: OscillatorType, peak: number, attack: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.music);
    o.start(t); o.stop(t + dur + 0.05);
  }
}
