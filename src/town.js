import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundGlow, glowTexture } from './util.js';
import { Ferret } from './ferret.js';

// ---------------------------------------------------------------------------
// Landmark: something the player lights up (a cabin, the Town Tree...).
// It owns target segments (roof eaves + gable edges, or a spiral) sampled into
// points. Bulbs near a sample cover it; past `threshold` it's lit.
// The sample points are bookkeeping only and never shown: the town starts
// completely dark and undecorated, like the PC game.
// ---------------------------------------------------------------------------
const _line = new THREE.Line3();
const _p = new THREE.Vector3();

export class Landmark {
  constructor({ name, segments, threshold = 0.55, snapRadius = 0.6, reward = 5, kind = 'house', weight = 1 }) {
    this.name = name;
    this.kind = kind; // 'house' | 'tree' | 'lamp' | 'car'
    this.weight = weight; // share of the town's cheer
    this.onChange = null; // (lit) → void, for lamps/cars switching on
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

    // Kept for API compatibility (callers add lm.dots to the scene); invisible.
    this.dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts), new THREE.PointsMaterial({ size: 0.01 }));
    this.dots.visible = false;
  }

  get coverage() {
    let c = 0;
    for (let i = 0; i < this.covered.length; i++) c += this.covered[i];
    return c / this.covered.length;
  }

  get progress() { return Math.min(1, this.coverage / this.threshold); }

  _mark(points, radius) {
    const r2 = radius * radius;
    let changed = false;
    for (let i = 0; i < this.samples.length; i++) {
      if (this.covered[i]) continue;
      const s = this.samples[i];
      for (let j = 0; j < points.length; j++) {
        if (s.distanceToSquared(points[j]) < r2) {
          this.covered[i] = 1;
          changed = true;
          break;
        }
      }
    }
    return changed;
  }

  /** Incremental: returns 'lit' | 'progress' | null. */
  applyPoints(points, radius) {
    const changed = this._mark(points, radius);
    if (!this.lit && this.coverage >= this.threshold) {
      this.lit = true;
      this.onChange?.(true);
      return 'lit';
    }
    return changed ? 'progress' : null;
  }

  /** Full recompute from [[points, radius], ...] (after undo/delete). */
  recompute(sets) {
    this.covered.fill(0);
    for (const [pts, r] of sets) this._mark(pts, r);
    const was = this.lit;
    this.lit = this.coverage >= this.threshold;
    if (was !== this.lit) this.onChange?.(this.lit);
  }

  tick() {}
}

// ---------------------------------------------------------------------------
// Textures (module-cached: disposeObject() frees geometries/materials only)
// ---------------------------------------------------------------------------
let TEX = null;
function textures() {
  if (TEX) return TEX;
  const mk = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  const rnd = mulberry(7);
  TEX = {
    // Horizontal plank siding, white so the material colour tints it.
    planks: mk(128, 128, (g, w, h) => {
      const rows = 8, rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const v = 200 + rnd() * 40;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(0, r * rh, w, rh);
        for (let k = 0; k < 6; k++) {
          const gv = v - 18 - rnd() * 20;
          g.fillStyle = `rgba(${gv},${gv},${gv},0.5)`;
          g.fillRect(rnd() * w, r * rh + 2 + rnd() * (rh - 5), 20 + rnd() * 60, 1);
        }
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(0, r * rh, w, 1.5);
        g.fillStyle = 'rgba(20,20,30,0.75)';
        g.fillRect(0, r * rh + rh - 2.5, w, 2.5);
        g.fillStyle = 'rgba(30,30,40,0.5)';
        g.fillRect(((r * 53) % w) + rnd() * 10, r * rh, 2, rh);
      }
    }),
    // Snowy roof shingles: staggered rows, almost white.
    shingles: mk(128, 128, (g, w, h) => {
      g.fillStyle = '#f4f6ff';
      g.fillRect(0, 0, w, h);
      const rows = 8, rh = h / rows, cols = 4, cw = w / cols;
      for (let r = 0; r < rows; r++) {
        const off = r % 2 ? cw / 2 : 0;
        g.fillStyle = 'rgba(120,125,170,0.45)';
        g.fillRect(0, r * rh + rh - 3, w, 3);
        g.fillStyle = 'rgba(255,255,255,0.9)';
        g.fillRect(0, r * rh, w, 2);
        for (let c = -1; c <= cols; c++) {
          g.fillStyle = 'rgba(120,125,170,0.35)';
          g.fillRect(c * cw + off, r * rh, 2, rh - 3);
        }
        for (let k = 0; k < 4; k++) {
          g.fillStyle = `rgba(200,205,235,${0.25 + rnd() * 0.3})`;
          g.fillRect(rnd() * w, r * rh + 3, 10 + rnd() * 20, rh - 7);
        }
      }
    }),
    // Brick courses for shopfronts.
    bricks: mk(128, 128, (g, w, h) => {
      g.fillStyle = '#d8d0cc'; g.fillRect(0, 0, w, h);
      for (let row = 0; row < 8; row++) {
        for (let col = -1; col < 4; col++) {
          const x = col * 32 + (row % 2) * 16, y = row * 16;
          const v = 200 + ((row * 7 + col * 13) % 5) * 8;
          g.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
          g.fillRect(x + 1, y + 1, 30, 14);
        }
      }
    }),
    // Cobblestones for the plaza.
    cobbles: mk(256, 256, (g, w, h) => {
      g.fillStyle = '#8f93b0'; g.fillRect(0, 0, w, h);
      for (let row = 0; row < 12; row++) {
        for (let col = 0; col < 12; col++) {
          const x = col * 22 + (row % 2) * 11, y = row * 22;
          const v = 175 + ((row * 31 + col * 17) % 7) * 8;
          g.fillStyle = `rgb(${v},${v},${v + 12})`;
          g.beginPath(); g.ellipse(x + 11, y + 11, 9.5, 9, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }),
    // Igloo ice blocks: staggered courses with pale blue mortar.
    iceBlocks: mk(256, 128, (g, w, h) => {
      g.fillStyle = '#9fb8dc'; g.fillRect(0, 0, w, h);
      for (let row = 0; row < 6; row++) {
        for (let col = -1; col < 9; col++) {
          const x = col * 32 + (row % 2) * 16, y = row * 21.3;
          const v = 236 + ((row * 7 + col * 5) % 4) * 5;
          g.fillStyle = `rgb(${v - 4},${v},${Math.min(255, v + 10)})`;
          g.fillRect(x + 2, y + 2, 28, 17.5);
        }
      }
    }),
    // Fresh snow: almost flat white with a very fine grain and tiny glints
    // (no blotches), so big areas read as clean powder.
    snow: mk(256, 256, (g, w, h) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      const img = g.getImageData(0, 0, w, h), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = 246 + rnd() * 9;
        d[i] = n - 3; d[i + 1] = n - 2; d[i + 2] = n;
      }
      g.putImageData(img, 0, 0);
      g.fillStyle = 'rgba(200,206,235,0.08)';
      for (let k = 0; k < 60; k++) { g.beginPath(); g.arc(rnd() * w, rnd() * h, 6 + rnd() * 14, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#ffffff';
      for (let k = 0; k < 140; k++) g.fillRect(rnd() * w, rnd() * h, 1, 1);
    }),
    // Packed road snow: smooth, slightly darker, with two soft tyre tracks
    // running along the road (u = along the road, v = across it).
    road: mk(256, 256, (g, w, h) => {
      g.fillStyle = '#f2f3fb';
      g.fillRect(0, 0, w, h);
      const img = g.getImageData(0, 0, w, h), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const y = (i / 4 / w) | 0;
        const tr = (c) => Math.exp(-(((y / h) - c) ** 2) / 0.0018);
        const track = Math.max(tr(0.3), tr(0.7));
        const n = 240 + rnd() * 10 - track * 26;
        d[i] = n - 5; d[i + 1] = n - 4; d[i + 2] = n;
      }
      g.putImageData(img, 0, 0);
    }),
  };
  return TEX;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rescale a BoxGeometry's UVs so a texture tiles at `unit` metres per repeat. */
function worldUV(geo, w, h, d, unit) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x,-x,+y,-y,+z,-z
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / unit, (uv.getY(i) * dims[f][1]) / unit);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function colorize(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function mergeColored(parts) {
  return mergeGeometries(parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    q.deleteAttribute('uv');
    return q;
  }), false);
}

/**
 * Snow-laden pine (height 1 at scale 1): jagged drooping tiers of dark green,
 * heavy white snow on every tier. One merged vertex-coloured geometry so a
 * whole forest is a single InstancedMesh.
 */
function pineGeometry(seed = 1) {
  const rnd = mulberry(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.03, 0.05, 0.16, 7);
  trunk.translate(0, 0.08, 0);
  parts.push(colorize(trunk, 0x3a2a26));
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y0 = 0.1 + t * 0.66;
    const r = 0.33 * (1 - t * 0.8) + 0.035;
    const th = 0.26 - t * 0.08;
    const seg = 10;
    const green = new THREE.ConeGeometry(r, th, seg, 1, true);
    const pos = green.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      if (pos.getY(k) < 0) {
        const a = Math.atan2(pos.getZ(k), pos.getX(k));
        const idx = Math.round(((a + Math.PI) / (Math.PI * 2)) * seg);
        const tip = idx % 2 === 0 ? 1.14 : 0.8;
        const j = tip * (0.92 + rnd() * 0.16);
        pos.setX(k, pos.getX(k) * j);
        pos.setZ(k, pos.getZ(k) * j);
        pos.setY(k, pos.getY(k) - (tip > 1 ? 0.03 : 0));
      }
    }
    green.computeVertexNormals();
    green.rotateY(rnd() * Math.PI);
    green.translate(0, y0 + th / 2, 0);
    parts.push(colorize(green, i % 2 ? 0x2b5546 : 0x24493d));
    const snow = new THREE.ConeGeometry(r * 0.92, th * 0.72, seg, 1, false);
    const sp = snow.attributes.position;
    for (let k = 0; k < sp.count; k++) {
      if (sp.getY(k) < 0) {
        const j = 0.9 + rnd() * 0.22;
        sp.setX(k, sp.getX(k) * j);
        sp.setZ(k, sp.getZ(k) * j);
      }
    }
    snow.computeVertexNormals();
    snow.rotateY(rnd() * Math.PI);
    snow.translate(0, y0 + th - th * 0.3 + 0.012, 0);
    parts.push(colorize(snow, 0xeef1ff));
  }
  const tip = new THREE.ConeGeometry(0.035, 0.12, 6);
  tip.translate(0, 0.86, 0);
  parts.push(colorize(tip, 0xeef1ff));
  return mergeColored(parts);
}

/** Snow-frosted shrub (height ~1): soft upright cluster, white with a faint green-blue base. */
function snowBushGeometry() {
  const rnd = mulberry(77);
  const parts = [];
  const blobs = [[0, 0.32, 0, 0.42], [0.18, 0.5, 0.08, 0.32], [-0.16, 0.52, -0.06, 0.33], [0.02, 0.72, 0.03, 0.3], [0.08, 0.9, -0.02, 0.2], [-0.2, 0.3, 0.14, 0.28], [0.2, 0.28, -0.15, 0.27]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const j = 0.9 + rnd() * 0.18;
      p.setXYZ(i, p.getX(i) * j, p.getY(i) * j * 1.05, p.getZ(i) * j);
    }
    g.translate(x, y, z);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const h = THREE.MathUtils.clamp(p.getY(i) / 0.5, 0, 1);
      const c = new THREE.Color(0xc9d6d2).lerp(new THREE.Color(0xffffff), 0.65 + 0.35 * h);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  const merged = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }), false);
  merged.computeVertexNormals();
  return merged;
}

/** All of a level's snowy bushes in one instanced mesh (cheap on phones); you can hop on them. */
function buildBushes(spots, ctx) {
  if (!spots.length) return;
  ctx.snowBushGeo ??= snowBushGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x2a2a40, emissiveIntensity: 0.35 });
  const mesh = new THREE.InstancedMesh(ctx.snowBushGeo, mat, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  spots.forEach(([x, z, s], i) => {
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, (x * 7.1 + z * 3.3) % 6.28);
    sc.set(s, s * (0.95 + ((i * 13) % 7) / 30), s);
    mesh.setMatrixAt(i, m4.compose(p.set(x, 0, z), q, sc));
    ctx.colliders.push({ type: 'circle', x, z, r: 0.42 * s, top: 0.95 * s });
    ctx.ropeObstacles.push({ t: 'sphere', x, y: 0.42 * s, z, r: 0.5 * s });
  });
  mesh.castShadow = mesh.receiveShadow = true;
  ctx.root.add(mesh);
}

/**
 * Christmas fir with real branches (height 1, base radius ~0.36): tiers of
 * drooping boughs radiating out from the trunk, each with snow on top,
 * round a dark core so it never looks hollow.
 */
function firGeometry(seed = 5) {
  const rnd = mulberry(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.025, 0.04, 0.2, 7);
  trunk.translate(0, 0.1, 0);
  parts.push(colorize(trunk, 0x3a2a26));
  const core = new THREE.ConeGeometry(0.24, 0.86, 10);
  core.translate(0, 0.52, 0);
  parts.push(colorize(core, 0x24583e));
  const tiers = 10;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 0.12 + t * 0.78;
    const L = 0.36 * (1 - t * 0.82) + 0.04;
    const n = Math.max(4, Math.round(9 - t * 5));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.5 + i * 0.7;
      const droop = 0.35 + rnd() * 0.2;
      // A bough: a flattened cone lying outward, tip drooping.
      const b = new THREE.ConeGeometry(0.055 + L * 0.18, L, 6);
      b.translate(0, L / 2, 0); // base at origin, tip along +y
      e.set(0, a, -(Math.PI / 2 - droop), 'YXZ');
      q.setFromEuler(e);
      sc.set(1, 1, 0.55);
      m4.compose(p.set(0, y, 0), q, sc);
      const bough = b.clone().applyMatrix4(m4);
      parts.push(colorize(bough, i % 2 ? 0x4a9a62 : 0x3c8656));
      // Snow riding on top of the bough.
      const sn = new THREE.ConeGeometry(0.04 + L * 0.12, L * 0.8, 5);
      sn.translate(0, L * 0.42, 0);
      m4.compose(p.set(0, y + 0.025, 0), q, sc.set(1, 1, 0.45));
      parts.push(colorize(sn.applyMatrix4(m4), 0xf0f2ff));
    }
  }
  const tip = new THREE.ConeGeometry(0.03, 0.12, 6);
  tip.translate(0, 0.95, 0);
  parts.push(colorize(tip, 0x4a9a62));
  return mergeColored(parts);
}

/** Big old bare oak: thick gnarled trunk, heavy forked limbs with snow on top (height ~1). */
function bareTreeGeometry(seed = 3) {
  const rnd = mulberry(seed);
  const parts = [];
  const bark = 0x3b3236;
  const branch = (base, len, r, ax, az, depth) => {
    // Two bent segments per limb so nothing looks like a straight stick.
    const bend = (rnd() - 0.5) * 0.5;
    let p = base.clone();
    for (let k = 0; k < 2; k++) {
      const l = len / 2, r0 = r * (1 - k * 0.18), r1 = r * (0.82 - k * 0.18);
      const g = new THREE.CylinderGeometry(r1, r0, l, 8);
      g.translate(0, l / 2, 0);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(ax + bend * k, 0, az + bend * k * 0.7));
      g.applyMatrix4(m);
      g.translate(p.x, p.y, p.z);
      parts.push(colorize(g, bark));
      // Snow riding on the upper side of thicker limbs.
      if (depth < 3 && r > 0.012) {
        const sn = new THREE.CylinderGeometry(r1 * 0.55, r0 * 0.55, l * 0.9, 6);
        sn.translate(0, l / 2, 0);
        sn.applyMatrix4(m);
        sn.translate(p.x, p.y + r0 * 0.75, p.z);
        parts.push(colorize(sn, 0xeef1ff));
      }
      p = new THREE.Vector3(0, l, 0).applyMatrix4(m).add(p);
    }
    if (depth > 0) {
      const n = depth > 1 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        branch(p, len * (0.6 + rnd() * 0.2), r * 0.62, ax * 0.5 + (rnd() - 0.5) * 1.4, az * 0.5 + (rnd() - 0.5) * 1.7, depth - 1);
      }
    }
  };
  // Flared root base + a fat trunk.
  const root = new THREE.CylinderGeometry(0.05, 0.085, 0.08, 8);
  root.translate(0, 0.04, 0);
  parts.push(colorize(root, bark));
  branch(new THREE.Vector3(0, 0.05, 0), 0.42, 0.052, 0, 0, 3);
  return mergeColored(parts);
}

// ---------------------------------------------------------------------------
// Materials (per level; disposeObject frees them on level change)
// ---------------------------------------------------------------------------
function makeMats() {
  const tx = textures();
  return {
    snow: new THREE.MeshLambertMaterial({ color: 0xf0f1ff, map: tx.snow }),
    path: new THREE.MeshLambertMaterial({ color: 0xa4a6c4, map: tx.road }), // cleared street, darker than the snow
    kerb: new THREE.MeshLambertMaterial({ color: 0x8a8ca4 }),
    roof: new THREE.MeshLambertMaterial({ color: 0xe2e5f5, map: tx.shingles }),
    roofSnow: new THREE.MeshLambertMaterial({ color: 0xf4f5ff }),
    fascia: new THREE.MeshLambertMaterial({ color: 0x4a4250 }),
    trim: new THREE.MeshLambertMaterial({ color: 0xe8eaf4 }),
    door: new THREE.MeshLambertMaterial({ color: 0x3e3038 }),
    stone: new THREE.MeshLambertMaterial({ color: 0x4f4a58 }),
    trunk: new THREE.MeshLambertMaterial({ color: 0x3a2a26 }),
    pine: new THREE.MeshLambertMaterial({ vertexColors: true }),
    metal: new THREE.MeshLambertMaterial({ color: 0x2b2d3c }),
    glassOff: new THREE.MeshLambertMaterial({ color: 0x3a4050 }),
    rock: new THREE.MeshLambertMaterial({ color: 0x8d90a8, map: tx.snow }),
    fence: new THREE.MeshLambertMaterial({ color: 0x3d3442 }),
    ice: new THREE.MeshLambertMaterial({ color: 0xd8e6ff, emissive: 0x4a5a9a, emissiveIntensity: 0.35, transparent: true, opacity: 0.88 }),
    bushGreen: new THREE.MeshLambertMaterial({ color: 0x2f5a4a }),
  };
}

