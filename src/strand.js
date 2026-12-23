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
export const MAX_THROW = 15; // paw → target
export const MAX_SPAN = 14; // hook → hook (long enough to string lamp post to lamp post)
const MAX_TAIL = 18; // walk further than this from the last hook and the strand drops

// Every light type has its own personality (style.fx): breathing warm whites,
// twinkling blues, LED sparkle, candle flicker, chase, alternating blink,
// dripping icicles... Shared by the bulbs and their halos so both match.
export const FX = { steady: 0, twinkle: 1, chase: 2, alternate: 3, candle: 4, breathe: 5, drip: 6, sparkle: 7, buzz: 0 };
const FX_GLSL = /* glsl */ `
float fxBright(float mode, float idx, float t) {
  float h = fract(sin(idx * 12.9898 + 4.1) * 43758.5453);
  if (mode < 0.5) return 0.92 + 0.08 * sin(t * 2.3 + idx * 1.7);
  if (mode < 1.5) { float sp = pow(max(0.0, sin(t * (0.7 + h * 1.3) + h * 50.0)), 14.0); return 0.62 + sp * 1.1; }
  if (mode < 2.5) { float w = 0.5 + 0.5 * sin(idx * 0.85 - t * 6.0); return 0.22 + pow(w, 3.0) * 1.25; }
  if (mode < 3.5) { float ph = mod(idx, 2.0); float w = 0.5 + 0.5 * sin(t * 2.6 + ph * 3.14159); return 0.1 + 1.1 * smoothstep(0.15, 0.85, w); }
  if (mode < 4.5) { float n = sin(t * 7.0 + h * 20.0) * sin(t * 13.3 + h * 7.0) * sin(t * 3.1 + h * 3.0); return 0.84 + 0.28 * n + 0.05 * sin(t * 23.0 + h * 9.0); }
  if (mode < 5.5) return 0.5 + 0.5 * (0.5 + 0.5 * sin(t * 1.1 + idx * 0.18));
  if (mode < 6.5) return 0.4 + 1.05 * pow(0.5 + 0.5 * sin(t * 3.6 - idx * 2.1 + h * 4.0), 5.0);
  float sp = pow(max(0.0, sin(t * (2.6 + h * 3.5) + h * 60.0)), 26.0);
  return 0.8 + sp * 1.6;
}`;

