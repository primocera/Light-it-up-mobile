import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildItemModel } from './items.js';
import { GLOW_GAMMA } from './strand.js';
import { hdr, glowTexture } from './util.js';

// ---------------------------------------------------------------------------
// The player character: an upright ferret in a charcoal winter coat with a
// white fur collar, tan fur head and a coil of string lights slung on its left
// side. The live end of the strand leaves from the right paw. Faces -Z.
// ---------------------------------------------------------------------------

const BASE_C = {
  coat: 0x3f4f3e, // dark green coat like the desktop game
  coatDark: 0x2f3c2f,
  fur: 0xc98a4e,
  furDark: 0x7a4a2a,
  cream: 0xf1dcc0,
  collar: 0xf4f2ee,
  ink: 0x15100c,
  pink: 0xe8a0a0,
  wire: 0x111114,
};

// A little self-colour so the blue dusk / night light doesn't tint him:
// his fur, coat and collar read the same in any lighting.
const std = (color, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: 0.32 });

function part(geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Bake a scaled/positioned primitive into a geometry for merging. */
function baked(geo, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  g.applyMatrix4(m);
  return g;
}

export class Ferret {
  /** opts.colors overrides the palette (NPC creatures reuse this model). */
  constructor(opts = {}) {
    const C = { ...BASE_C, ...(opts.colors ?? {}) };
    this.group = new THREE.Group();
    this.group.userData.dynamic = true; // animated: never static-batched
    this.body = new THREE.Group(); // bobs / leans / breathes
    this.group.add(this.body);

    const sphere = new THREE.SphereGeometry(1, 16, 12);
    const capsule = new THREE.CapsuleGeometry(1, 1, 4, 10);
    const mats = {
      coat: std(C.coat, 0.95),
      coatDark: std(C.coatDark, 0.95),
      fur: std(C.fur, 0.9),
      furDark: std(C.furDark, 0.9),
      cream: std(C.cream, 0.9),
      collar: std(C.collar, 1),
      ink: std(C.ink, 0.35),
      pink: std(C.pink, 0.8),
    };
    this.mats = mats;

    // Coat: bell-shaped parka.
    const prof = [
      [0.0, 0.07], [0.19, 0.07], [0.215, 0.12], [0.225, 0.24], [0.215, 0.38],
      [0.195, 0.5], [0.165, 0.6], [0.12, 0.66], [0.0, 0.67],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const coat = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), mats.coat);
    this.body.add(coat);
    this.coat = coat;
    // Hem + front seam/toggles for a bit of shape.
    const trim = mergeGeometries([
      baked(new THREE.TorusGeometry(0.2, 0.018, 6, 24), 0, 0.085, 0, 1, 1, 1, Math.PI / 2),
      baked(new THREE.BoxGeometry(0.012, 0.42, 0.01), 0, 0.33, -0.222, 1, 1, 1, -0.08),
      ...[0.22, 0.32, 0.42].map((y) => baked(sphere, 0, y, -0.226 + (y - 0.22) * 0.06, 0.016, 0.016, 0.01)),
    ]);
    this.body.add(new THREE.Mesh(trim, mats.coatDark));

    if (opts.satchel) this._satchel(prof);

    // Fluffy fur collar: a torus plus lumps.
    const lumps = [baked(new THREE.TorusGeometry(0.135, 0.052, 8, 22), 0, 0.655, 0, 1, 1, 1, Math.PI / 2)];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2;
      lumps.push(baked(sphere, Math.cos(a) * 0.14, 0.66 + (i % 2) * 0.012, Math.sin(a) * 0.14, 0.055, 0.05, 0.055));
    }
    this.body.add(new THREE.Mesh(mergeGeometries(lumps), mats.collar));

    // Head.
    this.head = new THREE.Group();
    this.head.position.set(0, 0.79, -0.01);
    this.body.add(this.head);
    this.head.add(part(sphere, mats.fur, 0, 0, 0, 0.145, 0.14, 0.155));
    this.head.add(part(sphere, mats.cream, 0, -0.03, -0.105, 0.085, 0.07, 0.08)); // muzzle
    this.head.add(part(sphere, mats.cream, 0, 0.0, -0.06, 0.12, 0.1, 0.1)); // pale face
    // Ferret "mask" around the eyes.
    this.head.add(part(sphere, mats.furDark, 0.055, 0.03, -0.105, 0.045, 0.032, 0.03));
    this.head.add(part(sphere, mats.furDark, -0.055, 0.03, -0.105, 0.045, 0.032, 0.03));
    this.head.add(part(sphere, mats.ink, 0.056, 0.032, -0.128, 0.02, 0.022, 0.014));
    this.head.add(part(sphere, mats.ink, -0.056, 0.032, -0.128, 0.02, 0.022, 0.014));
    this.head.add(part(sphere, mats.ink, 0, -0.012, -0.186, 0.022, 0.017, 0.016)); // nose
    for (const s of [1, -1]) {
      this.head.add(part(sphere, mats.fur, s * 0.1, 0.1, 0.01, 0.045, 0.045, 0.02));
      this.head.add(part(sphere, mats.pink, s * 0.1, 0.1, -0.006, 0.028, 0.028, 0.01));
    }

    // Arms (sleeves + paws). Pivot at the shoulder, arm hangs along -Y.
    const makeArm = (side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.175, 0.56, -0.01);
      const sleeve = part(capsule, mats.coat, 0, -0.1, 0, 0.05, 0.075, 0.05);
      const cuff = part(sphere, mats.collar, 0, -0.19, 0, 0.048, 0.024, 0.048);
      const paw = part(sphere, mats.fur, 0, -0.225, 0, 0.042, 0.042, 0.042);
      pivot.add(sleeve, cuff, paw);
      this.body.add(pivot);
      return { pivot, paw };
    };
    this.armR = makeArm(1);
    this.armL = makeArm(-1);
    this.armL.pivot.rotation.z = -0.35; // hugging the coil
    this.armR.pivot.rotation.set(0.3, 0, 0.12);

    // Feet.
    this.feet = [1, -1].map((s) => {
      const f = part(sphere, mats.furDark, s * 0.085, 0.035, -0.06, 0.06, 0.038, 0.085);
      this.group.add(f);
      return f;
    });

    // Tail pokes out from under the coat.
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.06, 0.16);
    this.group.add(this.tail);
    // A bushy tapered tail curling out to one side behind the feet.
    const tailPts = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      tailPts.push(new THREE.Vector3(Math.sin(u * 2.2) * 0.16, 0.02 + u * 0.05 - u * u * 0.03, u * 0.3));
    }
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const tailGeo = new THREE.TubeGeometry(tailCurve, 16, 0.04, 8, false);
    // Taper toward the tip.
    const tp = tailGeo.attributes.position;
    const tv = new THREE.Vector3();
    for (let i = 0; i < tp.count; i++) {
      tv.fromBufferAttribute(tp, i);
      const seg = Math.floor(i / 9) / 16;
      const c = tailCurve.getPoint(seg);
      tv.sub(c).multiplyScalar(1.1 - seg * 0.45).add(c);
      tp.setXYZ(i, tv.x, tv.y, tv.z);
    }
    tailGeo.computeVertexNormals();
    this.tail.add(new THREE.Mesh(tailGeo, mats.furDark));
    this.tail.add(part(sphere, mats.furDark, tailPts[8].x, tailPts[8].y, tailPts[8].z, 0.03, 0.03, 0.03));

    // Held thing: the coil slung on the left side, or an item in the right paw.
    this.coil = new THREE.Group();
    this.coil.position.set(-0.3, 0.6, 0.04);
    this.body.add(this.coil);
    this.item = new THREE.Group();
    this.armR.paw.add(this.item);
    this.item.position.set(0, -0.06, -0.02);

    this.bulbGeo = new THREE.SphereGeometry(1, 8, 6);
    this.cache = new Map();

    // Animation state.
    this.throwT = 1;
    this.t = 0;
    this.group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  /**
   * Leather messenger bag: a flat strap wrapped round the coat, from the right
   * shoulder down to a stiff little bag with a flap on the back-left hip.
   * `prof` is the coat's lathe profile, so the strap lies exactly on the cloth.
   */
  _satchel(prof) {
    const leather = std(0x9a6236, 0.75), dark = std(0x5f3a20, 0.8), brass = std(0xd8ac4c, 0.4);
    const radiusAt = (y) => {
      for (let i = 1; i < prof.length; i++) {
        const a = prof[i - 1], b = prof[i];
        if (y <= b.y && b.y > a.y) return THREE.MathUtils.lerp(a.x, b.x, THREE.MathUtils.clamp((y - a.y) / (b.y - a.y), 0, 1));
      }
      return 0;
    };
    const N = 56, W = 0.016, pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const mid = 0.45 + 0.15 * Math.cos(a);
      // Four corners: back edge, two raised faces, back edge (a thin band).
      for (const [dy, out] of [[-W, 0], [-W * 0.8, 0.011], [W * 0.8, 0.011], [W, 0]]) {
        const r = radiusAt(mid + dy) + out;
        pos.push(Math.cos(a) * r, mid + dy, Math.sin(a) * r);
      }
      if (i < N) for (let k = 0; k < 3; k++) { const p = i * 4 + k; idx.push(p, p + 1, p + 4, p + 1, p + 5, p + 4); }
    }
    const strap = new THREE.BufferGeometry();
    strap.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    strap.setIndex(idx);
    strap.computeVertexNormals();
    this.body.add(new THREE.Mesh(strap, dark));

    // Rounded slab: w x h, bottom corners rounder than the top ones.
    const slab = (w, h, rt, rb, depth) => {
      const s = new THREE.Shape(), x = w / 2, y = h / 2;
      s.moveTo(-x + rb, -y); s.lineTo(x - rb, -y); s.quadraticCurveTo(x, -y, x, -y + rb);
      s.lineTo(x, y - rt); s.quadraticCurveTo(x, y, x - rt, y);
      s.lineTo(-x + rt, y); s.quadraticCurveTo(-x, y, -x, y - rt);
      s.lineTo(-x, -y + rb); s.quadraticCurveTo(-x, -y, -x + rb, -y);
      return new THREE.ExtrudeGeometry(s, { depth, curveSegments: 4, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
    };
    const bag = new THREE.Group();
    const a = 2.15; // round the back-left, clear of the coil
    bag.position.set(Math.cos(a) * 0.215, 0.27, Math.sin(a) * 0.215);
    bag.rotation.y = Math.PI / 2 - a;
    bag.add(new THREE.Mesh(slab(0.17, 0.125, 0.015, 0.035, 0.05), leather));
    const flap = new THREE.Mesh(slab(0.178, 0.078, 0.012, 0.034, 0.008), dark);
    flap.position.set(0, 0.03, 0.058);
    bag.add(flap, part(new THREE.BoxGeometry(0.024, 0.028, 0.01), brass, 0, -0.008, 0.078));
    this.body.add(bag);
  }

  setHeld(def) {
    this.coil.clear();
    this.item.clear();
    let m = this.cache.get(def.id);
    if (!m) {
      m = def.kind === 'strand' ? this._coil(def.style) : this._itemModel(def);
      this.cache.set(def.id, m);
    }
    (def.kind === 'strand' ? this.coil : this.item).add(m);
    this.holdingStrand = def.kind === 'strand';
  }

  _coil(style) {
    const g = new THREE.Group();
    // Three loose loops of wire hanging from the shoulder (loop plane faces sideways).
    const loops = [];
    const bulbs = [];
    const colors = [];
    const glowPos = [];
    const col = new THREE.Color();
    const loopsDef = [[0.15, 0.0, 0.0, 0.0], [0.135, 0.02, 0.035, 0.3], [0.16, -0.015, -0.03, -0.28]];
    const s = Math.min(0.03, Math.max(0.018, style.bulb * 0.22)); // clear of the thick wire
    let k = 0;
    const tmp = new THREE.Vector3();
    loopsDef.forEach(([r, dx, dz, tilt]) => {
      const center = new THREE.Vector3(dz, -r * 1.1, dx);
      const at = (a, out) => {
        // Loop plane mostly faces backward so it reads from the camera behind.
        out.set(Math.sin(a) * r, Math.cos(a) * r * 1.1, 0);
        out.applyAxisAngle(new THREE.Vector3(0, 0, 1), tilt * 0.6);
        out.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.9);
        out.z += Math.sin(a * 2) * 0.012;
        return out.add(center);
      };
      const pts = [];
      for (let i = 0; i < 24; i++) pts.push(at((i / 24) * Math.PI * 2, new THREE.Vector3()));
      loops.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, style.garland ? 0.026 : 0.019, 6, true));
      const n = Math.max(6, Math.round((Math.PI * 2 * r) / Math.max(0.06, style.spacing * 0.22)));
      for (let i = 0; i < n; i++) {
        at((i / n) * Math.PI * 2 + 0.3, tmp);
        bulbs.push(baked(this.bulbGeo, tmp.x - 0.004, tmp.y - s * 0.8, tmp.z, s, s * 1.25, s));
        const hex = style.colors[k++ % style.colors.length];
        col.setRGB(...[16, 8, 0].map((b) => (((hex >> b) & 255) / 255) ** GLOW_GAMMA)); // same glow as the hung bulbs
        glowPos.push(tmp.x, tmp.y - s * 0.8, tmp.z);
        colors.push(col.clone());
      }
    });
    g.add(new THREE.Mesh(mergeGeometries(loops), std(style.garland ? 0x2a6a3a : BASE_C.wire, 0.6)));

    // Vertex colours so each bulb keeps its own colour in one draw call.
    for (let i = 0; i < bulbs.length; i++) {
      const geo = bulbs[i];
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let v = 0; v < n; v++) colors[i].toArray(arr, v * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    const bulbMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: hdr(0xffffff, 2.6) });
    g.add(new THREE.Mesh(mergeGeometries(bulbs), bulbMat));
    // A little halo round every bulb.
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(glowPos, 3));
    hg.setAttribute('color', new THREE.Float32BufferAttribute(colors.flatMap((c) => c.toArray()), 3));
    g.add(new THREE.Points(hg, new THREE.PointsMaterial({
      map: glowTexture(), size: s * 9, vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    // Soft glow on the coat from the bulbs.
    const glow = new THREE.PointLight(style.colors[0], 0.12, 0.7, 2);
    glow.position.set(-0.05, 0, -0.05);
    g.add(glow);
    return g;
  }

  _itemModel(def) {
    const m = buildItemModel(def.id);
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3()).length();
    const s = 0.24 / Math.max(size, 0.01);
    m.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3()).multiplyScalar(s);
    m.position.sub(c);
    const g = new THREE.Group();
    g.add(m);
    return g;
  }

  playThrow() { this.throwT = 0; }

  /** Crouch-and-spring at take-off. */
  playJump() { this.jumpT = 0; }

  /** Squash on landing; k 0..1 = how hard. */
  playLand(k) { this.landT = 0; this.landK = 0.4 + 0.6 * k; }

  /** World position of the right paw (where the live strand leaves). */
  handWorld(out) {
    return this.armR.paw.getWorldPosition(out);
  }

  /** Bottom of the coil on his side, where the loose end of the lights hangs from. */
  coilWorld(out) {
    out.set(0, -0.16, 0.05);
    return this.coil.localToWorld(out);
  }

  /**
   * @param {number} dt
   * @param {number} moving 0..1
   * @param {number} phase walk phase (radians)
   */
  update(dt, moving, phase, vy = 0) {
    this.t += dt;
    this.jumpT = Math.min(1, (this.jumpT ?? 1) + dt / 0.25);
    this.landT = Math.min(1, (this.landT ?? 1) + dt / 0.3);
    const t = this.t;
    const step = Math.sin(phase);
    const bob = Math.abs(Math.sin(phase)) * 0.035 * moving;
    const breathe = Math.sin(t * 2.1) * 0.012 * (1 - moving);

    // Throw: wind back, flick overhead toward the target, settle.
    this.throwT = Math.min(1, this.throwT + dt / 0.38);
    const k = this.throwT;
    let armX = 0.3 - step * 0.35 * moving; // rest (paw a little forward) + walk swing
    let lean = -0.06 * moving;
    let hop = 0;
    if (k < 1) {
      if (k < 0.28) {
        const u = k / 0.28;
        armX = THREE.MathUtils.lerp(0.3, -0.9, easeOut(u)); // wind back (behind)
        lean = 0.08 * u;
      } else if (k < 0.55) {
        const u = (k - 0.28) / 0.27;
        armX = THREE.MathUtils.lerp(-0.9, 2.6, easeOut(u)); // whip up & over toward the target
        lean = THREE.MathUtils.lerp(0.08, -0.16, u);
        hop = Math.sin(u * Math.PI) * 0.04;
      } else {
        const u = (k - 0.55) / 0.45;
        armX = THREE.MathUtils.lerp(2.6, 0.3, easeInOut(u));
        lean = THREE.MathUtils.lerp(-0.16, 0, u);
      }
    }
    // Arm rotation about X: positive swings the paw forward/up.
    this.armR.pivot.rotation.x = armX;
    this.armL.pivot.rotation.x = -0.1 + step * 0.3 * moving;

    // Jump: stretch on the way up, tuck at the top, squash on landing.
    let sy = 1 + breathe, sxz = 1 - breathe * 0.5, armUp = 0, tuck = 0;
    const air = vy !== 0;
    if (air) {
      const up = THREE.MathUtils.clamp(vy / 7.6, -1, 1);
      sy += 0.12 * Math.max(0, up) - 0.04 * Math.max(0, -up);
      sxz -= 0.06 * Math.max(0, up);
      armUp = 1.2 + 0.8 * Math.max(0, up); // arms fling up as it springs
      tuck = 1 - Math.abs(up); // knees up near the apex
      lean += 0.18 * Math.max(0, -up) - 0.1 * Math.max(0, up);
      // Kick-off squash for the first instant.
      if (this.jumpT < 1) { const u = this.jumpT; sy -= 0.18 * (1 - u) * (1 - u); }
    }
    if (this.landT < 1) {
      const u = this.landT, sq = Math.sin(u * Math.PI) * 0.2 * this.landK * (1 - u * 0.5);
      sy -= sq;
      sxz += sq * 0.6;
    }
    if (armUp && k >= 1) {
      this.armR.pivot.rotation.x = armUp;
      this.armL.pivot.rotation.x = armUp * 0.9;
    }
    this.body.position.y = bob + hop;
    this.body.rotation.x = lean;
    this.body.rotation.z = Math.sin(phase) * 0.05 * moving;
    this.body.scale.set(sxz, sy, sxz);
    this.head.rotation.y = Math.sin(t * 0.6) * 0.12 * (1 - moving);
    this.head.rotation.x = Math.sin(t * 1.3) * 0.03;

    // Feet shuffle.
    this.feet[0].position.z = -0.06 + step * 0.09 * moving;
    this.feet[1].position.z = -0.06 - step * 0.09 * moving;
    this.feet[0].position.y = 0.035 + Math.max(0, step) * 0.05 * moving;
    this.feet[1].position.y = 0.035 + Math.max(0, -step) * 0.05 * moving;
    if (air) {
      for (const f of this.feet) { f.position.y += 0.1 * tuck + 0.03; f.position.z += 0.05 * tuck; }
    }

    // Tail sway (streams out behind in a jump).
    this.tail.rotation.y = Math.sin(t * 2.2 + phase) * (0.25 + 0.3 * moving);
    this.tail.rotation.x = -0.1 + Math.sin(t * 1.4) * 0.06 + (air ? THREE.MathUtils.clamp(vy * 0.06, -0.5, 0.5) : 0);

    // Coil swings a little as you walk.
    this.coil.rotation.x = Math.sin(phase) * 0.12 * moving;
    this.coil.rotation.z = -0.1 + Math.cos(phase * 0.5) * 0.05 * moving;
  }
}

const easeOut = (u) => 1 - (1 - u) * (1 - u);
const easeInOut = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
