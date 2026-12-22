import * as THREE from 'three';
import { glowTexture, hdr } from './util.js';

// ---------------------------------------------------------------------------
// Catalog: everything the player can hold and toss.
//   kind 'strand' → string lights tossed point-to-point (chains)
//   kind 'item'   → single decoration placed where it lands
//   mount 'stand' → stays upright (candles on sills, snowmen on snow)
//   mount 'wall'  → sticks flat against the surface (wreaths, stars)
//   glow/radius   → counts toward lighting nearby houses
// ---------------------------------------------------------------------------
const WARM = [0xffc27a, 0xffd9a0, 0xffb766];
// The PC game's starter strand, measured off the reference shots (refs/ref-2,
// ref-3): magenta-pink, amber, teal-green, warm white, sky blue, repeating.
const MULTI = [0xff1f5e, 0xff9418, 0x14f0a0, 0xfff0c8, 0x1aa4ff];

// Order = shop grid order (Bellflower Hardware). `bg` is the icon tile's
// backdrop colour, `hill` the disk the wire arcs over in the icon.
export const ITEMS = [
  // Mini lights, one colour each
  { id: 'warm', kind: 'strand', name: 'Warm White', desc: 'Soft golden glow, like candlelight.', cost: 10, bg: '#2c2433', hill: '#6b4a2e', style: { fx: 'steady', colors: [0xffc04a, 0xffcf6a, 0xffb83c], bulb: 0.11, spacing: 0.3, golden: true } },
  { id: 'blue', kind: 'strand', name: 'Blue', desc: 'Piercing icicles of cold blue light.', cost: 10, bg: '#1d2a5c', hill: '#2f5fd0', style: { fx: 'drip', shape: 'ice', colors: [0x5cc8ff, 0x9be6ff, 0x3a9cff, 0xc6f2ff, 0x6ab0ff], bulb: 0.075, spacing: 0.16, icicle: true } },
  { id: 'cool', kind: 'strand', name: 'Cool White', desc: 'Crisp, bright white.', cost: 10, bg: '#9fb4c8', hill: '#5f7d99', style: { fx: 'sparkle', shape: 'led', colors: [0xeaf4ff, 0xffffff], bulb: 0.1, spacing: 0.32 } },
  { id: 'green', kind: 'strand', name: 'Green', desc: 'Evergreen sparkle.', cost: 10, bg: '#1f2350', hill: '#3a3aa0', style: { fx: 'steady', colors: [0x3bff6b, 0x5fff8a], bulb: 0.135, spacing: 0.42 } },
  { id: 'gold', kind: 'strand', name: 'Gold', desc: 'Rich golden yellow.', cost: 10, bg: '#22203f', hill: '#3b2f8a', style: { fx: 'candle', colors: [0xffd23b, 0xffe36b], bulb: 0.135, spacing: 0.42 } },
  { id: 'purple', kind: 'strand', name: 'Purple', desc: 'Plum and violet.', cost: 10, bg: '#2a2050', hill: '#5a3fc0', style: { fx: 'breathe', colors: [0xb36bff, 0xd49bff], bulb: 0.135, spacing: 0.42 } },
  // Mixed strands
  { id: 'multi', kind: 'strand', name: 'Multicolor', desc: 'Classic rainbow bulbs.', cost: 10, bg: '#1f2a66', hill: '#2f6fe0', style: { fx: 'steady', colors: MULTI, bulb: 0.25, spacing: 0.71 } }, // big C9s, ~15 across a porch like the PC game
  { id: 'vintage', kind: 'strand', name: 'Vintage', desc: 'Soft old-fashioned pastels.', cost: 15, bg: '#2a2733', hill: '#4a4458', style: { fx: 'candle', shape: 'globe', colors: [0xffb38a, 0xfff0b0, 0x9fe0c0, 0xffd27a], bulb: 0.13, spacing: 0.44 } },
  { id: 'c9', kind: 'strand', name: 'Big Bulbs', desc: 'Chunky old-school C9s.', cost: 15, bg: '#3a1e1e', hill: '#8a2f2a', style: { fx: 'steady', colors: [0xff3b3b, 0x3bff6b, 0x3bb8ff, 0xffd23b], bulb: 0.2, spacing: 0.66 } },
  { id: 'rainbow', kind: 'strand', name: 'Mini Rainbow', desc: 'Tiny bulbs, every colour.', cost: 3, bg: '#14206a', hill: '#2238c8', style: { fx: 'chase', shape: 'mini', colors: [0xff3b3b, 0xff8a3b, 0xffd23b, 0x3bff6b, 0x3bb8ff, 0xb36bff], bulb: 0.065, spacing: 0.22 } },
  { id: 'redgreen', kind: 'strand', name: 'Red & Green', desc: 'The holiday pair.', cost: 15, bg: '#2a2228', hill: '#4e3a3a', style: { fx: 'alternate', colors: [0xff3030, 0x30ff60], bulb: 0.135, spacing: 0.42 } },
  { id: 'icicle', kind: 'strand', name: 'Icicles', desc: 'Glowing icicles, light dripping down.', cost: 15, bg: '#2a2a78', hill: '#3434a8', style: { fx: 'drip', shape: 'icicle', colors: [0x2f9bff, 0x9a4dff, 0x4fd2ff, 0x5c5cff, 0xc46bff], bulb: 0.075, spacing: 0.2, icicle: true } },
  { id: 'drops', kind: 'strand', name: 'Golden Drops', desc: 'Warm drops that dangle.', cost: 15, bg: '#262058', hill: '#3a2f90', style: { fx: 'drip', shape: 'drop', colors: [0xffd23b, 0xffb020], bulb: 0.09, spacing: 0.36, icicle: true } },
  { id: 'neon', kind: 'strand', name: 'Neon Rope', desc: 'One glowing tube.', cost: 20, bg: '#3a1f6e', hill: '#5a2fb0', style: { fx: 'buzz', colors: [0xff5fe0], bulb: 0.1, spacing: 0.3, neon: true } },
  // Decorations
  { id: 'candycane', kind: 'item', name: 'Candy Cane', desc: 'Lit candy cane for the snow.', cost: 15, mount: 'stand', glow: true, radius: 0.9 },
  { id: 'wreath', kind: 'item', name: 'Wreath', desc: 'Glowing door wreath.', cost: 20, mount: 'wall', glow: true, radius: 0.8 },
  { id: 'littree', kind: 'item', name: 'Light Tree', desc: 'A little tree wrapped in lights.', cost: 20, mount: 'stand', glow: true, radius: 1.2 },
  { id: 'neontree', kind: 'item', name: 'Neon Tree', desc: 'Glowing tree outline.', cost: 20, mount: 'stand', glow: true, radius: 1.2 },
  { id: 'star', kind: 'item', name: 'Star', desc: 'Shining roof-top star.', cost: 20, mount: 'wall', glow: true, radius: 1.0 },
];

