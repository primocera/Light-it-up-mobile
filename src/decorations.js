import * as THREE from 'three';
import { glowTexture, hdr } from './util.js';

export const DECOR_TYPES = {
  wreath: { name: 'Wreath', icon: '🌿', cost: 0 },
  bow: { name: 'Ribbon Bow', icon: '🎀', cost: 8 },
  star: { name: 'Gold Star', icon: '⭐', cost: 12 },
};

// Lazily-built shared resources (never disposed between levels).
let R = null;
function res() {
  if (R) return R;
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.15 : 0.36;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const fn = i ? 'lineTo' : 'moveTo';
    star[fn](Math.cos(a) * r, Math.sin(a) * r);
  }
  star.closePath();
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.07, bevelEnabled: false });
  starGeo.center();

  R = {
    torus: new THREE.TorusGeometry(0.32, 0.1, 10, 26),
    green: new THREE.MeshLambertMaterial({ color: 0x1f6b3a }),
    red: new THREE.MeshLambertMaterial({ color: 0xd2283c }),
    bulb: new THREE.SphereGeometry(0.035, 8, 6),
    bulbWarm: new THREE.MeshBasicMaterial({ color: hdr(0xffc27a, 2.6) }),
    bulbRed: new THREE.MeshBasicMaterial({ color: hdr(0xff4040, 2.4) }),
    ball: new THREE.SphereGeometry(1, 12, 8),
    loop: new THREE.TorusGeometry(0.13, 0.05, 8, 18),
    tail: new THREE.BoxGeometry(0.07, 0.32, 0.03),
    starGeo,
    starMat: new THREE.MeshBasicMaterial({ color: hdr(0xffd36b, 2.6) }),
    halo: new THREE.SpriteMaterial({
      map: glowTexture(), color: 0xffd36b, transparent: true, opacity: 0.6,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }),
    ring: new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.56, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false }),
    ),
  };
  R.ring.renderOrder = 10;
  return R;
}

const BUILDERS = {
  wreath() {
    const r = res();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(r.torus, r.green));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const b = new THREE.Mesh(r.bulb, i % 2 ? r.bulbWarm : r.bulbRed);
      b.position.set(Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.09);
      g.add(b);
    }
    const knot = new THREE.Mesh(r.ball, r.red);
    knot.scale.set(0.08, 0.07, 0.05);
    knot.position.set(0, -0.32, 0.1);
    g.add(knot);
    return g;
  },
  bow() {
    const r = res();
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const loop = new THREE.Mesh(r.loop, r.red);
      loop.scale.set(1.35, 1, 1);
      loop.position.x = s * 0.17;
      g.add(loop);
      const tail = new THREE.Mesh(r.tail, r.red);
      tail.position.set(s * 0.09, -0.2, 0);
      tail.rotation.z = s * 0.35;
      g.add(tail);
    }
    const knot = new THREE.Mesh(r.ball, r.red);
    knot.scale.setScalar(0.075);
    g.add(knot);
    return g;
  },
  star() {
    const r = res();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(r.starGeo, r.starMat));
    const halo = new THREE.Sprite(r.halo);
    halo.scale.setScalar(1.6);
    g.add(halo);
    return g;
  },
};

const _dir = new THREE.Vector3();

export class Decorations {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
    this.selected = null;
  }

  place(type, point, normal, camera) {
    const item = BUILDERS[type]();
    item.userData.decor = type;
    item.position.copy(point).addScaledVector(normal, 0.07);
    if (Math.abs(normal.y) > 0.75) {
      // Flat surface: stand it upright facing the camera.
      _dir.subVectors(camera.position, point).setY(0).normalize();
      item.lookAt(_dir.add(item.position));
    } else {
      item.lookAt(_dir.copy(item.position).add(normal));
    }
    this.group.add(item);
    this.items.push(item);
    this.select(item);
    return item;
  }

  hitTest(ray) {
    const hits = ray.intersectObjects(this.items, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.decor) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  select(item) {
    const ring = res().ring;
    this.selected = item;
    if (item) item.add(ring);
    else ring.parent?.remove(ring);
  }

  deselect() { this.select(null); }

  rotateSelected() { this.selected?.rotateZ(Math.PI / 8); }

  scaleSelected(f) {
    if (!this.selected) return;
    const s = THREE.MathUtils.clamp(this.selected.scale.x * f, 0.5, 2.6);
    this.selected.scale.setScalar(s);
  }

  deleteSelected() {
    const it = this.selected;
    if (!it) return;
    this.deselect();
    this.group.remove(it);
    this.items.splice(this.items.indexOf(it), 1);
  }

  removeLast() {
    const it = this.items.at(-1);
    if (!it) return false;
    this.selected = it;
    this.deleteSelected();
    return true;
  }

  update(dt, t) {
    const ring = res().ring;
    if (this.selected) ring.material.opacity = 0.5 + 0.4 * Math.sin(t * 5);
  }

  clear() {
    this.deselect();
    for (const it of this.items) this.group.remove(it);
    this.items = [];
  }
}
