import * as THREE from 'three';
import { glowTexture } from './util.js';

export class Coins {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.geo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24).rotateX(Math.PI / 2);
    this.mat = new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0xb87400, emissiveIntensity: 0.7 });
    this.haloMat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xffd36b,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.items = [];
  }

  spawn(list) {
    for (const [x, y, z] of list) {
      const c = new THREE.Mesh(this.geo, this.mat);
      c.position.set(x, y, z);
      const halo = new THREE.Sprite(this.haloMat);
      halo.scale.setScalar(1.4);
      c.add(halo);
      c.userData = { base: y, phase: Math.random() * 6, collecting: 0 };
      this.group.add(c);
      this.items.push(c);
    }
  }

  /** Generous tap target: nearest coin within ~0.8m of the ray. */
  hitTest(ray) {
    let best = null;
    let bestAlong = Infinity;
    for (const c of this.items) {
      if (c.userData.collecting) continue;
      if (ray.distanceSqToPoint(c.position) < 0.8 * 0.8) {
        const along = ray.origin.distanceTo(c.position);
        if (along < bestAlong) { bestAlong = along; best = c; }
      }
    }
    return best;
  }

  collect(c) { c.userData.collecting = 0.0001; }

  update(dt, t) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const c = this.items[i];
      const u = c.userData;
      if (u.collecting) {
        u.collecting += dt * 2.4;
        c.position.y += dt * 3.2;
        c.rotation.y += dt * 18;
        c.scale.setScalar(Math.max(0.001, 1 - u.collecting));
        if (u.collecting >= 1) {
          this.group.remove(c);
          this.items.splice(i, 1);
        }
      } else {
        c.rotation.y += dt * 2;
        c.position.y = u.base + Math.sin(t * 2 + u.phase) * 0.15;
      }
    }
  }

  clear() {
    for (const c of this.items) this.group.remove(c);
    this.items = [];
  }
}
