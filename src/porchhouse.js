// Porch house, rebuilt from the PC game reference shots (refs/ref-3, ref-2):
// a tall front-facing gable over two storeys of dark navy planks, a heavy snow
// blanket with rounded overhanging lips, long icicles on every edge, brass
// porthole windows upstairs, and a raised full-width porch (thick posts, red
// beam, railings, lattice skirt, steps), with frosted bushes, brick gate
// pillars and snow drifted against the walls.
//
// Static parts are merged per material, so the whole house is ~15 draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundGlow } from './util.js';
import { buildIcicles } from './icicles.js';

const _o = new THREE.Object3D();

/** Long horizontal boards, no end joints (the reference siding), white so the material tints it. */
let _boards = null;
function boardsTexture() {
  if (_boards) return _boards;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const rows = 8, rh = c.height / rows;
  for (let i = 0; i < rows; i++) {
    const y = i * rh;
    const v = 200 + ((i * 37) % 5) * 9;
    const grad = g.createLinearGradient(0, y, 0, y + rh);
    grad.addColorStop(0, `rgb(${v + 30},${v + 30},${v + 30})`); // lit top edge of the board
    grad.addColorStop(0.25, `rgb(${v},${v},${v})`);
    grad.addColorStop(1, `rgb(${v - 40},${v - 40},${v - 40})`);
    g.fillStyle = grad;
    g.fillRect(0, y, c.width, rh);
    g.fillStyle = 'rgba(0,0,0,0.55)'; // shadow line under each board
    g.fillRect(0, y + rh - 2, c.width, 2);
    for (let k = 0; k < 10; k++) { // faint grain
      g.fillStyle = `rgba(0,0,0,${0.04 + (k % 3) * 0.02})`;
      g.fillRect((k * 23) % 64, y + 3 + ((k * 7) % (rh - 6)), 12 + (k % 4) * 6, 1);
    }
  }
  _boards = new THREE.CanvasTexture(c);
  _boards.wrapS = _boards.wrapT = THREE.RepeatWrapping;
  _boards.colorSpace = THREE.SRGBColorSpace;
  _boards.anisotropy = 4;
  return _boards;
}

/** Collects geometry per material and merges it into one mesh each. */
class Batch {
  constructor() { this.lists = new Map(); }
  add(mat, geo, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _o.position.set(px, py, pz);
    _o.rotation.set(rx, ry, rz);
    _o.scale.set(sx, sy, sz);
    _o.updateMatrix();
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(_o.matrix);
    if (!this.lists.has(mat)) this.lists.set(mat, []);
    this.lists.get(mat).push(g);
    return g;
  }
  build(parent, { shadow = true, surfaces = null } = {}) {
    for (const [mat, list] of this.lists) {
      const needUV = !!mat.map, needColor = !!mat.vertexColors;
      for (const g of list) {
        for (const n of Object.keys(g.attributes)) {
          if (n === 'position' || n === 'normal' || (n === 'uv' && needUV) || (n === 'color' && needColor)) continue;
          g.deleteAttribute(n);
        }
        if (needUV && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      const m = new THREE.Mesh(mergeGeometries(list, false), mat);
      m.castShadow = shadow;
      m.receiveShadow = true;
      parent.add(m);
      if (surfaces) surfaces.push(m);
    }
  }
}

/** Box with UVs in metres / unit, so plank and brick textures keep their scale. */
function uvBox(w, h, d, unit) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const su = ax > 0.5 ? d : w, sv = ay > 0.5 ? d : h;
    uv.setXY(i, (uv.getX(i) * su) / unit, (uv.getY(i) * sv) / unit);
  }
  return g;
}

