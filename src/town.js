import * as THREE from 'three';
import { glowTexture, groundGlow, hdr } from './util.js';

// ---------------------------------------------------------------------------
// Landmark: something the player lights up (a house, the Town Tree...).
// It owns target segments (eaves, gables, window sills, a spiral) sampled into
// glowing dots. Lights near a sample cover it; past `threshold` it's lit.
// ---------------------------------------------------------------------------
const DOT_COLOR = new THREE.Color(0xffd27a).multiplyScalar(0.9);
const _line = new THREE.Line3();
const _p = new THREE.Vector3();

export class Landmark {
  constructor({ name, segments, threshold = 0.55, snapRadius = 0.6, reward = 5 }) {
    this.name = name;
    this.segments = segments;
    this.threshold = threshold;
    this.snapRadius = snapRadius;
    this.reward = reward;
    this.lit = false;

    const pts = [];
    for (const [a, b] of segments) {
      const n = Math.max(2, Math.ceil(a.distanceTo(b) / 0.35));
      for (let i = 0; i <= n; i++) pts.push(new THREE.Vector3().lerpVectors(a, b, i / n));
    }
    this.samples = pts;
    this.covered = new Uint8Array(pts.length);

    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const col = new Float32Array(pts.length * 3);
    for (let i = 0; i < pts.length; i++) DOT_COLOR.toArray(col, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.dots = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.22, map: glowTexture(), vertexColors: true, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    this.dots.renderOrder = 2;
  }

  get coverage() {
    let c = 0;
    for (let i = 0; i < this.covered.length; i++) c += this.covered[i];
    return c / this.covered.length;
  }

  get progress() { return Math.min(1, this.coverage / this.threshold); }

  _mark(points, radius) {
    const r2 = radius * radius;
    const colors = this.dots.geometry.attributes.color;
    let changed = false;
    for (let i = 0; i < this.samples.length; i++) {
      if (this.covered[i]) continue;
      const s = this.samples[i];
      for (let j = 0; j < points.length; j++) {
        if (s.distanceToSquared(points[j]) < r2) {
          this.covered[i] = 1;
          colors.setXYZ(i, 0, 0, 0);
          changed = true;
          break;
        }
      }
    }
    if (changed) colors.needsUpdate = true;
    return changed;
  }

  /** Incremental: returns 'lit' | 'progress' | null. */
  applyPoints(points, radius) {
    const changed = this._mark(points, radius);
    if (!this.lit && this.coverage >= this.threshold) {
      this.lit = true;
      return 'lit';
    }
    return changed ? 'progress' : null;
  }

  /** Full recompute from [[points, radius], ...] (after undo/delete). */
  recompute(sets) {
    this.covered.fill(0);
    const colors = this.dots.geometry.attributes.color;
    for (let i = 0; i < this.samples.length; i++) colors.setXYZ(i, DOT_COLOR.r, DOT_COLOR.g, DOT_COLOR.b);
    colors.needsUpdate = true;
    for (const [pts, r] of sets) this._mark(pts, r);
    this.lit = this.coverage >= this.threshold;
  }

  tick(dt, t) {
    const m = this.dots.material;
    if (this.lit) m.opacity = Math.max(0, m.opacity - dt * 1.5);
    else m.opacity = 0.55 + 0.35 * Math.sin(t * 3);
  }
}

const MAT = {
  roof: () => new THREE.MeshLambertMaterial({ color: 0xeef4ff }),
  snow: () => new THREE.MeshLambertMaterial({ color: 0xe3ecfa }),
  road: () => new THREE.MeshLambertMaterial({ color: 0x9aa8c4 }),
  door: () => new THREE.MeshLambertMaterial({ color: 0x5a3426 }),
  brick: () => new THREE.MeshLambertMaterial({ color: 0x8a4a3a }),
  trunk: () => new THREE.MeshLambertMaterial({ color: 0x4a3122 }),
  pine: () => new THREE.MeshLambertMaterial({ color: 0x1f4d3a }),
  metal: () => new THREE.MeshLambertMaterial({ color: 0x2b3245 }),
  trim: () => new THREE.MeshLambertMaterial({ color: 0xf4efe6 }),
};

// ---------------------------------------------------------------------------
// House
// ---------------------------------------------------------------------------
function buildHouse(def, ctx) {
  const { root, surfaces, animators, colliders, windowSpots } = ctx;
  const { x, z, w = 4, d = 3.5, h = 2.6, color = 0xd98c6a } = def;
  const rot = def.face ? Math.atan2(def.face[0] - x, def.face[1] - z) : def.rot ?? 0;
  const o = 0.28;
  const rh = d * 0.42;
  const halfD = d / 2 + o;
  const E = w / 2 + o;

  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  root.add(g);
  colliders.push({ type: 'box', x, z, rot, hw: w / 2 + 0.1, hd: d / 2 + 0.1 });

  const wallMat = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  body.position.y = h / 2;
  g.add(body);
  surfaces.push(body);

  const roofMat = MAT.roof();
  const L = Math.hypot(halfD, rh) + 0.06;
  const a = Math.atan2(rh, halfD);
  for (const s of [1, -1]) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(w + 2 * o, 0.18, L), roofMat);
    slope.position.set(0, h + rh / 2 + 0.09, (s * halfD) / 2);
    slope.rotation.x = s * a;
    g.add(slope);
    surfaces.push(slope);
  }
  const tri = new THREE.Shape();
  tri.moveTo(-d / 2, 0);
  tri.lineTo(d / 2, 0);
  tri.lineTo(0, rh);
  tri.closePath();
  const gableGeo = new THREE.ShapeGeometry(tri);
  gableGeo.rotateY(Math.PI / 2);
  for (const s of [1, -1]) {
    const gable = new THREE.Mesh(gableGeo, wallMat);
    gable.position.set((s * w) / 2, h, 0);
    g.add(gable);
    surfaces.push(gable);
  }

  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.5), MAT.brick());
  chim.position.set(w * 0.25, h + rh * 0.62 + 0.3, -halfD * 0.38);
  g.add(chim);
  surfaces.push(chim);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.62), roofMat);
  cap.position.set(chim.position.x, chim.position.y + 0.7, chim.position.z);
  g.add(cap);

  // Windows with sills — sills are where candles go.
  const winMat = new THREE.MeshLambertMaterial({ color: 0x141a2e, emissive: 0xffa94d, emissiveIntensity: 0 });
  const winGeo = new THREE.PlaneGeometry(0.62, 0.72);
  const sillGeo = new THREE.BoxGeometry(0.84, 0.06, 0.2);
  const trimMat = MAT.trim();
  const wy = h * 0.56;
  const localTargets = [];
  const localSpots = [];
  const V = (px, py, pz) => new THREE.Vector3(px, py, pz);
  const addWin = (px, pz, ry) => {
    const nx = Math.sin(ry), nz = Math.cos(ry);
    const tx = Math.cos(ry), tz = -Math.sin(ry);
    const m = new THREE.Mesh(winGeo, winMat);
    m.position.set(px, wy, pz);
    m.rotation.y = ry;
    g.add(m);
    const sill = new THREE.Mesh(sillGeo, trimMat);
    sill.position.set(px + nx * 0.09, wy - 0.4, pz + nz * 0.09);
    sill.rotation.y = ry;
    g.add(sill);
    surfaces.push(sill);
    const sx = px + nx * 0.13, sz = pz + nz * 0.13;
    localSpots.push({ pos: V(sx, wy - 0.37, sz), normal: V(nx, 0, nz) });
    localTargets.push([V(sx - tx * 0.3, wy - 0.25, sz - tz * 0.3), V(sx + tx * 0.3, wy - 0.25, sz + tz * 0.3)]);
  };
  const xs = w >= 3.2 ? [-w / 4, w / 4] : [0];
  for (const px of xs) {
    if (xs.length > 1) addWin(px, d / 2 + 0.012, 0);
    addWin(px, -d / 2 - 0.012, Math.PI);
  }
  addWin(w / 2 + 0.012, 0, Math.PI / 2);
  addWin(-w / 2 - 0.012, 0, -Math.PI / 2);
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.35), MAT.door());
  door.position.set(0, 0.675, d / 2 + 0.014);
  g.add(door);

  const glow = groundGlow(0xffa14a, Math.max(w, d) * 2.6, 0);
  g.add(glow);

  const yE = h + 0.02, zE = halfD + 0.06, xE = E + 0.06, ridge = h + rh + 0.2;
  localTargets.push(
    [V(-xE, yE, zE), V(xE, yE, zE)],
    [V(-xE, yE, -zE), V(xE, yE, -zE)],
    [V(-xE, yE, zE), V(-xE, ridge, 0)],
    [V(-xE, ridge, 0), V(-xE, yE, -zE)],
    [V(xE, yE, zE), V(xE, ridge, 0)],
    [V(xE, ridge, 0), V(xE, yE, -zE)],
  );
  g.updateMatrixWorld(true);
  const segments = localTargets.map(([p, q]) => [p.applyMatrix4(g.matrixWorld), q.applyMatrix4(g.matrixWorld)]);
  for (const s of localSpots) {
    windowSpots.push({ pos: s.pos.applyMatrix4(g.matrixWorld), normal: s.normal.transformDirection(g.matrixWorld) });
  }
  ctx.doors.push({
    pos: V(0, 1.6, d / 2 + 0.03).applyMatrix4(g.matrixWorld),
    normal: V(0, 0, 1).transformDirection(g.matrixWorld),
  });

  const lm = new Landmark({ name: def.name ?? 'Cottage', segments, threshold: 0.5, reward: def.reward ?? 5 });

  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2.5);
    winMat.emissiveIntensity = k * (2.4 + 0.15 * Math.sin(t * 4 + x));
    glow.material.opacity = k * 0.55;
  });
  return lm;
}