// ---------------------------------------------------------------------------
// Cabin
// ---------------------------------------------------------------------------
function buildHouse(def, ctx) {
  const { root, surfaces, animators, colliders, windowSpots, mats } = ctx;
  const { x, z, w = 7, d = 5, color = 0x8a8494 } = def;
  // Two-storey houses like the PC game's; single-storey cabins stay as they are.
  const h = (def.h ?? 3) + (def.stories === 2 ? 2.3 : 0);
  const rot = def.face ? Math.atan2(def.face[0] - x, def.face[1] - z) : def.rot ?? 0;
  const style = def.style ?? 'cabin'; // 'cabin' | 'chalet' (steep A-frame) | 'shop' (flat roof, brick, awning)
  const shop = style === 'shop';
  const o = shop ? 0.15 : 0.5; // roof overhang
  const rh = shop ? 0 : d * (style === 'chalet' ? 0.82 : 0.36); // roof rise
  const halfD = d / 2 + o;
  const E = w / 2 + o;
  const tx = textures();

  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  root.add(g);
  (ctx.houseInfo ??= []).push({ name: def.name, x, z, rot, w, d, h, E, halfD, rh, roofAt: shop ? () => h + 0.36 : (lx, lz) => h + 0.5 + rh * (1 - Math.abs(lz) / halfD) });
  // Walls block you from the ground; above the eaves the roof is walkable.
  colliders.push({ type: 'box', x, z, rot, hw: w / 2 + 0.1, hd: d / 2 + 0.1, top: h, roof: shop ? { type: 'flat', E, halfD, h: h + 0.36 } : { type: 'gable', E, halfD, h: h + 0.5, rh } });

  // Weathered wood siding: the house colour pulled toward a cool grey-brown.
  const wood = new THREE.Color(color).lerp(new THREE.Color(0x4c5878), 0.7);
  const wallMat = shop
    ? new THREE.MeshLambertMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x9a4a3a), 0.6), map: tx.bricks, side: THREE.DoubleSide })
    : new THREE.MeshLambertMaterial({ color: wood, map: tx.planks, side: THREE.DoubleSide });
  const body = new THREE.Mesh(worldUV(new THREE.BoxGeometry(w, h, d), w, h, d, 1.6), wallMat);
  body.position.y = h / 2;
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  surfaces.push(body);

  const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.35, d + 0.12), mats.stone);
  base.position.y = 0.17;
  g.add(base);

  if (shop) {
    // Flat roof with a tall front parapet + cornice, thick snow on top, and a
    // striped awning over the shopfront.
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.25, d + 0.3), mats.fascia);
    slab.position.y = h + 0.12;
    const snowTop = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.22, d + 0.1), mats.roofSnow);
    snowTop.position.y = h + 0.36;
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.9, 0.22), wallMat);
    parapet.position.set(0, h + 0.55, d / 2 + 0.04);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.12, 0.4), mats.trim);
    cornice.position.set(0, h + 1.04, d / 2 + 0.06);
    const pSnow = new THREE.Mesh(new THREE.BoxGeometry(w + 0.45, 0.1, 0.36), mats.roofSnow);
    pSnow.position.set(0, h + 1.14, d / 2 + 0.06);
    for (const m of [slab, snowTop, parapet, cornice, pSnow]) { m.castShadow = m.receiveShadow = true; g.add(m); surfaces.push(m); }
    const stripes = 8, aw = w - 0.6, ad = 1.1;
    for (let i = 0; i < stripes; i++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(aw / stripes, 0.06, ad), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xf4efe4 : (def.awning ?? 0x2f7a5a) }));
      st.position.set(-aw / 2 + (i + 0.5) * (aw / stripes), 2.55, d / 2 + ad / 2);
      st.rotation.x = 0.32;
      st.castShadow = true;
      g.add(st);
      surfaces.push(st);
    }
    const awSnow = new THREE.Mesh(new THREE.BoxGeometry(aw, 0.08, ad - 0.1), mats.roofSnow);
    awSnow.position.set(0, 2.62, d / 2 + ad / 2);
    awSnow.rotation.x = 0.32;
    g.add(awSnow);
  } else {
  // Roof slopes (snowy shingles), fascia, and a snow roll along each eave.
    const L = Math.hypot(halfD, rh) + 0.06;
    const a = Math.atan2(rh, halfD);
    for (const s of [1, -1]) {
      const slope = new THREE.Mesh(worldUV(new THREE.BoxGeometry(w + 2 * o, 0.2, L), w + 2 * o, 0.2, L, 1.4), mats.roof);
      slope.position.set(0, h + rh / 2 + 0.1, (s * halfD) / 2);
      slope.rotation.x = s * a;
      slope.castShadow = slope.receiveShadow = true;
      g.add(slope);
      surfaces.push(slope);
      // Thick snow blanket on the roof, like the PC game.
      const blanket = new THREE.Mesh(new THREE.BoxGeometry(w + 2 * o - 0.1, 0.22, L - 0.12), mats.roofSnow);
      blanket.position.set(0, h + rh / 2 + 0.1 + Math.cos(a) * 0.21, (s * halfD) / 2 + s * Math.sin(a) * 0.21);
      blanket.rotation.x = s * a;
      blanket.castShadow = blanket.receiveShadow = true;
      g.add(blanket);
      surfaces.push(blanket);
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(w + 2 * o + 0.02, 0.3, 0.12), mats.fascia);
      fascia.position.set(0, h + 0.02, s * (halfD + 0.02));
      g.add(fascia);
      const lip = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, w + 2 * o - 0.1, 4, 8), mats.roofSnow);
      lip.rotation.z = Math.PI / 2;
      lip.position.set(0, h + 0.3, s * (halfD - 0.04));
      lip.scale.set(1, 1, 1.4);
      g.add(lip);
    }
    // Snow-capped ridge: a rounded snow roll with raised cap tiles along it.
    const ridgeRoll = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, w + 2 * o - 0.2, 4, 8), mats.roofSnow);
    ridgeRoll.rotation.z = Math.PI / 2;
    ridgeRoll.position.set(0, h + rh + 0.2, 0);
    ridgeRoll.scale.set(1, 1, 1.3);
    ridgeRoll.castShadow = true;
    g.add(ridgeRoll);
    const nCaps = Math.max(4, Math.round((w + 2 * o) / 0.6));
    const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 8, 5), mats.roofSnow, nCaps);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < nCaps; i++) {
      m4.makeScale(1, 0.7, 1.15).setPosition(-E + 0.25 + (i / (nCaps - 1)) * (2 * E - 0.5), h + rh + 0.27, 0);
      caps.setMatrixAt(i, m4);
    }
    g.add(caps);

    // Gable ends + barge boards.
    const tri = new THREE.Shape();
    tri.moveTo(-d / 2, 0);
    tri.lineTo(d / 2, 0);
    tri.lineTo(0, rh);
    tri.closePath();
    const gableGeo = new THREE.ShapeGeometry(tri);
    const guv = gableGeo.attributes.uv;
    for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) / 1.6, guv.getY(i) / 1.6);
    gableGeo.rotateY(Math.PI / 2);
    for (const s of [1, -1]) {
      const gable = new THREE.Mesh(gableGeo, wallMat);
      gable.position.set((s * w) / 2, h, 0);
      g.add(gable);
      surfaces.push(gable);
      for (const side of [1, -1]) {
        const bb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, L), mats.fascia);
        bb.position.set(s * (E + 0.02), h + rh / 2 + 0.02, (side * halfD) / 2);
        bb.rotation.x = side * a;
        g.add(bb);
      }
    }

    // Stone chimney with a snow cap.
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), mats.stone);
    chim.position.set(w * 0.22, h + rh * 0.6 + 0.4, -halfD * 0.36);
    chim.castShadow = true;
    g.add(chim);
    surfaces.push(chim);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.16, 0.86), mats.roofSnow);
    cap.position.set(chim.position.x, chim.position.y + 0.86, chim.position.z);
    g.add(cap);
    {
      const cs0 = Math.cos(rot), sn0 = Math.sin(rot);
      const cx = chim.position.x, cz = chim.position.z;
      colliders.push({ type: 'box', x: x + cx * cs0 + cz * sn0, z: z - cx * sn0 + cz * cs0, rot, hw: 0.38, hd: 0.38, top: chim.position.y + 0.95 });
    }

  }

  // Windows: light frame, dark divided panes; they glow only once the house is lit.
  const winMat = new THREE.MeshLambertMaterial({ color: 0x20253a, emissive: 0xffa94d, emissiveIntensity: 0 });
  const winW = 0.9, winH = 1.25;
  const winGeo = new THREE.PlaneGeometry(winW, winH);
  const frameH = new THREE.BoxGeometry(winW + 0.2, 0.09, 0.08);
  const frameV = new THREE.BoxGeometry(0.09, winH + 0.1, 0.08);
  const mullV = new THREE.BoxGeometry(0.05, winH, 0.04);
  const mullH = new THREE.BoxGeometry(winW, 0.05, 0.04);
  const sillGeo = new THREE.BoxGeometry(winW + 0.3, 0.07, 0.2);
  const wy = Math.min(h * 0.55, 1.75);
  const V = (px, py, pz) => new THREE.Vector3(px, py, pz);
  const localSpots = [];
  // Window parts are merged per cabin (3 draw calls instead of ~40) for mobile.
  const trimParts = [], glassParts = [], sillParts = [];
  const tmp = new THREE.Object3D();
  const part = (list, geo, win, lx, ly, lz) => {
    tmp.position.set(lx, ly, lz);
    tmp.rotation.set(0, 0, 0);
    tmp.updateMatrix();
    list.push(geo.clone().applyMatrix4(tmp.matrix).applyMatrix4(win));
  };
  const addWin = (px, pz, ry, wyy = wy) => {
    const nx = Math.sin(ry), nz = Math.cos(ry);
    const win = new THREE.Matrix4().makeRotationY(ry).setPosition(px, wyy, pz);
    part(glassParts, winGeo, win, 0, 0, 0.005);
    for (const sy of [1, -1]) part(trimParts, frameH, win, 0, sy * (winH / 2 + 0.02), 0.03);
    for (const sx of [1, -1]) part(trimParts, frameV, win, sx * (winW / 2 + 0.05), 0, 0.03);
    part(trimParts, mullV, win, 0, 0, 0.03);
    part(trimParts, mullH, win, 0, winH * 0.12, 0.03);
    part(sillParts, sillGeo, win, 0, -winH / 2 - 0.08, 0.08);
    localSpots.push({ pos: V(px + nx * 0.18, wyy - winH / 2 - 0.03, pz + nz * 0.18), normal: V(nx, 0, nz) });
  };
  const nWin = Math.max(1, Math.floor((w - 1.2) / 2.1));
  const slots = [];
  for (let i = 0; i < nWin; i++) slots.push(-w / 2 + (w / (nWin + 1)) * (i + 1));
  const front = [...slots];
  const doorX = nWin % 2 === 1 ? front.splice(Math.floor(nWin / 2), 1)[0] : 0;
  for (const px of front) addWin(px, d / 2 + 0.012, 0);
  for (const px of slots) addWin(px, -d / 2 - 0.012, Math.PI);
  addWin(w / 2 + 0.012, 0, Math.PI / 2);
  addWin(-w / 2 - 0.012, 0, -Math.PI / 2);
  if (h > 4.2) for (const px of slots) addWin(px, d / 2 + 0.012, 0, wy + 2.1);
  const strip = (list) => list.map((q) => { q.deleteAttribute('uv'); return q; });
  g.add(new THREE.Mesh(mergeGeometries(glassParts, false), winMat));
  g.add(new THREE.Mesh(mergeGeometries(strip(trimParts), false), mats.trim));
  const sills = new THREE.Mesh(mergeGeometries(strip(sillParts), false), mats.roofSnow);
  g.add(sills);
  surfaces.push(sills);

  // Door with frame + snowy step.
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), mats.door);
  door.position.set(doorX, 1.2, d / 2 + 0.014);
  g.add(door);
  for (const sx of [1, -1]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.1, 0.08), mats.trim);
    f.position.set(doorX + sx * 0.55, 1.25, d / 2 + 0.03);
    g.add(f);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.08), mats.trim);
  lintel.position.set(doorX, 2.25, d / 2 + 0.03);
  g.add(lintel);
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 0.7), mats.roofSnow);
  step.position.set(doorX, 0.11, d / 2 + 0.35);
  g.add(step);

  const glow = groundGlow(0xffa14a, Math.max(w, d) * 2.4, 0);
  g.add(glow);

  // Front porch: deck, posts, railing and a snowy lean-to roof whose edge is
  // one more place to hang lights.
  const porch = def.porch ?? def.stories === 2;
  const pd = 2.1, pw = w - 0.3, ph = Math.min(2.65, h - 0.35);
  const porchTargets = [];
  if (porch) {
    const woodParts = [], roofParts = [], snowParts = [];
    const add = (list, geo, px, py, pz, rx = 0) => {
      tmp.position.set(px, py, pz);
      tmp.rotation.set(rx, 0, 0);
      tmp.updateMatrix();
      const q = geo.clone().applyMatrix4(tmp.matrix);
      q.deleteAttribute('uv');
      list.push(q);
    };
    const zf = d / 2 + pd; // porch front line
    add(woodParts, new THREE.BoxGeometry(pw, 0.32, pd), 0, 0.16, d / 2 + pd / 2);
    const nPost = Math.max(2, Math.round(pw / 2.2) + 1);
    for (let i = 0; i < nPost; i++) {
      const px = -pw / 2 + 0.12 + (i / (nPost - 1)) * (pw - 0.24);
      add(woodParts, new THREE.BoxGeometry(0.16, ph - 0.32, 0.16), px, 0.32 + (ph - 0.32) / 2, zf - 0.12);
    }
    // Railing with a gap for the steps.
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -pw / 2 + 0.1 : doorX + 0.9, x1 = side < 0 ? doorX - 0.9 : pw / 2 - 0.1;
      if (x1 - x0 < 0.4) continue;
      add(woodParts, new THREE.BoxGeometry(x1 - x0, 0.08, 0.1), (x0 + x1) / 2, 1.15, zf - 0.12);
      add(snowParts, new THREE.BoxGeometry(x1 - x0, 0.06, 0.14), (x0 + x1) / 2, 1.22, zf - 0.12);
      const nb = Math.floor((x1 - x0) / 0.32);
      for (let b = 0; b <= nb; b++) add(woodParts, new THREE.BoxGeometry(0.05, 0.8, 0.05), x0 + (b / Math.max(1, nb)) * (x1 - x0), 0.72, zf - 0.12);
    }
    // Lean-to roof.
    const slopeL = Math.hypot(pd + 0.35, 0.5);
    const tilt = Math.atan2(0.5, pd + 0.35);
    add(roofParts, new THREE.BoxGeometry(pw + 0.5, 0.14, slopeL), 0, ph + 0.27, d / 2 + (pd + 0.35) / 2, tilt);
    add(snowParts, new THREE.BoxGeometry(pw + 0.45, 0.16, slopeL - 0.1), 0, ph + 0.41, d / 2 + (pd + 0.35) / 2, tilt);
    add(snowParts, new THREE.BoxGeometry(1.7, 0.2, 0.7), doorX, 0.1, zf + 0.35); // step
    const trimMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x3a3036), 0.7) });
    const pWood = new THREE.Mesh(mergeGeometries(woodParts, false), trimMat);
    const pRoof = new THREE.Mesh(mergeGeometries(roofParts, false), mats.roof);
    const pSnow = new THREE.Mesh(mergeGeometries(snowParts, false), mats.roofSnow);
    for (const m of [pWood, pRoof, pSnow]) { m.castShadow = m.receiveShadow = true; g.add(m); surfaces.push(m); }
    const ey = ph + 0.1, ez = zf + 0.28;
    porchTargets.push([V(-pw / 2 - 0.25, ey, ez), V(pw / 2 + 0.25, ey, ez)]);
    // Standable deck.
    const cs = Math.cos(rot), sn = Math.sin(rot), lz = d / 2 + pd / 2;
    colliders.push({ type: 'box', x: x + sn * lz, z: z + cs * lz, rot, hw: pw / 2, hd: pd / 2, top: 0.34 });
    // Porch roof: walkable lean-to (you can bounce up onto it).
    const rz = d / 2 + (pd + 0.35) / 2;
    colliders.push({ type: 'box', x: x + sn * rz, z: z + cs * rz, rot, hw: pw / 2 + 0.25, hd: (pd + 0.35) / 2, noblock: true,
      roof: { type: 'lean', y0: ph + 0.62, y1: ph + 0.16 } });
  }

  // Dormer windows on the front slope of two-storey houses.
  if (def.stories === 2 && !shop) {
    for (const dx of [-w / 4, w / 4]) {
      const lz = halfD * 0.42, by = h + rh * (1 - lz / halfD) + 0.1;
      const dm = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 1.5), wallMat);
      dm.position.set(dx, by + 0.45, lz + 0.35);
      const droof = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.7, 4), mats.roof);
      droof.position.set(dx, by + 1.4, lz + 0.35);
      droof.rotation.y = Math.PI / 4;
      droof.scale.set(1, 1, 1.15);
      const dsnow = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.5, 4), mats.roofSnow);
      dsnow.position.set(dx, by + 1.52, lz + 0.35);
      dsnow.rotation.y = Math.PI / 4;
      dsnow.scale.set(1, 1, 1.15);
      const dw = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), winMat);
      dw.position.set(dx, by + 0.5, lz + 1.11);
      const dfr = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.86, 0.05), mats.trim);
      dfr.position.set(dx, by + 0.5, lz + 1.1);
      for (const m of [dm, droof, dsnow, dfr]) { m.castShadow = true; g.add(m); }
      g.add(dw);
    }
  }

  // Attached garage wing with two doors (suburban houses).
  const garageTargets = [];
  if (def.garage) {
    const side = def.garage, gw = 5.2, gd = Math.min(d, 5.6), gh = 2.9, go = 0.4;
    const gx = side * (w / 2 + gw / 2), gz = (d - gd) / 2;
    const wing = new THREE.Mesh(worldUV(new THREE.BoxGeometry(gw, gh, gd), gw, gh, gd, 1.6), wallMat);
    wing.position.set(gx, gh / 2, gz);
    wing.castShadow = wing.receiveShadow = true;
    g.add(wing);
    surfaces.push(wing);
    const grh = gd * 0.3, gHalfD = gd / 2 + go, gL = Math.hypot(gHalfD, grh) + 0.05, ga = Math.atan2(grh, gHalfD);
    for (const sz of [1, -1]) {
      const sl = new THREE.Mesh(worldUV(new THREE.BoxGeometry(gw + go, 0.2, gL), gw + go, 0.2, gL, 1.4), mats.roof);
      sl.position.set(gx + side * go / 2, gh + grh / 2 + 0.1, gz + (sz * gHalfD) / 2);
      sl.rotation.x = sz * ga;
      const sn = new THREE.Mesh(new THREE.BoxGeometry(gw + go - 0.1, 0.2, gL - 0.1), mats.roofSnow);
      sn.position.set(gx + side * go / 2, gh + grh / 2 + 0.1 + Math.cos(ga) * 0.2, gz + (sz * gHalfD) / 2 + sz * Math.sin(ga) * 0.2);
      sn.rotation.x = sz * ga;
      for (const m of [sl, sn]) { m.castShadow = m.receiveShadow = true; g.add(m); surfaces.push(m); }
    }
    const gtri = new THREE.Shape();
    gtri.moveTo(-gd / 2, 0); gtri.lineTo(gd / 2, 0); gtri.lineTo(0, grh); gtri.closePath();
    const gg = new THREE.Mesh(new THREE.ShapeGeometry(gtri).rotateY(side * Math.PI / 2), wallMat);
    gg.position.set(gx + side * gw / 2, gh, gz);
    g.add(gg);
    const doorMat = new THREE.MeshLambertMaterial({ color: 0x5a6a8a, map: tx.planks });
    for (const k of [-1, 1]) {
      const gdoor = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.2), doorMat);
      gdoor.position.set(gx + k * 1.2, 1.1, gz + gd / 2 + 0.02);
      g.add(gdoor);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.35, 0.05), mats.trim);
      fr.position.set(gx + k * 1.2, 1.15, gz + gd / 2 + 0.01);
      g.add(fr);
    }
    const drive = new THREE.Mesh(new THREE.PlaneGeometry(gw, 4).rotateX(-Math.PI / 2), mats.path);
    drive.position.set(gx, 0.02, gz + gd / 2 + 2);
    g.add(drive);
    const cs = Math.cos(rot), sn2 = Math.sin(rot);
    colliders.push({ type: 'box', x: x + gx * cs + gz * sn2, z: z - gx * sn2 + gz * cs, rot, hw: gw / 2 + 0.05, hd: gd / 2 + 0.1, top: gh, roof: { type: 'gable', E: gw / 2 + go, halfD: gHalfD, h: gh + 0.45, rh: grh } });
    const ey = gh + 0.06, ez = gz + gHalfD + 0.06, xo = gx + side * (gw / 2 + go + 0.06), xi = gx - side * (gw / 2);
    garageTargets.push([V(xi, ey, ez), V(xo, ey, ez)], [V(xo, ey, ez), V(xo, gh + grh + 0.22, gz)]);
  }

  // Icicles under every eave (and the porch roof).
  {
    const ice = [];
    const rnd = mulberry(Math.round(x * 13 + z * 7));
    const row = (ax, bx, y, zz) => {
      for (let t = ax; t < bx; t += 0.16 + rnd() * 0.12) {
        if (rnd() < 0.18) continue;
        ice.push([t, y, zz, 0.12 + rnd() * rnd() * 0.55]);
      }
    };
    row(-E + 0.1, E - 0.1, h - 0.05, halfD - 0.05);
    row(-E + 0.1, E - 0.1, h - 0.05, -halfD + 0.05);
    if (porch) row(-pw / 2 - 0.15, pw / 2 + 0.15, ph + 0.02, d / 2 + pd + 0.28);
    const icicles = new THREE.InstancedMesh(ctx.icicleGeo, mats.ice, ice.length);
    const im = new THREE.Matrix4();
    ice.forEach(([ix, iy, iz, len], i) => {
      im.makeScale(0.05 + len * 0.08, len, 0.05 + len * 0.08).setPosition(ix, iy - len / 2, iz);
      icicles.setMatrixAt(i, im);
    });
    g.add(icicles);
  }

  // Cute snowy bushes at the front corners (and either side of the porch steps).
  g.updateMatrixWorld(true);
  {
    const fz = d / 2 + (porch ? pd + 0.9 : 0.85);
    const spots = [[-w / 2 + 0.3, fz, 1.0], [w / 2 - 0.3, fz, 0.9]];
    if (porch) spots.push([doorX - 1.6, fz + 0.1, 0.75], [doorX + 1.6, fz + 0.1, 0.8]);
    for (const [lx, lz, sc] of spots) {
      if (Math.abs(lx - doorX) < 1.1) continue;
      const wp = V(lx, 0, lz).applyMatrix4(g.matrixWorld);
      (ctx.bushSpots ??= []).push([wp.x, wp.z, sc]);
    }
  }

  // Strand targets: eaves front/back + the four gable edges (+ porch edge).
  const yE = h + 0.06, zE = halfD + 0.08, xE = E + 0.08, ridge = h + rh + 0.24;
  const localTargets = shop ? [
    [V(-w / 2 - 0.2, h + 1.0, d / 2 + 0.28), V(w / 2 + 0.2, h + 1.0, d / 2 + 0.28)], // parapet
    [V(-w / 2 - 0.2, h + 0.2, d / 2 + 0.2), V(-w / 2 - 0.2, h + 0.2, -d / 2 - 0.2)], // sides
    [V(w / 2 + 0.2, h + 0.2, d / 2 + 0.2), V(w / 2 + 0.2, h + 0.2, -d / 2 - 0.2)],
    [V(-(w - 0.6) / 2, 2.2, d / 2 + 1.15), V((w - 0.6) / 2, 2.2, d / 2 + 1.15)], // awning edge
  ] : [
    [V(-xE, yE, zE), V(xE, yE, zE)],
    [V(-xE, yE, -zE), V(xE, yE, -zE)],
    [V(-xE, yE, zE), V(-xE, ridge, 0)],
    [V(-xE, ridge, 0), V(-xE, yE, -zE)],
    [V(xE, yE, zE), V(xE, ridge, 0)],
    [V(xE, ridge, 0), V(xE, yE, -zE)],
  ];
  localTargets.push(...porchTargets, ...garageTargets);
  g.updateMatrixWorld(true);
  const segments = localTargets.map(([p, q]) => [p.applyMatrix4(g.matrixWorld), q.applyMatrix4(g.matrixWorld)]);
  for (const s of localSpots) {
    windowSpots.push({ pos: s.pos.applyMatrix4(g.matrixWorld), normal: s.normal.transformDirection(g.matrixWorld) });
  }
  ctx.doors.push({
    pos: V(doorX, 1.6, d / 2 + 0.03).applyMatrix4(g.matrixWorld),
    normal: V(0, 0, 1).transformDirection(g.matrixWorld),
    porch, deckY: porch ? 0.34 : 0, rot, signY: porch ? 2.42 : 2.6,
  });

  const lm = new Landmark({ name: def.name ?? 'Cabin', segments, threshold: 0.5, reward: def.reward ?? 5 });

  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2.5);
    winMat.emissiveIntensity = k * (2.4 + 0.15 * Math.sin(t * 4 + x));
    glow.material.opacity = k * 0.45;
  });
  return lm;
}


