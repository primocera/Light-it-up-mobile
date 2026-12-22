import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowTexture } from './util.js';

// ---------------------------------------------------------------------------
// Nightfall. Every visit starts in the lavender-blue dusk of the PC game and
// slowly sinks into a starry night (NIGHTFALL_SECS), so the lights you hang
// look better and better the longer you play.
// ---------------------------------------------------------------------------
export const NIGHTFALL_SECS = 300;

// Matched to the PC game's daytime-dusk shots: sunlit snow reads almost white,
// shadows are a clear blue-violet, and the haze is a light periwinkle.
const DUSK = {
  top: 0x5068cc, mid: 0x98a6ec, horizon: 0xd8d8f6, fog: 0xc4c6f0, fogDensity: 0.0095,
  hemiSky: 0x9aa2ee, hemiGround: 0x7a7cc8, hemi: 1.05, sun: 0xfff0e4, sunI: 2.3, fill: 0x9a9cf2, fillI: 0.4,
  mtn: 0xbcc0ea, cap: 0xd6d8f4, exposure: 1.12,
};
// Night like the PC game's town square: a glowing purple-magenta sky, soft
// violet mist and lavender-pink snow (lamps and lights do the rest).
const NIGHT = {
  top: 0x3a2466, mid: 0x7a4aa6, horizon: 0xb680c8, fog: 0x8a64aa, fogDensity: 0.022,
  hemiSky: 0xa080d8, hemiGround: 0x4a3070, hemi: 0.62, sun: 0xc0a8f0, sunI: 0.28, fill: 0x8a5ab8, fillI: 0.2,
  mtn: 0x5a3a8a, cap: 0x8a6ab0, exposure: 1.12,
};
const SUN_DIR = new THREE.Vector3(-0.66, 0.38, 0.5).normalize(); // low sun: long shadows
const MOON_DIR = new THREE.Vector3(-0.55, 0.42, 0.72).normalize();

const _a = new THREE.Color(), _b = new THREE.Color();
const mixHex = (out, a, b, t) => out.copy(_a.setHex(a)).lerp(_b.setHex(b), t);

/** Gradient sky dome: low sun glow at dusk; stars and a moon as night falls. */
export function addSky(scene) {
  const uniforms = {
    top: { value: new THREE.Color(DUSK.top) },
    mid: { value: new THREE.Color(DUSK.mid) },
    horizon: { value: new THREE.Color(DUSK.horizon) },
    sunDir: { value: SUN_DIR.clone() },
    sunCol: { value: new THREE.Color(0xffd8c8) },
    moonDir: { value: MOON_DIR.clone() },
    uNight: { value: 0 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 horizon;
        uniform vec3 sunDir;
        uniform vec3 sunCol;
        uniform vec3 moonDir;
        uniform float uNight;
        varying vec3 vDir;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.28, h));
          c = mix(c, top, smoothstep(0.25, 0.9, h));
          // The sun's last glow, fading out as night comes.
          float s = max(dot(d, sunDir), 0.0);
          c += sunCol * (pow(s, 6.0) * 0.28 + pow(s, 60.0) * 0.35) * (1.0 - uNight);
          c = mix(min(c, vec3(0.92)), c, uNight);
          // Stars come out one by one.
          vec3 p = d * 220.0;
          vec3 cell = floor(p);
          float r = hash(cell);
          float show = smoothstep(r * 0.9, r * 0.9 + 0.1, uNight);
          float star = step(0.972, r) * smoothstep(0.42, 0.0, length(fract(p) - 0.5)) * show;
          c += vec3(0.9, 0.92, 1.0) * star * (0.25 + 0.35 * hash(cell + 7.0)) * smoothstep(0.25, 0.7, h);
          // Moon + halo.
          float m = dot(d, moonDir);
          float moon = smoothstep(0.2, 0.7, uNight);
          c += vec3(0.85, 0.86, 0.9) * smoothstep(0.99955, 0.99975, m) * 0.7 * moon;
          c += vec3(0.35, 0.4, 0.75) * pow(max(m, 0.0), 120.0) * 0.16 * moon;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  scene.add(dome);

  // Hazy far mountains (pre-blended into the sky, unaffected by fog).
  const mtnMat = new THREE.MeshBasicMaterial({ color: DUSK.mtn, fog: false });
  const capMat = new THREE.MeshBasicMaterial({ color: DUSK.cap, fog: false });
  const geo = new THREE.ConeGeometry(1, 1, 7);
  const mtn = new THREE.InstancedMesh(geo, mtnMat, 14);
  const cap = new THREE.InstancedMesh(geo, capMat, 14);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 3.7) * 0.2;
    const r = 150 + (i % 3) * 8;
    const H = 16 + ((i * 37) % 14);
    const W = 60 + ((i * 53) % 30);
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, i);
    m.compose(new THREE.Vector3(Math.cos(a) * r, H / 2 - 6, Math.sin(a) * r), q, new THREE.Vector3(W, H, W));
    mtn.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(Math.cos(a) * r, H - 6 - H * 0.16, Math.sin(a) * r), q, new THREE.Vector3(W * 0.33, H * 0.34, W * 0.33));
    cap.setMatrixAt(i, m);
  }
  mtn.renderOrder = cap.renderOrder = -9;
  scene.add(mtn, cap);

  // Big soft cartoon clouds (white tops, lavender bellies), like the PC game.
  const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true });
  const puffs = [];
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const ball = new THREE.IcosahedronGeometry(1, 3);
  const top = new THREE.Color(0xf4f2ff), belly = new THREE.Color(0xb3aee2), tmpC = new THREE.Color();
  for (let c = 0; c < 9; c++) {
    const a = rnd() * Math.PI * 2, r = 125 + rnd() * 25, y = 38 + rnd() * 26;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    const n = 5 + Math.floor(rnd() * 4), span = 14 + rnd() * 12;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1) - 0.5;
      const sz = (5 + rnd() * 4) * (1 - Math.abs(t) * 0.9);
      const gq = ball.clone();
      gq.scale(sz * 1.25, sz * 0.8, sz);
      gq.translate(-Math.sin(a) * t * span, y + Math.max(0, sz - 5) * 0.6, Math.cos(a) * t * span);
      gq.translate(cx, 0, cz);
      const nrm = gq.attributes.normal, cols = new Float32Array(gq.attributes.position.count * 3);
      for (let v = 0; v < nrm.count; v++) {
        tmpC.copy(belly).lerp(top, THREE.MathUtils.smoothstep(nrm.getY(v), -0.4, 0.6));
        cols.set([tmpC.r, tmpC.g, tmpC.b], v * 3);
      }
      gq.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      puffs.push(gq);
    }
  }
  const clouds = new THREE.Mesh(mergeGeometries(puffs, false), cloudMat);
  clouds.renderOrder = -8;
  scene.add(clouds);
  return { dome, uniforms, mtnMat, capMat, cloudMat };
}

