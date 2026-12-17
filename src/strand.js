import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// ---------------------------------------------------------------------------
// String lights as real verlet ropes.
//
// The flow matches the PC game: the strand runs live from the last hook back
// to the ferret's paws (the "tail") and swings as you move. A toss whips the
// paw end of that rope through the air to the next hook; the section between
// the two hooks drops, swings and settles into a shallow scallop, and a fresh
// tail runs from the new hook back to your paws.
// ---------------------------------------------------------------------------

const GRAVITY = -13;
const DAMP = 0.991;
const STEP = 1 / 120;
const ITER = 16;
const TAIL_SEGS = 28;
export const MAX_THROW = 13; // paw → target
export const MAX_SPAN = 9; // hook → hook
const MAX_TAIL = 18; // walk further than this from the last hook and the strand drops

const VERT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
void main() {
  vec3 c = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    c = instanceColor;
  #endif
  float id = float(gl_InstanceID);
  vColor = c * (0.9 + 0.1 * sin(uTime * 2.3 + id * 1.7));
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

const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();

class Rope {
  constructor(n, a, b, restTotal) {
    this.n = n;
    this.pos = [];
    this.prev = [];
    this.pin = new Uint8Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const p = new THREE.Vector3().lerpVectors(a, b, i / n);
      this.pos.push(p);
      this.prev.push(p.clone());
    }
    this.rest = (restTotal ?? a.distanceTo(b)) / n;
    this.motion = 1;
  }

  step(dt) {
    const g = GRAVITY * dt * dt;
    const { pos, prev, pin, n } = this;
    let motion = 0;
    for (let i = 0; i <= n; i++) {
      if (pin[i]) continue;
      const p = pos[i];
      _v.subVectors(p, prev[i]).multiplyScalar(DAMP);
      prev[i].copy(p);
      p.add(_v);
      p.y += g;
      motion = Math.max(motion, _v.lengthSq());
    }
    for (let k = 0; k < ITER; k++) {
      // Alternate sweep direction so neither end "wins".
      const fwd = k % 2 === 0;
      for (let j = 0; j < n; j++) {
        const i = fwd ? j : n - 1 - j;
        const p0 = pos[i], p1 = pos[i + 1];
        const w0 = pin[i] ? 0 : 1;
        const w1 = pin[i + 1] ? 0 : 1;
        const w = w0 + w1;
        if (!w) continue;
        _d.subVectors(p1, p0);
        const dist = _d.length() || 1e-6;
        const diff = (dist - this.rest) / dist / w;
        if (w0) p0.addScaledVector(_d, diff);
        if (w1) p1.addScaledVector(_d, -diff);
      }
    }
    for (let i = 0; i <= n; i++) if (!pin[i] && pos[i].y < 0.04) { pos[i].y = 0.04; prev[i].y = 0.04 + (prev[i].y - 0.04) * 0.3; }
    this.motion = motion;
  }

  /** Point at fraction t (0..1) along the rope. */
  at(t, out) {
    const f = THREE.MathUtils.clamp(t, 0, 1) * this.n;
    const i = Math.min(this.n - 1, Math.floor(f));
    return out.lerpVectors(this.pos[i], this.pos[i + 1], f - i);
  }

  length() { return this.rest * this.n; }

  reverse() {
    this.pos.reverse();
    this.prev.reverse();
    this.pin.reverse();
  }
}

export class StrandSystem {
  constructor(scene, renderer, { capacity = 14000 } = {}) {
    this.scene = scene;
    this.capacity = capacity;
    this.time = 0;
    this.acc = 0;
    this.placed = []; // finished sections, in order
    this.tail = null;
    this.flying = null;
    this.anchor = null;
    this.style = null;
    this.colorCursor = 0;
    this.tension = 0.5; // 0 = loose, deep scallops; 1 = pulled tight (scroll wheel)
    this.onArrive = null; // (section) → void
    this.onSettle = null;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBoost: { value: 2.6 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), this.material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.wireMat = new LineMaterial({ color: 0x3d8a3a, linewidth: 0.022, worldUnits: true });
    this.garlandMat = new LineMaterial({ color: 0x2a6a3a, linewidth: 0.11, worldUnits: true });
    this.neonMats = new Map();
    const size = renderer.getSize(new THREE.Vector2());
    this.setResolution(size.x, size.y);
    this.wires = new THREE.Group();
    scene.add(this.wires);
  }

