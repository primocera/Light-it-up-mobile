import * as THREE from 'three';
import { glowTexture, hdr } from './util.js';

export const SKY_TOP = 0x050818;
export const SKY_HORIZON = 0x1a2550;

/** Gradient sky dome, stars and a moon. */
export function addSky(scene) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(SKY_TOP) },
        horizon: { value: new THREE.Color(SKY_HORIZON) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 horizon;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -10;
  scene.add(dome);

  const N = 900;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = Math.random() * Math.PI * 2;
    const v = 0.08 + Math.random() * 0.92;
    const r = 150;
    const y = v * r;
    const rr = Math.sqrt(r * r - y * y);
    pos.set([Math.cos(u) * rr, y, Math.sin(u) * rr], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(
    sg,
    new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, color: 0xcfd8ff, fog: false, transparent: true, opacity: 0.85 }),
  );
  scene.add(stars);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(5, 24, 16), new THREE.MeshBasicMaterial({ color: hdr(0xfff2d0, 1.6), fog: false }));
  moon.position.set(-55, 62, -105);
  scene.add(moon);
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
        size: 0.16,
        map: glowTexture(),
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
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
