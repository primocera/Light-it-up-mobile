import * as THREE from 'three';
import { buildItemModel } from './items.js';
import { hdr } from './util.js';

const REST = new THREE.Vector3(0.3, -0.3, -0.62);

/** The item you're holding, shown in the bottom-right of the first-person view. */
export class ViewModel {
  constructor(camera) {
    this.root = new THREE.Group();
    this.root.position.copy(REST);
    camera.add(this.root);
    this.holder = new THREE.Group();
    this.root.add(this.holder);
    this.kickT = 0;
    this.spin = 0;
    this.coilGeo = new THREE.TorusGeometry(0.09, 0.022, 8, 24);
    this.bulbGeo = new THREE.SphereGeometry(1, 8, 6);
    this.cache = new Map();
  }

  setItem(def) {
    this.holder.clear();
    let model = this.cache.get(def.id);
    if (!model) {
      model = def.kind === 'strand' ? this._coil(def.style) : this._item(def);
      this.cache.set(def.id, model);
    }
    this.holder.add(model);
    this.kickT = 0.6; // little "pull out" pop
  }

  _coil(style) {
    const g = new THREE.Group();
    const wire = new THREE.Mesh(
      this.coilGeo,
      new THREE.MeshLambertMaterial({ color: style.garland ? 0x1f5a35 : 0x1b2a1b }),
    );
    if (style.garland) wire.scale.setScalar(1.25);
    g.add(wire);
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = style.colors[i % style.colors.length];
      const b = new THREE.Mesh(this.bulbGeo, new THREE.MeshBasicMaterial({ color: hdr(c, 1.1) }));
      b.scale.setScalar(Math.min(0.017, style.bulb * 0.17));
      b.position.set(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.02);
      g.add(b);
      if (style.icicle && i % 2 === 0) {
        const d = b.clone();
        d.position.y -= 0.035;
        g.add(d);
      }
    }
    g.rotation.set(-0.5, -0.5, 0.2);
    g.scale.setScalar(0.5);
    return g;
  }

  _item(def) {
    const m = buildItemModel(def.id);
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3()).length();
    const s = 0.22 / Math.max(size, 0.01);
    m.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3()).multiplyScalar(s);
    m.position.sub(c);
    const g = new THREE.Group();
    g.add(m);
    g.rotation.set(0.15, -0.5, 0);
    return g;
  }

  kick() { this.kickT = 1; }

  update(dt, t, player) {
    this.kickT = Math.max(0, this.kickT - dt * 4);
    const k = Math.sin(this.kickT * Math.PI);
    const bob = player.moving;
    // Keep the held item in the lower-right corner whatever the screen shape.
    const cam = player.camera;
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    // Portrait: tuck it between the joystick and the TOSS button so it isn't hidden.
    const portrait = cam.aspect < 1;
    const rx = -REST.z * tanV * cam.aspect * (portrait ? 0.22 : 0.62);
    const ry = REST.z * tanV * (portrait ? 0.6 : 0.55);
    this.root.scale.setScalar(portrait ? 0.75 : 1);
    this.root.position.set(
      rx + Math.cos(player.bobPhase * 0.5) * 0.012 * bob,
      ry + Math.abs(Math.sin(player.bobPhase * 0.5)) * 0.015 * bob + Math.sin(t * 1.6) * 0.004 + k * 0.05,
      REST.z - k * 0.12,
    );
    this.root.rotation.x = k * 0.6;
    // Animate candle flames held in hand too.
    this.holder.traverse((o) => {
      if (o.userData.flame !== undefined) o.scale.y = o.scale.x * 1.9 * (1 + Math.sin(t * 13 + o.userData.flame) * 0.12);
    });
  }
}