// ---------------------------------------------------------------------------
// Townhouse (old-town street, like the PC game): tall and narrow with a
// steep gable facing the street, a round attic window, shutters, colourful
// siding with white trim, a chimney, and optionally a shopfront with a
// striped awning and sign on the ground floor.
// ---------------------------------------------------------------------------
function buildTownhouse(def, ctx) {
  const { root, surfaces, animators, colliders, windowSpots, mats } = ctx;
  const { x, z, w = 6, d = 6.5, color = 0xd9b45a } = def;
  const h = (def.h ?? 3) + 3.2; // two full storeys
  const rot = def.face ? Math.atan2(def.face[0] - x, def.face[1] - z) : def.rot ?? 0;
  const o = 0.35, rh = w * 0.5, E = w / 2 + o, halfD = d / 2 + o;
  const tx = textures();
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  root.add(g);
  const V = (px, py, pz) => new THREE.Vector3(px, py, pz);
  const roofAt = (lx) => h + 0.42 + rh * (1 - Math.abs(lx) / E);
  (ctx.houseInfo ??= []).push({ name: def.name, x, z, rot, w, d, h, E, halfD, rh, roofAt: (lx) => roofAt(lx) });
  colliders.push({ type: 'box', x, z, rot, hw: w / 2 + 0.1, hd: d / 2 + 0.1, top: h, roof: { type: 'gableZ', E, halfD, h: h + 0.42, rh } });

  const siding = new THREE.Color(color).lerp(new THREE.Color(0x9a9aa8), 0.15);
  const wallMat = new THREE.MeshLambertMaterial({ color: siding, map: tx.planks, side: THREE.DoubleSide });
  const trim = mats.trim;
  const add = (m, surf = true) => { m.castShadow = m.receiveShadow = true; g.add(m); if (surf) surfaces.push(m); return m; };
  const body = add(new THREE.Mesh(worldUV(new THREE.BoxGeometry(w, h, d), w, h, d, 1.6), wallMat));
  body.position.y = h / 2;
  add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.4, d + 0.1), mats.stone)).position.y = 0.2;
  // Corner boards + a floor band.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cb = add(new THREE.Mesh(new THREE.BoxGeometry(0.16, h, 0.16), trim), false);
    cb.position.set(sx * (w / 2), h / 2, sz * (d / 2));
  }
  const band = add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.14, d + 0.12), trim), false);
  band.position.y = 3.15;

  // Steep gable roof, ridge running front-to-back, with a thick snow blanket.
  const L = Math.hypot(E, rh) + 0.05, a = Math.atan2(rh, E);
  for (const sx of [1, -1]) {
    const slope = add(new THREE.Mesh(worldUV(new THREE.BoxGeometry(L, 0.2, d + 2 * o), L, 0.2, d + 2 * o, 1.4), mats.roof));
    slope.position.set((sx * E) / 2, h + rh / 2 + 0.1, 0);
    slope.rotation.z = -sx * a;
    const snow = add(new THREE.Mesh(new THREE.BoxGeometry(L - 0.1, 0.2, d + 2 * o - 0.1), mats.roofSnow));
    snow.position.set((sx * E) / 2 + sx * Math.sin(a) * 0.2, h + rh / 2 + 0.1 + Math.cos(a) * 0.2, 0);
    snow.rotation.z = -sx * a;
    const fascia = add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, d + 2 * o + 0.02), mats.fascia), false);
    fascia.position.set(sx * (E + 0.02), h + 0.02, 0);
  }
  // Gable walls front + back, trimmed with barge boards.
  const tri = new THREE.Shape();
  tri.moveTo(-w / 2, 0); tri.lineTo(w / 2, 0); tri.lineTo(0, rh); tri.closePath();
  for (const sz of [1, -1]) {
    const gable = add(new THREE.Mesh(new THREE.ShapeGeometry(tri), wallMat));
    gable.position.set(0, h, sz * (d / 2 + 0.005));
    if (sz < 0) gable.rotation.y = Math.PI;
    for (const sx of [1, -1]) {
      const bb = add(new THREE.Mesh(new THREE.BoxGeometry(L, 0.16, 0.1), trim), false);
      bb.position.set((sx * E) / 2, h + rh / 2 + 0.02, sz * (halfD + 0.02));
      bb.rotation.z = -sx * a;
    }
  }
  // Chimney at the back.
  const chim = add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.2, 0.75), new THREE.MeshLambertMaterial({ color: 0x8a3e32, map: tx.bricks })));
  chim.position.set(w * 0.22, h + rh * 0.55 + 0.6, -d * 0.3);
  const ccap = add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.9), mats.roofSnow), false);
  ccap.position.set(chim.position.x, chim.position.y + 1.15, chim.position.z);

  // Windows (glow once lit), shutters, round attic window.
  const winMat = new THREE.MeshLambertMaterial({ color: 0x20253a, emissive: 0xffa94d, emissiveIntensity: 0 });
  const shutter = new THREE.MeshLambertMaterial({ color: def.shutter ?? 0x2f4a3a });
  const winRow = (y, n, ww = 0.9, wh = 1.3) => {
    for (let i = 0; i < n; i++) {
      const px = -w / 2 + (w / (n + 1)) * (i + 1);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), winMat);
      pane.position.set(px, y, d / 2 + 0.01);
      g.add(pane);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.18, wh + 0.18, 0.05), trim);
      fr.position.set(px, y, d / 2 + 0.005);
      g.add(fr);
      pane.position.z += 0.03;
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.05, wh, 0.04), trim);
      mull.position.set(px, y, d / 2 + 0.05);
      g.add(mull);
      for (const sx of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.34, wh + 0.05, 0.05), shutter);
        sh.position.set(px + sx * (ww / 2 + 0.3), y, d / 2 + 0.04);
        g.add(sh);
      }
      const sill = add(new THREE.Mesh(new THREE.BoxGeometry(ww + 0.3, 0.07, 0.22), mats.roofSnow));
      sill.position.set(px, y - wh / 2 - 0.08, d / 2 + 0.1);
      windowSpots.push({ pos: V(px, y - wh / 2 - 0.03, d / 2 + 0.2).applyMatrix4(g.updateMatrixWorld(true) || g.matrixWorld), normal: V(0, 0, 1).transformDirection(g.matrixWorld) });
    }
  };
  winRow(4.75, Math.max(2, Math.round(w / 2.4)));
  // Big round attic window with a thick white frame and a cross, glowing
  // warm after dark (like the PC game's square).
  const atticMat = new THREE.MeshLambertMaterial({ color: 0x2a2a3a, emissive: 0xffb45a, emissiveIntensity: 0 });
  const ay = h + rh * 0.42, ar = Math.min(0.78, rh * 0.28);
  const attic = new THREE.Mesh(new THREE.CircleGeometry(ar, 28), atticMat);
  attic.position.set(0, ay, d / 2 + 0.03);
  g.add(attic);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ar + 0.04, 0.11, 8, 28), trim);
  ring.position.set(0, ay, d / 2 + 0.05);
  g.add(ring);
  for (const rz of [0, Math.PI / 2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(ar * 2, 0.06, 0.04), trim);
    bar.position.set(0, ay, d / 2 + 0.06);
    bar.rotation.z = rz;
    g.add(bar);
  }

  // Ground floor: shopfront with awning + sign, or a front door and window.
  const doorX = def.shop ? w * 0.28 : -w * 0.22;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.1), mats.door);
  door.position.set(doorX, 1.25, d / 2 + 0.02);
  g.add(door);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 0.08), trim);
  lintel.position.set(doorX, 2.35, d / 2 + 0.04);
  g.add(lintel);
  const step = add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 0.6), mats.roofSnow));
  step.position.set(doorX, 0.1, d / 2 + 0.3);
  // Wall lantern beside the door, lit after dark.
  {
    const lanMat = new THREE.MeshLambertMaterial({ color: 0x3a3040, emissive: 0xffb15a, emissiveIntensity: 0 });
    const lan = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.22), lanMat);
    lan.position.set(doorX + 0.85, 2.15, d / 2 + 0.2);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 4), mats.metal);
    cap.position.set(doorX + 0.85, 2.4, d / 2 + 0.2);
    cap.rotation.y = Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.22), mats.metal);
    arm.position.set(doorX + 0.85, 2.28, d / 2 + 0.1);
    g.add(lan, cap, arm);
    const pool = groundGlow(0xffb15a, 3.2, 0);
    pool.position.set(doorX + 0.85, 0.03, d / 2 + 1.0);
    g.add(pool);
    animators.push((dt, t) => {
      const n = THREE.MathUtils.smoothstep(ctx.env.night, 0.2, 0.55);
      lanMat.emissiveIntensity = n * (1.8 + 0.08 * Math.sin(t * 6 + x));
      pool.material.opacity = n * 0.45;
    });
  }
  const targets = [];
  if (def.shop) {
    const sw = w * 0.42, sx0 = -w * 0.18;
    const disp = new THREE.Mesh(new THREE.PlaneGeometry(sw, 1.6), winMat);
    disp.position.set(sx0, 1.45, d / 2 + 0.02);
    g.add(disp);
    const dfr = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.2, 1.8, 0.05), trim);
    dfr.position.set(sx0, 1.45, d / 2 + 0.01);
    g.add(dfr);
    disp.position.z += 0.03;
    const aw = w - 0.4, ad = 1.0;
    for (let i = 0; i < 8; i++) {
      const st = add(new THREE.Mesh(new THREE.BoxGeometry(aw / 8, 0.06, ad), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xf4efe4 : (def.awning ?? 0xc8303c) })));
      st.position.set(-aw / 2 + (i + 0.5) * (aw / 8), 2.75, d / 2 + ad / 2);
      st.rotation.x = 0.35;
    }
    targets.push([V(-aw / 2, 2.45, d / 2 + 1.05), V(aw / 2, 2.45, d / 2 + 1.05)]);
  } else {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.3), winMat);
    pane.position.set(w * 0.2, 1.6, d / 2 + 0.03);
    g.add(pane);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.48, 0.05), trim);
    fr.position.set(w * 0.2, 1.6, d / 2 + 0.01);
    g.add(fr);
  }
  // Icicles along both side eaves.
  {
    const ice = [];
    const rnd = mulberry(Math.round(x * 11 + z * 5));
    for (const sx of [-1, 1]) for (let t = -halfD + 0.1; t < halfD - 0.1; t += 0.17 + rnd() * 0.12) if (rnd() > 0.2) ice.push([sx * (E - 0.05), t, 0.12 + rnd() * rnd() * 0.5]);
    const icicles = new THREE.InstancedMesh(ctx.icicleGeo, mats.ice, ice.length);
    const im = new THREE.Matrix4();
    ice.forEach(([ix, iz, len], i) => { im.makeScale(0.05 + len * 0.08, len, 0.05 + len * 0.08).setPosition(ix, h - 0.05 - len / 2, iz); icicles.setMatrixAt(i, im); });
    g.add(icicles);
  }
  const glow = groundGlow(0xffa14a, Math.max(w, d) * 2.4, 0);
  g.add(glow);
  g.updateMatrixWorld(true);
  for (const [lx, lz, sc] of [[-w / 2 + 0.35, d / 2 + 0.7, 0.85], [w / 2 + 1.3, d / 2 - 0.6, 1.0]]) {
    if (Math.abs(lx - doorX) < 1.0) continue;
    const wp = V(lx, 0, lz).applyMatrix4(g.matrixWorld);
    (ctx.bushSpots ??= []).push([wp.x, wp.z, sc]);
  }

  // Strand targets: front gable edges, both side eaves (+ awning).
  const yE = h + 0.06, xE = E + 0.08, zF = halfD + 0.06, ridge = h + rh + 0.24;
  targets.push(
    [V(-xE, yE, zF), V(0, ridge, zF)], [V(0, ridge, zF), V(xE, yE, zF)],
    [V(-xE, yE, zF), V(-xE, yE, -zF)], [V(xE, yE, zF), V(xE, yE, -zF)],
  );
  g.updateMatrixWorld(true);
  const segments = targets.map(([p, q]) => [p.applyMatrix4(g.matrixWorld), q.applyMatrix4(g.matrixWorld)]);
  ctx.doors.push({ pos: V(doorX, 1.6, d / 2 + 0.03).applyMatrix4(g.matrixWorld), normal: V(0, 0, 1).transformDirection(g.matrixWorld), porch: false, deckY: 0, rot, signY: def.shop ? 3.4 : 2.75 });
  const lm = new Landmark({ name: def.name ?? 'Townhouse', segments, threshold: 0.5, reward: def.reward ?? 6 });
  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2.5);
    const nightGlow = THREE.MathUtils.smoothstep(ctx.env.night, 0.25, 0.6) * 0.75;
    winMat.emissiveIntensity = Math.max(k * (2.4 + 0.15 * Math.sin(t * 4 + x)), nightGlow);
    atticMat.emissiveIntensity = Math.max(k, THREE.MathUtils.smoothstep(ctx.env.night, 0.2, 0.55) * 0.85) * (2.2 + 0.1 * Math.sin(t * 3 + z));
    glow.material.opacity = k * 0.45;
  });
  return lm;
}

