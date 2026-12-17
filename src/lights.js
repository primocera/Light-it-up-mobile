import * as THREE from 'three';
import { clamp, easeOutBack } from './util.js';

const VERT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
void main() {
  vec3 c = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    c = instanceColor;
  #endif
  float id = float(gl_InstanceID);
  float tw = 0.78 + 0.22 * sin(uTime * (1.4 + mod(id, 5.0) * 0.35) + id * 2.399);
  vColor = c * tw;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uBoost;
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor * uBoost, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const REVEAL_TIME = 0.5;
const BASE_R = 0.1; // bulb geometry radius; style.bulb scales from this
const GRAVITY = -14; // a bit stronger than real for snappier swings
const DAMPING = 0.985;
const ITER = 14;
const STEP = 1 / 120;

const _m = new THREE.Object3D();
const _c = new THREE.Color();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();

/**
 * String lights with verlet rope physics. A tossed strand starts taut in a
 * throw arc, drops, swings and settles into a natural sag between its hooks.
 */
export class LightStrands {
  constructor(scene, { capacity = 9000, pointLights = 4 } = {}) {
    this.capacity = capacity;
    this.maxLen = 12;
    this.time = 0;
    this.acc = 0;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBoost: { value: 2.4 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(BASE_R, 10, 8), this.material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.wireMat = new THREE.LineBasicMaterial({ color: 0x0f1d14 });
    this.garlandMat = new THREE.MeshLambertMaterial({ color: 0x1f5a35 });
    this.wires = new THREE.Group();
    scene.add(this.wires);

    this.marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.6), transparent: true, opacity: 0.9 }),
    );
    this.marker.visible = false;
    scene.add(this.marker);

    this.pool = [];
    for (let i = 0; i < pointLights; i++) {
      const pl = new THREE.PointLight(0xffc27a, 0, 7, 1.6);
      scene.add(pl);
      this.pool.push(pl);
    }
    this.poolIdx = 0;

    this.strands = [];
    this.active = new Set(); // simulating or revealing
    this.anchor = null;
    this.colorCursor = 0;
    this.onSettle = null;
  }

  setBoost(v) { this.material.uniforms.uBoost.value = v; }

  /** Returns { status: 'anchor'|'strand'|'ended'|'restart'|'full', bulbs? } */
  toss(point, style, { instant = false } = {}) {
    if (!this.anchor) {
      this._setAnchor(point);
      return { status: 'anchor' };
    }
    const a = this.anchor.clone();
    const b = point.clone();
    const len = a.distanceTo(b);
    if (len < 0.35) {
      this.endChain();
      return { status: 'ended' };
    }
    if (len > this.maxLen) {
      this._setAnchor(b);
      return { status: 'restart' };
    }

    // Target sag → rope slack (shallow catenary: sag ≈ sqrt(3/8 · L · ΔL)).
    const vertical = Math.abs(b.y - a.y) / len;
    const sag = Math.min(0.075 * len, 0.55) * (1 - 0.7 * vertical) * (style.garland ? 1.3 : 1);
    const slack = Math.max(0.01, (sag * sag) / (0.375 * len));
    const segs = clamp(Math.round(len / 0.3), 6, 40);
    const rest = (len + slack) / segs;

    const restCurve = (t, out) => {
      out.lerpVectors(a, b, t);
      out.y -= sag * 4 * t * (1 - t);
      return out;
    };

    // Bulbs: `p` = settled position (used for lighting coverage), `t` = position along rope.
    const n = Math.max(2, Math.round(len / style.spacing));
    const scale = style.bulb / BASE_R;
    const entries = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = restCurve(t, new THREE.Vector3());
      const color = style.colors[this.colorCursor++ % style.colors.length];
      entries.push({ p, t, dy: 0, color, s: scale });
      if (style.icicle) {
        const drops = 1 + ((i * 7 + 3) % 3);
        for (let k = 0; k < drops; k++) {
          const dy = 0.13 * (k + 1);
          entries.push({
            p: p.clone().setY(p.y - dy), t, dy,
            color: style.colors[(this.colorCursor + k) % style.colors.length],
            s: scale * (0.9 - k * 0.12),
          });
        }
      }
    }
    if (this.mesh.count + entries.length > this.capacity) return { status: 'full' };

    const start = this.mesh.count;
    entries.forEach((e, i) => this.mesh.setColorAt(start + i, _c.setHex(e.color)));
    this.mesh.count = start + entries.length;
    this.mesh.instanceColor.needsUpdate = true;

    // Rope nodes: start taut along a throw arc so it drops and swings into place.
    const pos = [];
    const prev = [];
    const lift = Math.min(1.2, len * 0.12);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = instant ? restCurve(t, new THREE.Vector3()) : new THREE.Vector3().lerpVectors(a, b, t);
      if (!instant) p.y += lift * 4 * t * (1 - t);
      pos.push(p);
      prev.push(p.clone());
    }

    const geo = new THREE.BufferGeometry().setFromPoints(pos);
    const wire = new THREE.Line(geo, this.wireMat);
    this.wires.add(wire);

    const pl = this.pool.length ? this.pool[this.poolIdx] : null;
    if (pl) {
      this.poolIdx = (this.poolIdx + 1) % this.pool.length;
      pl.color.setHex(style.colors[0]);
      pl.intensity = 5;
    }

    const strand = {
      a, start, entries, wire, light: pl, style,
      pos, prev, rest, segs,
      born: instant ? -10 : this.time,
      still: 0, settled: false, revealed: instant,
      tube: null,
    };
    this.strands.push(strand);
    if (instant) {
      this._settle(strand, true);
    } else {
      this.active.add(strand);
    }
    this._writeStrand(strand);
    this._setAnchor(b);
    return { status: 'strand', bulbs: entries.map((e) => e.p) };
  }

  endChain() {
    this.anchor = null;
    this.marker.visible = false;
  }

  undo() {
    const s = this.strands.pop();
    if (!s) {
      const had = !!this.anchor;
      this.endChain();
      return had;
    }
    this.active.delete(s);
    this.mesh.count = s.start;
    this._removeVisuals(s);
    if (s.light && !this.strands.some((o) => o.light === s.light)) s.light.intensity = 0;
    this._setAnchor(s.a);
    return true;
  }

  allBulbs() {
    const out = [];
    for (const s of this.strands) for (const e of s.entries) out.push(e.p);
    return out;
  }

  clear() {
    for (const s of this.strands) this._removeVisuals(s);
    this.strands = [];
    this.active.clear();
    this.mesh.count = 0;
    for (const pl of this.pool) pl.intensity = 0;
    this.endChain();
  }

  _removeVisuals(s) {
    this.wires.remove(s.wire);
    s.wire.geometry.dispose();
    if (s.tube) {
      this.wires.remove(s.tube);
      s.tube.geometry.dispose();
    }
  }

  _setAnchor(p) {
    this.anchor = p.clone();
    this.marker.position.copy(p);
    this.marker.visible = true;
  }

  _simulate(s, dt) {
    const { pos, prev, rest, segs } = s;
    const g = GRAVITY * dt * dt;
    let motion = 0;
    for (let i = 1; i < segs; i++) {
      const p = pos[i];
      _v.subVectors(p, prev[i]).multiplyScalar(DAMPING);
      prev[i].copy(p);
      p.add(_v);
      p.y += g;
      motion = Math.max(motion, _v.lengthSq());
    }
    for (let k = 0; k < ITER; k++) {
      for (let i = 0; i < segs; i++) {
        const p0 = pos[i], p1 = pos[i + 1];
        _d.subVectors(p1, p0);
        const dist = _d.length() || 1e-6;
        const w0 = i === 0 ? 0 : 1;
        const w1 = i + 1 === segs ? 0 : 1;
        const w = w0 + w1;
        if (!w) continue;
        _d.multiplyScalar((dist - rest) / dist / w);
        if (w0) p0.addScaledVector(_d, 1);
        if (w1) p1.addScaledVector(_d, -1);
      }
    }
    return motion;
  }

  /** Position along the rope at t∈[0,1]. */
  _ropeAt(s, t, out) {
    const f = t * s.segs;
    const i = Math.min(s.segs - 1, Math.floor(f));
    return out.lerpVectors(s.pos[i], s.pos[i + 1], f - i);
  }

  _writeStrand(s) {
    const reveal = s.revealed ? 9 : clamp((this.time - s.born) / REVEAL_TIME, 0, 1.4);
    s.entries.forEach((e, i) => {
      this._ropeAt(s, e.t, _m.position);
      _m.position.y -= e.dy;
      const k = clamp((reveal * 1.2 - e.t) * 5, 0, 1);
      _m.scale.setScalar(Math.max(0.0001, (k < 1 ? easeOutBack(k) : 1) * e.s));
      _m.updateMatrix();
      this.mesh.setMatrixAt(s.start + i, _m.matrix);
    });
    if (reveal >= 1.4) s.revealed = true;
    const attr = s.wire.geometry.attributes.position;
    for (let i = 0; i <= s.segs; i++) attr.setXYZ(i, s.pos[i].x, s.pos[i].y, s.pos[i].z);
    attr.needsUpdate = true;
    s.wire.geometry.computeBoundingSphere();
    if (s.light) this._ropeAt(s, 0.5, s.light.position).y -= 0.2;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  _settle(s, silent = false) {
    s.settled = true;
    if (s.style.garland && !s.tube) {
      const curve = new THREE.CatmullRomCurve3(s.pos.map((p) => p.clone()));
      s.tube = new THREE.Mesh(new THREE.TubeGeometry(curve, s.segs * 2, 0.075, 6, false), this.garlandMat);
      this.wires.add(s.tube);
      s.wire.visible = false;
    }
    if (!silent) this.onSettle?.(s);
  }

  update(dt) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    if (this.marker.visible) this.marker.scale.setScalar(1 + 0.25 * Math.sin(this.time * 6));
    if (!this.active.size) return;

    this.acc = Math.min(this.acc + dt, 0.1);
    const steps = Math.floor(this.acc / STEP);
    this.acc -= steps * STEP;

    for (const s of this.active) {
      if (!s.settled) {
        let motion = 0;
        for (let k = 0; k < steps; k++) motion = this._simulate(s, STEP);
        if (motion < 1e-8 && this.time - s.born > 0.6) s.still++;
        else s.still = 0;
        if (s.still > 20 || this.time - s.born > 6) this._settle(s);
      }
      this._writeStrand(s);
      if (s.settled && s.revealed) this.active.delete(s);
    }
  }
}