// Bulb colours are sRGB hex codes. Used raw as light they wash out to pastel;
// this brings back the deep colour while staying a bit brighter than a strict
// conversion. The ferret's coil uses the same curve (glowColor in ferret.js).
export const GLOW_GAMMA = 1.8;
const GLOW_GLSL = /* glsl */ `vec3 glowColor(vec3 c) { return pow(c, vec3(${GLOW_GAMMA.toFixed(2)})); }`;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uLen;
${GLOW_GLSL}
attribute float aSock;
attribute vec2 aFx;
varying vec3 vColor;
varying vec3 vN;
varying vec3 vV;
varying float vSock;
varying float vAlong;
varying float vDrip;
varying float vPh;
${FX_GLSL}
void main() {
  vec3 c = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    c = instanceColor;
  #endif
  // Drip (icicle lights): a bright band slides down each icicle instead.
  vDrip = step(5.5, aFx.x) * step(aFx.x, 6.5);
  vColor = glowColor(c) * mix(fxBright(aFx.x, aFx.y, uTime), 1.0, vDrip);
  vAlong = clamp(-position.y / uLen, 0.0, 1.0);
  vPh = fract(uTime * 0.55 + fract(sin(aFx.y * 12.9898) * 43758.5453));
  vSock = aSock;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelViewMatrix * instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform float uBoost;
uniform float uIce;
varying vec3 vColor;
varying vec3 vN;
varying vec3 vV;
varying float vSock;
varying float vAlong;
varying float vDrip;
varying float vPh;
void main() {
  // Glass bulb: hot filament core facing you, saturated colour at the rim.
  float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
  // Lit glass like the PC game's: rich colour all over, a small hot filament
  // showing through the middle (that part is what blooms).
  float core = pow(ndv, 5.0);
  vec3 glass = (vColor * (0.42 + 0.3 * ndv) + mix(vColor, vec3(1.0, 0.93, 0.8), 0.3) * core * 0.75) * uBoost;
  if (vDrip > 0.5) {
    float d = (vAlong - (vPh * 1.4 - 0.2)) * 5.0;
    float band = exp(-d * d);
    if (uIce > 0.5) {
      // Piercing ice: dim clear body, crisp bright facet edges, a drop of
      // light sliding down, sparkle at the sharp tip.
      float rim = pow(1.0 - ndv, 2.2);
      vec3 icy = mix(vColor, vec3(0.85, 0.95, 1.0) * length(vColor) * 0.6, 0.35);
      glass = icy * uBoost * (0.16 + 0.16 * (1.0 - vAlong) + 0.8 * band)
            + icy * uBoost * rim * 0.75
            + vec3(0.75, 0.9, 1.0) * uBoost * (pow(1.0 - ndv, 5.0) * 0.45 + smoothstep(0.86, 1.0, vAlong) * 0.35);
    } else {
      // Glowing icicle lights: saturated colour with a drop of light running down.
      glass = vColor * uBoost * (0.22 + 0.22 * (1.0 - vAlong) + 0.75 * band) + vec3(0.25) * band * uBoost * 0.15;
    }
  }
  vec3 sock = vec3(0.02, 0.02, 0.025);
  gl_FragColor = vec4(mix(glass, sock, vSock), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const HALO_VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
uniform float uSize;
attribute vec3 color;
attribute vec2 aFx;
varying vec3 vColor;
${GLOW_GLSL}
${FX_GLSL}
void main() {
  vColor = glowColor(color) * fxBright(aFx.x, aFx.y, uTime);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const HALO_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  // Tight bright glow round the glass plus a wide, faint haze.
  float k = max(0.0, 1.0 - r);
  float a = pow(k, 6.0) * 1.1 + pow(k, 2.0) * 0.28;
  gl_FragColor = vec4(vColor * a * uOpacity, 1.0);
}`;

// Bulb shapes: [width, length] multipliers on the C7 teardrop.
const SHAPES = { c7: [1, 1], mini: [0.8, 0.5], led: [0.75, 0.7], globe: [1.15, 0.62], drop: [0.85, 1.3], icicle: [1.0, 4], ice: [0.8, 1.7] };

/** Faceted C9 bulb like the PC game's: black socket at the top (y=0), a fat
 *  shoulder and a cone tapering to a point (to y≈-2.45). Flat facets catch light. */
function bulbGeometry() {
  const prof = [
    [0.0, 0.0], [0.4, 0.0], [0.42, -0.42], [0.62, -0.55], [0.92, -0.82], [1.0, -1.12],
    [0.88, -1.55], [0.6, -1.95], [0.25, -2.32], [0.0, -2.45],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 8).toNonIndexed();
  const pos = g.attributes.position;
  const sock = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) sock[i] = pos.getY(i) > -0.48 ? 1 : 0;
  g.setAttribute('aSock', new THREE.BufferAttribute(sock, 1));
  g.computeVertexNormals();
  return g;
}

/** Icicle light: tiny clip on top, then sharp faceted ice tapering to a needle (y 0 .. -4.6). */
function iceGeometry() {
  const prof = [
    [0.0, 0.0], [0.34, 0.0], [0.36, -0.16], [0.9, -0.24], [1.0, -0.45], [0.82, -1.3],
    [0.58, -2.4], [0.34, -3.4], [0.14, -4.15], [0.0, -4.6],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 6).toNonIndexed();
  const pos = g.attributes.position;
  const sock = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    sock[i] = pos.getY(i) > -0.2 ? 1 : 0;
    // A slight twist down its length, like real ice.
    const y = pos.getY(i), a = y * 0.12, x = pos.getX(i), z = pos.getZ(i);
    pos.setX(i, x * Math.cos(a) - z * Math.sin(a));
    pos.setZ(i, x * Math.sin(a) + z * Math.cos(a));
  }
  g.setAttribute('aSock', new THREE.BufferAttribute(sock, 1));
  g.computeVertexNormals();
  return g;
}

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
      uniforms: { uTime: { value: 0 }, uBoost: { value: 2.6 }, uLen: { value: 2.45 }, uIce: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mesh = new THREE.InstancedMesh(bulbGeometry(), this.material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fx = new Float32Array(capacity * 2);
    this.mesh.geometry.setAttribute('aFx', new THREE.InstancedBufferAttribute(this.fx, 2).setUsage(THREE.DynamicDrawUsage));
    // Icicle lights get their own sharp ice geometry and an ice shader.
    const iceCap = Math.floor(capacity / 3);
    this.iceMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: this.material.uniforms.uTime, uBoost: this.material.uniforms.uBoost, uLen: { value: 4.6 }, uIce: { value: 1 } },
      vertexShader: VERT, fragmentShader: FRAG,
    });
    this.iceMesh = new THREE.InstancedMesh(iceGeometry(), this.iceMaterial, iceCap);
    this.iceMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(iceCap * 3), 3);
    this.iceMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.iceFx = new Float32Array(iceCap * 2);
    this.iceMesh.geometry.setAttribute('aFx', new THREE.InstancedBufferAttribute(this.iceFx, 2).setUsage(THREE.DynamicDrawUsage));
    this.iceMesh.count = 0;
    this.iceMesh.frustumCulled = false;
    this.iceCap = iceCap;
    scene.add(this.iceMesh);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // Soft additive halo around every bulb: the glow reads even without bloom.
    this.haloPos = new Float32Array(capacity * 3);
    this.haloCol = new Float32Array(capacity * 3);
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(this.haloPos, 3).setUsage(THREE.DynamicDrawUsage));
    hg.setAttribute('color', new THREE.BufferAttribute(this.haloCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.haloFx = new Float32Array(capacity * 2);
    hg.setAttribute('aFx', new THREE.BufferAttribute(this.haloFx, 2).setUsage(THREE.DynamicDrawUsage));
    this.renderer = renderer;
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.material.uniforms.uTime, uScale: { value: 400 }, uSize: { value: 1.15 }, uOpacity: { value: 0.65 } },
      vertexShader: HALO_VERT, fragmentShader: HALO_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.halos = new THREE.Points(hg, this.haloMat);
    this.halos.frustumCulled = false;
    this.halos.renderOrder = 2;
    scene.add(this.halos);
    this.falling = []; // cut sections dropping to the snow before they vanish
    this.obstacles = [];

    this.wireMat = new LineMaterial({ color: 0x0d0d10, linewidth: 0.07, worldUnits: true }); // thick cable, like the PC game
    this.garlandMat = new LineMaterial({ color: 0x2a6a3a, linewidth: 0.14, worldUnits: true });
    this.neonMats = new Map();
    const size = renderer.getSize(new THREE.Vector2());
    this.setResolution(size.x, size.y);
    this.wires = new THREE.Group();
    scene.add(this.wires);
  }

  setResolution(w, h) {
    this.wireMat.resolution.set(w, h);
    if (this.haloMat) this.haloMat.uniforms.uScale.value = (h * this.renderer.getPixelRatio()) / 2;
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
        m = new LineMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), linewidth: 0.11, worldUnits: true, toneMapped: false });
        m.resolution.set(...this._res);
        this.neonMats.set(c, m);
      }
      return m;
    }
    return style.garland ? this.garlandMat : this.wireMat;
  }

  setBoost(v) { this.material.uniforms.uBoost.value = v; }

  /** Shapes ropes can't pass through: {t:'cone',x,z,y0,y1,r0} | {t:'sphere',x,y,z,r}. */
  setObstacles(list) { this.obstacles = list ?? []; }

  _nearObstacles(rope) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of rope.pos) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    return this.obstacles.filter((o) => {
      const r = o.t === 'cone' ? o.r0 : o.r;
      return o.x + r > x0 - 1 && o.x - r < x1 + 1 && o.z + r > z0 - 1 && o.z - r < z1 + 1;
    });
  }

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

  /** Slash through the rope in your paws: it drops and the strand ends. */
  cutTail() {
    if (!this.tail) { const had = !!this.anchor; this.endChain(); return had; }
    this._drop(this.tail);
    this.tail = null;
    this.anchor = null;
    return true;
  }

  /** Slash through a hung span: it falls off the roof. */
  cutSection(sec) {
    const i = this.placed.indexOf(sec);
    if (i < 0) return false;
    this.placed.splice(i, 1);
    this._drop(sec);
    return true;
  }

  /** Unhook both ends; it tumbles to the snow and disappears a moment later. */
  _drop(sec) {
    const r = sec.rope;
    r.pin.fill(0);
    for (let k = 0; k <= r.n; k++) r.prev[k].y -= 0.01; // a little downward kick
    sec.dropT = 0;
    this.falling.push(sec);
  }

  /** Every rope currently drawn (for hit-testing slashes): [{sec, kind}] */
  cuttables() {
    const out = [];
    if (this.tail) out.push({ sec: this.tail, kind: 'tail' });
    for (const s of this.placed) out.push({ sec: s, kind: 'span' });
    return out;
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

  /**
   * The loose end of the lights hanging from the coil he carries: a short
   * rope pinned at the coil that swings as he moves and drags on the snow.
   */
  updateCarry(dt, anchor, style) {
    if (!style) {
      if (this.carry) { this._remove(this.carry); this.carry = null; }
      return;
    }
    if (!this.carry || this.carry.style !== style) {
      if (this.carry) this._remove(this.carry);
      const n = 14, len = 1.8;
      const end = anchor.clone().add(new THREE.Vector3(0, -0.4, 0.2));
      const rope = new Rope(n, anchor, end, len);
      rope.pin[0] = 1;
      this.carry = this._section(rope, style);
      this.carryAcc = 0;
    }
    const r = this.carry.rope;
    r.pos[0].copy(anchor);
    r.prev[0].copy(anchor);
    this.carryAcc = Math.min((this.carryAcc ?? 0) + dt, 0.1);
    while (this.carryAcc >= STEP) {
      this.carryAcc -= STEP;
      r.step(STEP);
      // Snow friction: the part lying on the ground drags rather than slides.
      for (let i = 1; i <= r.n; i++) if (r.pos[i].y < 0.07) { r.prev[i].x += (r.pos[i].x - r.prev[i].x) * 0.35; r.prev[i].z += (r.pos[i].z - r.prev[i].z) * 0.35; }
    }
    this._writeLine(this.carry);
  }

  /** Compact save data for every hung span. */
  serialize() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return this.placed.map((s) => [r(s.a.x), r(s.a.y), r(s.a.z), r(s.b.x), r(s.b.y), r(s.b.z), s.style.id, r(s.rope.length())]);
  }

  /** Rebuild saved spans, already settled. styleOf(id) → style. */
  restore(list, styleOf) {
    for (const [ax, ay, az, bx, by, bz, id, len] of list) {
      const style = styleOf(id);
      if (!style) continue;
      const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz);
      const n = TAIL_SEGS;
      const rope = new Rope(n, a, b, len);
      rope.pin[0] = 1;
      rope.pin[n] = 1;
      for (let k = 0; k < 360; k++) rope.step(STEP); // let it hang into its scallop
      const sec = this._section(rope, style);
      sec.a = a; sec.b = b; sec.settled = true; sec.born = -10;
      sec.colorBase = this.colorCursor;
      this.colorCursor += this._setCover(sec);
      this._writeLine(sec);
      this.placed.push(sec);
    }
    this._writeBulbs();
  }

  clear() {
    for (const s of [...this.placed, ...this.falling, this.tail, this.flying?.sec]) if (s) this._remove(s);
    this.falling = [];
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
    // Neon: steady hum with the odd stutter, like a real tube.
    for (const [hex, m] of this.neonMats) {
      m.userData.base ??= m.color.clone();
      m.userData.cd = (m.userData.cd ?? 2) - dt;
      if (m.userData.cd < 0) { m.userData.flick = 0.25; m.userData.cd = 2 + Math.random() * 5; }
      const f = m.userData.flick > 0 ? (Math.sin(this.time * 90) > 0 ? 0.35 : 1) : 0.94 + 0.06 * Math.sin(this.time * 31 + hex);
      m.userData.flick = (m.userData.flick ?? 0) - dt;
      m.color.copy(m.userData.base).multiplyScalar(f);
    }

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
    for (const s of this.falling) live.push(s);
    // Ropes drape over trees, bushes and igloo domes instead of passing through.
    const obs = this.obstacles;
    for (const s of live) s._obs = obs.length ? this._nearObstacles(s.rope) : null;
    for (let k = 0; k < steps; k++) {
      for (const s of live) {
        s.rope.step(STEP);
        if (s._obs?.length) collideRope(s.rope, s._obs);
      }
    }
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

    for (let i = this.falling.length - 1; i >= 0; i--) {
      const s = this.falling[i];
      s.dropT += dt;
      if (s.dropT > 1.3) { this._remove(s); this.falling.splice(i, 1); }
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
    const im = this.iceMesh.instanceMatrix.array;
    const ic = this.iceMesh.instanceColor.array;
    const hp = this.haloPos, hc = this.haloCol;
    let k = 0, ki = 0, kh = 0;
    const put = (sec, n, base, fade = 1) => {
      const st = sec.style;
      if (st.neon) return;
      const s = st.bulb * 0.54; // bulb radius (fat C9s that stand out from the thick cable); the teardrop is ~2.3x that long
      const [sw, sl] = SHAPES[st.shape ?? 'c7'];
      const mode = FX[st.fx ?? 'steady'];
      const rods = st.shape === 'ice'; // sharp ice geometry, own mesh
      const varied = rods || st.shape === 'icicle';
      for (let i = 0; i < n; i++) {
        sec.rope.at((i + 0.5) / n, _p);
        const drops = st.icicle && !varied ? 1 + ((base + i) * 7 + 3) % 3 : 0;
        // Icicle lights hang in uneven lengths, like real ones.
        const len = varied ? sl * (0.6 + (((base + i) * 37) % 11) / 11 * 0.8) : sl;
        for (let d = 0; d <= drops; d++) {
          if (rods ? ki >= this.iceCap : k >= this.capacity) return;
          const M = rods ? im : m, C = rods ? ic : c, F = rods ? this.iceFx : this.fx, idx = rods ? ki : k;
          const j = idx * 16;
          const sc = d ? s * (0.85 - d * 0.1) : s;
          const y = _p.y - d * s * 2.4 * sl;
          M[j] = sc * sw; M[j + 1] = 0; M[j + 2] = 0; M[j + 3] = 0;
          M[j + 4] = 0; M[j + 5] = sc * len; M[j + 6] = 0; M[j + 7] = 0;
          M[j + 8] = 0; M[j + 9] = 0; M[j + 10] = sc * sw; M[j + 11] = 0;
          M[j + 12] = _p.x; M[j + 13] = y; M[j + 14] = _p.z; M[j + 15] = 1;
          F[idx * 2] = mode;
          F[idx * 2 + 1] = mode === 6 ? (base + i) * 0.37 + d : base + i;
          const col = st.colors[(base + i + d) % st.colors.length];
          const r = ((col >> 16) & 255) / 255, g = ((col >> 8) & 255) / 255, b = (col & 255) / 255;
          C[idx * 3] = r * fade; C[idx * 3 + 1] = g * fade; C[idx * 3 + 2] = b * fade;
          if (kh < this.capacity) {
            hp[kh * 3] = _p.x; hp[kh * 3 + 1] = y - sc * (rods ? 2.0 : 1.3) * len; hp[kh * 3 + 2] = _p.z;
            hc[kh * 3] = r * fade * (rods ? 0.7 : 1); hc[kh * 3 + 1] = g * fade * (rods ? 0.7 : 1); hc[kh * 3 + 2] = b * fade * (rods ? 0.7 : 1);
            this.haloFx[kh * 2] = mode;
            this.haloFx[kh * 2 + 1] = F[idx * 2 + 1];
            kh++;
          }
          if (rods) ki++; else k++;
        }
      }
    };
    for (const s of this.placed) put(s, s.cover.length, s.colorBase);
    for (const s of this.falling) put(s, Math.max(1, s.cover.length || this._bulbsFor(s.rope.length(), s.style)), s.colorBase, Math.max(0, 1 - s.dropT / 1.3));
    const live = this.flying?.sec ?? null;
    if (live) put(live, this._bulbsFor(live.rope.length(), live.style), this.colorCursor);
    if (this.tail) put(this.tail, this._bulbsFor(this.tail.rope.length(), this.tail.style), this.colorCursor);
    if (this.carry) put(this.carry, this._bulbsFor(this.carry.rope.length(), this.carry.style), 3);
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.geometry.attributes.aFx.needsUpdate = true;
    this.iceMesh.count = ki;
    this.iceMesh.instanceMatrix.needsUpdate = true;
    this.iceMesh.instanceColor.needsUpdate = true;
    this.iceMesh.geometry.attributes.aFx.needsUpdate = true;
    const hgeo = this.halos.geometry;
    hgeo.setDrawRange(0, kh);
    hgeo.attributes.position.needsUpdate = true;
    hgeo.attributes.color.needsUpdate = true;
    hgeo.attributes.aFx.needsUpdate = true;
  }

  /** Light sources for the colour-spill lights: one per hung span. */
  glowSources(out = []) {
    for (const s of this.placed) {
      if (s.style.neon) { out.push({ pos: s.rope.at(0.5, new THREE.Vector3()), color: s.style.colors[0], n: s.cover.length }); continue; }
      out.push({ pos: s.rope.at(0.5, new THREE.Vector3()), colors: s.style.colors, n: s.cover.length });
    }
    if (this.tail) out.push({ pos: this.tail.rope.at(0.5, new THREE.Vector3()), colors: this.tail.style.colors, n: 6 });
    return out;
  }
}

/** Push free rope points out of obstacles (a small margin so bulbs sit on the surface). */
function collideRope(rope, obs) {
  const { pos, prev, pin, n } = rope;
  for (let i = 0; i <= n; i++) {
    if (pin[i]) continue;
    const p = pos[i];
    for (const o of obs) {
      if (o.t === 'sphere') {
        const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
        const d2 = dx * dx + dy * dy + dz * dz, R = o.r + 0.08;
        if (d2 < R * R && d2 > 1e-6) {
          const d = Math.sqrt(d2), k = R / d;
          p.set(o.x + dx * k, o.y + dy * k, o.z + dz * k);
          prev[i].lerp(p, 0.5); // soak up speed so it rests on the surface
        }
      } else if (p.y > o.y0 && p.y < o.y1) {
        const r = o.r0 * (1 - (p.y - o.y0) / (o.y1 - o.y0)) + 0.1;
        const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
        if (d < r) {
          if (d < 1e-4) { p.x += r; } else { p.x = o.x + (dx / d) * r; p.z = o.z + (dz / d) * r; }
          prev[i].lerp(p, 0.5);
        }
      }
    }
  }
}

function randDir() {
  return new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
}
