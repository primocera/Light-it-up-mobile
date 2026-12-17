import * as THREE from 'three';
import { clamp, easeOutBack } from './util.js';

export const PALETTES = {
  warm: { name: 'Warm White', cost: 0, colors: [0xffc27a, 0xffd9a0, 0xffb766] },
  classic: { name: 'Classic', cost: 0, colors: [0xff3b3b, 0x3bff6b, 0x3b7bff, 0xffd23b, 0xff8a3b] },
  icy: { name: 'Icicle', cost: 10, colors: [0x9fd8ff, 0xffffff, 0x5fb0ff] },
  candy: { name: 'Candy Cane', cost: 15, colors: [0xff2a4a, 0xffffff] },
  aurora: { name: 'Aurora', cost: 25, colors: [0x6bffb8, 0x6bd5ff, 0xb36bff, 0xff6bd5] },
};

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

const REVEAL_TIME = 0.42; // seconds for a strand to "unspool"
const SPACING = 0.42; // metres between bulbs
const WIRE_PTS = 32;

const _m = new THREE.Object3D();
const _c = new THREE.Color();

/**
 * Manages every string of lights in the level.
 * Tap 1 plants an anchor; each next tap tosses a sagging strand from the
 * previous point to the new one (chaining). Tap the same spot twice or press
 * "End strand" to start a fresh chain.
 */
export class LightStrands {
  constructor(scene, capacity = 6000) {
    this.scene = scene;
    this.capacity = capacity;
    this.maxLen = 12;
    this.time = 0;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBoost: { value: 2.4 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 10, 8), this.material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.wireMat = new THREE.LineBasicMaterial({ color: 0x0f1d14 });
    this.wires = new THREE.Group();
    scene.add(this.wires);

    this.marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.6), transparent: true, opacity: 0.9 }),
    );
    this.marker.visible = false;
    scene.add(this.marker);

    // A few real point lights reused round-robin so fresh strands spill light on the snow.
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

  /** Returns { status: 'anchor' | 'strand' | 'ended' | 'tooFar' | 'full', bulbs? } */
  toss(point, paletteKey) {
    if (!this.anchor) {
      this.anchor = point.clone();
      this._showMarker();
      return { status: 'anchor' };
    }
    const a = this.anchor;
    const len = a.distanceTo(point);
    if (len < 0.35) {
      this.endChain();
      return { status: 'ended' };
    }
    if (len > this.maxLen) return { status: 'tooFar' };

    const n = Math.max(2, Math.round(len / SPACING));
    if (this.mesh.count + n > this.capacity) return { status: 'full' };

    const curve = (t, out) => {
      out.lerpVectors(a, point, t);
      const vertical = Math.abs(point.y - a.y) / len;
      const sag = Math.min(0.075 * len, 0.55) * (1 - 0.7 * vertical);
      out.y -= sag * 4 * t * (1 - t);
      return out;
    };

    const palette = PALETTES[paletteKey] ?? PALETTES.warm;
    const start = this.mesh.count;
    const positions = [];
    for (let i = 0; i < n; i++) {
      const p = curve((i + 0.5) / n, new THREE.Vector3());
      positions.push(p);
      _c.setHex(palette.colors[this.colorCursor++ % palette.colors.length]);
      this.mesh.setColorAt(start + i, _c);
      _m.position.copy(p);
      _m.scale.setScalar(0.0001);
      _m.updateMatrix();
      this.mesh.setMatrixAt(start + i, _m.matrix);
    }
    this.mesh.count = start + n;
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;

    const wirePts = [];
    for (let i = 0; i < WIRE_PTS; i++) wirePts.push(curve(i / (WIRE_PTS - 1), new THREE.Vector3()));
    const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(wirePts), this.wireMat);
    wire.geometry.setDrawRange(0, 0);
    this.wires.add(wire);

    // Spill light.
    const pl = this.pool[this.poolIdx];
    this.poolIdx = (this.poolIdx + 1) % this.pool.length;
    pl.position.copy(curve(0.5, new THREE.Vector3()));
    pl.position.y -= 0.2;
    pl.color.setHex(palette.colors[0]);
    pl.intensity = 5;

    const strand = { a: a.clone(), b: point.clone(), start, count: n, positions, wire, born: this.time, light: pl };
    this.strands.push(strand);
    this.animating.add(strand);

    this.anchor = point.clone();
    this._showMarker();
    return { status: 'strand', bulbs: positions };
  }

  endChain() {
    this.anchor = null;
    this.marker.visible = false;
  }

  /** Removes the last strand; the chain resumes from that strand's start. */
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
    this.anchor = s.a.clone();
    this._showMarker();
    return true;
  }

  allBulbs() {
    const out = [];
    for (const s of this.strands) out.push(...s.positions);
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

  _showMarker() {
    this.marker.position.copy(this.anchor);
    this.marker.visible = true;
  }

  update(dt) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    if (this.marker.visible) this.marker.scale.setScalar(1 + 0.25 * Math.sin(this.time * 6));

    if (!this.animating.size) return;
    for (const s of this.animating) {
      const p = clamp((this.time - s.born) / REVEAL_TIME, 0, 1.3);
      for (let i = 0; i < s.count; i++) {
        const ti = (i + 0.5) / s.count;
        const k = clamp((p * 1.2 - ti) * 5, 0, 1);
        _m.position.copy(s.positions[i]);
        _m.scale.setScalar(Math.max(0.0001, k < 1 ? easeOutBack(k) : 1));
        _m.updateMatrix();
        this.mesh.setMatrixAt(s.start + i, _m.matrix);
      }
      s.wire.geometry.setDrawRange(0, Math.ceil(clamp(p * 1.2, 0, 1) * WIRE_PTS));
      if (p >= 1.3) this.animating.delete(s);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
