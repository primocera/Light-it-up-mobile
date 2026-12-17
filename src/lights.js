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

const REVEAL_TIME = 0.42;
const WIRE_PTS = 32;
const BASE_R = 0.1; // bulb geometry radius; style.bulb scales from this

const _m = new THREE.Object3D();
const _c = new THREE.Color();

/**
 * Every string of lights in the level. First toss plants an anchor; each next
 * toss strings a sagging strand from the previous point to the new one.
 * Styles: colors, bulb size, spacing, icicle drops, pine garland.
 */
export class LightStrands {
  constructor(scene, capacity = 9000) {
    this.capacity = capacity;
    this.maxLen = 12;
    this.time = 0;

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
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffc27a, 0, 7, 1.6);
      scene.add(pl);
      this.pool.push(pl);
    }
    this.poolIdx = 0;

    this.strands = [];
    this.animating = new Set();
    this.anchor = null;
    this.colorCursor = 0;
  }

  setBoost(v) { this.material.uniforms.uBoost.value = v; }

  /** Returns { status: 'anchor'|'strand'|'ended'|'restart'|'full', bulbs? } */
  toss(point, style) {
    if (!this.anchor) {
      this._setAnchor(point);
      return { status: 'anchor' };
    }
    const a = this.anchor;
    const len = a.distanceTo(point);
    if (len < 0.35) {
      this.endChain();
      return { status: 'ended' };
    }
    if (len > this.maxLen) {
      this._setAnchor(point);
      return { status: 'restart' };
    }

    const vertical = Math.abs(point.y - a.y) / len;
    const sag = Math.min(0.075 * len, 0.55) * (1 - 0.7 * vertical) * (style.garland ? 1.3 : 1);
    const curve = (t, out) => {
      out.lerpVectors(a, point, t);
      out.y -= sag * 4 * t * (1 - t);
      return out;
    };

    const n = Math.max(2, Math.round(len / style.spacing));
    const scale = style.bulb / BASE_R;
    const entries = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = curve(t, new THREE.Vector3());
      const color = style.colors[this.colorCursor++ % style.colors.length];
      entries.push({ p, t, color, s: scale });
      if (style.icicle) {
        const drops = 1 + ((i * 7 + 3) % 3);
        for (let k = 0; k < drops; k++) {
          entries.push({
            p: p.clone().setY(p.y - 0.13 * (k + 1)),
            t: t + 0.03 * (k + 1),
            color: style.colors[(this.colorCursor + k) % style.colors.length],
            s: scale * (0.9 - k * 0.12),
          });
        }
      }
    }
    if (this.mesh.count + entries.length > this.capacity) return { status: 'full' };

    const start = this.mesh.count;
    entries.forEach((e, i) => {
      this.mesh.setColorAt(start + i, _c.setHex(e.color));
      _m.position.copy(e.p);
      _m.scale.setScalar(0.0001);
      _m.updateMatrix();
      this.mesh.setMatrixAt(start + i, _m.matrix);
    });
    this.mesh.count = start + entries.length;
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;

    const wirePts = [];
    for (let i = 0; i < WIRE_PTS; i++) wirePts.push(curve(i / (WIRE_PTS - 1), new THREE.Vector3()));
    let wire, wireMax;
    if (style.garland) {
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wirePts), 40, 0.075, 6, false);
      wire = new THREE.Mesh(geo, this.garlandMat);
      wireMax = geo.index.count;
    } else {
      wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), this.wireMat);
      wireMax = WIRE_PTS;
    }
    wire.geometry.setDrawRange(0, 0);
    this.wires.add(wire);

    const pl = this.pool[this.poolIdx];
    this.poolIdx = (this.poolIdx + 1) % this.pool.length;
    pl.position.copy(curve(0.5, new THREE.Vector3()));
    pl.position.y -= 0.2;
    pl.color.setHex(style.colors[0]);
    pl.intensity = 5;

    const strand = { a: a.clone(), start, entries, wire, wireMax, isTube: !!style.garland, born: this.time, light: pl };
    this.strands.push(strand);
    this.animating.add(strand);
    this._setAnchor(point);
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
    this.animating.delete(s);
    this.mesh.count = s.start;
    this.wires.remove(s.wire);
    s.wire.geometry.dispose();
    if (!this.strands.some((o) => o.light === s.light)) s.light.intensity = 0;
    this._setAnchor(s.a);
    return true;
  }

  allBulbs() {
    const out = [];
    for (const s of this.strands) for (const e of s.entries) out.push(e.p);
    return out;
  }

  clear() {
    for (const s of this.strands) {
      this.wires.remove(s.wire);
      s.wire.geometry.dispose();
    }
    this.strands = [];
    this.animating.clear();
    this.mesh.count = 0;
    for (const pl of this.pool) pl.intensity = 0;
    this.endChain();
  }

  _setAnchor(p) {
    this.anchor = p.clone();
    this.marker.position.copy(p);
    this.marker.visible = true;
  }

  update(dt) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    if (this.marker.visible) this.marker.scale.setScalar(1 + 0.25 * Math.sin(this.time * 6));
    if (!this.animating.size) return;

    for (const s of this.animating) {
      const p = clamp((this.time - s.born) / REVEAL_TIME, 0, 1.4);
      s.entries.forEach((e, i) => {
        const k = clamp((p * 1.2 - e.t) * 5, 0, 1);
        _m.position.copy(e.p);
        _m.scale.setScalar(Math.max(0.0001, (k < 1 ? easeOutBack(k) : 1) * e.s));
        _m.updateMatrix();
        this.mesh.setMatrixAt(s.start + i, _m.matrix);
      });
      const w = clamp(p * 1.2, 0, 1);
      if (s.isTube) s.wire.geometry.setDrawRange(0, Math.ceil((w * s.wireMax) / 3) * 3);
      else s.wire.geometry.setDrawRange(0, Math.ceil(w * s.wireMax));
      if (p >= 1.4) this.animating.delete(s);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