// ---------------------------------------------------------------------------
// Town Tree (spiral target)
// ---------------------------------------------------------------------------
function buildBigTree(def, ctx) {
  const { root, surfaces, animators, colliders } = ctx;
  const { x, z, H = 7.5, R = 2.6 } = def;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  root.add(g);
  colliders.push({ type: 'circle', x, z, r: R * 0.9 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 10), MAT.trunk());
  trunk.position.y = 0.6;
  g.add(trunk);
  surfaces.push(trunk);

  const pine = MAT.pine();
  const tiers = [[R, H * 0.5, 0.6], [R * 0.74, H * 0.42, 0.6 + H * 0.3], [R * 0.48, H * 0.34, 0.6 + H * 0.58]];
  for (const [r, th, y0] of tiers) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, th, 14), pine);
    cone.position.y = y0 + th / 2;
    g.add(cone);
    surfaces.push(cone);
  }
  const topY = 0.6 + H * 0.58 + H * 0.34;

  const starMat = new THREE.MeshBasicMaterial({ color: hdr(0xffd36b, 0.35) });
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), starMat);
  star.position.y = topY + 0.25;
  g.add(star);

  const pts = [];
  const turns = 3.2, N = 44, y0 = 1.0, y1 = topY - 0.6;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = y0 + t * (y1 - y0);
    const ang = t * turns * Math.PI * 2;
    const r = Math.max(0.25, R * (1 - (y - 0.6) / (topY - 0.6)) * 0.98 + 0.15);
    pts.push(new THREE.Vector3(x + Math.cos(ang) * r, y, z + Math.sin(ang) * r));
  }
  const segments = [];
  for (let i = 0; i < N; i++) segments.push([pts[i], pts[i + 1]]);

  const lm = new Landmark({ name: def.name ?? 'Town Tree', segments, threshold: 0.5, snapRadius: 0.75, reward: 10 });

  const glow = groundGlow(0xffd27a, R * 5, 0);
  g.add(glow);
  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2);
    starMat.color.copy(hdr(0xffd36b, 0.35 + k * (3 + Math.sin(t * 3) * 0.4)));
    star.rotation.y += dt * (0.3 + k);
    glow.material.opacity = k * 0.5;
  });
  return lm;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
