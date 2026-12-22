// Icicles modelled on the PC game reference (refs/ref-2, ref-3):
// - they grow in CLUSTERS of 2-5 with bare stretches of eave between,
// - each is a long thin rod (near-constant width, a bulge or two) that only
//   tapers to a needle in its last third, with a slight lean,
// - a cluster hangs from a shared frozen strip with a wavy lower edge,
// - pale white-blue ice, brighter at the root, glossy (Phong highlight),
// - lengths vary a lot: longest at the low corners of a gable, short and
//   dense on porch eaves.
// One merged mesh per call, so a whole house's icicles are one draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let _mat = null;
export function iceMaterial() {
  return (_mat ??= new THREE.MeshPhongMaterial({
    vertexColors: true, color: 0xffffff, emissive: 0x24366e, emissiveIntensity: 0.5,
    specular: 0x7080b0, shininess: 40, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
  }));
}

const ROOT = new THREE.Color(0xc2d4ff), TIP = new THREE.Color(0x5f84dc), BAND = new THREE.Color(0xb4c8fa);
const _c = new THREE.Color();

function paint(geo, y0, y1, a, b) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.clamp((y0 - p.getY(i)) / Math.max(1e-3, y0 - y1), 0, 1);
    _c.copy(a).lerp(b, t * t);
    col.set([_c.r, _c.g, _c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** One icicle hanging from (x, y, z), length L. */
function icicle(x, y, z, L, rnd) {
  const r = 0.045 + L * 0.05; // chunky, like the reference
  const bulge = 0.25 + rnd() * 0.3;
  // Straight rod most of the way, tapering only in the last third.
  const prof = [
    [r * 0.95, 0], [r, -0.05 * L], [r * 0.9, -bulge * L * 0.7], [r * (0.95 + rnd() * 0.1), -bulge * L],
    [r * 0.82, -0.68 * L], [r * 0.55, -0.83 * L], [r * 0.22, -0.95 * L], [0.002, -L],
  ].map(([px, py]) => new THREE.Vector2(px, py));
  const g = new THREE.LatheGeometry(prof, 5, rnd() * Math.PI);
  // Slight lean and a flattened cross-section, like real drips.
  const lean = (rnd() - 0.5) * 0.12, flat = 0.75 + rnd() * 0.25;
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = -p.getY(i) / L;
    p.setXYZ(i, p.getX(i) + lean * t * t * L * 0.3, p.getY(i), p.getZ(i) * flat);
  }
  g.computeVertexNormals();
  g.translate(x, y, z);
  paint(g, y, y - L, ROOT, TIP);
  g.deleteAttribute('uv');
  return g.toNonIndexed();
}

/** Frozen strip along p→q (wavy lower edge), facing `out`. */
function band(p, q, out, depth, rnd) {
  const n = 6, pos = [], idx = [];
  const along = new THREE.Vector3().subVectors(q, p);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const top = new THREE.Vector3().copy(p).addScaledVector(along, t).addScaledVector(out, 0.02);
    const dd = depth * (0.55 + 0.45 * Math.sin(t * Math.PI)) * (0.8 + rnd() * 0.4);
    pos.push(top.x, top.y + 0.02, top.z, top.x, top.y - dd, top.z);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const ny = g.toNonIndexed();
  paint(ny, p.y + 0.02, p.y - depth, BAND, ROOT);
  return ny;
}

/**
 * edges: [{ a: Vector3, b: Vector3, out: Vector3 (outward normal), maxLen,
 *           dense?: bool (short, packed), sparse?: bool (few, with long gaps: porch eaves),
 *           cornerBoost?: 'a' | 'b' | 'both' }]
 * Returns one Mesh (in the same local space as the edge points).
 */
export function buildIcicles(edges, rnd) {
  const parts = [];
  for (const e of edges) {
    const len = e.a.distanceTo(e.b);
    const dir = new THREE.Vector3().subVectors(e.b, e.a).normalize();
    const out = e.out ?? new THREE.Vector3(0, 0, 1);
    let s = 0.15 + rnd() * 0.3;
    while (s < len - 0.1) {
      const t = s / len;
      const n = e.dense ? 3 + Math.floor(rnd() * 3) : e.sparse ? 1 + Math.floor(rnd() * 3) : 3 + Math.floor(rnd() * 4);
      const gap = e.dense ? 0.09 : 0.1 + rnd() * 0.04; // packed: neighbours nearly touch
      const width = (n - 1) * gap;
      // Longer near the boosted corners (the low ends of a gable).
      const near = e.cornerBoost === 'a' ? 1 - t : e.cornerBoost === 'b' ? t : e.cornerBoost === 'both' ? Math.abs(t - 0.5) * 2 : 0.5;
      const main = e.maxLen * (0.55 + 0.45 * near) * (0.7 + rnd() * 0.4);
      const mainAt = Math.floor(rnd() * n);
      const start = new THREE.Vector3().copy(e.a).addScaledVector(dir, s);
      const end = start.clone().addScaledVector(dir, width);
      parts.push(band(start.clone().addScaledVector(dir, -0.04), end.clone().addScaledVector(dir, 0.04), out, 0.05 + main * 0.08, rnd));
      for (let i = 0; i < n; i++) {
        const pt = start.clone().addScaledVector(dir, i * gap).addScaledVector(out, 0.015 + rnd() * 0.02);
        const L = i === mainAt ? main : main * (0.35 + rnd() * 0.55) * (1 - Math.abs(i - mainAt) * 0.08);
        parts.push(icicle(pt.x, pt.y, pt.z, Math.max(0.08, L), rnd));
      }
      // Bare stretch until the next cluster.
      s += width + (e.dense ? 0.3 + rnd() * 0.5 : e.sparse ? 0.9 + rnd() * 1.2 : 0.45 + rnd() * 0.9);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts, false), iceMaterial());
  mesh.renderOrder = 2;
  return mesh;
}