// ---------------------------------------------------------------------------
// Town Tree (spiral target)
// ---------------------------------------------------------------------------
function buildBigTree(def, ctx) {
  const { root, surfaces, animators, colliders, mats } = ctx;
  const { x, z, H = 7.5, R = 2.6 } = def;
  const by = def.planter ? 0.45 : 0; // standing in a raised planter bed
  ctx.ropeObstacles.push({ t: 'cone', x, z, y0: by + 0.25, y1: by + H, r0: R * 1.05 });
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  root.add(g);
  colliders.push({ type: 'circle', x, z, r: def.planter ? R + 1.3 : R * 0.9, top: def.planter ? 0.45 : undefined });

  // Fir with real drooping branches.
  const vis = new THREE.Mesh(firGeometry(11), mats.pine);
  vis.scale.set(R / 0.36, H, R / 0.36);
  vis.position.y = by;
  vis.castShadow = true;
  g.add(vis);
  if (def.planter) {
    // Raised stone bed with a snowy hedge border, like the PC game's square.
    const PR = R + 1.3;
    const bed = new THREE.Mesh(new THREE.CylinderGeometry(PR, PR + 0.1, 0.45, 28), VM(0x8a8a9e));
    bed.position.y = 0.22;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(PR - 0.15, PR - 0.15, 0.05, 28), mats.roofSnow);
    soil.position.y = 0.46;
    g.add(bed, soil);
    surfaces.push(bed, soil);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const hedge = new THREE.Mesh(ctx.bushGeo, i % 3 ? mats.snow : mats.bushGreen);
      hedge.scale.set(0.42, 0.34, 0.42);
      hedge.position.set(Math.cos(a) * (PR - 0.35), 0.62, Math.sin(a) * (PR - 0.35));
      g.add(hedge);
    }
  }
  // Raycast proxies with the classic tier shape (invisible).
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const tiers = [[R, H * 0.5, 0.6], [R * 0.74, H * 0.42, 0.6 + H * 0.3], [R * 0.48, H * 0.34, 0.6 + H * 0.58]];
  for (const [r, th, y0] of tiers) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, th, 14), hitMat);
    cone.position.y = by + y0 + th / 2;
    g.add(cone);
    surfaces.push(cone);
  }
  const topY = by + Math.max(H * 0.95, 0.6 + H * 0.58 + H * 0.34 - 0.6);

  // Dull gold star until the tree is lit.
  const starMat = new THREE.MeshLambertMaterial({ color: 0x8a7440, emissive: 0xffd36b, emissiveIntensity: 0 });
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), starMat);
  star.position.y = topY + 0.25;
  g.add(star);

  const pts = [];
  const turns = 3.2, N = 44, y0 = by + 0.9, y1 = topY - 0.5;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = y0 + t * (y1 - y0);
    const ang = t * turns * Math.PI * 2;
    const r = Math.max(0.25, R * (1 - (y - by - 0.3) / (topY - by - 0.3)) * 1.02 + 0.12);
    pts.push(new THREE.Vector3(x + Math.cos(ang) * r, y, z + Math.sin(ang) * r));
  }
  const segments = [];
  for (let i = 0; i < N; i++) segments.push([pts[i], pts[i + 1]]);

  const lm = new Landmark({ name: def.name ?? 'Town Tree', segments, threshold: 0.5, snapRadius: 0.75, reward: 10, kind: 'tree' });

  const glow = groundGlow(0xffd27a, R * 5, 0);
  g.add(glow);
  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2);
    starMat.emissiveIntensity = k * (3 + Math.sin(t * 3) * 0.4);
    star.rotation.y += dt * (0.3 + k);
    glow.material.opacity = k * 0.5;
  });
  return lm;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------
function smallTree(x, z, s, ctx) {
  const H = 9 * s; // tall snowy pines, like the PC game
  ctx.tallPineGeo ??= tallPineGeometry(11);
  const m = new THREE.Mesh(ctx.tallPineGeo, ctx.mats.pine);
  m.position.set(x, 0, z);
  m.scale.set(H * 0.78, H, H * 0.78);
  m.rotation.y = Math.abs(x * 12.9898 + z * 78.233) % (Math.PI * 2);
  m.castShadow = true;
  ctx.root.add(m);
  ctx.surfaces.push(m);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.45 * s });
}

function bareTree(x, z, s, ctx) {
  const m = new THREE.Mesh(ctx.bareGeo, ctx.mats.pine);
  m.position.set(x, 0, z);
  m.scale.setScalar(7 * s);
  m.rotation.y = Math.abs(x * 3.1 + z * 1.7) % (Math.PI * 2);
  m.castShadow = true;
  ctx.root.add(m);
  ctx.surfaces.push(m);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.36 * s });
}

function lampPost(x, z, ctx, i) {
  // Old iron street lamp: dark until you wrap it in lights.
  const { mats } = ctx;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.8, 8), mats.metal);
  pole.position.y = 1.4;
  const glass = new THREE.MeshLambertMaterial({ color: 0x3a4050, emissive: 0xffc27a, emissiveIntensity: 0 });
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 0.42, 6), glass);
  cage.position.y = 3.0;
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.24, 6), mats.metal);
  hat.position.y = 3.33;
  const snowCap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.12, 6), mats.roofSnow);
  snowCap.position.y = 3.43;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.25, 8), mats.metal);
  base.position.y = 0.12;
  g.add(pole, cage, hat, snowCap, base);
  g.traverse((o) => { o.castShadow = true; });
  const glow = groundGlow(0xffc27a, 5, 0);
  glow.position.set(x, 0.03, z);
  ctx.root.add(g, glow);
  ctx.surfaces.push(pole, hat, cage, base);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.18 });

  // Targets: up the pole, then round the lantern.
  const V = (px, py, pz) => new THREE.Vector3(x + px, py, z + pz);
  const segments = [[V(0, 0.35, 0), V(0, 2.72, 0)]];
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2;
    segments.push([V(Math.cos(a0) * 0.24, 3.0, Math.sin(a0) * 0.24), V(Math.cos(a1) * 0.24, 3.0, Math.sin(a1) * 0.24)]);
  }
  const lm = new Landmark({ name: `Lamp Post ${i + 1}`, segments, threshold: 0.4, snapRadius: 0.55, reward: 2, kind: 'lamp', weight: 0.25 });
  let k = 0;
  ctx.animators.push((dt, t) => {
    // Street lamps come on by themselves as night falls; wrapping one in lights makes it glow brighter.
    const dusk = THREE.MathUtils.smoothstep(ctx.env.night, 0.2, 0.55) * 0.8;
    k += (Math.max(lm.lit ? 1 : 0, dusk) - k) * Math.min(1, dt * 2.5);
    glass.emissiveIntensity = k * (2.2 + 0.1 * Math.sin(t * 5 + x));
    glow.material.opacity = k * 0.55;
  });
  return lm;
}

const CAR_COLORS = [0x8a6a3a, 0x7a2e2e, 0xc9bb94, 0x3f6f78, 0x4a5a7a, 0x5d6a48];
const CAR_NAMES = ['Old Sedan', 'Red Sedan', 'Cream Sedan', 'Teal Sedan', 'Blue Sedan', 'Green Sedan'];

/** Long, low vintage sedan (like the PC game's). Decorate its roof and body line; hop on. */
function buildCar([x, z, rot = 0, ci = 0], ctx, i) {
  const { mats } = ctx;
  const paint = new THREE.MeshLambertMaterial({ color: CAR_COLORS[ci % CAR_COLORS.length] });
  const glassM = new THREE.MeshLambertMaterial({ color: 0x2a3550, emissive: 0x1a2240, emissiveIntensity: 0.3 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x17181f });
  const chrome = new THREE.MeshLambertMaterial({ color: 0xc8ccd8, emissive: 0x30323a });
  const lamp = new THREE.MeshLambertMaterial({ color: 0xd8d4c0, emissive: 0xfff0c0, emissiveIntensity: 0 });
  const tail = new THREE.MeshLambertMaterial({ color: 0x6a2020, emissive: 0xff3030, emissiveIntensity: 0 });
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  const parts = [];
  const box = (w, h, d, mat, px, py, pz) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(px, py, pz);
    m.castShadow = true;
    g.add(m);
    parts.push(m);
    return m;
  };
  // Body: long hood and trunk, slab sides.
  box(4.9, 0.5, 1.86, paint, 0, 0.62, 0);
  box(4.7, 0.16, 1.8, paint, 0, 0.93, 0); // shoulder line
  // Cabin: sloped windshield + rear window, from a side profile.
  const prof = new THREE.Shape();
  prof.moveTo(-1.55, 0); prof.lineTo(0.95, 0); prof.lineTo(0.35, 0.56); prof.lineTo(-1.15, 0.56); prof.closePath();
  const cabGeo = new THREE.ExtrudeGeometry(prof, { depth: 1.58, bevelEnabled: false }).translate(0, 0, -0.79);
  const cab = new THREE.Mesh(cabGeo, glassM);
  cab.position.y = 1.0;
  cab.castShadow = true;
  g.add(cab);
  parts.push(cab);
  box(1.6, 0.08, 1.64, paint, -0.4, 1.6, 0); // roof
  for (const pz of [-0.8, 0.8]) box(0.14, 0.56, 0.05, paint, -0.4, 1.3, pz); // B pillars
  box(1.56, 0.1, 1.5, mats.roofSnow, -0.4, 1.69, 0); // snow on the roof
  box(1.4, 0.06, 1.7, mats.roofSnow, 1.75, 1.04, 0); // snow on the hood
  box(1.0, 0.06, 1.7, mats.roofSnow, -2.0, 1.04, 0); // snow on the trunk
  box(5.0, 0.14, 1.9, chrome, 0, 0.36, 0); // bumpers
  box(0.06, 0.3, 1.1, chrome, 2.46, 0.66, 0); // grille
  for (const sz of [-0.68, 0.68]) {
    box(0.06, 0.22, 0.32, lamp, 2.47, 0.7, sz);
    box(0.06, 0.16, 0.3, tail, -2.47, 0.72, sz);
  }
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16);
  for (const [wx, wz] of [[-1.5, 0.84], [1.55, 0.84], [-1.5, -0.84], [1.55, -0.84]]) {
    const w = new THREE.Mesh(wheelGeo, dark);
    w.rotation.x = Math.PI / 2;
    w.position.set(wx, 0.36, wz);
    g.add(w);
  }
  ctx.root.add(g);
  ctx.surfaces.push(...parts);
  const glow = groundGlow(0xfff0c0, 4.5, 0);
  glow.position.set(x + Math.cos(rot) * 3.3, 0.03, z - Math.sin(rot) * 3.3);
  ctx.root.add(glow);

  // Standable: hood/trunk, then the roof.
  const cs = Math.cos(rot), sn = Math.sin(rot);
  ctx.colliders.push({ type: 'box', x, z, rot, hw: 2.5, hd: 0.95, top: 1.07 });
  ctx.colliders.push({ type: 'box', x: x - 0.4 * cs, z: z + 0.4 * sn, rot, hw: 1.0, hd: 0.82, top: 1.74 });

  g.updateMatrixWorld(true);
  const W = (px, py, pz) => new THREE.Vector3(px, py, pz).applyMatrix4(g.matrixWorld);
  const rect = (x0, x1, y, h) => {
    const c = [W(x0, y, -h), W(x1, y, -h), W(x1, y, h), W(x0, y, h)];
    return c.map((p, k) => [p, c[(k + 1) % 4]]);
  };
  const segments = [...rect(-1.2, 0.4, 1.66, 0.84), ...rect(-2.45, 2.45, 1.0, 0.95)];
  const lm = new Landmark({ name: CAR_NAMES[ci % CAR_NAMES.length], segments, threshold: 0.45, snapRadius: 0.55, reward: 3, kind: 'car', weight: 0.4 });
  let k = 0;
  ctx.animators.push((dt) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 3);
    lamp.emissiveIntensity = k * 2.6;
    tail.emissiveIntensity = k * 2.0;
    glow.material.opacity = k * 0.45;
  });
  return lm;
}

/**
 * Ratrak (snowcat) that keeps the main road plowed: drives up and down it,
 * blade pushing snow, amber beacon spinning, headlights on. Bumps you aside.
 */
function ratrak(road, ctx, kind = 'ratrak') {
  const long = road.w >= road.l, len = long ? road.w : road.l;
  if (kind !== 'ratrak') return roadVehicle(kind, road, ctx);
  const g = new THREE.Group();
  g.userData.dynamic = true;
  const M = (c, e = 0, ei = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e, emissiveIntensity: ei });
  const body = M(0xd8402a), dark = M(0x1c1d24), grey = M(0x6a6e7a), blade = M(0xf2b632);
  const glass = M(0x2a3550, 0x1a2240, 0.4), beacon = M(0xffa020, 0xff8a00, 2.5), lamp = M(0xfff4d0, 0xfff0c0, 2.4);
  const box = (w, h, d, m, x, y, z) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    g.add(b);
    return b;
  };
  // Tracks (the long axis is local X; it drives toward +X).
  for (const tz of [-0.95, 0.95]) {
    box(3.2, 0.62, 0.62, dark, 0, 0.36, tz);
    for (let i = 0; i < 5; i++) {
      const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.66, 12), grey);
      wh.rotation.x = Math.PI / 2;
      wh.position.set(-1.25 + i * 0.62, 0.34, tz);
      g.add(wh);
    }
  }
  box(3.0, 0.55, 1.6, body, -0.1, 0.92, 0); // hull
  box(1.5, 1.05, 1.5, body, 0.35, 1.7, 0); // cab
  box(1.52, 0.6, 1.52, glass, 0.35, 1.85, 0).scale.set(1.0, 1.0, 1.0);
  box(1.56, 0.08, 1.56, body, 0.35, 2.25, 0); // roof
  box(1.4, 0.1, 1.4, ctx.mats.roofSnow, 0.35, 2.32, 0);
  const bcn = box(0.2, 0.2, 0.2, beacon, 0.35, 2.45, 0);
  // Front blade (angled), rear tiller.
  const bl = box(0.22, 0.85, 3.0, blade, 2.05, 0.5, 0);
  bl.rotation.z = 0.25;
  box(0.6, 0.5, 2.2, grey, -1.85, 0.45, 0);
  for (const lz of [-0.5, 0.5]) box(0.06, 0.16, 0.24, lamp, 1.12, 1.95, lz);
  // A ridge of pushed snow in front of the blade.
  const pile = new THREE.Mesh(ctx.bushGeo, ctx.mats.snow);
  pile.scale.set(0.5, 0.35, 1.6);
  pile.position.set(2.45, 0.2, 0);
  g.add(pile);
  const glow = groundGlow(0xfff0c0, 5, 0.35);
  glow.position.set(4, 0.03, 0);
  g.add(glow);
  const halo = groundGlow(0xffa020, 3, 0.3);
  halo.position.set(0.35, 0.03, 0);
  g.add(halo);
  ctx.root.add(g);

  // Snow spray off the blade.
  const N = 60;
  const spray = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
  const sp = new Float32Array(N * 3), sv = new Float32Array(N * 3), life = new Float32Array(N);
  spray.geometry.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  spray.frustumCulled = false;
  ctx.root.add(spray);

  const collider = { type: 'box', x: 0, z: 0, rot: 0, hw: 2.3, hd: 1.4, top: 2.35, vehicle: true };
  ctx.colliders.push(collider);
  // A critter drives it (until you take over).
  const drv = new Ferret({ colors: { coat: 0xd8a02a, coatDark: 0xb8801a, fur: 0x8a6a4a, collar: 0xf1ece4 } });
  drv.group.position.set(0.35, 1.0, 0);
  drv.group.rotation.y = -Math.PI / 2;
  drv.group.scale.setScalar(0.8);
  g.add(drv.group);
  ctx.animators.push((dt) => drv.update(dt, 0, 0));
  const half = len / 2 - 4;
  const lane = ((long ? road.l : road.w) / 2) * 0.35; // drives a little off-centre
  let u = -half, dir = 1, turn = 0, heading = 0;
  const rr = road.rot ?? 0, cr = Math.cos(rr), srr = Math.sin(rr);
  const rt = { g, collider, mode: 'auto', speed: 0, get heading() { return heading; } };
  const place = () => {
    const lx = long ? u : dir * lane, lz = long ? dir * lane : u;
    g.position.set(road.x + lx * cr + lz * srr, 0, road.z - lx * srr + lz * cr);
    const base = (long ? 0 : -Math.PI / 2) + rr;
    heading = base + (dir > 0 ? 0 : Math.PI) + turn;
    g.rotation.y = heading;
    collider.x = g.position.x; collider.z = g.position.z; collider.rot = heading;
  };
  place();
  const fwd = new THREE.Vector3();
  /** You take over: the driver hops out and stands beside it. */
  rt.takeOver = () => {
    rt.mode = 'player';
    g.remove(drv.group);
    const sx = Math.sin(heading), cx = Math.cos(heading);
    drv.group.position.set(g.position.x - sx * 0 + Math.sin(heading) * 2.6, 0, g.position.z + Math.cos(heading) * 2.6);
    drv.group.rotation.y = heading + Math.PI;
    drv.group.scale.setScalar(0.9);
    ctx.root.add(drv.group);
    void sx; void cx;
  };
  rt.park = () => { rt.mode = 'parked'; rt.speed = 0; };
  /** Player driving: tank-style (move.y throttle, move.x steer). Plows drifts. */
  rt.drive = (dt, move, colliders, bounds) => {
    rt.speed += ((move.y > 0 ? 6.5 : 3.2) * move.y - rt.speed) * Math.min(1, dt * 1.8);
    heading -= move.x * 1.5 * dt * (rt.speed < -0.2 ? -1 : 1);
    fwd.set(Math.cos(heading), 0, -Math.sin(heading));
    const nx = g.position.x + fwd.x * rt.speed * dt, nz = g.position.z + fwd.z * rt.speed * dt;
    // Bump into houses, trees, cars...; roll over low stuff (bushes, benches, kerbs).
    let px = nx, pz = nz;
    for (const c of colliders) {
      if (c === collider || (c.top !== undefined && c.top < 1.2) || c.noblock || c.r === 0) continue;
      if (c.type === 'circle') {
        const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), min = c.r + 1.9;
        if (d < min && d > 1e-4) { px = c.x + (dx / d) * min; pz = c.z + (dz / d) * min; rt.speed *= 0.6; }
      } else {
        const cs = Math.cos(c.rot), sn = Math.sin(c.rot), dx = px - c.x, dz = pz - c.z;
        let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const hw = c.hw + 1.7, hd = c.hd + 1.7;
        if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
          if (hw - Math.abs(lx) < hd - Math.abs(lz)) lx = Math.sign(lx || 1) * hw; else lz = Math.sign(lz || 1) * hd;
          px = c.x + lx * cs + lz * sn; pz = c.z - lx * sn + lz * cs; rt.speed *= 0.6;
        }
      }
    }
    const rr2 = Math.hypot(px, pz);
    if (rr2 > bounds) { px *= bounds / rr2; pz *= bounds / rr2; }
    g.position.set(px, 0, pz);
    g.rotation.y = heading;
    collider.x = px; collider.z = pz; collider.rot = heading;
    // Plow: the blade eats into any snowdrift in front of it.
    const bx = px + fwd.x * 2.7, bz = pz + fwd.z * 2.7;
    for (const d of ctx.drifts ?? []) {
      if (d.amount <= 0 || Math.abs(rt.speed) < 0.4) continue;
      if (Math.hypot(bx - d.x, bz - d.z) < d.r0 * d.amount + 0.9) {
        d.amount = Math.max(0, d.amount - dt * 0.55);
        d.mesh.scale.set(d.r0 * 1.15 * d.amount + 0.01, 1.4 * d.amount + 0.01, d.r0 * 1.15 * d.amount + 0.01);
        d.collider.r = d.amount > 0.18 ? d.r0 * d.amount : 0;
        if (d.amount === 0) { d.mesh.visible = false; rt.onCleared?.(d); }
        rt.plowing = 0.3;
      }
    }
  };
  ctx.animators.push((dt, t) => {
    if (rt.mode === 'auto') {
      if (turn !== 0) {
        // Three-point-ish turn at the end of the road.
        const step = Math.min(Math.abs(turn), dt * 1.4);
        turn -= Math.sign(turn) * step;
        if (Math.abs(turn) < 1e-3) turn = 0;
      } else {
        u += dir * dt * 2.6;
        if (Math.abs(u) > half) { u = Math.sign(u) * half; dir = -dir; turn = Math.PI; }
      }
      place();
    }
    rt.plowing = Math.max(0, (rt.plowing ?? 0) - dt);
    bcn.rotation.y = t * 6;
    halo.material.opacity = 0.2 + 0.15 * Math.max(0, Math.sin(t * 12));
    // Spray.
    const spraying = rt.mode === 'auto' ? turn === 0 : Math.abs(rt.speed) > 0.6 || rt.plowing > 0;
    fwd.set(Math.cos(heading), 0, -Math.sin(heading));
    for (let i = 0; i < N; i++) {
      life[i] -= dt;
      if (life[i] <= 0 && spraying) {
        life[i] = 0.5 + Math.random() * 0.4;
        const side = Math.random() < 0.5 ? -1 : 1;
        sp[i * 3] = g.position.x + fwd.x * 2.3 - fwd.z * side * 1.4;
        sp[i * 3 + 1] = 0.6;
        sp[i * 3 + 2] = g.position.z + fwd.z * 2.3 + fwd.x * side * 1.4;
        sv[i * 3] = fwd.x * 1.5 - fwd.z * side * (1.5 + Math.random() * 1.5);
        sv[i * 3 + 1] = 1.5 + Math.random() * 1.5;
        sv[i * 3 + 2] = fwd.z * 1.5 + fwd.x * side * (1.5 + Math.random() * 1.5);
      }
      sv[i * 3 + 1] -= 9 * dt;
      sp[i * 3] += sv[i * 3] * dt; sp[i * 3 + 1] += sv[i * 3 + 1] * dt; sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
      if (sp[i * 3 + 1] < 0.05) sp[i * 3 + 1] = -10;
    }
    spray.geometry.attributes.position.needsUpdate = true;
  });
  ctx.ratrak = rt;
  return g;
}