/** Starting inventory. */
export const STARTER = ['multi'];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
// Strand styles know their item id (for saving hung lights).
for (const i of ITEMS) if (i.style) i.style.id = i.id;

// ---------------------------------------------------------------------------
// Shared resources
// ---------------------------------------------------------------------------
let R = null;
function res() {
  if (R) return R;
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.15 : 0.36;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  star.closePath();
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.07, bevelEnabled: false });
  starGeo.center();

  const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
  const basic = (c, b) => new THREE.MeshBasicMaterial({ color: hdr(c, b) });

  R = {
    sphere: new THREE.SphereGeometry(1, 14, 10),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
    box: new THREE.BoxGeometry(1, 1, 1),
    cone4: new THREE.ConeGeometry(1, 1, 4),
    cone: new THREE.ConeGeometry(1, 1, 10),
    torus: new THREE.TorusGeometry(0.32, 0.1, 10, 26),
    loop: new THREE.TorusGeometry(0.13, 0.05, 8, 18),
    hook: new THREE.TorusGeometry(0.1, 0.035, 8, 16, Math.PI),
    ring: new THREE.TorusGeometry(1, 0.12, 6, 20),
    starGeo,
    wax: lam(0xf3ead2),
    waxRed: lam(0xb3202e),
    metal: lam(0x30384d),
    gold: lam(0xd9a640, { emissive: 0x3a2400 }),
    green: lam(0x1f6b3a),
    red: lam(0xd2283c),
    coal: lam(0x111111),
    carrot: lam(0xff7a1a),
    wood: lam(0x7a5030),
    giftColors: [lam(0x2f8f5b), lam(0xc83a4a), lam(0x3a6ac8), lam(0xe0b040)],
    ribbon: lam(0xfff3d0),
    flame: basic(0xffb24a, 3.2),
    core: basic(0xffc27a, 2.6),
    bulbWarm: basic(0xffc27a, 2.6),
    bulbRed: basic(0xff4040, 2.4),
    starMat: basic(0xffd36b, 2.6),
    snowGlow: basic(0xdfeaff, 0.62),
    caneRed: basic(0xff2a40, 2.0),
    caneWhite: basic(0xffffff, 1.6),
    halo: new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xffc27a, transparent: true, opacity: 0.7,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }),
    ornamentMats: [basic(0xff3b5c, 1.6), basic(0x3bd1ff, 1.6), basic(0xb36bff, 1.6), basic(0xffd23b, 1.6)],
    selRing: new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.56, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide }),
    ),
  };
  R.selRing.renderOrder = 10;
  return R;
}