function smallTree(x, z, s, ctx, mats) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(s);
  g.rotation.y = Math.random() * Math.PI;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 6), mats.trunk);
  trunk.position.y = 0.3;
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.6, 8), mats.pine);
  c1.position.y = 1.2;
  const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.3, 8), mats.pine);
  c2.position.y = 2.0;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.5, 8), mats.snow);
  cap.position.y = 2.5;
  g.add(trunk, c1, c2, cap);
  ctx.root.add(g);
  ctx.surfaces.push(c1, c2, cap);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.55 * s });
}

function lampPost(x, z, ctx, mats) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.6, 8), mats.metal);
  pole.position.y = 1.3;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: hdr(0xffd9a0, 2.2) }));
  head.position.y = 2.72;
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 8), mats.metal);
  hat.position.y = 2.95;
  g.add(pole, head, hat, groundGlow(0xffc070, 4.5, 0.35));
  ctx.root.add(g);
  ctx.surfaces.push(pole, hat);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.15 });
}

/** Merchant's light stall: a cart with a striped awning and a shopkeeper. */
function buildMerchant([x, z, rot], ctx, mats) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  ctx.root.add(g);
  ctx.colliders.push({ type: 'box', x, z, rot, hw: 1.5, hd: 1.0 });

  const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a36 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x4a3122 });
  const red = new THREE.MeshLambertMaterial({ color: 0xc8323f });
  const cream = new THREE.MeshLambertMaterial({ color: 0xf4ead2 });
  const meshes = [];
  const add = (geo, mat, px, py, pz, surface = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    g.add(m);
    meshes.push(m);
    if (surface) ctx.surfaces.push(m);
    return m;
  };
  add(new THREE.BoxGeometry(2.8, 0.9, 1.4), wood, 0, 0.75, 0); // counter
  add(new THREE.BoxGeometry(2.9, 0.08, 1.5), dark, 0, 1.24, 0); // counter top
  for (const s of [-1, 1]) {
    const wheel = add(new THREE.CylinderGeometry(0.38, 0.38, 0.1, 16), dark, s * 1.0, 0.38, 0.75, false);
    wheel.rotation.x = Math.PI / 2;
  }
  for (const [px, pz] of [[-1.35, -0.65], [1.35, -0.65], [-1.35, 0.65], [1.35, 0.65]]) {
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), dark, px, 1.95, pz);
  }
  // Striped awning, tilted toward the customer.
  for (let i = 0; i < 7; i++) {
    const stripe = add(new THREE.BoxGeometry(3.1 / 7, 0.06, 1.8), i % 2 ? cream : red, -1.55 + (i + 0.5) * (3.1 / 7), 2.78, 0.1);
    stripe.rotation.x = 0.18;
  }
  // Wares: spools of lights on the counter.
  const spool = new THREE.TorusGeometry(0.16, 0.05, 8, 16);
  const cols = [0xff3b3b, 0x3bff6b, 0x3b7bff, 0xffd23b, 0xffc27a];
  cols.forEach((c, i) => {
    const m = new THREE.Mesh(spool, new THREE.MeshBasicMaterial({ color: hdr(c, 1.8) }));
    m.position.set(-1.0 + i * 0.5, 1.45, 0.25);
    m.rotation.x = -0.4;
    g.add(m);
  });
  // Shopkeeper (simple placeholder figure).
  const coat = new THREE.MeshLambertMaterial({ color: 0x2f5d8a });
  add(new THREE.CapsuleGeometry(0.3, 0.6, 4, 10), coat, 0, 1.25, -1.0);
  add(new THREE.SphereGeometry(0.24, 14, 10), new THREE.MeshLambertMaterial({ color: 0xf0c7a0 }), 0, 2.0, -1.0);
  add(new THREE.ConeGeometry(0.26, 0.45, 12), red, 0, 2.38, -1.0);
  add(new THREE.SphereGeometry(0.07, 8, 6), cream, 0, 2.62, -1.0, false);
  g.add(Object.assign(groundGlow(0xffc070, 6, 0.4), {}));

  g.updateMatrixWorld(true);
  const W = (px, py, pz) => new THREE.Vector3(px, py, pz).applyMatrix4(g.matrixWorld);
  return {
    meshes, // tapping any of these opens the shop
    pos: W(0, 0, 1.6), // where the customer stands
    sign: W(0, 3.2, 0.5),
    awning: [W(-1.55, 2.62, 0.95), W(1.55, 2.62, 0.95)],
    posts: [W(-1.35, 2.7, -0.65), W(-1.35, 2.62, 0.95), W(1.35, 2.62, 0.95), W(1.35, 2.7, -0.65)],
  };
}