// ---------------------------------------------------------------------------
// Per-zone vehicles and set pieces, so every neighbourhood feels different.
// ---------------------------------------------------------------------------
const VM = (c, e = 0, ei = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e, emissiveIntensity: ei });
function boxIn(g, w, h, d, m, x, y, z, ry = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  b.rotation.y = ry;
  b.castShadow = true;
  g.add(b);
  return b;
}
function wheelIn(g, r, wdt, m, x, y, z) {
  const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, wdt, 14), m);
  w.rotation.x = Math.PI / 2;
  w.position.set(x, y, z);
  g.add(w);
  return w;
}

/** Vehicle models (long axis = local X, drives toward +X). */
const VEHICLES = {
  // Orange municipal plow truck with a yellow V-blade and amber light bar.
  plow(ctx) {
    const g = new THREE.Group();
    const body = VM(0xe8782a), dark = VM(0x1c1d24), blade = VM(0xf2c232), glass = VM(0x2a3550, 0x1a2240, 0.4);
    const lamp = VM(0xfff4d0, 0xfff0c0, 2.4), beacon = VM(0xffa020, 0xff8a00, 2.5);
    boxIn(g, 4.6, 0.5, 2.0, dark, -0.2, 0.75, 0); // chassis
    boxIn(g, 1.7, 1.5, 2.1, body, 1.35, 1.6, 0); // cab
    boxIn(g, 1.72, 0.6, 2.12, glass, 1.5, 1.95, 0);
    boxIn(g, 2.8, 1.2, 2.1, body, -1.0, 1.55, 0); // dump body
    boxIn(g, 2.6, 0.3, 1.9, ctx.mats.roofSnow, -1.0, 2.2, 0); // load of snow
    boxIn(g, 1.5, 0.08, 1.9, ctx.mats.roofSnow, 1.35, 2.4, 0);
    const lb = boxIn(g, 0.3, 0.15, 1.6, beacon, 1.35, 2.5, 0);
    const bl = boxIn(g, 0.2, 0.9, 3.0, blade, 2.75, 0.55, 0);
    bl.rotation.z = 0.2;
    for (const z of [-0.55, 0.55]) boxIn(g, 0.06, 0.2, 0.3, lamp, 2.22, 1.25, z);
    for (const [x, z] of [[1.4, 1.0], [1.4, -1.0], [-1.3, 1.0], [-1.3, -1.0], [-2.1, 1.0], [-2.1, -1.0]]) wheelIn(g, 0.48, 0.4, dark, x, 0.48, z);
    return { g, spin: lb, blade: 2.95, hw: 2.9, hd: 1.15, top: 2.5 };
  },
  // Little red snowmobile, fast, with a rooster tail of snow.
  snowmobile(ctx) {
    const g = new THREE.Group();
    const body = VM(0xc8243a), dark = VM(0x1c1d24), ski = VM(0x9aa0b0), lamp = VM(0xfff4d0, 0xfff0c0, 2.4);
    boxIn(g, 1.8, 0.35, 0.8, body, 0, 0.55, 0);
    boxIn(g, 0.7, 0.4, 0.75, body, 0.6, 0.85, 0);
    boxIn(g, 0.9, 0.2, 0.55, dark, -0.4, 0.82, 0); // seat
    boxIn(g, 1.6, 0.25, 0.5, dark, -0.4, 0.25, 0); // track
    for (const z of [-0.38, 0.38]) boxIn(g, 1.3, 0.05, 0.12, ski, 0.55, 0.05, z);
    boxIn(g, 0.05, 0.12, 0.3, lamp, 0.97, 0.88, 0);
    // A rider: a little critter in a helmet.
    const rider = new Ferret({ colors: { coat: 0x2f5a9a, coatDark: 0x22427a, fur: 0xb8864e } });
    rider.group.position.set(-0.35, 0.72, 0);
    rider.group.rotation.y = -Math.PI / 2;
    rider.group.scale.setScalar(0.85);
    g.add(rider.group);
    ctx.animators.push((dt) => rider.update(dt, 0, 0));
    return { g, blade: -1.1, hw: 1.0, hd: 0.5, top: 1.0, rooster: true };
  },
  // Ice resurfacer for the skating pond.
  resurfacer(ctx) {
    const g = new THREE.Group();
    const body = VM(0xeef0f6), blue = VM(0x2f5aa8), dark = VM(0x1c1d24), lamp = VM(0xfff4d0, 0xfff0c0, 2.2);
    boxIn(g, 2.6, 0.9, 1.4, body, 0, 0.75, 0);
    boxIn(g, 2.62, 0.18, 1.42, blue, 0, 0.45, 0);
    boxIn(g, 0.9, 0.7, 1.3, body, -0.5, 1.5, 0);
    boxIn(g, 0.4, 0.4, 1.0, dark, 0.7, 1.35, 0); // seat back
    boxIn(g, 0.25, 0.3, 1.5, blue, -1.4, 0.35, 0); // conditioner
    for (const z of [-0.3, 0.3]) boxIn(g, 0.05, 0.12, 0.22, lamp, 1.32, 0.95, z);
    for (const [x, z] of [[0.8, 0.72], [0.8, -0.72], [-0.8, 0.72], [-0.8, -0.72]]) wheelIn(g, 0.32, 0.22, dark, x, 0.32, z);
    const driver = new Ferret({ colors: { coat: 0x6a3a8a, coatDark: 0x4a2a6a, fur: 0x8a6a4a } });
    driver.group.position.set(0.55, 0.85, 0);
    driver.group.rotation.y = -Math.PI / 2;
    driver.group.scale.setScalar(0.8);
    g.add(driver.group);
    ctx.animators.push((dt) => driver.update(dt, 0, 0));
    return { g, hw: 1.4, hd: 0.8, top: 1.4 };
  },
};

/** A zone vehicle driving up and down a road, with snow spray. */
function roadVehicle(kind, road, ctx) {
  const v = VEHICLES[kind](ctx);
  const g = v.g;
  g.userData.dynamic = true;
  ctx.root.add(g);
  const glow = groundGlow(0xfff0c0, 5, 0.3);
  glow.position.set(3.5, 0.03, 0);
  g.add(glow);
  const long = road.w >= road.l, len = long ? road.w : road.l;
  const speed = kind === 'snowmobile' ? 7 : 3.2;
  const collider = { type: 'box', x: 0, z: 0, rot: 0, hw: v.hw, hd: v.hd, top: v.top };
  ctx.colliders.push(collider);
  const spray = sprayFx(ctx, kind === 'snowmobile' ? 90 : 60);
  const half = len / 2 - 4;
  const lane = ((long ? road.l : road.w) / 2) * 0.35;
  let u = -half, dir = 1, turn = 0, heading = 0;
  const rr = road.rot ?? 0, cr = Math.cos(rr), srr = Math.sin(rr);
  const fwd = new THREE.Vector3();
  ctx.animators.push((dt, t) => {
    if (turn !== 0) {
      const step = Math.min(Math.abs(turn), dt * (kind === 'snowmobile' ? 3 : 1.4));
      turn -= Math.sign(turn) * step;
      if (Math.abs(turn) < 1e-3) turn = 0;
    } else {
      u += dir * dt * speed;
      if (Math.abs(u) > half) { u = Math.sign(u) * half; dir = -dir; turn = Math.PI; }
    }
    const lx = long ? u : dir * lane, lz = long ? dir * lane : u;
    g.position.set(road.x + lx * cr + lz * srr, kind === 'snowmobile' ? Math.abs(Math.sin(t * 9)) * 0.04 : 0, road.z - lx * srr + lz * cr);
    heading = (long ? 0 : -Math.PI / 2) + rr + (dir > 0 ? 0 : Math.PI) + turn;
    g.rotation.y = heading;
    collider.x = g.position.x; collider.z = g.position.z; collider.rot = heading;
    if (v.spin) v.spin.material.emissiveIntensity = 1.2 + 1.6 * Math.max(0, Math.sin(t * 10));
    fwd.set(Math.cos(heading), 0, -Math.sin(heading));
    spray.emit(dt, turn === 0, g.position, fwd, v.blade ?? 2.5, v.rooster);
  });
}

/** Snow thrown up by a blade (sideways) or a track (rooster tail behind). */
function sprayFx(ctx, N) {
  const pts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 0.2, map: glowTexture(), transparent: true, opacity: 0.9, depthWrite: false }));
  const sp = new Float32Array(N * 3).fill(-10), sv = new Float32Array(N * 3), life = new Float32Array(N);
  pts.geometry.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  pts.frustumCulled = false;
  ctx.root.add(pts);
  return {
    emit(dt, on, pos, fwd, off, rooster) {
      for (let i = 0; i < N; i++) {
        life[i] -= dt;
        if (life[i] <= 0 && on) {
          life[i] = 0.45 + Math.random() * 0.4;
          const side = Math.random() < 0.5 ? -1 : 1;
          const lat = rooster ? (Math.random() - 0.5) * 0.4 : side * 1.4;
          sp[i * 3] = pos.x + fwd.x * off - fwd.z * lat;
          sp[i * 3 + 1] = 0.4;
          sp[i * 3 + 2] = pos.z + fwd.z * off + fwd.x * lat;
          const back = rooster ? -3 - Math.random() * 2 : 1.4;
          const sideV = rooster ? (Math.random() - 0.5) * 1.5 : side * (1.5 + Math.random() * 1.5);
          sv[i * 3] = fwd.x * back - fwd.z * sideV;
          sv[i * 3 + 1] = 1.6 + Math.random() * 1.6;
          sv[i * 3 + 2] = fwd.z * back + fwd.x * sideV;
        }
        sv[i * 3 + 1] -= 9 * dt;
        sp[i * 3] += sv[i * 3] * dt; sp[i * 3 + 1] += sv[i * 3 + 1] * dt; sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
        if (sp[i * 3 + 1] < 0.05) sp[i * 3 + 1] = -10;
      }
      pts.geometry.attributes.position.needsUpdate = true;
    },
  };
}

/** Frostbrook Lane: frozen brook under a wooden bridge, and a skating pond. */
function zoneBrook(def, ctx, landmarks) {
  const S = def.spread ?? 1;
  const iceMat = new THREE.MeshPhongMaterial({ color: 0xbcd6ff, emissive: 0x30466e, emissiveIntensity: 0.35, shininess: 90, specular: 0xffffff, side: THREE.DoubleSide });
  // Brook: a flat ribbon of ice following a curve.
  const raw = [[1.0, -26], [0.3, -17], [1.2, -9], [0.4, -2], [0.6, 4], [0.1, 10], [0, 13]];
  const curve = new THREE.CatmullRomCurve3(raw.map(([x, z]) => new THREE.Vector3(x * S, 0.03, z * S)));
  const N = 80, half = 1.6;
  const pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const p = curve.getPoint(i / N), tg = curve.getTangent(i / N);
    const nx = -tg.z, nz = tg.x;
    const hw = half * (0.8 + 0.3 * Math.sin(i * 0.7));
    pos.push(p.x + nx * hw, 0.03, p.z + nz * hw, p.x - nx * hw, 0.03, p.z - nz * hw);
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bg.setIndex(idx);
  bg.computeVertexNormals();
  // Make sure it faces up (winding depends on the curve direction).
  if (bg.attributes.normal.getY(0) < 0) { const n = bg.attributes.normal; for (let i = 0; i < n.count; i++) n.setY(i, -n.getY(i)); }
  const brook = new THREE.Mesh(bg, iceMat);
  brook.receiveShadow = true;
  ctx.root.add(brook);
  // Snowy banks along the brook.
  for (let i = 0; i < N; i += 3) {
    const p = curve.getPoint(i / N), tg = curve.getTangent(i / N);
    for (const sd of [-1, 1]) {
      const b = new THREE.Mesh(ctx.bushGeo, ctx.mats.snow);
      b.scale.set(0.9, 0.3, 0.9);
      b.position.set(p.x - tg.z * sd * (half + 0.4), 0.05, p.z + tg.x * sd * (half + 0.4));
      ctx.root.add(b);
    }
  }
  // Pond with a snow rim.
  const pc = curve.getPoint(1), pr = 6.5;
  const pond = new THREE.Mesh(new THREE.CircleGeometry(pr, 40).rotateX(-Math.PI / 2), iceMat);
  pond.position.set(pc.x, 0.035, pc.z + pr * 0.8);
  ctx.root.add(pond);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const b = new THREE.Mesh(ctx.bushGeo, ctx.mats.snow);
    b.scale.set(1.1, 0.35, 0.8);
    b.rotation.y = -a;
    b.position.set(pond.position.x + Math.cos(a) * (pr + 0.5), 0.05, pond.position.z + Math.sin(a) * (pr + 0.5));
    ctx.root.add(b);
  }
  // Wooden rink fence round the pond, with a gap to get on the ice. Its top
  // rail is decoratable.
  {
    const R = pr + 1.25, posts = 20, gapAt = 14; // gap faces the lane (-z)
    const wood = VM(0x6a4630), parts = [];
    const segs = [];
    const P = (k) => { const a = (k / posts) * Math.PI * 2; return new THREE.Vector3(pond.position.x + Math.cos(a) * R, 0, pond.position.z + Math.sin(a) * R); };
    for (let k = 0; k < posts; k++) {
      const p0 = P(k), p1 = P(k + 1);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 0.14), wood);
      post.position.set(p0.x, 0.58, p0.z);
      post.castShadow = true;
      ctx.root.add(post);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.2), ctx.mats.roofSnow);
      cap.position.set(p0.x, 1.19, p0.z);
      ctx.root.add(cap);
      parts.push(post);
      if (k === gapAt) continue;
      const mid = p0.clone().lerp(p1, 0.5), len = p0.distanceTo(p1), ang = Math.atan2(p1.z - p0.z, p1.x - p0.x);
      for (const y of [0.5, 1.0]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.07), wood);
        rail.position.set(mid.x, y, mid.z);
        rail.rotation.y = -ang;
        rail.castShadow = true;
        ctx.root.add(rail);
        parts.push(rail);
      }
      const snowR = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.1), ctx.mats.roofSnow);
      snowR.position.set(mid.x, 1.07, mid.z);
      snowR.rotation.y = -ang;
      ctx.root.add(snowR);
      ctx.colliders.push({ type: 'box', x: mid.x, z: mid.z, rot: -ang, hw: len / 2, hd: 0.12, top: 1.1 });
      segs.push([new THREE.Vector3(p0.x, 1.12, p0.z), new THREE.Vector3(p1.x, 1.12, p1.z)]);
    }
    ctx.surfaces.push(...parts);
    landmarks.push(new Landmark({ name: 'Rink Fence', segments: segs, threshold: 0.45, snapRadius: 0.55, reward: 6, kind: 'fence', weight: 0.6 }));
  }

  // Wooden bridge where the lane crosses the brook.
  const road = def.roads[0];
  const bx = curve.getPoint(0.55).x;
  const wood = VM(0x7a5236), dark = VM(0x4a3224);
  const bridge = new THREE.Group();
  bridge.position.set(bx, 0, road.z);
  boxIn(bridge, 5.2, 0.22, road.l + 0.4, wood, 0, 0.16, 0);
  for (const sz of [-1, 1]) {
    const z = sz * (road.l / 2 + 0.1);
    boxIn(bridge, 5.2, 0.1, 0.12, dark, 0, 1.05, z);
    boxIn(bridge, 5.0, 0.06, 0.16, ctx.mats.roofSnow, 0, 1.13, z);
    for (let i = 0; i < 6; i++) boxIn(bridge, 0.14, 0.95, 0.14, dark, -2.5 + i, 0.55, z);
  }
  ctx.root.add(bridge);
  ctx.colliders.push({ type: 'box', x: bx, z: road.z, rot: 0, hw: 2.6, hd: road.l / 2 + 0.2, top: 0.27, noblock: true });
  // Bridge lanterns can be decorated (they count as lamps).
  for (const sx of [-2.6, 2.6]) for (const sz of [-1, 1]) {
    // (kept simple: glowing posts)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 8), dark);
    post.position.set(bx + sx, 0.8, road.z + sz * (road.l / 2 + 0.1));
    ctx.root.add(post);
    const lan = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), VM(0xffd08a, 0xffb050, 1.6));
    lan.position.set(post.position.x, 1.75, post.position.z);
    ctx.root.add(lan);
  }
  // Skaters: little critters gliding round the pond.
  const skaters = [
    { r: 3.2, w: 0.7, ph: 0, c: { coat: 0x2f7a5a, coatDark: 0x22563f, fur: 0xc9a06a } },
    { r: 4.6, w: -0.5, ph: 2, c: { coat: 0xb8364a, coatDark: 0x8a2636, fur: 0x9a6a44 } },
    { r: 2.2, w: 0.9, ph: 4, c: { coat: 0x4a5aa8, coatDark: 0x34417a, fur: 0xe0c49a } },
  ].map((sk) => {
    const c = new Ferret({ colors: sk.c });
    c.group.scale.setScalar(0.9);
    ctx.root.add(c.group);
    return { ...sk, c };
  });
  const rz = VEHICLES.resurfacer(ctx);
  rz.g.userData.dynamic = true;
  ctx.root.add(rz.g);
  const rzCol = { type: 'box', x: 0, z: 0, rot: 0, hw: rz.hw, hd: rz.hd, top: rz.top };
  ctx.colliders.push(rzCol);
  const shine = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.9, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.35, depthWrite: false }));
  shine.position.set(pond.position.x, 0.04, pond.position.z);
  ctx.root.add(shine);
  ctx.animators.push((dt, t) => {
    for (const sk of skaters) {
      const a = t * sk.w + sk.ph;
      const x = pond.position.x + Math.cos(a) * sk.r, z = pond.position.z + Math.sin(a) * sk.r;
      sk.c.group.position.set(x, 0.05, z);
      // Face along the direction of travel and lean into the curve.
      sk.c.group.rotation.set(0, Math.atan2(Math.sin(a) * Math.sign(sk.w), -Math.cos(a) * Math.sign(sk.w)) , 0);
      sk.c.group.rotateZ(0.18 * Math.sign(sk.w));
      sk.c.update(dt, 0.55, t * 6 + sk.ph);
    }
    const a = -t * 0.18;
    rz.g.position.set(pond.position.x + Math.cos(a) * 5.55, 0, pond.position.z + Math.sin(a) * 5.55);
    rz.g.rotation.y = -a + Math.PI;
    rzCol.x = rz.g.position.x; rzCol.z = rz.g.position.z; rzCol.rot = rz.g.rotation.y;
  });
}

