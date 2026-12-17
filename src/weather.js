import * as THREE from 'three';
import { glowTexture } from './util.js';

// Snowy twilight palette (matches the PC game's lavender-blue dusk).
export const SKY_TOP = 0x4f5fae;
export const SKY_MID = 0x8e98d4;
export const SKY_HORIZON = 0xc9c5ea;
export const FOG_COLOR = 0xb3b1e0;
const SUN_DIR = new THREE.Vector3(-0.62, 0.5, 0.45).normalize();

/** Gradient sky dome with a soft, warm low-sun glow. No stars: it's dusk. */
export function addSky(scene) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(SKY_TOP) },
        mid: { value: new THREE.Color(SKY_MID) },
        horizon: { value: new THREE.Color(SKY_HORIZON) },
        sunDir: { value: SUN_DIR.clone() },
        sunCol: { value: new THREE.Color(0xffd8c8) },
      },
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
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.28, h));
          c = mix(c, top, smoothstep(0.25, 0.9, h));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          c += sunCol * (pow(s, 6.0) * 0.28 + pow(s, 60.0) * 0.35);
          gl_FragColor = vec4(min(c, vec3(0.92)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  scene.add(dome);

  // Hazy far mountains (pre-blended into the sky, unaffected by fog).
  const mtnMat = new THREE.MeshBasicMaterial({ color: 0xb6b6e2, fog: false });
  const capMat = new THREE.MeshBasicMaterial({ color: 0xc8c7ec, fog: false });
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
  return dome;
}

/**
 * Background, haze, sky and the soft twilight lighting.
 * Luminance of snow/sky is kept below ~0.95 so only the HDR bulbs bloom.
 * Returns { update(dt, t, center), sun, hemi } — the sun's shadow camera
 * follows `center` (enable renderer.shadowMap to use it).
 */
export function setupAtmosphere(scene) {
  scene.background = new THREE.Color(SKY_HORIZON);
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0145);
  addSky(scene);

  const hemi = new THREE.HemisphereLight(0x9aa6ff, 0x8a8cc8, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0e4, 1.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  const sc = sun.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 90;
  scene.add(sun, sun.target);
  // Cool bounce from the opposite side so shaded walls stay blue, not black.
  const fill = new THREE.DirectionalLight(0x8f9cff, 0.4);
  fill.position.set(30, 14, -24);
  scene.add(fill);

  const place = (center) => {
    sun.target.position.set(center.x, 0, center.z);
    sun.position.set(center.x, 0, center.z).addScaledVector(SUN_DIR, 45);
  };
  place(new THREE.Vector3());
  return {
    sun, hemi,
    update(dt, t, center) { if (center) place(center); },
  };
}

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
