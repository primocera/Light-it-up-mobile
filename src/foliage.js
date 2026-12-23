import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Foliage modelled on the PC game (refs/ref-1..3): pines with ragged drooping
// boughs dusted in snow, leafy frosted shrubs, and big bare trees with a few
// fat limbs curling up to a point. Every builder returns ONE vertex-coloured,
// non-indexed geometry (position / normal / color), height ~1, so a whole
// forest stays a single InstancedMesh. Normals are authored by hand, softer
// than the real surface, which gives the painted look without extra triangles.
// ---------------------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mix = (a, b, t) => new THREE.Color().lerpColors(a, b, THREE.MathUtils.clamp(t, 0, 1));

class Soup {
  constructor() { this.p = []; this.n = []; this.c = []; }
  /** Each vertex is { p, n, c }. Counter-clockwise from the outside. */
  tri(a, b, c) {
    for (const v of [a, b, c]) {
      this.p.push(v.p.x, v.p.y, v.p.z);
      this.n.push(v.n.x, v.n.y, v.n.z);
      this.c.push(v.c.r, v.c.g, v.c.b);
    }
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

const SNOW = new THREE.Color(0xf1f0ff);
const FROST = new THREE.Color(0xc4c3e2); // snow on needles: a shade under the open snow
const BARK = new THREE.Color(0x3b2f36);

/**
 * Snowy pine. `tiers` skirts of boughs, each `boughs` wide: green where the
 * skirt tucks under the one above, snow along the back of every bough, and a
 * ragged fringe of drooping tips.
 */
export function pineBoughGeometry(seed = 11, { tiers = 8, boughs = 7 } = {}) {
  const rnd = rng(seed);
  const s = new Soup();
  const deep = new THREE.Color(0x16342f), green = new THREE.Color(0x2f5e4e);

  // Trunk and a dark core, so gaps between the boughs never show daylight.
  const cone = (r0, y0, r1, y1, seg, col) => {
    for (let i = 0; i < seg; i++) {
      const v = (k, r, y) => {
        const a = (k / seg) * Math.PI * 2;
        return { p: V(Math.cos(a) * r, y, Math.sin(a) * r), n: V(Math.cos(a), 0.3, Math.sin(a)).normalize(), c: col };
      };
      s.quad(v(i + 1, r0, y0), v(i, r0, y0), v(i, r1, y1), v(i + 1, r1, y1));
    }
  };
  cone(0.021, 0, 0.016, 0.14, 6, BARK);
  cone(0.125, 0.1, 0.004, 0.95, 7, deep);

  const seg = boughs * 2; // even = bough tip, odd = notch between boughs
  for (let t = 0; t < tiers; t++) {
    const u = t / (tiers - 1);
    const R = 0.262 * Math.pow(1 - u, 0.9) + 0.024;
    const yTop = 0.19 + u * 0.8;
    const drop = 0.118 - u * 0.03;
    const spin = rnd() * Math.PI * 2;
    // Per-bough wobble, so no two tips line up.
    const w = Array.from({ length: seg }, (_, k) => (k % 2 ? 0.66 + rnd() * 0.1 : 0.94 + rnd() * 0.2));
    const dip = Array.from({ length: seg }, (_, k) => (k % 2 ? -0.02 : 0.012 + rnd() * 0.022));
    const dust = Array.from({ length: seg }, () => rnd());
    const at = (k, row) => {
      k = ((k % seg) + seg) % seg;
      const a = spin + (k / seg) * Math.PI * 2;
      const tip = k % 2 === 0;
      const r = R * [0.1, tip ? 0.62 : 0.54, w[k]][row];
      const y = yTop - drop * [0, tip ? 0.42 : 0.56, 1][row] - (row === 2 ? dip[k] * (1 - u * 0.6) : 0);
      const c = row === 0 ? mix(deep, green, 0.5)
        : row === 1 ? mix(green, SNOW, tip ? dust[k] * 0.16 : 0)
          : mix(green, FROST, tip ? 0.55 + dust[k] * 0.45 : 0.12);
      return { p: V(Math.cos(a) * r, y, Math.sin(a) * r), n: V(Math.cos(a) * 0.75, 0.7, Math.sin(a) * 0.75).normalize(), c };
    };
    for (let k = 0; k < seg; k++) {
      s.tri(at(k, 0), at(k + 1, 1), at(k, 1));
      s.quad(at(k + 1, 1), at(k + 1, 2), at(k, 2), at(k, 1));
    }
  }
  return s.geometry();
}

/** Frosted shrub (height ~1): a rounded mass covered in pale leaves, green showing deep inside. */
export function frostBushGeometry(seed = 77, leaves = 700) {
  const rnd = rng(seed);
  const s = new Soup();
  const inner = new THREE.Color(0x7f957c), cream = new THREE.Color(0xf6f4e6);
  const blobs = [[0, 0.42, 0, 0.42], [0.24, 0.36, 0.08, 0.32], [-0.24, 0.38, -0.05, 0.33], [0.04, 0.34, -0.24, 0.31], [-0.03, 0.34, 0.25, 0.31], [0.06, 0.66, 0.02, 0.28]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r * 0.84, 1);
    const p = g.attributes.position;
    const vert = (i) => {
      const n = V(p.getX(i), p.getY(i), p.getZ(i));
      const c = mix(inner, cream, 0.35 + n.y / r * 0.35);
      return { p: V(n.x + x, Math.max(0, n.y + y), n.z + z), n: n.clone().normalize(), c };
    };
    for (let i = 0; i < p.count; i += 3) s.tri(vert(i), vert(i + 1), vert(i + 2));
  }
  const up = V(0, 1, 0);
  for (let i = 0; i < leaves; i++) {
    const [x, y, z, r] = blobs[i % blobs.length];
    const n = V(rnd() * 2 - 1, rnd() * 1.5 - 0.5, rnd() * 2 - 1).normalize();
    const base = n.clone().multiplyScalar(r * (0.84 + rnd() * 0.14)).add(V(x, y, z));
    if (base.y < 0.03) continue;
    // Skip leaves buried inside a neighbouring blob.
    if (blobs.some(([bx, by, bz, br]) => base.distanceTo(V(bx, by, bz)) < br * 0.8)) continue;
    // A pointed leaf lying on the surface, its tip lifting away from it.
    const side = V(0, 0, 0).crossVectors(n, up).normalize().applyAxisAngle(n, rnd() * Math.PI * 2);
    const along = V(0, 0, 0).crossVectors(n, side).normalize();
    const L = 0.085 + rnd() * 0.06, W = L * 0.4;
    const lift = 0.2 + rnd() * 0.4;
    const c0 = mix(inner, cream, 0.35 + rnd() * 0.3), c1 = mix(inner, cream, 0.8 + rnd() * 0.3);
    const nn = n.clone().add(V(0, 0.35, 0)).normalize();
    const v = (a, b, h, c) => ({ p: base.clone().addScaledVector(along, a).addScaledVector(side, b).addScaledVector(n, h), n: nn, c });
    const a = v(0, 0, 0, c0), l = v(L * 0.5, -W, L * lift * 0.5, c1), m = v(L, 0, L * lift, c1), q = v(L * 0.5, W, L * lift * 0.5, c1);
    s.tri(a, l, m); s.tri(a, m, q);
  }
  return s.geometry();
}

/** Big bare tree: a fat leaning trunk and a few thick limbs that curl upward to a point. */
export function curlyTreeGeometry(seed = 5) {
  const rnd = rng(seed);
  const s = new Soup();
  const light = new THREE.Color(0x5b4a50);
  const tube = (pts, r0, r1, seg, rows, snowy) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const fr = curve.computeFrenetFrames(rows, false);
    const ring = (i, k) => {
      const t = i / rows, a = (k / seg) * Math.PI * 2;
      const n = fr.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
      // Snow settles only where the limb really faces the sky.
      const c = snowy && n.y > 0.72 ? SNOW : mix(BARK, light, n.y * 0.5 + 0.3);
      return { p: curve.getPoint(t).addScaledVector(n, r), n, c };
    };
    for (let i = 0; i < rows; i++) for (let k = 0; k < seg; k++) s.quad(ring(i, k), ring(i, k + 1), ring(i + 1, k + 1), ring(i + 1, k));
    return curve;
  };
  // Flared foot, then the trunk.
  tube([V(0, -0.02, 0), V(0, 0.03, 0), V(0.004, 0.09, 0)], 0.098, 0.056, 10, 3, false);
  const trunk = tube([V(0, 0.05, 0), V(0.012, 0.25, 0.008), V(-0.014, 0.46, -0.01), V(0.02, 0.7, 0.012), V(-0.01, 0.97, 0.03)], 0.06, 0.007, 10, 12, false);
  const limbs = 6;
  for (let i = 0; i < limbs; i++) {
    const t = 0.32 + (i / (limbs - 1)) * 0.42;
    const a = i * 2.4 + rnd() * 0.5;
    const from = trunk.getPoint(t);
    const L = 0.36 - i * 0.03 + rnd() * 0.05;
    const dir = V(Math.cos(a), 0, Math.sin(a)), sway = V(-dir.z, 0, dir.x).multiplyScalar((rnd() - 0.5) * 0.14);
    const pt = (out, h, sw) => from.clone().addScaledVector(dir, out * L).addScaledVector(sway, sw).add(V(0, h * L, 0));
    // Out, a slight dip, then the elbow sweeps up.
    const r = 0.034 - i * 0.003;
    const limb = tube([pt(0, 0, 0), pt(0.4, 0.1, 0.4), pt(0.75, 0.28, 1), pt(0.92, 0.7, 0.6), pt(0.86, 1.15, 0)], r, 0.004, 7, 9, true);
    // One or two twigs off the elbow.
    for (let k = 0; k < (i < 4 ? 2 : 1); k++) {
      const f = limb.getPoint(0.42 + k * 0.22);
      const b = a + (k ? -0.9 : 0.9) + (rnd() - 0.5) * 0.4;
      const d = V(Math.cos(b), 0, Math.sin(b));
      const l = L * (0.42 - k * 0.08);
      tube([f, f.clone().addScaledVector(d, l * 0.55).add(V(0, l * 0.2, 0)), f.clone().addScaledVector(d, l * 0.85).add(V(0, l * 0.85, 0))], r * 0.5, 0.003, 5, 5, true);
    }
  }
  return s.geometry();
}
