import * as THREE from 'three';
import { clamp } from './util.js';

const RADIUS = 0.35;
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _d = new THREE.Vector3();

/** First-person walker with simple circle/oriented-box collisions. */
export class Player {
  constructor(camera) {
    this.camera = camera;
    camera.rotation.order = 'YXZ';
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.05;
    this.eye = 1.65;
    this.speed = 4.2;
    this.colliders = [];
    this.bounds = 30;
    this.bobPhase = 0;
    this.moving = 0; // 0..1 smoothed
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.pitch = 0.08;
    this._apply();
  }

  look(dx, dy, touch) {
    const s = touch ? 0.0062 : 0.0042;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.3, 1.25);
  }

  update(dt, move) {
    _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _d.set(0, 0, 0).addScaledVector(_fwd, move.y).addScaledVector(_right, move.x);
    const mag = Math.min(1, _d.length());
    if (mag > 0.01) {
      _d.normalize().multiplyScalar(mag * this.speed * dt);
      this.pos.add(_d);
      this._collide();
    }
    this.moving += ((mag > 0.05 ? mag : 0) - this.moving) * Math.min(1, dt * 8);
    this.bobPhase += dt * 9 * this.moving;
    this._apply();
  }

  _collide() {
    const p = this.pos;
    for (const c of this.colliders) {
      if (c.type === 'circle') {
        const dx = p.x - c.x, dz = p.z - c.z;
        const min = c.r + RADIUS;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = c.x + (dx / d) * min;
          p.z = c.z + (dz / d) * min;
        }
      } else {
        // Oriented box: go to local space, push out along the shallow axis.
        const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
        const dx = p.x - c.x, dz = p.z - c.z;
        let lx = dx * cs - dz * sn;
        let lz = dx * sn + dz * cs;
        const hw = c.hw + RADIUS, hd = c.hd + RADIUS;
        if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
          if (hw - Math.abs(lx) < hd - Math.abs(lz)) lx = Math.sign(lx || 1) * hw;
          else lz = Math.sign(lz || 1) * hd;
          p.x = c.x + lx * cs + lz * sn;
          p.z = c.z - lx * sn + lz * cs;
        }
      }
    }
    const r = Math.hypot(p.x, p.z);
    if (r > this.bounds) p.multiplyScalar(this.bounds / r);
  }

  _apply() {
    const bob = Math.sin(this.bobPhase) * 0.045 * this.moving;
    this.camera.position.set(this.pos.x, this.eye + bob, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}