/** Old Mill Square: a cobbled plaza round the Town Tree with market stalls, benches and a gazebo. */
function zonePlaza(def, ctx, landmarks) {
  const tx = textures();
  const cob = tx.cobbles.clone();
  cob.needsUpdate = true;
  cob.repeat.set(5, 5);
  cob.wrapS = cob.wrapT = THREE.RepeatWrapping;
  const PR = def.plazaR ?? 11;
  const cobbled = def.cobbles !== false;
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PR, 56).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc9cce6, map: cob }));
  plaza.position.y = 0.025;
  plaza.receiveShadow = true;
  if (cobbled) ctx.root.add(plaza);
  const rim = new THREE.Mesh(new THREE.RingGeometry(PR - 0.1, PR + 0.5, 56).rotateX(-Math.PI / 2), VM(0x7a7e9a));
  rim.position.y = 0.03;
  if (cobbled) ctx.root.add(rim);
  // Market stalls round the edge (decoratable!).
  const colors = [0xc8303c, 0x2f7a5a, 0x2f5aa8, 0xd88a2a];
  const SR = def.stallRing ?? 13;
  [30, 150, 210, 330].forEach((deg, i) => landmarks.push(stall(ctx, Math.cos(deg * Math.PI / 180) * SR, Math.sin(deg * Math.PI / 180) * SR, -deg * Math.PI / 180 - Math.PI / 2, colors[i], `Market Stall ${i + 1}`)));
  // Benches round the square.
  for (const deg of [60, 120, 240, 300]) {
    const a = deg * Math.PI / 180, br = (def.plazaR ?? 11) - 1.6;
    bench(ctx, Math.cos(a) * br, Math.sin(a) * br, -a + Math.PI / 2);
  }
  const g = def.gazebo;
  if (g) landmarks.push(gazebo(ctx, g[0], g[1]));
  // Penguin statue by the Town Tree.
  const pg = def.penguin ?? [7.2, -7.0];
  landmarks.push(penguin(ctx, pg[0], pg[1], def.penguinFace ?? Math.atan2(-pg[0], -pg[1])));
}

/** A snowy penguin statue (like the PC game's) you can wrap in lights. */
function penguin(ctx, x, z, face = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = face;
  const white = VM(0xf2f0ec), black = VM(0x22242e), orange = VM(0xe8892a), red = VM(0xc23b3b);
  const S = 1.0;
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.45, 12), VM(0x8a8a9a));
  plinth.position.y = 0.22;
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 16), black);
  body.scale.set(1, 1.45, 0.95);
  body.position.y = 1.25;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 16), white);
  belly.scale.set(0.95, 1.35, 0.8);
  belly.position.set(0, 1.18, 0.24);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 14), black);
  head.position.set(0, 2.18, 0.02);
  const face2 = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), white);
  face2.scale.set(1, 0.9, 0.7);
  face2.position.set(0, 2.15, 0.17);
  face2.scale.z = 0.85;
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.28, 8), orange);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 2.1, 0.5);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.08, 8, 20), red);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.9;
  const snowCap = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), ctx.mats.roofSnow);
  snowCap.position.y = 2.28;
  g.add(plinth, body, belly, head, face2, beak, scarf, snowCap);
  for (const sx of [-1, 1]) {
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), black);
    fl.scale.set(0.5, 1.8, 0.9);
    fl.position.set(sx * 0.62, 1.3, 0);
    fl.rotation.z = sx * 0.3;
    const ft = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), orange);
    ft.scale.set(1, 0.4, 1.5);
    ft.position.set(sx * 0.22, 0.5, 0.22);
    g.add(fl, ft);
  }
  g.scale.setScalar(S);
  g.traverse((o) => { o.castShadow = true; });
  ctx.root.add(g);
  ctx.surfaces.push(body, belly, head, plinth);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.85, top: 0.45 });
  // Spiral of targets winding round the body, like wrapping lights round it.
  const segs = [];
  const N = 18;
  for (let i = 0; i < N; i++) {
    const p = (k) => { const t = k / N, a = t * Math.PI * 6, r = 0.66 - t * 0.18; return new THREE.Vector3(x + Math.cos(a) * r, 0.65 + t * 1.6, z + Math.sin(a) * r); };
    segs.push([p(i), p(i + 1)]);
  }
  return new Landmark({ name: 'Penguin Statue', segments: segs, threshold: 0.45, snapRadius: 0.6, reward: 6, kind: 'statue', weight: 0.5 });
}

/** Wooden park bench with snow on the seat. rot: the way it faces (local +z). */
function bench(ctx, x, z, rot = 0) {
  const b = new THREE.Group();
  b.position.set(x, 0, z);
  b.rotation.y = rot;
  const w = VM(0x6a4a32), m = VM(0x2b2d3c);
  boxIn(b, 1.8, 0.08, 0.5, w, 0, 0.48, 0);
  boxIn(b, 1.8, 0.4, 0.06, w, 0, 0.75, -0.24);
  boxIn(b, 1.7, 0.07, 0.42, ctx.mats.roofSnow, 0, 0.55, 0);
  boxIn(b, 1.7, 0.05, 0.08, ctx.mats.roofSnow, 0, 0.97, -0.24);
  for (const sx of [-0.8, 0.8]) boxIn(b, 0.06, 0.48, 0.5, m, sx, 0.24, 0);
  ctx.root.add(b);
  ctx.colliders.push({ type: 'box', x, z, rot, hw: 0.95, hd: 0.3, top: 0.58 });
}

/**
 * Christmas-market hut: plank walls, a steep snowy gable roof, an open front
 * with a counter, warm light inside and goods on display. Its roof edges
 * take lights.
 */
function stall(ctx, x, z, rot, color, name) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  const tx = textures();
  const wood = new THREE.MeshLambertMaterial({ color: 0x9a6a44, map: tx.planks });
  const dark = new THREE.MeshLambertMaterial({ color: 0x4a3222 });
  const warm = new THREE.MeshLambertMaterial({ color: 0x3a2a1a, emissive: 0xffb45a, emissiveIntensity: 0.9 });
  const W = 2.8, D = 2.0, H = 2.2, rh = 1.2;
  const add = (m) => { m.castShadow = true; g.add(m); return m; };
  // Back and side walls, a low front wall under the counter, posts either side of the opening.
  add(new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.1), wood)).position.set(0, H / 2, -D / 2);
  for (const sx of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.1, H, D), wood)).position.set(sx * W / 2, H / 2, 0);
  add(new THREE.Mesh(new THREE.BoxGeometry(W, 0.95, 0.1), wood)).position.set(0, 0.48, D / 2);
  for (const sx of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.16, H, 0.16), dark)).position.set(sx * (W / 2 - 0.05), H / 2, D / 2);
  // Counter shelf + warm glowing back (lit from inside).
  add(new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.08, 0.45), dark)).position.set(0, 1.0, D / 2 + 0.12);
  const glowBack = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, H - 0.3), warm);
  glowBack.position.set(0, H / 2 + 0.1, -D / 2 + 0.06);
  g.add(glowBack);
  // Steep gable roof with thick snow, and a coloured trim board along the front.
  const L = Math.hypot(W / 2 + 0.35, rh) + 0.05, a = Math.atan2(rh, W / 2 + 0.35);
  for (const sx of [1, -1]) {
    const slope = add(new THREE.Mesh(new THREE.BoxGeometry(L, 0.12, D + 0.6), dark));
    slope.position.set((sx * (W / 2 + 0.35)) / 2, H + rh / 2, 0.1);
    slope.rotation.z = -sx * a;
    const snow = add(new THREE.Mesh(new THREE.BoxGeometry(L - 0.05, 0.18, D + 0.55), ctx.mats.roofSnow));
    snow.position.set((sx * (W / 2 + 0.35)) / 2 + sx * Math.sin(a) * 0.14, H + rh / 2 + Math.cos(a) * 0.14, 0.1);
    snow.rotation.z = -sx * a;
  }
  const tri = new THREE.Shape();
  tri.moveTo(-W / 2, 0); tri.lineTo(W / 2, 0); tri.lineTo(0, rh); tri.closePath();
  for (const sz of [-1, 1]) {
    const gable = add(new THREE.Mesh(new THREE.ShapeGeometry(tri), wood));
    gable.position.set(0, H, sz * D / 2);
    if (sz < 0) gable.rotation.y = Math.PI;
  }
  const trim = add(new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 0.22, 0.06), VM(color)));
  trim.position.set(0, H - 0.05, D / 2 + 0.04);
  // Goods: gingerbread, jars, little gift boxes, a garland of greenery.
  const goods = [0xc8303c, 0x2f7a5a, 0xe9c14d, 0x8a4a2a, 0xf4efe4, 0x4a72b0];
  for (let i = 0; i < 7; i++) {
    const m = add(new THREE.Mesh(i % 2 ? new THREE.CylinderGeometry(0.09, 0.09, 0.2, 10) : new THREE.BoxGeometry(0.2, 0.16, 0.2), VM(goods[i % goods.length])));
    m.position.set(-1.05 + i * 0.35, 1.13, D / 2 + 0.12);
  }
  for (let i = 0; i < 3; i++) {
    const shelf = add(new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.05, 0.25), dark));
    shelf.position.set(0, 1.25 + i * 0.35, -D / 2 + 0.2);
  }
  const garland = add(new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.07, 6, 18, Math.PI), VM(0x2a5a3a)));
  garland.position.set(0, H - 0.25, D / 2 + 0.08);
  garland.rotation.z = Math.PI;
  garland.scale.set(1.05, 0.25, 1);
  const pool = groundGlow(0xffb45a, 3.5, 0.3);
  pool.position.set(0, 0.03, D / 2 + 0.6);
  g.add(pool);
  ctx.root.add(g);
  ctx.surfaces.push(...g.children.filter((c) => c.isMesh && c !== pool));
  ctx.colliders.push({ type: 'box', x, z, rot, hw: W / 2 + 0.1, hd: D / 2 + 0.25, top: H + 0.1 });
  g.updateMatrixWorld(true);
  const P = (px, py, pz) => new THREE.Vector3(px, py, pz).applyMatrix4(g.matrixWorld);
  const ex = W / 2 + 0.42, ey = H - 0.02, ez = D / 2 + 0.38;
  const segments = [[P(-ex, ey, ez), P(0, H + rh + 0.1, ez)], [P(0, H + rh + 0.1, ez), P(ex, ey, ez)], [P(-ex, ey, ez), P(-ex, ey, -D / 2 - 0.2)], [P(ex, ey, ez), P(ex, ey, -D / 2 - 0.2)]];
  return new Landmark({ name, segments, threshold: 0.45, snapRadius: 0.55, reward: 3, kind: 'stall', weight: 0.35 });
}

/** Octagonal bandstand gazebo: string its roof edge and it glows. */
function gazebo(ctx, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const R = 2.6, white = VM(0xf0eee8), roof = VM(0x2f5a46);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.2, R + 0.3, 0.35, 8), VM(0x8a7a6a));
  floor.position.y = 0.17;
  g.add(floor);
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * R, pz = Math.sin(a) * R;
    pts.push([px, pz]);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 8), white);
    post.position.set(px, 1.55, pz);
    g.add(post);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2 * R * Math.sin(Math.PI / 8), 0.08, 0.08), white);
    const a2 = a + Math.PI / 8;
    rail.position.set(Math.cos(a2) * R * Math.cos(Math.PI / 8), 1.1, Math.sin(a2) * R * Math.cos(Math.PI / 8));
    rail.rotation.y = -a2 + Math.PI / 2;
    if (i !== 2) g.add(rail); // entrance gap
  }
  const top = new THREE.Mesh(new THREE.ConeGeometry(R + 0.5, 1.6, 8), roof);
  top.position.y = 3.55;
  top.rotation.y = Math.PI / 8;
  const snow = new THREE.Mesh(new THREE.ConeGeometry(R + 0.3, 1.35, 8), ctx.mats.roofSnow);
  snow.position.y = 3.72;
  snow.rotation.y = Math.PI / 8;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), VM(0xe9c14d, 0x6a4a00, 0.6));
  finial.position.y = 4.5;
  g.add(top, snow, finial);
  g.traverse((o) => { o.castShadow = true; });
  ctx.root.add(g);
  ctx.surfaces.push(floor, top, snow);
  ctx.colliders.push({ type: 'circle', x, z, r: R + 0.3, top: 0.35 });
  const segments = [];
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2, r = R + 0.5;
    segments.push([new THREE.Vector3(x + Math.cos(a0) * r, 2.78, z + Math.sin(a0) * r), new THREE.Vector3(x + Math.cos(a1) * r, 2.78, z + Math.sin(a1) * r)]);
  }
  return new Landmark({ name: 'Gazebo', segments, threshold: 0.5, snapRadius: 0.6, reward: 8, kind: 'house', weight: 0.8 });
}

/** Evergreen Market: a row of stalls along the street. */
function zoneMarket(def, ctx, landmarks) {
  const colors = [0xc8303c, 0x2f7a5a, 0x2f5aa8, 0xd88a2a];
  (def.stalls ?? []).forEach(([x, z, r], i) => landmarks.push(stall(ctx, x, z, r, colors[i % 4], `Market Stall ${i + 1}`)));
}

/** Deep snowdrifts you can't climb: plow them away with the ratrak. */
function buildDrifts(list, ctx) {
  ctx.drifts = list.map(([x, z, r]) => {
    const m = new THREE.Mesh(ctx.bushGeo, ctx.mats.snow);
    m.scale.set(r * 1.15, 1.4, r * 1.15);
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    m.userData.dynamic = true;
    ctx.root.add(m);
    ctx.surfaces.push(m);
    const collider = { type: 'circle', x, z, r };
    ctx.colliders.push(collider);
    return { x, z, r0: r, amount: 1, mesh: m, collider };
  });
}