/**
 * Background, haze, sky and lighting, starting at dusk and drifting to night.
 * Returns { update(dt, t, center), night, setNight(v), sun, hemi }.
 */
export function setupAtmosphere(scene, renderer) {
  scene.background = new THREE.Color(DUSK.horizon);
  scene.fog = new THREE.FogExp2(DUSK.fog, DUSK.fogDensity);
  const sky = addSky(scene);

  const hemi = new THREE.HemisphereLight(DUSK.hemiSky, DUSK.hemiGround, DUSK.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(DUSK.sun, DUSK.sunI);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 2;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  const sc = sun.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 90;
  scene.add(sun, sun.target);
  // Cool bounce from the opposite side so shaded walls stay blue, not black.
  const fill = new THREE.DirectionalLight(DUSK.fill, DUSK.fillI);
  fill.position.set(30, 14, -24);
  scene.add(fill);

  let dir = SUN_DIR;
  const place = (center) => {
    sun.target.position.set(center.x, 0, center.z);
    sun.position.set(center.x, 0, center.z).addScaledVector(dir, 45);
  };
  place(new THREE.Vector3());

  const api = {
    sun, hemi,
    night: 0,
    /** 0 = dusk, 1 = full night. */
    setNight(v) {
      const t = THREE.MathUtils.clamp(v, 0, 1);
      api.night = t;
      const e = t * t * (3 - 2 * t);
      const U = sky.uniforms;
      mixHex(U.top.value, DUSK.top, NIGHT.top, e);
      mixHex(U.mid.value, DUSK.mid, NIGHT.mid, e);
      mixHex(U.horizon.value, DUSK.horizon, NIGHT.horizon, e);
      U.uNight.value = e;
      scene.background.copy(U.horizon.value);
      mixHex(scene.fog.color, DUSK.fog, NIGHT.fog, e);
      scene.fog.density = THREE.MathUtils.lerp(DUSK.fogDensity, NIGHT.fogDensity, e);
      mixHex(hemi.color, DUSK.hemiSky, NIGHT.hemiSky, e);
      mixHex(hemi.groundColor, DUSK.hemiGround, NIGHT.hemiGround, e);
      hemi.intensity = THREE.MathUtils.lerp(DUSK.hemi, NIGHT.hemi, e);
      mixHex(sun.color, DUSK.sun, NIGHT.sun, e);
      sun.intensity = THREE.MathUtils.lerp(DUSK.sunI, NIGHT.sunI, e);
      mixHex(fill.color, DUSK.fill, NIGHT.fill, e);
      fill.intensity = THREE.MathUtils.lerp(DUSK.fillI, NIGHT.fillI, e);
      mixHex(sky.mtnMat.color, DUSK.mtn, NIGHT.mtn, e);
      mixHex(sky.capMat.color, DUSK.cap, NIGHT.cap, e);
      // Clouds darken into soft silhouettes at night.
      mixHex(sky.cloudMat.color, 0xffffff, 0x2b3166, e);
      sky.cloudMat.opacity = 1 - 0.35 * e;
      if (renderer) renderer.toneMappingExposure = THREE.MathUtils.lerp(DUSK.exposure, NIGHT.exposure, e);
      // Shadows swing from the low sun to the moon.
      dir = _dirMix.lerpVectors(SUN_DIR, MOON_DIR, e).normalize();
    },
    update(dt, t, center) {
      if (api.night < 1) api.setNight(api.night + dt / NIGHTFALL_SECS);
      if (center) place(center);
    },
  };
  api.setNight(0);
  return api;
}
const _dirMix = new THREE.Vector3();

/** Falling snow that follows the camera target. */
export class Snowfall {
  constructor(scene, count = 1400) {
    this.count = count;
    this.W = 50;
    this.H = 26;
    const pos = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.W;
      pos[i * 3 + 1] = Math.random() * this.H;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.W;
      this.speed[i] = 0.6 + Math.random() * 0.9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.12,
        map: glowTexture(),
        color: 0xe8ebff,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setDensity(fraction) {
    this.points.geometry.setDrawRange(0, Math.floor(this.count * fraction));
  }

  update(dt, t, center) {
    const a = this.points.geometry.attributes.position;
    const p = a.array;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      p[j + 1] -= this.speed[i] * dt;
      p[j] += Math.sin(t * 0.7 + i) * dt * 0.35;
      if (p[j + 1] < 0) p[j + 1] += this.H;
    }
    a.needsUpdate = true;
    this.points.position.set(center.x, 0, center.z);
  }
}