/** Lumpy white bush: a cluster of soft blobs, sage underneath, frosted on top. */
function frostedBush(rnd, w = 1.6) {
  const parts = [];
  const n = 9 + Math.floor(rnd() * 5);
  for (let i = 0; i < n; i++) {
    const r = 0.22 + rnd() * 0.2;
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const j = 0.85 + rnd() * 0.3;
      p.setXYZ(k, p.getX(k) * j * 1.15, p.getY(k) * j * 0.7, p.getZ(k) * j);
    }
    g.translate((rnd() - 0.5) * w, r * 0.55 + rnd() * 0.3, (rnd() - 0.5) * 0.8);
    parts.push(g);
  }
  const m = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }), false);
  // Keep the blobs' own spherical normals: soft shading, no facets.
  const p = m.attributes.position, col = new Float32Array(p.count * 3);
  const lo = new THREE.Color(0x7f948a), hi = new THREE.Color(0xf4f6fa), c = new THREE.Color();
  for (let k = 0; k < p.count; k++) {
    c.copy(lo).lerp(hi, THREE.MathUtils.clamp(0.25 + p.getY(k) * 1.1 + (Math.sin(k * 12.9898) * 0.5 + 0.5) * 0.25, 0, 1)); // speckled frost
    col.set([c.r, c.g, c.b], k * 3);
  }
  m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return m;
}

/**
 * def: { name, x, z, face:[x,z] | rot, w = 10.5, d = 8, path = 4.2, color, reward }
 * lib: helpers from town.js ({ Landmark, textures, mulberry }).
 */