/** Igloo you can decorate: dome of ice blocks with an entrance tunnel facing `face`; glows warm inside once lit. */
function buildIgloo([x, z, R = 2.6], face, ctx, i) {
  const tx = textures();
  const ang = Math.atan2(face.x - x, face.z - z); // tunnel points at face
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ang;
  const iceTex = tx.iceBlocks.clone();
  iceTex.needsUpdate = true;
  iceTex.wrapS = iceTex.wrapT = THREE.RepeatWrapping;
  iceTex.repeat.set(3, 1);
  const iceM = new THREE.MeshLambertMaterial({ color: 0xf4f8ff, map: iceTex, emissive: 0xffb45a, emissiveIntensity: 0 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), iceM);
  dome.castShadow = dome.receiveShadow = true;
  g.add(dome);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(R * 0.55, 20, 8, 0, Math.PI * 2, 0, Math.PI / 3), ctx.mats.roofSnow);
  cap.position.y = R * 0.52;
  g.add(cap);
  // Entrance tunnel (half cylinder) with a dark doorway that glows when lit.
  const tr = R * 0.38, tl = R * 0.75;
  const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr, tl, 18, 1, false, -Math.PI / 2, Math.PI), iceM);
  tunnel.rotation.x = Math.PI / 2;
  tunnel.position.set(0, 0, R * 0.78 + tl / 2 - 0.2);
  tunnel.castShadow = true;
  g.add(tunnel);
  const doorM = new THREE.MeshLambertMaterial({ color: 0x141826, emissive: 0xffa94d, emissiveIntensity: 0 });
  const door = new THREE.Mesh(new THREE.CircleGeometry(tr * 0.8, 18, 0, Math.PI), doorM);
  door.position.set(0, 0.01, R * 0.78 + tl - 0.19);
  g.add(door);
  const glow = groundGlow(0xffa14a, R * 3, 0);
  glow.position.set(0, 0.03, R * 0.78 + tl + 0.6);
  g.add(glow);
  ctx.root.add(g);
  ctx.surfaces.push(dome, tunnel, cap);
  ctx.colliders.push({ type: 'circle', x, z, r: R + 0.1 });
  const tw = new THREE.Vector3(0, 0, R * 0.78 + tl / 2 - 0.2).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ang);
  ctx.colliders.push({ type: 'circle', x: x + tw.x, z: z + tw.z, r: tr + 0.1 });
  ctx.ropeObstacles.push({ t: 'sphere', x, y: 0, z, r: R });
  // Targets: base ring, two arcs over the top, and the tunnel arch.
  g.updateMatrixWorld(true);
  const W = (px, py, pz) => new THREE.Vector3(px, py, pz).applyMatrix4(g.matrixWorld);
  const segments = [];
  const rr = R + 0.12, N = 12;
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a0), Math.cos(a0)) - Math.PI / 2) < 0.3) continue; // skip behind the tunnel
    segments.push([W(Math.cos(a0) * rr, 0.25, Math.sin(a0) * rr), W(Math.cos(a1) * rr, 0.25, Math.sin(a1) * rr)]);
  }
  for (const yaw of [0, Math.PI / 2]) {
    for (let k = 0; k < 6; k++) {
      const p = (t) => { const a = Math.PI * t; return W(Math.cos(a) * rr * Math.cos(yaw), Math.sin(a) * rr, Math.cos(a) * rr * Math.sin(yaw)); };
      segments.push([p(k / 6), p((k + 1) / 6)]);
    }
  }
  for (let k = 0; k < 5; k++) {
    const p = (t) => { const a = Math.PI * t; return W(Math.cos(a) * (tr + 0.1), Math.sin(a) * (tr + 0.1), R * 0.78 + tl - 0.1); };
    segments.push([p(k / 5), p((k + 1) / 5)]);
  }
  const lm = new Landmark({ name: `Igloo ${i + 1}`, segments, threshold: 0.42, snapRadius: 0.6, reward: 6 });
  let k = 0;
  ctx.animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2.5);
    doorM.emissiveIntensity = k * (2.2 + 0.15 * Math.sin(t * 5 + x));
    iceM.emissiveIntensity = k * 0.18;
    glow.material.opacity = k * 0.5;
  });
  return lm;
}

/** Frostfall Lake: a big frozen lake with skaters and a snowy shore. */
function zoneLake(def, ctx, landmarks) {
  const L = def.lake ?? { r: 22 };
  const iceMat = new THREE.MeshPhongMaterial({ color: 0xb8d2fa, emissive: 0x2a3e66, emissiveIntensity: 0.35, shininess: 110, specular: 0xffffff });
  const lake = new THREE.Mesh(new THREE.CircleGeometry(L.r, 64).rotateX(-Math.PI / 2), iceMat);
  lake.position.y = 0.03;
  lake.receiveShadow = true;
  ctx.root.add(lake);
  // Faint cracks / skate marks on the ice.
  const marks = new THREE.Mesh(new THREE.RingGeometry(L.r * 0.45, L.r * 0.47, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.35, depthWrite: false }));
  marks.position.y = 0.04;
  ctx.root.add(marks);
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const b = new THREE.Mesh(ctx.bushGeo, ctx.mats.snow);
    b.scale.set(1.5, 0.4, 1.0);
    b.rotation.y = -a;
    b.position.set(Math.cos(a) * (L.r + 0.8), 0.04, Math.sin(a) * (L.r + 0.8));
    ctx.root.add(b);
  }
  const igloos = def.igloos ?? [];
  igloos.forEach((ig, i) => landmarks.push(buildIgloo(ig, new THREE.Vector3(ig[3] ?? 0, 0, ig[4] ?? 0), ctx, i)));
  for (const pg of def.penguins ?? []) landmarks.push(penguin(ctx, pg[0], pg[1], Math.atan2(pg[0], pg[1]))); // greet you as you arrive
  // Skaters doing laps on the ice.
  const cols = [[0x2f7a5a, 0xc9a06a], [0xb8364a, 0x9a6a44], [0x4a5aa8, 0xe0c49a], [0xd88a2a, 0x8a6a4a], [0x6a3a8a, 0xb8864e]];
  const skaters = cols.map(([coat, fur], i) => {
    const c = new Ferret({ colors: { coat, coatDark: coat, fur } });
    c.group.scale.setScalar(0.9);
    ctx.root.add(c.group);
    return { c, r: 5 + i * 3, w: (i % 2 ? -1 : 1) * (0.5 - i * 0.05), ph: i * 1.3 };
  });
  ctx.animators.push((dt, t) => {
    for (const sk of skaters) {
      const a = t * sk.w + sk.ph;
      sk.c.group.position.set(Math.cos(a) * sk.r, 0.05, Math.sin(a) * sk.r);
      sk.c.group.rotation.set(0, Math.atan2(Math.sin(a) * Math.sign(sk.w), -Math.cos(a) * Math.sign(sk.w)), 0);
      sk.c.group.rotateZ(0.18 * Math.sign(sk.w));
      sk.c.update(dt, 0.55, t * 6 + sk.ph);
    }
  });
}

/** Backyard trampoline: land on it and it throws you up high enough to reach the roofs. */
/** Place a trampoline just off a house's gable wall, aimed at its roof. */
function trampolineByHouse([name, side = 1], ctx) {
  const hI = ctx.houseInfo.find((q) => q.name === name);
  if (!hI) return;
  const cs = Math.cos(hI.rot), sn = Math.sin(hI.rot);
  const W = (lx, lz) => [hI.x + lx * cs + lz * sn, hI.z - lx * sn + lz * cs];
  const [tx, tz] = W(side * (hI.w / 2 + 2.0), 0.4);
  const lzA = hI.halfD * 0.4, lxA = side * (hI.w / 2 - 1.3);
  const [ax, az] = W(lxA, lzA);
  const ay = hI.roofAt(lxA, lzA);
  trampoline([tx, tz], ctx, new THREE.Vector3(ax, ay, az));
}

function trampoline([x, z], ctx, aim = null) {
  const g = new THREE.Group();
  g.userData.dynamic = true;
  g.position.set(x, 0, z);
  const frame = new THREE.MeshLambertMaterial({ color: 0x2b2e3c });
  const pad = new THREE.MeshLambertMaterial({ color: 0x2f4f9a });
  const matMat = new THREE.MeshLambertMaterial({ color: 0x12141c });
  const R = 1.25;
  const mat = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 28).rotateX(-Math.PI / 2), matMat);
  mat.position.y = 0.55;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.09, 8, 32).rotateX(Math.PI / 2), pad);
  ring.position.y = 0.57;
  g.add(mat, ring);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6), frame);
    leg.position.set(Math.cos(a) * (R - 0.05), 0.28, Math.sin(a) * (R - 0.05));
    g.add(leg);
  }
  const snow = new THREE.Mesh(new THREE.TorusGeometry(R, 0.06, 6, 32).rotateX(Math.PI / 2), ctx.mats.roofSnow);
  snow.position.y = 0.66;
  g.add(snow);
  g.traverse((o) => { o.castShadow = true; });
  ctx.root.add(g);
  ctx.surfaces.push(mat, ring);
  // Bounce just high enough to clear the roof it's aimed at (gravity 24).
  const bounce = aim ? Math.sqrt(2 * 24 * (aim.y + 1.4 - 0.58)) : 15;
  const c = { type: 'circle', x, z, r: R * 0.95, top: 0.58, bounce, squash: 0, aim };
  ctx.colliders.push(c);
  // Mat dips when you land.
  ctx.animators.push((dt) => {
    c.squash = Math.max(0, c.squash - dt * 4);
    mat.position.y = 0.55 - Math.sin(c.squash * Math.PI) * 0.18;
  });
}

/** Spinning gold coins hovering around town (some up by the roofs). */
function buildCoins(list, ctx) {
  const geo = new THREE.CylinderGeometry(0.22, 0.22, 0.05, 20).rotateX(Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial({ color: 0xf2b630, emissive: 0x8a5a00, emissiveIntensity: 0.6 });
  const rim = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd36b).multiplyScalar(1.6) });
  const rimGeo = new THREE.TorusGeometry(0.22, 0.025, 6, 20);
  return list.map(([cx, cy, cz], i) => {
    const m = new THREE.Mesh(geo, mat);
    m.add(new THREE.Mesh(rimGeo, rim));
    m.position.set(cx, cy, cz);
    m.userData = { i, base: cy, phase: i * 1.7, dynamic: true };
    ctx.root.add(m);
    return m;
  });
}

function rock(x, z, s, ctx, seed) {
  const rnd = mulberry(seed);
  // Weld vertices first so the lumps stay one smooth boulder instead of shards.
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, 2).deleteAttribute('normal').deleteAttribute('uv'));
  const p = geo.attributes.position;
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const j = 0.88 + 0.1 * Math.sin(x * 2.1 + ph[0]) * Math.cos(z * 1.7 + ph[1]) + 0.06 * Math.sin(y * 3 + ph[2]);
    p.setXYZ(i, x * j, y * j * 0.72, z * j);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, ctx.mats.rock);
  m.position.set(x, s * 0.35, z);
  m.scale.setScalar(s);
  m.rotation.y = rnd() * 6;
  m.castShadow = m.receiveShadow = true;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6), ctx.mats.snow);
  cap.scale.set(s * 0.92, s * 0.5, s * 0.92);
  cap.position.set(x, s * 0.52, z);
  cap.receiveShadow = true;
  ctx.root.add(m, cap);
  ctx.surfaces.push(m, cap);
  ctx.colliders.push({ type: 'circle', x, z, r: s * 0.8, top: s * 0.98 });
}

function fence([x1, z1, x2, z2], ctx) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const rot = -Math.atan2(dz, dx);
  const g = new THREE.Group();
  g.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  g.rotation.y = rot;
  const n = Math.max(2, Math.round(len / 1.6) + 1);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), ctx.mats.fence, n);
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.07, 0.16), ctx.mats.roofSnow, n);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const px = -len / 2 + (i / (n - 1)) * len;
    posts.setMatrixAt(i, m4.makeTranslation(px, 0.52, 0));
    caps.setMatrixAt(i, m4.makeTranslation(px, 1.07, 0));
  }
  g.add(posts, caps);
  for (const y of [0.42, 0.85]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.05), ctx.mats.fence);
    rail.position.y = y;
    const snow = new THREE.Mesh(new THREE.BoxGeometry(len, 0.04, 0.08), ctx.mats.roofSnow);
    snow.position.y = y + 0.06;
    g.add(rail, snow);
  }
  g.traverse((o) => { o.castShadow = true; });
  ctx.root.add(g);
  ctx.colliders.push({ type: 'box', x: (x1 + x2) / 2, z: (z1 + z2) / 2, rot, hw: len / 2, hd: 0.12 });
}

/** Flat play area, gently rolling snow hills toward the forest. */
function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const t = THREE.MathUtils.smoothstep(r, 36, 78);
  const n = Math.sin(x * 0.11) * Math.cos(z * 0.13) * 2.2 + Math.sin(x * 0.05 + z * 0.07) * 3;
  return t * (5 + n);
}

/** Dense snowy forest ring around the town (one InstancedMesh, no colliders). */
/** Tall, slender snowy pine (height 1): many drooping tiers, snow on every one. */
function tallPineGeometry(seed = 9) {
  const rnd = mulberry(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.012, 0.022, 0.12, 6);
  trunk.translate(0, 0.06, 0);
  parts.push(colorize(trunk, 0x3a2a26));
  const tiers = 10;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y0 = 0.07 + t * 0.82;
    const r = 0.2 * (1 - t * 0.85) + 0.02;
    const th = 0.16 - t * 0.05;
    const seg = 9;
    const green = new THREE.ConeGeometry(r, th, seg, 1, true);
    const gp = green.attributes.position;
    for (let k = 0; k < gp.count; k++) {
      if (gp.getY(k) < 0) {
        const j = 0.88 + rnd() * 0.3;
        gp.setX(k, gp.getX(k) * j); gp.setZ(k, gp.getZ(k) * j); gp.setY(k, gp.getY(k) - 0.02 * rnd());
      }
    }
    green.computeVertexNormals();
    green.rotateY(rnd() * Math.PI);
    green.translate(0, y0 + th / 2, 0);
    parts.push(colorize(green, i % 2 ? 0x2b5546 : 0x22463b));
    const snow = new THREE.ConeGeometry(r * 0.93, th * 0.7, seg, 1, false);
    snow.rotateY(rnd() * Math.PI);
    snow.translate(0, y0 + th * 0.78, 0);
    parts.push(colorize(snow, 0xf0f2ff));
  }
  const tip = new THREE.ConeGeometry(0.02, 0.09, 6);
  tip.translate(0, 0.95, 0);
  parts.push(colorize(tip, 0xf0f2ff));
  return mergeColored(parts);
}

/** Dense wall of tall snowy pines all round town (+ taller ones further out). */
function forestRing(ctx, def) {
  const rnd = mulberry(def.name.length * 31 + 5);
  const inner = def.forestInner ?? 25;
  ctx.tallPineGeo ??= tallPineGeometry(11);
  const rings = [
    { count: 420, r0: inner, r1: inner + 16, h0: 13, h1: 22 }, // the front wall
    { count: 300, r0: inner + 14, r1: inner + 48, h0: 18, h1: 30 }, // towering behind, up the hills
  ];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  for (const R of rings) {
    const mesh = new THREE.InstancedMesh(ctx.tallPineGeo, ctx.mats.pine, R.count);
    for (let i = 0; i < R.count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = R.r0 + Math.pow(rnd(), 0.8) * (R.r1 - R.r0);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const H = R.h0 + rnd() * (R.h1 - R.h0);
      const wdt = H * (0.7 + rnd() * 0.25);
      pos.set(x, groundHeight(x, z) - 0.3, z);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * 6.28);
      sc.set(wdt, H, wdt);
      mesh.setMatrixAt(i, m4.compose(pos, q, sc));
    }
    mesh.castShadow = false; // mostly outside the shadow area; keeps phones fast
    ctx.root.add(mesh);
  }
}

// ---------------------------------------------------------------------------
// Merchant's light cart (unlit: plain spools, no glow)
// ---------------------------------------------------------------------------
/** A critter NPC (same kind as the ferret, different fur), facing `face`. */
function critter(colors, x, y, z, face, ctx, scale = 1.05) {
  const c = new Ferret({ colors });
  c.group.position.set(x, y, z);
  c.group.rotation.y = Math.atan2(-(face.x - x), -(face.z - z));
  c.group.scale.setScalar(scale);
  ctx.root.add(c.group);
  ctx.animators.push((dt) => c.update(dt, 0, 0));
  return c;
}

/** Invisible tap target so NPCs/shops can be tapped. */
function tapBox(ctx, x, y, z, w, h, d) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
  m.position.set(x, y, z);
  ctx.root.add(m);
  ctx.surfaces.push(m);
  return m;
}

function signTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#e9dcc0'; g.fillRect(0, 0, 512, 160);
  g.strokeStyle = '#5b4630'; g.lineWidth = 14; g.strokeRect(7, 7, 498, 146);
  g.fillStyle = '#7a2630';
  g.font = 'bold 54px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const words = text.split(' ');
  if (words.length > 1) { g.fillText(words[0], 256, 56); g.fillText(words.slice(1).join(' '), 256, 112); } else g.fillText(text, 256, 80);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Hazel's shop. Outside: a plaque on the wall above her door and a warm
 * doorway. Walk in through the door and you're in her shop: shelves of
 * light coils, a counter with Hazel behind it, a little lit tree and warm
 * hanging lamps. (The room is built off to the side of the map; main.js
 * moves you in and out through the door.)
 */