  setResolution(w, h) {
    this.wireMat.resolution.set(w, h);
    this.garlandMat.resolution.set(w, h);
    for (const m of this.neonMats.values()) m.resolution.set(w, h);
    this._res = [w, h];
  }

  /** Neon rope is one thick HDR line (blooms), no bulbs. */
  _matFor(style) {
    if (style.neon) {
      const c = style.colors[0];
      let m = this.neonMats.get(c);
      if (!m) {
        m = new LineMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), linewidth: 0.08, worldUnits: true, toneMapped: false });
        m.resolution.set(...this._res);
        this.neonMats.set(c, m);
      }
      return m;
    }
    return style.garland ? this.garlandMat : this.wireMat;
  }

  setBoost(v) { this.material.uniforms.uBoost.value = v; }

  get busy() { return !!this.flying; }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /**
   * Toss toward `target` from the paw position `hand`.
   * Returns 'first' | 'chain' | 'ended' | 'busy' | 'far' | 'span'.
   */
  toss(target, hand, style) {
    if (this.flying) return 'busy';
    if (hand.distanceTo(target) > MAX_THROW) return 'far';
    this.style = style;

    const from = hand.clone();
    const dist = from.distanceTo(target);
    const dur = 0.22 + dist * 0.028;
    const arc = 0.35 + dist * 0.12;

    if (!this.anchor) {
      // First hook: pay rope out of the coil as the end flies.
      const n = 20;
      const rope = new Rope(n, from, from, dist * 1.05);
      for (let i = 1; i <= n; i++) rope.pos[i].addScaledVector(randDir(), 0.02 * i);
      rope.pin[0] = 1;
      rope.pin[n] = 1; // tip is driven kinematically while flying
      const sec = this._section(rope, style);
      this.flying = { sec, from, to: target.clone(), t: 0, dur, arc, mode: 'first' };
      return 'first';
    }

    const a = this.anchor;
    const span = a.distanceTo(target);
    if (span < 0.4) {
      this.endChain();
      return 'ended';
    }
    if (span > MAX_SPAN) return 'span';

    // Whip the tail: its paw end becomes the flying tip.
    const sec = this.tail;
    this.tail = null;
    const rope = sec.rope;
    rope.rest = this._spanLength(a, target, style) / rope.n;
    rope.pin[rope.n] = 1;
    sec.a = a.clone();
    this.flying = { sec, from, to: target.clone(), t: 0, dur, arc, mode: 'chain' };
    return 'chain';
  }

  /** Rope length for a hook-to-hook span at the current tension. */
  _spanLength(a, b, style) {
    const span = a.distanceTo(b);
    const vertical = Math.abs(b.y - a.y) / span;
    const sagMul = 0.08 + 1.9 * (1 - this.tension);
    const sag = Math.min(0.045 * span, 0.3) * sagMul * (1 - 0.75 * vertical) * (style.garland ? 1.4 : 1);
    return span + Math.max(0.002, (sag * sag) / (0.375 * span));
  }

  /**
   * Scroll wheel: pull the rope tighter (+) or let it out (-). Re-tensions the
   * span you just hung and the live rope in your paws. Returns the new tension.
   */
  adjustTension(delta) {
    this.tension = THREE.MathUtils.clamp(this.tension + delta, 0, 1);
    const last = this.placed.at(-1);
    if (last && this.anchor && last.b && last.b.distanceToSquared(this.anchor) < 1e-6) {
      last.rope.rest = this._spanLength(last.a, last.b, last.style) / last.rope.n;
      last.settled = false;
      last.still = 0;
      last.born = this.time;
      this._setCover(last);
    }
    return this.tension;
  }

  /** Where the bulbs of a hung span will rest (straight span with its scallop). */
  _setCover(sec) {
    const n = this._bulbsFor(sec.rope.length(), sec.style);
    const span = sec.a.distanceTo(sec.b);
    const sag = Math.sqrt(Math.max(0, sec.rope.length() - span) * 0.375 * span);
    sec.cover.length = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = new THREE.Vector3().lerpVectors(sec.a, sec.b, t);
      p.y -= sag * 4 * t * (1 - t);
      sec.cover.push(p);
    }
    return n;
  }

  endChain() {
    if (this.tail) this._remove(this.tail);
    this.tail = null;
    this.anchor = null;
  }

  /** Remove the last finished section. Returns true if anything changed. */
  undo(hand) {
    if (this.flying) return false;
    const last = this.placed.pop();
    if (!last) {
      const had = !!this.anchor;
      this.endChain();
      return had;
    }
    this._remove(last);
    if (this.tail) this._remove(this.tail);
    this.tail = null;
    this.anchor = last.a.clone();
    this._makeTail(this.anchor, hand);
    return true;
  }

  clear() {
    for (const s of [...this.placed, this.tail, this.flying?.sec]) if (s) this._remove(s);
    this.placed = [];
    this.tail = null;
    this.flying = null;
    this.anchor = null;
    this.mesh.count = 0;
  }

  /** Settled bulb positions of every finished section (for coverage). */
  allBulbs() {
    const out = [];
    for (const s of this.placed) out.push(...s.cover);
    return out;
  }

  bulbCount() {
    let n = 0;
    for (const s of this.placed) n += s.cover.length;
    return n;
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  _section(rope, style) {
    const line = new LineSegments2(new LineSegmentsGeometry(), this._matFor(style));
    const arr = new Float32Array(rope.n * 6);
    line.geometry.setPositions(arr);
    line.frustumCulled = false;
    this.wires.add(line);
    const sec = { rope, line, style, settled: false, still: 0, born: this.time, colorBase: this.colorCursor, cover: [], a: null, b: null };
    this._writeLine(sec);
    return sec;
  }

  _makeTail(anchor, hand) {
    const dist = anchor.distanceTo(hand);
    const rope = new Rope(TAIL_SEGS, anchor, hand, Math.max(dist * 1.08, 0.6));
    // Start with a little lift so it drops and swings into place.
    for (let i = 1; i < TAIL_SEGS; i++) {
      const t = i / TAIL_SEGS;
      rope.pos[i].y += Math.sin(t * Math.PI) * Math.min(1.2, dist * 0.18);
      rope.prev[i].copy(rope.pos[i]);
    }
    rope.pin[0] = 1;
    rope.pin[TAIL_SEGS] = 1;
    this.tail = this._section(rope, this.style);
  }

  _remove(sec) {
    this.wires.remove(sec.line);
    sec.line.geometry.dispose();
  }

  _writeLine(sec) {
    const { rope, line } = sec;
    const attr = line.geometry.attributes.instanceStart;
    const arr = attr.data.array;
    for (let i = 0; i < rope.n; i++) {
      const p0 = rope.pos[i], p1 = rope.pos[i + 1];
      const j = i * 6;
      arr[j] = p0.x; arr[j + 1] = p0.y; arr[j + 2] = p0.z;
      arr[j + 3] = p1.x; arr[j + 4] = p1.y; arr[j + 5] = p1.z;
    }
    attr.data.needsUpdate = true;
  }

  _arrive(f) {
    const { sec, to } = f;
    const rope = sec.rope;
    rope.pos[rope.n].copy(to);
    rope.prev[rope.n].copy(to);
    rope.pin[rope.n] = 1;

    if (f.mode === 'first') {
      // The paid-out rope becomes the live tail: hook at index 0, paw at the end.
      rope.reverse();
      rope.pin[0] = 1;
      rope.pin[rope.n] = 1;
      this.anchor = to.clone();
      this.tail = sec;
      this.onArrive?.({ mode: 'first', point: to });
      return;
    }

    sec.b = to.clone();
    sec.settled = false;
    sec.still = 0;
    sec.born = this.time;
    const n = this._setCover(sec);
    this.colorCursor += n;
    this.placed.push(sec);
    this.anchor = to.clone();
    this.onArrive?.({ mode: 'chain', point: to, section: sec });
  }

  _bulbsFor(len, style) {
    return Math.max(1, Math.round(len / style.spacing));
  }

  // -------------------------------------------------------------------------
  // Per frame
  // -------------------------------------------------------------------------

  update(dt, hand) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;

    // Live tail follows the paws and pays out / reels in rope as you walk.
    if (this.tail) {
      const r = this.tail.rope;
      const dist = this.anchor.distanceTo(hand);
      if (dist > MAX_TAIL) {
        this.endChain();
        this.onDrop?.();
      } else {
        r.pos[r.n].copy(hand);
        r.prev[r.n].copy(hand);
        const want = Math.max(dist * (1.004 + 0.16 * (1 - this.tension)), 0.6) / r.n;
        r.rest += (want - r.rest) * Math.min(1, dt * 10);
      }
    }

    // Flying tip follows a throw arc; the hand end (first throw) stays in the paws.
    const f = this.flying;
    if (f) {
      f.t += dt / f.dur;
      const t = Math.min(1, f.t);
      const r = f.sec.rope;
      const e = 1 - (1 - t) * (1 - t); // fast out, eases into the hook
      r.pos[r.n].lerpVectors(f.from, f.to, e);
      r.pos[r.n].y += f.arc * 4 * e * (1 - e);
      if (f.mode === 'first') { r.pos[0].copy(hand); r.prev[0].copy(hand); }
    }

    this.acc = Math.min(this.acc + dt, 0.1);
    const steps = Math.floor(this.acc / STEP);
    this.acc -= steps * STEP;
    const live = [];
    if (this.tail) live.push(this.tail);
    if (f) live.push(f.sec);
    for (const s of this.placed) if (!s.settled) live.push(s);
    for (let k = 0; k < steps; k++) for (const s of live) s.rope.step(STEP);
    for (const s of live) this._writeLine(s);

    for (const s of this.placed) {
      if (s.settled) continue;
      if (s.rope.motion < 2e-8 && this.time - s.born > 0.8) s.still++;
      else s.still = 0;
      if (s.still > 30 || this.time - s.born > 9) {
        s.settled = true;
        this.onSettle?.(s);
      }
    }

    if (f && f.t >= 1) {
      this.flying = null;
      this._arrive(f);
      if (f.mode === 'chain') this._makeTail(this.anchor, hand);
    }

    this._writeBulbs();
  }

  _writeBulbs() {
    const m = this.mesh.instanceMatrix.array;
    const c = this.mesh.instanceColor.array;
    let k = 0;
    const put = (sec, n, base) => {
      const st = sec.style;
      if (st.neon) return;
      const s = st.bulb * 0.5; // small bulbs, like the real strands
      for (let i = 0; i < n && k < this.capacity; i++) {
        sec.rope.at((i + 0.5) / n, _p);
        const drops = st.icicle ? 1 + ((base + i) * 7 + 3) % 3 : 0;
        for (let d = 0; d <= drops && k < this.capacity; d++) {
          const j = k * 16;
          const sc = d ? s * (0.9 - d * 0.12) : s;
          m[j] = sc; m[j + 1] = 0; m[j + 2] = 0; m[j + 3] = 0;
          m[j + 4] = 0; m[j + 5] = sc; m[j + 6] = 0; m[j + 7] = 0;
          m[j + 8] = 0; m[j + 9] = 0; m[j + 10] = sc; m[j + 11] = 0;
          m[j + 12] = _p.x; m[j + 13] = _p.y - s * 0.9 - d * 0.13; m[j + 14] = _p.z; m[j + 15] = 1;
          const col = st.colors[(base + i + d) % st.colors.length];
          c[k * 3] = ((col >> 16) & 255) / 255;
          c[k * 3 + 1] = ((col >> 8) & 255) / 255;
          c[k * 3 + 2] = (col & 255) / 255;
          k++;
        }
      }
    };
    for (const s of this.placed) put(s, s.cover.length, s.colorBase);
    const live = this.flying?.sec ?? null;
    if (live) put(live, this._bulbsFor(live.rope.length(), live.style), this.colorCursor);
    if (this.tail) put(this.tail, this._bulbsFor(this.tail.rope.length(), this.tail.style), this.colorCursor);
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

function randDir() {
  return new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
}