export function buildPorchHouse(def, ctx, lib) {
  const { root, surfaces, animators, colliders, windowSpots, mats } = ctx;
  const { Landmark, textures, mulberry } = lib;
  const { x, z, w = 10.5, d = 8 } = def; // about as wide as it is tall, like the reference
  const rot = def.face ? Math.atan2(def.face[0] - x, def.face[1] - z) : def.rot ?? 0;
  const tx = textures();
  const rnd = mulberry(Math.round(x * 31 + z * 17) + 5);

  const h = 5.0; // two storeys
  const o = 0.55, of = 0.6; // side / front overhang
  const E = w / 2 + o, zR = d / 2 + of; // eave line, rake line
  const rh = E * 0.8; // steep gable (~39°)
  const L = Math.hypot(E, rh), a = Math.atan2(rh, E);
  const pw = w + 0.5, pd = 2.7, deckY = 0.62, ph = 3.15; // porch
  const zf = d / 2 + pd; // porch front
  const doorX = w * 0.24;

  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  root.add(g);

  // --- Materials ---------------------------------------------------------
  const sidingColor = new THREE.Color(def.color ?? 0x8c7f86).lerp(new THREE.Color(0x26305a), 0.82);
  const siding = new THREE.MeshLambertMaterial({ color: sidingColor, map: boardsTexture(), side: THREE.DoubleSide });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2a2228 });
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3530 });
  const red = new THREE.MeshLambertMaterial({ color: 0x8e2f2c });
  const brass = new THREE.MeshLambertMaterial({ color: 0xb48a46, emissive: 0x2a1a08, emissiveIntensity: 0.4 });
  const brick = new THREE.MeshLambertMaterial({ color: 0x7c4034, map: tx.bricks });
  const lattice = new THREE.MeshLambertMaterial({ color: 0x5a4640 });
  const roofDark = new THREE.MeshLambertMaterial({ color: 0x2c3046 });
  const bushMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const winMat = new THREE.MeshLambertMaterial({ color: 0x1c2136, emissive: 0xffa94d, emissiveIntensity: 0 });

  const solid = new Batch(); // things you can stand on / hit
  const deco = new Batch(); // trims and small parts
  const V = (px, py, pz) => new THREE.Vector3(px, py, pz);

  // --- Body --------------------------------------------------------------
  solid.add(siding, uvBox(w, h, d, 1.6), 0, h / 2, 0);
  solid.add(mats.stone, new THREE.BoxGeometry(w + 0.16, 0.5, d + 0.16), 0, 0.25, 0);
  // Gable walls (pentagon under the roof line), front and back.
  const gh = rh * (o / E); // roof height above the wall corner
  const pent = new THREE.Shape();
  pent.moveTo(-w / 2, 0); pent.lineTo(w / 2, 0); pent.lineTo(w / 2, gh + 0.02); pent.lineTo(0, rh); pent.lineTo(-w / 2, gh + 0.02); pent.closePath();
  const pentGeo = new THREE.ShapeGeometry(pent);
  { const uv = pentGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.6, uv.getY(i) / 1.6); }
  solid.add(siding, pentGeo, 0, h, d / 2);
  solid.add(siding, pentGeo, 0, h, -d / 2, 0, Math.PI, 0);
  // Corner boards.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) deco.add(dark, new THREE.BoxGeometry(0.16, h, 0.16), sx * (w / 2 + 0.02), h / 2, sz * (d / 2 + 0.02));
  // Belt board between the storeys.
  deco.add(dark, new THREE.BoxGeometry(w + 0.1, 0.14, 0.08), 0, 3.05, d / 2 + 0.04);

  // --- Roof --------------------------------------------------------------
  for (const s of [-1, 1]) {
    const nx = s * Math.sin(a), ny = Math.cos(a);
    const cx = (s * E) / 2, cy = h + rh / 2;
    solid.add(roofDark, new THREE.BoxGeometry(L + 0.1, 0.2, 2 * zR), cx + nx * 0.1, cy + ny * 0.1, 0, 0, 0, -s * a);
    // Thick snow blanket, slightly short of the eave so the dark roof edge shows.
    solid.add(mats.roofSnow, new THREE.BoxGeometry(L - 0.15, 0.34, 2 * zR - 0.06), cx - s * 0.06 + nx * 0.36, cy + 0.05 + ny * 0.36, 0, 0, 0, -s * a);
    // Rounded snow lip along the eave, drooping over the edge.
    const lip = new THREE.CapsuleGeometry(0.2, 2 * zR - 0.3, 4, 10).rotateX(Math.PI / 2);
    deco.add(mats.roofSnow, lip, s * (E - 0.12), h + 0.26, 0, 0, 0, 0, 1, 0.85, 1);
    // Rounded lips along the front and back rakes.
    for (const sz of [-1, 1]) {
      const rake = new THREE.CapsuleGeometry(0.17, L - 0.3, 4, 10).rotateZ(Math.PI / 2);
      deco.add(mats.roofSnow, rake, cx + nx * 0.42, cy + ny * 0.42, sz * (zR - 0.08), 0, 0, -s * a);
      // Dark barge board under the rake.
      deco.add(dark, new THREE.BoxGeometry(L + 0.05, 0.26, 0.1), cx - nx * 0.02, cy - ny * 0.02, sz * (zR + 0.03), 0, 0, -s * a);
    }
    // Fascia under the eave.
    deco.add(dark, new THREE.BoxGeometry(0.12, 0.26, 2 * zR), s * (E + 0.02), h + 0.02, 0);
  }
  // Snow roll on the ridge.
  deco.add(mats.roofSnow, new THREE.CapsuleGeometry(0.22, 2 * zR - 0.3, 4, 10).rotateX(Math.PI / 2), 0, h + rh + 0.42, 0, 0, 0, 0, 1.25, 0.8, 1);

  // --- Chimney (outside the right wall) ------------------------------------
  const chH = h + rh * 0.55 + 1.2, chZ = -d * 0.18;
  solid.add(brick, uvBox(0.9, chH, 1.0, 0.8), w / 2 + 0.45, chH / 2, chZ);
  deco.add(mats.stone, new THREE.BoxGeometry(1.1, 0.16, 1.2), w / 2 + 0.45, chH + 0.08, chZ);
  deco.add(mats.roofSnow, new THREE.CapsuleGeometry(0.42, 0.3, 4, 8).rotateZ(Math.PI / 2), w / 2 + 0.45, chH + 0.24, chZ, 0, 0, 0, 1, 0.45, 1.25);

  // --- Windows -------------------------------------------------------------
  const glass = new Batch();
  const localSpots = [];
  const sill = (px, py, pz, ry, ww) => {
    deco.add(mats.roofSnow, new THREE.BoxGeometry(ww + 0.3, 0.1, 0.24), px + Math.sin(ry) * 0.1, py, pz + Math.cos(ry) * 0.1, 0, ry, 0);
    localSpots.push({ pos: V(px + Math.sin(ry) * 0.2, py + 0.05, pz + Math.cos(ry) * 0.2), normal: V(Math.sin(ry), 0, Math.cos(ry)) });
  };
  // Rectangular window with frame, cross mullions and a snowy sill. (px,pz) on the wall, ry = outward facing.
  const rectWin = (px, py, pz, ry, ww = 1.0, wh = 1.35) => {
    const nx = Math.sin(ry), nz = Math.cos(ry);
    glass.add(winMat, new THREE.PlaneGeometry(ww, wh), px + nx * 0.01, py, pz + nz * 0.01, 0, ry, 0);
    const f = (bw, bh, ox, oy) => deco.add(wood, new THREE.BoxGeometry(bw, bh, 0.08), px + nx * 0.04 + Math.cos(ry) * ox, py + oy, pz + nz * 0.04 - Math.sin(ry) * ox, 0, ry, 0);
    f(ww + 0.22, 0.1, 0, wh / 2 + 0.05); f(ww + 0.22, 0.1, 0, -wh / 2 - 0.05);
    f(0.1, wh + 0.2, ww / 2 + 0.06, 0); f(0.1, wh + 0.2, -ww / 2 - 0.06, 0);
    f(0.05, wh, 0, 0); f(ww, 0.05, 0, wh * 0.15);
    sill(px, py - wh / 2 - 0.1, pz, ry, ww);
  };
  // Brass porthole windows across the upper front, like the reference.
  for (const px of [-w * 0.3, 0, w * 0.3]) {
    const py = 4.35, pz = d / 2;
    glass.add(winMat, new THREE.CircleGeometry(0.24, 18), px, py, pz + 0.012);
    deco.add(brass, new THREE.TorusGeometry(0.27, 0.06, 6, 20), px, py, pz + 0.05);
    localSpots.push({ pos: V(px, py - 0.45, pz + 0.2), normal: V(0, 0, 1) });
  }
  // Small round vent high in the gable.
  glass.add(winMat, new THREE.CircleGeometry(0.28, 16), 0, h + rh * 0.45, d / 2 + 0.012);
  deco.add(dark, new THREE.TorusGeometry(0.3, 0.06, 6, 18), 0, h + rh * 0.45, d / 2 + 0.04);
  // Ground floor front, under the porch: arched window, a double window, and the door.
  {
    const ax = -w * 0.28, ay = 1.75, aw = 1.5, ah = 1.3;
    const arch = new THREE.Shape();
    arch.moveTo(-aw / 2, -ah / 2); arch.lineTo(aw / 2, -ah / 2); arch.lineTo(aw / 2, ah / 2);
    arch.absarc(0, ah / 2, aw / 2, 0, Math.PI, false); arch.lineTo(-aw / 2, -ah / 2);
    glass.add(winMat, new THREE.ShapeGeometry(arch, 12), ax, ay, d / 2 + 0.012);
    deco.add(wood, new THREE.TorusGeometry(aw / 2 + 0.05, 0.06, 6, 16, Math.PI), ax, ay + ah / 2, d / 2 + 0.04);
    for (const sx of [-1, 1]) deco.add(wood, new THREE.BoxGeometry(0.1, ah, 0.08), ax + sx * (aw / 2 + 0.05), ay, d / 2 + 0.04);
    for (const k of [-1, 0, 1]) deco.add(wood, new THREE.BoxGeometry(0.05, ah + aw / 2 * (k ? 0.75 : 1), 0.05), ax + k * aw / 3.2, ay + (k ? 0.15 : 0.32), d / 2 + 0.04);
    deco.add(wood, new THREE.BoxGeometry(aw + 0.2, 0.1, 0.08), ax, ay - ah / 2 - 0.05, d / 2 + 0.04);
    rectWin(-w * 0.02, 1.8, d / 2, 0, 0.9, 1.4);
    // Door with a glass panel and a sidelight.
    deco.add(new THREE.MeshLambertMaterial({ color: 0x3a2622 }), new THREE.BoxGeometry(1.05, 2.15, 0.06), doorX, deckY + 1.07, d / 2 + 0.02);
    glass.add(winMat, new THREE.PlaneGeometry(0.6, 0.9), doorX, deckY + 1.5, d / 2 + 0.06);
    glass.add(winMat, new THREE.PlaneGeometry(0.35, 1.8), doorX + 0.85, deckY + 1.05, d / 2 + 0.012);
    for (const sx of [-0.6, 0.6, 1.1]) deco.add(wood, new THREE.BoxGeometry(0.1, 2.3, 0.08), doorX + sx, deckY + 1.13, d / 2 + 0.04);
    deco.add(wood, new THREE.BoxGeometry(1.9, 0.12, 0.1), doorX + 0.25, deckY + 2.3, d / 2 + 0.04);
  }
  // Sides and back: two windows per storey.
  for (const s of [-1, 1]) {
    for (const lz of [-d * 0.22, d * 0.22]) {
      if (s > 0 && Math.abs(lz - chZ) < 1) continue; // chimney side
      rectWin(s * (w / 2 + 0.005), 1.6, lz, s * Math.PI / 2);
      rectWin(s * (w / 2 + 0.005), 3.95, lz, s * Math.PI / 2);
    }
  }
  for (const lx of [-w * 0.25, w * 0.25]) { rectWin(lx, 1.6, -d / 2 - 0.005, Math.PI); rectWin(lx, 3.95, -d / 2 - 0.005, Math.PI); }

  // --- Porch ---------------------------------------------------------------
  solid.add(wood, new THREE.BoxGeometry(pw, 0.14, pd), 0, deckY - 0.07, d / 2 + pd / 2);
  // Skirt with diagonal lattice.
  const skH = deckY - 0.14;
  deco.add(dark, new THREE.BoxGeometry(pw, skH, 0.05), 0, skH / 2, zf - 0.04);
  for (const sx of [-1, 1]) deco.add(dark, new THREE.BoxGeometry(0.05, skH, pd), sx * (pw / 2 - 0.03), skH / 2, d / 2 + pd / 2);
  for (let lx = -pw / 2 + 0.25; lx < pw / 2 - 0.2; lx += 0.3) {
    for (const k of [-1, 1]) deco.add(lattice, new THREE.BoxGeometry(0.05, skH * 1.3, 0.03), lx, skH / 2, zf, 0, 0, k * Math.PI / 4);
  }
  // Steps up to the door, snow on the treads.
  const stepW = 1.9, nSteps = 3, rise = deckY / nSteps, run = 0.36;
  for (let i = 0; i < nSteps - 1; i++) {
    const sz = zf + run * (nSteps - 1 - i) - run / 2;
    solid.add(wood, new THREE.BoxGeometry(stepW, rise * (i + 1), run), doorX, (rise * (i + 1)) / 2, sz);
    deco.add(mats.roofSnow, new THREE.BoxGeometry(stepW - 0.1, 0.05, run - 0.04), doorX, rise * (i + 1) + 0.02, sz);
  }
  // Thick posts with bases and caps.
  const posts = [-pw / 2 + 0.2, -pw / 6, doorX - stepW / 2 - 0.15, doorX + stepW / 2 + 0.15, pw / 2 - 0.2];
  const postH = ph - deckY;
  for (const px of posts) {
    solid.add(dark, new THREE.BoxGeometry(0.28, postH, 0.28), px, deckY + postH / 2, zf - 0.2);
    deco.add(dark, new THREE.BoxGeometry(0.38, 0.22, 0.38), px, deckY + 0.11, zf - 0.2);
  }
  // Red beam under the porch roof (where lights hang).
  deco.add(red, new THREE.BoxGeometry(pw + 0.1, 0.28, 0.24), 0, ph - 0.12, zf - 0.2);
  // Railings between posts, open at the steps.
  const railY = deckY + 0.85;
  for (let i = 0; i < posts.length - 1; i++) {
    const x0 = posts[i] + 0.14, x1 = posts[i + 1] - 0.14;
    if (x0 < doorX && x1 > doorX) continue; // steps gap
    const cx = (x0 + x1) / 2, len = x1 - x0;
    deco.add(dark, new THREE.BoxGeometry(len, 0.09, 0.12), cx, railY, zf - 0.2);
    deco.add(dark, new THREE.BoxGeometry(len, 0.07, 0.08), cx, deckY + 0.12, zf - 0.2);
    deco.add(mats.roofSnow, new THREE.CapsuleGeometry(0.06, len - 0.1, 3, 6).rotateZ(Math.PI / 2), cx, railY + 0.08, zf - 0.2, 0, 0, 0, 1, 0.8, 1.3);
    const nb = Math.floor(len / 0.2);
    for (let b = 1; b < nb; b++) deco.add(dark, new THREE.BoxGeometry(0.05, 0.72, 0.05), x0 + (b / nb) * len, deckY + 0.48, zf - 0.2);
  }
  // Porch roof: shallow lean-to with a thick snow blanket and a rounded front lip.
  const pr = pd + 0.45, pt = Math.atan2(0.4, pr), pl = Math.hypot(pr, 0.4);
  solid.add(roofDark, new THREE.BoxGeometry(pw + 0.6, 0.14, pl), 0, ph + 0.2, d / 2 + pr / 2, pt);
  solid.add(mats.roofSnow, new THREE.BoxGeometry(pw + 0.5, 0.26, pl - 0.1), 0, ph + 0.39, d / 2 + pr / 2 - 0.04, pt);
  deco.add(mats.roofSnow, new THREE.CapsuleGeometry(0.17, pw + 0.3, 4, 10).rotateZ(Math.PI / 2), 0, ph + 0.18, d / 2 + pr - 0.05, 0, 0, 0, 1, 0.9, 1.2);
  deco.add(dark, new THREE.BoxGeometry(pw + 0.6, 0.22, 0.1), 0, ph + 0.05, d / 2 + pr + 0.02);

  // --- Icicles: clusters like the reference (see icicles.js) ---------------
  {
    const edges = [];
    for (const sz of [-1, 1]) {
      const zz = sz * (zR + 0.03), out = V(0, 0, sz);
      // Hang from the barge board, following the slope; longest at the low corners.
      edges.push({ a: V(-E + 0.05, h + 0.02, zz), b: V(-0.5, h + rh * 0.88, zz), out, maxLen: 1.5, cornerBoost: 'a' });
      edges.push({ a: V(0.5, h + rh * 0.88, zz), b: V(E - 0.05, h + 0.02, zz), out, maxLen: 1.5, cornerBoost: 'b' });
    }
    for (const sx of [-1, 1]) edges.push({ a: V(sx * (E + 0.05), h - 0.06, -zR + 0.1), b: V(sx * (E + 0.05), h - 0.06, zR - 0.1), out: V(sx, 0, 0), maxLen: 1.2, cornerBoost: 'both' });
    edges.push({ a: V(-pw / 2 - 0.2, ph - 0.04, d / 2 + pr + 0.08), b: V(pw / 2 + 0.2, ph - 0.04, d / 2 + pr + 0.08), out: V(0, 0, 1), maxLen: 0.85, sparse: true });
    g.add(buildIcicles(edges, rnd));
  }

  // --- Yard: drifts against the walls, frosted bushes, brick gate pillars --
  {
    const blob = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const drift = (px, pz, r, ry = 0) => solid.add(mats.snow, blob, px, 0, pz, 0, ry, 0, r * (1.3 + rnd() * 0.5), r * (0.4 + rnd() * 0.15), r);
    for (let lz = -d / 2; lz <= d / 2; lz += 1.3) for (const s of [-1, 1]) drift(s * (w / 2 + 0.1), lz + rnd() * 0.4, 0.7 + rnd() * 0.3, Math.PI / 2);
    for (let lx = -w / 2; lx <= w / 2; lx += 1.3) drift(lx + rnd() * 0.4, -d / 2 - 0.1, 0.7 + rnd() * 0.3);
    for (let lx = -pw / 2; lx <= pw / 2; lx += 1.1) if (Math.abs(lx - doorX) > stepW / 2 + 0.3) drift(lx, zf + 0.1, 0.55 + rnd() * 0.25);
    // Bushes along the porch, both sides of the steps.
    for (let lx = -pw / 2 + 0.6; lx < pw / 2; lx += 1.5) {
      if (Math.abs(lx - doorX) < stepW / 2 + 0.7) continue;
      solid.add(bushMat, frostedBush(rnd, 1.3), lx + (rnd() - 0.5) * 0.3, 0, zf + 0.75, 0, rnd() * 6, 0);
    }
    // Shovelled path from the steps to a pair of brick gate pillars.
    const pathL = def.path ?? 4.2; // front path length (to the gate pillars)
    deco.add(mats.path, new THREE.PlaneGeometry(1.7, pathL).rotateX(-Math.PI / 2), doorX, 0.025, zf + run * 2 + pathL / 2);
    for (const sx of [-1, 1]) {
      const px = doorX + sx * 1.35, pz = zf + run * 2 + pathL;
      solid.add(brick, uvBox(0.6, 1.05, 0.6, 0.7), px, 0.52, pz);
      deco.add(mats.stone, new THREE.BoxGeometry(0.76, 0.12, 0.76), px, 1.1, pz);
      deco.add(mats.roofSnow, new THREE.CapsuleGeometry(0.3, 0.12, 4, 8), px, 1.2, pz, 0, 0, 0, 1.15, 0.45, 1.15);
      solid.add(bushMat, frostedBush(rnd, 2.2), px + sx * 1.7, 0, pz - 0.1, 0, rnd() * 6, 0);
    }
  }

  solid.build(g, { surfaces });
  deco.build(g);
  glass.build(g, { shadow: false });

  const glow = groundGlow(0xffa14a, Math.max(w, d) * 2.4, 0);
  g.add(glow);

  // --- Gameplay hooks (same contract as buildHouse) -------------------------
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const W = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  colliders.push({ type: 'box', x, z, rot, hw: w / 2 + 0.1, hd: d / 2 + 0.1, top: h, roof: { type: 'gableZ', E, halfD: zR, h: h + 0.5, rh } });
  { const [cx, cz] = W(0, d / 2 + pd / 2); colliders.push({ type: 'box', x: cx, z: cz, rot, hw: pw / 2, hd: pd / 2, top: deckY }); }
  for (let i = 0; i < nSteps - 1; i++) {
    const [cx, cz] = W(doorX, zf + run * (nSteps - 1 - i) - run / 2);
    colliders.push({ type: 'box', x: cx, z: cz, rot, hw: stepW / 2, hd: run / 2, top: rise * (i + 1) });
  }
  { const [cx, cz] = W(0, d / 2 + pr / 2); colliders.push({ type: 'box', x: cx, z: cz, rot, hw: pw / 2 + 0.3, hd: pr / 2, noblock: true, roof: { type: 'lean', y0: ph + 0.62, y1: ph + 0.24 } }); }
  { const [cx, cz] = W(w / 2 + 0.45, chZ); colliders.push({ type: 'box', x: cx, z: cz, rot, hw: 0.5, hd: 0.55, top: chH + 0.3 }); }
  for (const sx of [-1, 1]) { const [cx, cz] = W(doorX + sx * 1.35, zf + run * 2 + (def.path ?? 4.2)); colliders.push({ type: 'circle', x: cx, z: cz, r: 0.4, top: 1.25 }); }
  (ctx.houseInfo ??= []).push({ name: def.name, x, z, rot, w, d, h, E, halfD: zR, rh, roofAt: (lx) => h + 0.5 + rh * (1 - Math.abs(lx) / E) });

  // Strand targets: front & back rakes, both side eaves, the porch beam.
  const yE = h + 0.12, xE = E + 0.1, ridge = h + rh + 0.4, zT = zR + 0.12;
  const local = [
    [V(-xE, yE, zT), V(0, ridge, zT)], [V(0, ridge, zT), V(xE, yE, zT)],
    [V(-xE, yE, -zT), V(0, ridge, -zT)], [V(0, ridge, -zT), V(xE, yE, -zT)],
    [V(-xE, yE, zT), V(-xE, yE, -zT)], [V(xE, yE, zT), V(xE, yE, -zT)],
    [V(-pw / 2 - 0.3, ph + 0.1, d / 2 + pr + 0.12), V(pw / 2 + 0.3, ph + 0.1, d / 2 + pr + 0.12)],
  ];
  g.updateMatrixWorld(true);
  const segments = local.map(([p, q]) => [p.applyMatrix4(g.matrixWorld), q.applyMatrix4(g.matrixWorld)]);
  for (const s of localSpots) windowSpots.push({ pos: s.pos.applyMatrix4(g.matrixWorld), normal: s.normal.transformDirection(g.matrixWorld) });
  ctx.doors.push({
    pos: V(doorX, deckY + 1.0, d / 2 + 0.05).applyMatrix4(g.matrixWorld),
    normal: V(0, 0, 1).transformDirection(g.matrixWorld),
    porch: true, deckY, rot, signY: ph - 0.5,
  });

  const lm = new Landmark({ name: def.name ?? 'Porch House', segments, threshold: 0.5, reward: def.reward ?? 8 });
  let k = 0;
  animators.push((dt, t) => {
    k += ((lm.lit ? 1 : 0) - k) * Math.min(1, dt * 2.5);
    winMat.emissiveIntensity = k * (2.4 + 0.15 * Math.sin(t * 4 + x));
    glow.material.opacity = k * 0.45;
  });
  return lm;
}