function buildShopHouse(door, townName, ctx) {
  const n = door.normal;
  // Plaque flat on the wall above the door.
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.44), new THREE.MeshLambertMaterial({ map: signTexture(`${townName} Hardware`), emissive: 0x3a2a18, emissiveIntensity: 0.5 }));
  plaque.position.set(door.pos.x + n.x * 0.06, door.signY, door.pos.z + n.z * 0.06);
  plaque.rotation.y = door.rot;
  ctx.root.add(plaque);
  // Warm light spilling out of the doorway.
  const spill = groundGlow(0xffb45a, 3.2, 0.45);
  spill.position.set(door.pos.x + n.x * 1.2, door.deckY + 0.04, door.pos.z + n.z * 1.2);
  ctx.root.add(spill);
  const enter = new THREE.Vector3(door.pos.x + n.x * 0.75, 0, door.pos.z + n.z * 0.75);
  const outside = { x: door.pos.x + n.x * 2.6, z: door.pos.z + n.z * 2.6, yaw: Math.atan2(-n.x, -n.z) };

  // ---- Interior ----
  const IX = 320, IZ = 320, W = 8, D = 7, H = 3.3;
  const room = new THREE.Group();
  room.position.set(IX, 0, IZ);
  const tx = textures();
  const lit = (c, e = 0x2a1a0c, ei = 0.55, map = null) => new THREE.MeshLambertMaterial({ color: c, emissive: e, emissiveIntensity: ei, map });
  const floorM = lit(0x9a6a44, 0x4a2c14, 0.75, tx.planks), wallM = lit(0xe8d6b4, 0x8a6a44, 0.8), beamM = lit(0x6a4630, 0x3a2410, 0.6);
  const woodM = lit(0x7a5236, 0x2a1a0c, 0.45), darkM = lit(0x4a3222, 0x1a1008, 0.4);
  const parts = [];
  const box = (w, h, d, m, x, y, z, solid = false) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    room.add(b);
    parts.push(b);
    if (solid) ctx.colliders.push({ type: 'box', x: IX + x, z: IZ + z, rot: 0, hw: w / 2, hd: d / 2 });
    return b;
  };
  box(W, 0.1, D, floorM, 0, -0.05, 0);
  box(W, 0.1, D, wallM, 0, H, 0); // ceiling
  for (const bx of [-2.6, 0, 2.6]) box(0.22, 0.22, D, beamM, bx, H - 0.15, 0);
  box(W, H, 0.2, wallM, 0, H / 2, -D / 2, true); // back wall
  for (const sx of [-1, 1]) box(0.2, H, D, wallM, sx * W / 2, H / 2, 0, true);
  // Front wall with a doorway in the middle.
  box((W - 1.4) / 2, H, 0.2, wallM, -(W / 2 + 0.7) / 2, H / 2, D / 2, true);
  box((W - 1.4) / 2, H, 0.2, wallM, (W / 2 + 0.7) / 2, H / 2, D / 2, true);
  box(1.4, H - 2.4, 0.2, wallM, 0, 2.4 + (H - 2.4) / 2, D / 2);
  // A wainscot of dark wood round the walls.
  box(W - 0.3, 0.9, 0.05, woodM, 0, 0.45, -D / 2 + 0.12);
  for (const sx of [-1, 1]) box(0.05, 0.9, D - 0.3, woodM, sx * (W / 2 - 0.12), 0.45, 0);
  // Counter with a till; Hazel stands behind it.
  box(3.4, 1.05, 0.8, woodM, 0, 0.52, -1.4, true);
  box(3.6, 0.08, 0.95, darkM, 0, 1.08, -1.4);
  box(0.4, 0.3, 0.32, lit(0xb8893a, 0x5a3a10, 0.6), 1.1, 1.27, -1.45);
  box(1.4, 0.38, 1.0, darkM, 0, 0.19, -2.3);
  const keeper = critter({ fur: 0x6e4a30, furDark: 0x3e2a1c, cream: 0xd9c4a4, coat: 0x5e3f29, coatDark: 0x4a3120, collar: 0xd9c4a4 }, IX, 0.38, IZ - 2.3, new THREE.Vector3(IX, 0, IZ + 3), ctx, 1.15); // on a step behind the counter
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 6, 16), new THREE.MeshLambertMaterial({ color: 0x5a7a6a }));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.set(0, -0.13, 0);
  keeper.head.add(scarf);
  // Shelves of light coils along the back and sides.
  const coilCols = [0xff4a3a, 0xffd04a, 0x3aff6a, 0x4ab8ff, 0xb36bff, 0xffc27a];
  const coilGeo = new THREE.TorusGeometry(0.1, 0.028, 6, 14);
  const coilMats = coilCols.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.15) }));
  const bulbMats = coilCols.map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2) }));
  const shelfRow = (x0, x1, z, rotY, lvls) => {
    for (let l = 0; l < lvls; l++) {
      const y = 0.55 + l * 0.6;
      const len = Math.abs(x1 - x0) || 2.6;
      const sh = box(rotY ? 0.4 : len, 0.06, rotY ? len : 0.4, darkM, rotY ? x0 : (x0 + x1) / 2, y, rotY ? z : z);
      const count = Math.floor(len / 0.34);
      for (let i = 0; i < count; i++) {
        const c = new THREE.Mesh(coilGeo, coilMats[(i + l) % coilCols.length]);
        const off = -len / 2 + 0.2 + i * 0.34;
        c.position.set(rotY ? x0 : (x0 + x1) / 2 + off, y + 0.15, rotY ? z + off : z);
        c.rotation.y = rotY ? Math.PI / 2 : 0;
        room.add(c);
      }
    }
  };
  shelfRow(-3.2, 3.2, -D / 2 + 0.35, false, 4);
  shelfRow(-W / 2 + 0.35, 0, -0.3, true, 3);
  shelfRow(W / 2 - 0.35, 0, -0.3, true, 3);
  ctx.colliders.push({ type: 'box', x: IX - W / 2 + 0.35, z: IZ - 0.3, rot: 0, hw: 0.25, hd: 1.4 }, { type: 'box', x: IX + W / 2 - 0.35, z: IZ - 0.3, rot: 0, hw: 0.25, hd: 1.4 });
  // Little lit tree in the corner, a rug, frosted windows, hanging lamps.
  const treeM = lit(0x2a5a3a, 0x0a2010, 0.4);
  const tree = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.8, 10), treeM);
  tree.position.set(W / 2 - 0.9, 0.9, D / 2 - 1.0);
  room.add(tree);
  for (let i = 0; i < 18; i++) {
    const t = i / 18, a2 = t * Math.PI * 7, r = 0.55 * (1 - t) + 0.05;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), bulbMats[i % coilCols.length]);
    bulb.position.set(tree.position.x + Math.cos(a2) * r, 0.15 + t * 1.6, tree.position.z + Math.sin(a2) * r);
    room.add(bulb);
  }
  ctx.colliders.push({ type: 'circle', x: IX + W / 2 - 0.9, z: IZ + D / 2 - 1.0, r: 0.6 });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3, 2).rotateX(-Math.PI / 2), lit(0x9a2a32, 0x3a0a10, 0.5));
  rug.position.set(0, 0.01, 1.2);
  room.add(rug);
  for (const sx of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.2), new THREE.MeshBasicMaterial({ color: 0x9fb0e8 }));
    win.position.set(sx * (W / 2 - 0.11), 1.9, 1.6);
    win.rotation.y = -sx * Math.PI / 2;
    room.add(win);
    for (const [ww, wh, yo, zo] of [[1.6, 0.08, 0.64, 0], [1.6, 0.08, -0.64, 0], [0.06, 1.3, 0, 0]]) {
      const fr = new THREE.Mesh(new THREE.BoxGeometry(0.05, wh, ww), woodM);
      fr.position.set(sx * (W / 2 - 0.13), 1.9 + yo, 1.6 + zo);
      room.add(fr);
    }
  }
  for (const lx of [-2.2, 0, 2.2]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.6, 4), darkM);
    cord.position.set(lx, H - 0.3, 0.3);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.25, 12, 1, true), lit(0x2f5a46, 0x0a2010, 0.3));
    shade.position.set(lx, H - 0.68, 0.3);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd08a).multiplyScalar(2.4) }));
    bulb.position.set(lx, H - 0.8, 0.3);
    const pool2 = groundGlow(0xffc27a, 3.6, 0.4);
    pool2.position.set(lx, 0.02, 0.3);
    room.add(cord, shade, bulb, pool2);
  }
  // Doormat inside the doorway (walk onto it to go back out).
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7).rotateX(-Math.PI / 2), lit(0x5a4030, 0x1a1008, 0.3));
  mat.position.set(0, 0.012, D / 2 - 0.5);
  room.add(mat);
  room.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
  ctx.root.add(room);
  ctx.surfaces.push(...parts);
  const hit = tapBox(ctx, IX, 0.9, IZ - 1.9, 3.6, 1.8, 1.6);
  return {
    meshes: [hit],
    pos: new THREE.Vector3(IX, 0, IZ - 0.4), // stand at the counter to shop
    keeper,
    enter, // walk onto this spot outside to go in
    outside, // where you come back out
    inside: { x: IX, z: IZ + 0.9, yaw: 0 }, // where you appear inside (on the rug, facing the counter)
    exit: new THREE.Vector3(IX, 0, IZ + D / 2 - 0.25), // walk here to leave
  };
}

/** Old Pip, the chapter-1 guide: a silver-furred elder critter in a scarf. */
function buildGuide([x, z], spawn, ctx) {
  const face = new THREE.Vector3(spawn[0], 0, spawn[1]);
  const pip = critter({ fur: 0xa8a2a0, furDark: 0x5e5858, cream: 0xe8e2da, coat: 0x3f5a46, coatDark: 0x2c4232, collar: 0xb83a3a }, x, 0, z, face, ctx, 0.95);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 6, 16), new THREE.MeshLambertMaterial({ color: 0xc23b3b }));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.set(0, -0.12, 0);
  pip.head.add(scarf);
  const hit = tapBox(ctx, x, 0.6, z, 1.0, 1.2, 1.0);
  ctx.colliders.push({ type: 'circle', x, z, r: 0.35 });
  return { pip, hit, pos: new THREE.Vector3(x, 0, z) };
}

// ---------------------------------------------------------------------------
// Level builder
// ---------------------------------------------------------------------------
/**
 * Merge every static mesh in the level that shares a material into one mesh
 * (hundreds of draw calls -> a few dozen), so dense streets stay smooth on
 * phones. Moving things (flagged userData.dynamic) are left alone; material
 * animations (window glow, lamp glass) still work since materials are kept.
 * The original meshes stay as detached ray-cast targets.
 */
function batchStatic(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const walk = (o) => {
    for (const c of [...o.children]) {
      if (c.userData.dynamic) continue;
      if (c.isMesh && !c.isInstancedMesh && !Array.isArray(c.material) && c.material.visible !== false && c.geometry.attributes.position) {
        const key = `${c.material.uuid}|${c.castShadow ? 1 : 0}${c.receiveShadow ? 1 : 0}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(c);
      }
      walk(c);
    }
  };
  walk(root);
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const mat = list[0].material;
    const needUV = !!mat.map;
    const needColor = !!mat.vertexColors;
    const geos = [];
    for (const m of list) {
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (!g.attributes.normal) g.computeVertexNormals();
      for (const name of Object.keys(g.attributes)) {
        if (name === 'position' || name === 'normal' || (name === 'uv' && needUV) || (name === 'color' && needColor)) continue;
        g.deleteAttribute(name);
      }
      if (needUV && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (needColor && !g.attributes.color) { geos.length = 0; break; }
      g.morphAttributes = {};
      geos.push(g);
    }
    if (geos.length !== list.length) continue;
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = list[0].receiveShadow;
    mesh.renderOrder = list[0].renderOrder;
    root.add(mesh);
    for (const m of list) m.parent.remove(m);
  }
}

export function buildLevel(def) {
  const mats = makeMats();
  const ctx = {
    root: new THREE.Group(), surfaces: [], animators: [], colliders: [], windowSpots: [], doors: [], ropeObstacles: [],
    env: { night: 0 }, // main sets env.night each frame (0 dusk .. 1 night)
    mats, pineGeo: pineGeometry(3), bareGeo: bareTreeGeometry(5),
    icicleGeo: new THREE.ConeGeometry(1, 1, 5).rotateX(Math.PI),
    bushGeo: new THREE.IcosahedronGeometry(1, 1),
  };
  const { root, surfaces } = ctx;
  const landmarks = [];

  const groundGeo = new THREE.PlaneGeometry(200, 200, 100, 100);
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  const guv = groundGeo.attributes.uv;
  for (let i = 0; i < gp.count; i++) {
    gp.setY(i, groundHeight(gp.getX(i), gp.getZ(i)));
    guv.setXY(i, guv.getX(i) * 40, guv.getY(i) * 40);
  }
  groundGeo.computeVertexNormals();
  // Gentle light/shade drifts across the snowfield (no hard spots).
  const gcol = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const v = 0.94 + 0.04 * Math.sin(x * 0.13 + z * 0.07) * Math.cos(z * 0.11 - x * 0.05) + 0.02 * Math.sin(x * 0.41 + z * 0.37);
    gcol[i * 3] = v; gcol[i * 3 + 1] = v; gcol[i * 3 + 2] = Math.min(1, v + 0.015);
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  const groundMat = mats.snow.clone();
  groundMat.vertexColors = true;
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  root.add(ground);
  surfaces.push(ground);

  for (const r of def.roads ?? []) {
    const geo = new THREE.PlaneGeometry(r.w, r.l);
    const uv = geo.attributes.uv;
    const alongW = r.w >= r.l;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      // Tyre tracks run along the road's long side.
      if (alongW) uv.setXY(i, (u * r.w) / 8, v);
      else uv.setXY(i, (v * r.l) / 8, u);
    }
    const road = new THREE.Mesh(geo, mats.path);
    road.rotation.x = -Math.PI / 2;
    road.rotation.z = r.rot ?? 0;
    road.position.set(r.x, 0.015, r.z);
    road.receiveShadow = true;
    root.add(road);
    // Stone kerbs along both edges so the street reads clearly against the snow.
    {
      const longR = r.w >= r.l, lenR = longR ? r.w : r.l, halfR = (longR ? r.l : r.w) / 2;
      const c0 = Math.cos(r.rot ?? 0), s0 = Math.sin(r.rot ?? 0);
      for (const side of [-1, 1]) {
        const k = new THREE.Mesh(new THREE.BoxGeometry(longR ? lenR : 0.32, 0.16, longR ? 0.32 : lenR), mats.kerb);
        const lx = longR ? 0 : side * (halfR + 0.1), lz = longR ? side * (halfR + 0.1) : 0;
        k.position.set(r.x + lx * c0 + lz * s0, 0.08, r.z - lx * s0 + lz * c0);
        k.rotation.y = r.rot ?? 0;
        k.receiveShadow = true;
        root.add(k);
        const ks = new THREE.Mesh(new THREE.BoxGeometry(longR ? lenR : 0.34, 0.05, longR ? 0.34 : lenR), mats.roofSnow);
        ks.position.set(k.position.x, 0.18, k.position.z);
        ks.rotation.y = r.rot ?? 0;
        root.add(ks);
      }
    }
    // Plowed snow banks along both edges of the road.
    const long = r.w >= r.l, len = long ? r.w : r.l, half = (long ? r.l : r.w) / 2 + 0.6;
    const bankRnd = mulberry(Math.round(r.x * 7 + r.z * 13 + len));
    for (const side of [-1, 1]) {
      for (let t = -len / 2 + 1; t < len / 2 - 1; t += 2.2 + bankRnd() * 1.4) {
        if (bankRnd() < 0.25) continue; // driveway gaps
        const bank = new THREE.Mesh(ctx.bushGeo, mats.snow);
        const bl = 1.4 + bankRnd() * 1.2;
        bank.scale.set(long ? bl : 0.55, 0.28 + bankRnd() * 0.12, long ? 0.55 : bl);
        const c = Math.cos(r.rot ?? 0), sn = Math.sin(r.rot ?? 0);
        const lx = long ? t : side * half, lz = long ? side * half : t;
        bank.position.set(r.x + lx * c + lz * sn, 0.02, r.z - lx * sn + lz * c);
        bank.rotation.y = r.rot ?? 0;
        bank.receiveShadow = true;
        root.add(bank);
      }
    }
  }

  for (const [mx, mz, ms] of def.mounds ?? []) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), mats.snow);
    m.scale.set(ms * 1.8, ms * 0.5, ms * 1.2);
    m.position.set(mx, 0, mz);
    m.receiveShadow = true;
    root.add(m);
    surfaces.push(m);
  }

  for (const h of def.houses) landmarks.push(h.style === 'town' ? buildTownhouse(h, ctx) : buildHouse(h, ctx));
  buildBushes(ctx.bushSpots ?? [], ctx);
  if (def.bigTree) landmarks.push(buildBigTree(def.bigTree, ctx));
  for (const [tx, tz, ts = 1] of def.trees ?? []) smallTree(tx, tz, ts, ctx);
  for (const [bx, bz, bs = 1] of def.bareTrees ?? []) bareTree(bx, bz, bs * 1.7, ctx); // big old oaks, like the PC game
  (def.lamps ?? []).forEach(([lx, lz], i) => landmarks.push(lampPost(lx, lz, ctx, i)));
  (def.cars ?? []).forEach((c, i) => landmarks.push(buildCar(c, ctx, i)));
  for (const [bx, bz, br] of def.benches ?? []) bench(ctx, bx, bz, br);
  for (const t of def.trampolines ?? []) (typeof t[0] === 'string' ? trampolineByHouse(t, ctx) : trampoline(t, ctx));
  // The snowcat works the longest road.
  const mainRoad = [...(def.roads ?? [])].sort((a, b) => Math.max(b.w, b.l) - Math.max(a.w, a.l))[0];
  const zoneVehicle = { brook: null, ridge: 'snowmobile', plaza: 'plow', market: 'plow', lake: null }[def.zone] ?? 'ratrak';
  if (zoneVehicle && mainRoad && Math.max(mainRoad.w, mainRoad.l) > 20) ratrak(mainRoad, ctx, zoneVehicle);
  if (def.zone === 'brook') zoneBrook(def, ctx, landmarks);
  if (def.zone === 'plaza') zonePlaza(def, ctx, landmarks);
  if (def.zone === 'market') zoneMarket(def, ctx, landmarks);
  if (def.zone === 'lake') zoneLake(def, ctx, landmarks);
  const coins = buildCoins(def.coins ?? [], ctx);
  buildDrifts(def.drifts ?? [], ctx);
  (def.rocks ?? []).forEach(([rx, rz, rs = 1], i) => rock(rx, rz, rs, ctx, i * 17 + 3));
  for (const f of def.fences ?? []) fence(f, ctx);
  forestRing(ctx, def);
  for (const lm of landmarks) root.add(lm.dots);
  let merchant = null;
  if (def.shopHouse) {
    const hi = def.houses.findIndex((h) => h.name === def.shopHouse);
    if (hi >= 0) merchant = buildShopHouse(ctx.doors[hi], def.townName ?? 'Bellflower', ctx);
  }
  const guide = def.guide ? buildGuide(def.guide, def.spawn, ctx) : null;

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

  /**
   * Fat-finger help: if the tap ray passes close to any target edge (before
   * whatever it actually hit), hook onto the closest point of that edge.
   */
  const _onRay = new THREE.Vector3(), _onSeg = new THREE.Vector3();
  function snapRay(ray, maxDist = Infinity) {
    let best = null, bd = Infinity;
    for (const lm of landmarks) {
      for (const [a, b] of lm.segments) {
        const d2 = ray.distanceSqToSegment(a, b, _onRay, _onSeg);
        const along = _onRay.distanceTo(ray.origin);
        if (along > maxDist + 0.6) continue;
        const tol = 0.25 + along * 0.025;
        if (d2 < tol * tol && d2 < bd) { bd = d2; best = _onSeg.clone(); }
      }
    }
    if (!best) return null;
    // Prefer a nearby corner so spans start/end cleanly.
    for (const q of corners) if (q.distanceToSquared(best) < 0.5 * 0.5) return q.clone();
    return best;
  }

  /** Nearest window sill within `radius`. */
  function nearestWindow(p, radius = 0.9) {
    let best = null;
    let bd = radius * radius;
    for (const s of ctx.windowSpots) {
      const d = s.pos.distanceToSquared(p);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  batchStatic(root);

  function update(dt, t) {
    for (const f of ctx.animators) f(dt, t);
  }

  return {
    root, surfaces, landmarks, colliders: ctx.colliders, snap, snapRay, nearestWindow, update, def,
    merchant, guide, doors: ctx.doors, coins, env: ctx.env, ropeObstacles: ctx.ropeObstacles,
    get ratrak() { return ctx.ratrak ?? null; }, drifts: ctx.drifts ?? [],
  };
}