const mesh = (geo, mat, sx, sy, sz, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
};

function flame(g, x, y, z, s = 1) {
  const r = res();
  const f = mesh(r.sphere, r.flame, 0.032 * s, 0.06 * s, 0.032 * s, x, y, z);
  f.userData.flame = Math.random() * 10;
  const h = new THREE.Sprite(r.halo);
  h.scale.setScalar(0.45 * s);
  h.position.set(x, y, z);
  g.add(f, h);
  (g.userData.flames ??= []).push(f);
}

// Each builder returns a Group: stand items have their base at y=0, wall items are centered.
const BUILDERS = {
  candle() {
    const r = res(), g = new THREE.Group();
    g.add(mesh(r.cyl, r.metal, 0.09, 0.03, 0.09, 0, 0.015, 0));
    g.add(mesh(r.cyl, r.wax, 0.05, 0.3, 0.05, 0, 0.18, 0));
    flame(g, 0, 0.37, 0);
    return g;
  },
  pillars() {
    const r = res(), g = new THREE.Group();
    [[-0.11, 0.22, 0.02], [0, 0.32, -0.04], [0.12, 0.17, 0.03]].forEach(([x, h, z]) => {
      g.add(mesh(r.cyl, r.wax, 0.065, h, 0.065, x, h / 2, z));
      flame(g, x, h + 0.05, z, 0.9);
    });
    return g;
  },
  tapers() {
    const r = res(), g = new THREE.Group();
    g.add(mesh(r.box, r.gold, 0.34, 0.03, 0.1, 0, 0.015, 0));
    [-0.11, 0, 0.11].forEach((x, i) => {
      const h = i === 1 ? 0.42 : 0.34;
      g.add(mesh(r.cyl, r.waxRed, 0.025, h, 0.025, x, 0.03 + h / 2, 0));
      flame(g, x, 0.03 + h + 0.04, 0, 0.75);
    });
    return g;
  },
  tealights() {
    const r = res(), g = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const a = (i / 4 - 0.5) * 1.6;
      const x = Math.sin(a) * 0.2, z = -Math.cos(a) * 0.08 + 0.05;
      g.add(mesh(r.cyl, r.metal, 0.045, 0.04, 0.045, x, 0.02, z));
      flame(g, x, 0.07, z, 0.6);
    }
    return g;
  },
  lantern() {
    const r = res(), g = new THREE.Group();
    g.add(mesh(r.box, r.metal, 0.22, 0.04, 0.22, 0, 0.02, 0));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(r.box, r.metal, 0.02, 0.3, 0.02, x * 0.1, 0.19, z * 0.1));
    g.add(mesh(r.box, r.metal, 0.22, 0.03, 0.22, 0, 0.35, 0));
    const roof = mesh(r.cone4, r.metal, 0.17, 0.12, 0.17, 0, 0.42, 0);
    roof.rotation.y = Math.PI / 4;
    g.add(roof);
    g.add(mesh(r.ring, r.metal, 0.05, 0.05, 0.05, 0, 0.5, 0));
    g.add(mesh(r.cyl, r.wax, 0.04, 0.12, 0.04, 0, 0.1, 0));
    flame(g, 0, 0.2, 0, 1.3);
    return g;
  },
  wreath() {
    const r = res(), g = new THREE.Group();
    g.add(new THREE.Mesh(r.torus, r.green));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.add(mesh(r.sphere, i % 2 ? r.bulbWarm : r.bulbRed, 0.035, 0.035, 0.035, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.09));
    }
    g.add(mesh(r.sphere, r.red, 0.08, 0.07, 0.05, 0, -0.32, 0.1));
    return g;
  },
  bow() {
    const r = res(), g = new THREE.Group();
    for (const s of [-1, 1]) {
      g.add(mesh(r.loop, r.red, 1.35, 1, 1, s * 0.17, 0, 0));
      const tail = mesh(r.box, r.red, 0.07, 0.32, 0.03, s * 0.09, -0.2, 0);
      tail.rotation.z = s * 0.35;
      g.add(tail);
    }
    g.add(mesh(r.sphere, r.red, 0.075, 0.075, 0.075));
    return g;
  },
  ornament() {
    const r = res(), g = new THREE.Group();
    const mat = r.ornamentMats[(Math.random() * r.ornamentMats.length) | 0];
    g.add(mesh(r.sphere, mat, 0.16, 0.16, 0.16, 0, -0.05, 0.12));
    g.add(mesh(r.cyl, r.gold, 0.045, 0.06, 0.045, 0, 0.13, 0.12));
    const h = new THREE.Sprite(r.halo);
    h.scale.setScalar(0.8);
    h.position.set(0, -0.05, 0.12);
    g.add(h);
    return g;
  },
  star() {
    const r = res(), g = new THREE.Group();
    g.add(new THREE.Mesh(r.starGeo, r.starMat));
    const h = new THREE.Sprite(r.halo);
    h.scale.setScalar(1.6);
    g.add(h);
    return g;
  },
  candycane() {
    const r = res(), g = new THREE.Group();
    for (let i = 0; i < 8; i++) g.add(mesh(r.cyl, i % 2 ? r.caneWhite : r.caneRed, 0.035, 0.075, 0.035, 0, 0.0375 + i * 0.075, 0));
    const hook = new THREE.Mesh(r.hook, r.caneRed);
    hook.position.set(-0.1, 0.6, 0);
    g.add(hook);
    return g;
  },
  gift() {
    const r = res(), g = new THREE.Group();
    const s = 0.24 + Math.random() * 0.12;
    g.add(mesh(r.box, r.giftColors[(Math.random() * 4) | 0], s, s * 0.8, s, 0, s * 0.4, 0));
    g.add(mesh(r.box, r.ribbon, s + 0.01, s * 0.8 + 0.01, 0.05, 0, s * 0.4, 0));
    g.add(mesh(r.box, r.ribbon, 0.05, s * 0.8 + 0.01, s + 0.01, 0, s * 0.4, 0));
    g.add(mesh(r.loop, r.ribbon, 0.6, 0.6, 0.6, 0, s * 0.8 + 0.06, 0));
    g.rotation.y = Math.random() * Math.PI;
    return g;
  },
  littree() {
    const r = res(), g = new THREE.Group();
    g.add(mesh(r.cyl, r.wood, 0.06, 0.16, 0.06, 0, 0.08, 0));
    g.add(mesh(r.cone, r.green, 0.42, 1.1, 0.42, 0, 0.7, 0));
    const cols = r.ornamentMats.concat([r.bulbWarm, r.bulbRed]);
    for (let i = 0; i < 34; i++) {
      const t = i / 34, y = 0.22 + t * 0.98, rad = 0.43 * (1 - t) + 0.03;
      const a = t * Math.PI * 9;
      g.add(mesh(r.sphere, cols[i % cols.length], 0.035, 0.035, 0.035, Math.cos(a) * rad, y, Math.sin(a) * rad));
    }
    const s = new THREE.Mesh(r.starGeo, r.starMat);
    s.scale.setScalar(0.42);
    s.position.y = 1.3;
    g.add(s);
    const h = new THREE.Sprite(r.halo);
    h.scale.setScalar(0.7);
    h.position.y = 1.3;
    g.add(h);
    return g;
  },
  neontree() {
    const r = res(), g = new THREE.Group();
    r.neonGreen ??= new THREE.MeshBasicMaterial({ color: hdr(0x5fff8a, 2.4) });
    // Zig-zag outline of a three-tier pine, plus its trunk.
    const P = [[-0.12, 0], [-0.12, 0.18], [-0.5, 0.18], [-0.24, 0.52], [-0.4, 0.52], [-0.17, 0.86], [-0.3, 0.86], [0, 1.3],
      [0.3, 0.86], [0.17, 0.86], [0.4, 0.52], [0.24, 0.52], [0.5, 0.18], [0.12, 0.18], [0.12, 0]];
    const pts = P.map(([x, y]) => new THREE.Vector3(x, y + 0.04, 0));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.028, 6, false), r.neonGreen));
    const h = new THREE.Sprite(r.halo);
    h.scale.setScalar(1.2);
    h.position.y = 0.65;
    g.add(h);
    return g;
  },
  snowman() {
    const r = res(), g = new THREE.Group();
    g.add(mesh(r.sphere, r.snowGlow, 0.36, 0.34, 0.36, 0, 0.32, 0));
    g.add(mesh(r.sphere, r.snowGlow, 0.26, 0.25, 0.26, 0, 0.86, 0));
    g.add(mesh(r.sphere, r.snowGlow, 0.19, 0.19, 0.19, 0, 1.27, 0));
    g.add(mesh(r.sphere, r.coal, 0.025, 0.025, 0.025, -0.07, 1.32, 0.17));
    g.add(mesh(r.sphere, r.coal, 0.025, 0.025, 0.025, 0.07, 1.32, 0.17));
    const nose = mesh(r.cone, r.carrot, 0.03, 0.16, 0.03, 0, 1.26, 0.25);
    nose.rotation.x = Math.PI / 2;
    g.add(nose);
    const scarf = mesh(r.ring, r.red, 0.2, 0.2, 0.35, 0, 1.08, 0);
    scarf.rotation.x = Math.PI / 2;
    g.add(scarf);
    const hat = mesh(r.cyl, r.coal, 0.13, 0.2, 0.13, 0, 1.52, 0);
    g.add(hat, mesh(r.cyl, r.coal, 0.2, 0.025, 0.2, 0, 1.42, 0));
    return g;
  },
};