// ---------------------------------------------------------------------------
// Level builder
// ---------------------------------------------------------------------------
export function buildLevel(def) {
  const ctx = { root: new THREE.Group(), surfaces: [], animators: [], colliders: [], windowSpots: [], doors: [] };
  const { root, surfaces } = ctx;
  const landmarks = [];
  const mats = { snow: MAT.snow(), trunk: MAT.trunk(), pine: MAT.pine(), metal: MAT.metal() };

  const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 48), mats.snow);
  ground.rotation.x = -Math.PI / 2;
  root.add(ground);
  surfaces.push(ground);

  const roadMat = MAT.road();
  for (const r of def.roads ?? []) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.l), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.rotation.z = r.rot ?? 0;
    road.position.set(r.x, 0.015, r.z);
    root.add(road);
  }

  for (const [mx, mz, ms] of def.mounds ?? []) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), mats.snow);
    m.scale.set(ms * 1.6, ms * 0.45, ms);
    m.position.set(mx, 0, mz);
    root.add(m);
    surfaces.push(m);
  }

  for (const h of def.houses) landmarks.push(buildHouse(h, ctx));
  if (def.bigTree) landmarks.push(buildBigTree(def.bigTree, ctx));
  for (const [tx, tz, ts = 1] of def.trees ?? []) smallTree(tx, tz, ts, ctx, mats);
  for (const [lx, lz] of def.lamps ?? []) lampPost(lx, lz, ctx, mats);
  for (const lm of landmarks) root.add(lm.dots);
  const merchant = def.merchant ? buildMerchant(def.merchant, ctx, mats) : null;

  const corners = [];
  for (const lm of landmarks) for (const [a, b] of lm.segments) corners.push(a, b);

  /** Snap a toss onto the nearest target corner / edge (fat-finger friendly). */
  function snap(p) {
    let best = null;
    let bd = 0.9 * 0.9;
    for (const q of corners) {
      const d = q.distanceToSquared(p);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) return best.clone();
    for (const lm of landmarks) {
      let r2 = lm.snapRadius * lm.snapRadius;
      for (const [a, b] of lm.segments) {
        _line.set(a, b).closestPointToPoint(p, true, _p);
        const d = _p.distanceToSquared(p);
        if (d < r2 && (!best || d < bd)) { bd = d; r2 = d; best = _p.clone(); }
      }
    }
    return best;
  }

  /** Nearest window sill within `radius` (for candles). */
  function nearestWindow(p, radius = 0.9) {
    let best = null;
    let bd = radius * radius;
    for (const s of ctx.windowSpots) {
      const d = s.pos.distanceToSquared(p);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function update(dt, t) {
    for (const f of ctx.animators) f(dt, t);
    for (const lm of landmarks) lm.tick(dt, t);
  }

  return {
    root, surfaces, landmarks, colliders: ctx.colliders, snap, nearestWindow, update, def,
    merchant, doors: ctx.doors,
  };
}
