// Time of day: the sky and sun follow the visitor's local clock, graded warm
// so the palette holds at any hour (noon is creamy, night is navy).
import * as THREE from 'three';
import { clamp, lerp } from './util';

interface Key {
  h: number; top: string; horizon: string; fog: string; sun: string; sunI: number;
  hemiSky: string; hemiGround: string; hemiI: number; night: number; exposure: number;
}

const KEYS: Key[] = [
  { h: 0, top: '#0d1923', horizon: '#2a4152', fog: '#22374a', sun: '#9db3c4', sunI: 0.35, hemiSky: '#3a5468', hemiGround: '#1c1612', hemiI: 0.75, night: 1, exposure: 1.15 },
  { h: 5, top: '#0f1c27', horizon: '#2f4555', fog: '#253a4b', sun: '#9db3c4', sunI: 0.35, hemiSky: '#3a5468', hemiGround: '#1c1612', hemiI: 0.75, night: 1, exposure: 1.15 },
  { h: 6.2, top: '#4a6680', horizon: '#f2b48a', fog: '#d9a88a', sun: '#ffb07a', sunI: 1.7, hemiSky: '#8aa0b0', hemiGround: '#6b4a38', hemiI: 0.85, night: 0.5, exposure: 1.0 },
  { h: 7.6, top: '#7fa5bd', horizon: '#f6d9b5', fog: '#ecd3b4', sun: '#ffd9a8', sunI: 2.4, hemiSky: '#b9c8cf', hemiGround: '#8a6a52', hemiI: 0.95, night: 0, exposure: 0.95 },
  { h: 10, top: '#80aec6', horizon: '#f3e6d3', fog: '#e9dccb', sun: '#fff0da', sunI: 2.8, hemiSky: '#cfdbe0', hemiGround: '#9a7d63', hemiI: 1.0, night: 0, exposure: 0.92 },
  { h: 15, top: '#80aec6', horizon: '#f3e4cf', fog: '#eadac6', sun: '#ffeed4', sunI: 2.8, hemiSky: '#cfd8db', hemiGround: '#9a7d63', hemiI: 1.0, night: 0, exposure: 0.92 },
  { h: 17.4, top: '#6f93ad', horizon: '#f7cf96', fog: '#f0c896', sun: '#ffc078', sunI: 2.6, hemiSky: '#c4c3bc', hemiGround: '#8f6447', hemiI: 0.9, night: 0, exposure: 0.95 },
  { h: 19, top: '#4d6680', horizon: '#f0a36b', fog: '#e2a179', sun: '#ff9a55', sunI: 1.9, hemiSky: '#a59a98', hemiGround: '#7a4e3a', hemiI: 0.85, night: 0.25, exposure: 1.0 },
  { h: 20.4, top: '#1d3040', horizon: '#b98066', fog: '#40505c', sun: '#e08a5a', sunI: 0.5, hemiSky: '#4a6074', hemiGround: '#2a2018', hemiI: 0.75, night: 0.85, exposure: 1.1 },
  { h: 22, top: '#0d1923', horizon: '#2a4152', fog: '#22374a', sun: '#9db3c4', sunI: 0.35, hemiSky: '#3a5468', hemiGround: '#1c1612', hemiI: 0.75, night: 1, exposure: 1.15 },
  { h: 24, top: '#0d1923', horizon: '#2a4152', fog: '#22374a', sun: '#9db3c4', sunI: 0.35, hemiSky: '#3a5468', hemiGround: '#1c1612', hemiI: 0.75, night: 1, exposure: 1.15 },
];

export interface SkyState {
  hour: number;
  top: THREE.Color; horizon: THREE.Color; fog: THREE.Color; sun: THREE.Color; sunI: number;
  hemiSky: THREE.Color; hemiGround: THREE.Color; hemiI: number; night: number; exposure: number;
  sunDir: THREE.Vector3;
}

const c = (hex: string) => new THREE.Color(hex);