export function buildItemModel(id) {
  return BUILDERS[id]();
}

// ---------------------------------------------------------------------------
// Placement manager
// ---------------------------------------------------------------------------
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class Placer {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
    this.selected = null;
  }

  /**
   * @param def catalog entry
   * @param point world hit point, normal world normal
   * @param spot optional { pos, normal } window-sill snap target
   */
  place(def, point, normal, camera, spot = null) {
    const r = res();
    const item = buildItemModel(def.id);
    item.userData.def = def;

    if (def.mount === 'stand') {
      let face;
      if (spot) {
        item.position.copy(spot.pos);
        face = spot.normal;
      } else {
        item.position.copy(point);
        if (normal.y < 0.6) {
          // Thrown at a wall: pop it out and give it a little shelf.
          item.position.addScaledVector(normal, 0.16);
          const shelf = mesh(r.box, r.wood, 0.42, 0.04, 0.26, 0, -0.02, 0);
          item.add(shelf);
          face = normal;
        } else {
          face = _dir.subVectors(camera.position, point).setY(0).normalize();
        }
      }
      item.rotation.y = Math.atan2(face.x, face.z) + (def.id === 'gift' ? item.rotation.y : 0);
    } else {
      item.position.copy(point).addScaledVector(normal, 0.07);
      if (Math.abs(normal.y) > 0.75) {
        _dir.subVectors(camera.position, point).setY(0).normalize();
        item.lookAt(_dir.add(item.position));
      } else {
        item.lookAt(_dir.copy(item.position).add(normal));
      }
    }
    this.group.add(item);
    this.items.push(item);
    this.select(item);
    return item;
  }

  /** World point an item "shines" from, for lighting coverage. */
  lightPoint(item) {
    const p = item.position.clone();
    if (item.userData.def.mount === 'stand') p.y += 0.25;
    return p;
  }

  lightSets() {
    return this.items
      .filter((it) => it.userData.def.glow)
      .map((it) => [[this.lightPoint(it)], it.userData.def.radius]);
  }

  hitTest(raycaster) {
    for (const h of raycaster.intersectObjects(this.items, true)) {
      let o = h.object;
      while (o && !o.userData.def) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  select(item) {
    const ring = res().selRing;
    this.selected = item;
    ring.parent?.remove(ring);
    if (item) {
      item.add(ring);
      if (item.userData.def.mount === 'stand') {
        ring.rotation.set(-Math.PI / 2, 0, 0);
        ring.position.set(0, 0.03, 0);
      } else {
        ring.rotation.set(0, 0, 0);
        ring.position.set(0, 0, 0);
      }
    }
  }

  deselect() { this.select(null); }

  rotateSelected() {
    const s = this.selected;
    if (!s) return;
    if (s.userData.def.mount === 'stand') s.rotateOnWorldAxis(_up, Math.PI / 8);
    else s.rotateZ(Math.PI / 8);
  }

  scaleSelected(f) {
    if (!this.selected) return;
    this.selected.scale.setScalar(THREE.MathUtils.clamp(this.selected.scale.x * f, 0.5, 2.6));
  }

  deleteSelected() {
    const it = this.selected;
    if (!it) return false;
    this.deselect();
    this.group.remove(it);
    this.items.splice(this.items.indexOf(it), 1);
    return true;
  }

  removeLast() {
    const it = this.items.at(-1);
    if (!it) return false;
    this.selected = it;
    return this.deleteSelected();
  }

  update(dt, t) {
    const ring = res().selRing;
    if (this.selected) ring.material.opacity = 0.5 + 0.4 * Math.sin(t * 5);
    for (const it of this.items) {
      const fl = it.userData.flames;
      if (!fl) continue;
      for (const f of fl) {
        const ph = f.userData.flame;
        const k = 1 + Math.sin(t * 13 + ph) * 0.12 + Math.sin(t * 23 + ph * 2) * 0.08;
        f.scale.y = 0.06 * k * (f.scale.x / 0.032 || 1);
      }
    }
  }

  serialize() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return this.items.map((it) => [it.userData.def.id, r(it.position.x), r(it.position.y), r(it.position.z),
      r(it.quaternion.x), r(it.quaternion.y), r(it.quaternion.z), r(it.quaternion.w), r(it.scale.x)]);
  }

  restore(list) {
    for (const [id, x, y, z, qx, qy, qz, qw, sc] of list) {
      const def = ITEM_BY_ID[id];
      if (!def) continue;
      const item = buildItemModel(id);
      item.userData.def = def;
      item.position.set(x, y, z);
      item.quaternion.set(qx, qy, qz, qw);
      item.scale.setScalar(sc);
      this.group.add(item);
      this.items.push(item);
    }
  }

  clear() {
    this.deselect();
    for (const it of this.items) this.group.remove(it);
    this.items = [];
  }
}