export function skyAt(hour: number): SkyState {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = clamp((h - a.h) / (b.h - a.h));
  const mix = (x: string, y: string) => c(x).lerp(c(y), t);
  // Sun arc: rises ~6, sets ~19.6. At night a soft moon sits high.
  const day = (h - 6) / 13.6;
  const elev = day > 0 && day < 1 ? Math.sin(Math.PI * day) * THREE.MathUtils.degToRad(56) + 0.04 : THREE.MathUtils.degToRad(38);
  const az = day > 0 && day < 1 ? Math.PI * day : Math.PI * 0.35;
  const sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), -0.55 * Math.cos(elev)).normalize();
  return {
    hour: h,
    top: mix(a.top, b.top), horizon: mix(a.horizon, b.horizon), fog: mix(a.fog, b.fog),
    sun: mix(a.sun, b.sun), sunI: lerp(a.sunI, b.sunI, t),
    hemiSky: mix(a.hemiSky, b.hemiSky), hemiGround: mix(a.hemiGround, b.hemiGround), hemiI: lerp(a.hemiI, b.hemiI, t),
    night: lerp(a.night, b.night, t), exposure: lerp(a.exposure, b.exposure, t), sunDir,
  };
}

/** Local hour, overridable with ?hour=19.5 for testing and the sun dial later. */
export function localHour() {
  const q = new URLSearchParams(location.search).get('hour');
  if (q !== null && !Number.isNaN(Number(q))) return Number(q);
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60;
}

export class Sky {
  dome: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  state!: SkyState;
  private uni = {
    top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() }, night: { value: 0 },
  };

  constructor(private scene: THREE.Scene, shadowSize: number) {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 top, horizon, ground, sunDir, sunColor; uniform float night;
        varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.22 * (1.0 - night * 0.7));
          // a few stars at night
          vec3 q = floor(d * 220.0);
          float st = step(0.9965, hash(q)) * smoothstep(0.08, 0.4, h) * night;
          col += vec3(st * 0.8);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight();
    scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight();
    this.sunLight.castShadow = true;
    const sc = this.sunLight.shadow;
    sc.mapSize.set(shadowSize, shadowSize);
    sc.camera.near = 1; sc.camera.far = 140;
    sc.camera.left = -26; sc.camera.right = 26; sc.camera.top = 26; sc.camera.bottom = -26;
    sc.bias = -0.0004; sc.normalBias = 0.03;
    scene.add(this.sunLight, this.sunLight.target);
    scene.fog = new THREE.FogExp2(0xffffff, 0.0065);
  }

  set(hour: number, renderer: THREE.WebGLRenderer) {
    const s = (this.state = skyAt(hour));
    this.uni.top.value.copy(s.top);
    this.uni.horizon.value.copy(s.horizon);
    this.uni.ground.value.copy(s.fog).multiplyScalar(0.8);
    this.uni.sunDir.value.copy(s.sunDir);
    this.uni.sunColor.value.copy(s.sun);
    this.uni.night.value = s.night;
    this.hemi.color.copy(s.hemiSky);
    this.hemi.groundColor.copy(s.hemiGround);
    this.hemi.intensity = s.hemiI * 1.25;
    this.sunLight.color.copy(s.sun);
    this.sunLight.intensity = s.sunI;
    (this.scene.fog as THREE.FogExp2).color.copy(s.fog);
    renderer.toneMappingExposure = s.exposure;
  }

  /** Keep the dome and the shadow frustum centred on the camera / vehicle. */
  follow(camPos: THREE.Vector3, focus: THREE.Vector3) {
    this.dome.position.copy(camPos);
    const L = this.sunLight;
    // snap to shadow texels so shadows do not shimmer while driving
    const texel = 52 / L.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    L.target.position.set(fx, 0, fz);
    L.position.set(fx, 0, fz).addScaledVector(this.state.sunDir, 70);
    L.target.updateMatrixWorld();
  }
}
