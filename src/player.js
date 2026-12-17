import * as THREE from 'three';
import { clamp } from './util.js';
import { Ferret } from './ferret.js';

const RADIUS = 0.3;
const PIVOT_H = 1.9; // camera orbits a point this high above the ferret's feet
const CAM_DIST = 3.2;
const PITCH_MIN = -0.7; // looking up
const PITCH_MAX = 1.15; // looking down
const TURN_RATE = 12;

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _d = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** Shortest signed angle from a to b. */
const angDiff = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * Third-person ferret. `yaw`/`pitch` belong to the camera (pitch > 0 looks
 * down); the ferret turns toward where it walks or where it's tossing.
 */
export class Player {
  constructor(camera, scene) {
    this.camera = camera;
    camera.rotation.order = 'YXZ';
    this.model = new Ferret();
    this.ferret = this.model.group;
    scene.add(this.ferret);

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.28;
    this.facing = 0;
    this.targetFacing = 0;
    this.faceHold = 0;
    this.speed = 3.8;
    this.moving = 0;
    this.bobPhase = 0;
    this.colliders = [];
    this.bounds = 30;
    this.surfaces = [];
    this.camDist = CAM_DIST;
    this.raycaster = new THREE.Raycaster();
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.facing = this.targetFacing = yaw;
    this.pitch = 0.28;
    this.moving = 0;
    this.faceHold = 0;
    this.camDist = CAM_DIST;
    this._apply(0);
  }

  look(dx, dy, touch) {
    const s = touch ? 0.0062 : 0.0042;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch + dy * s, PITCH_MIN, PITCH_MAX);
  }

  faceToward(point) {
    const dx = point.x - this.pos.x, dz = point.z - this.pos.z;
    if (dx * dx + dz * dz < 1e-4) return;
    this.targetFacing = Math.atan2(-dx, -dz);
    this.faceHold = 0.7;
  }

  playThrow() { this.model.playThrow(); }

  handWorld(out) { return this.model.handWorld(out); }

  setHeld(def) { this.model.setHeld(def); }

  update(dt, move) {
    _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _d.set(0, 0, 0).addScaledVector(_fwd, move.y).addScaledVector(_right, move.x);
    const mag = Math.min(1, _d.length());
    if (mag > 0.05) {
      this.targetFacing = Math.atan2(-_d.x, -_d.z);
      this.faceHold = 0;
      _d.normalize().multiplyScalar(mag * this.speed * dt);
      this.pos.add(_d);
      this._collide();
    } else if (this.faceHold > 0) {
      this.faceHold -= dt;
    }
    this.facing += angDiff(this.facing, this.targetFacing) * Math.min(1, dt * TURN_RATE);

    this.moving += ((mag > 0.05 ? mag : 0) - this.moving) * Math.min(1, dt * 8);
    this.bobPhase += dt * 11 * this.moving;
    this._apply(dt);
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

  _apply(dt) {
    // Ferret.
    this.ferret.position.copy(this.pos);
    this.ferret.rotation.y = this.facing;
    this.model.update(dt, this.moving, this.bobPhase);

    // Camera: orbit behind the pivot along the view direction.
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    _dir.set(-Math.sin(this.yaw) * cp, -sp, -Math.cos(this.yaw) * cp);
    _pivot.set(this.pos.x, PIVOT_H + Math.sin(this.bobPhase) * 0.015 * this.moving, this.pos.z);

    // Pull in if a wall / roof / tree is between the pivot and the camera.
    let want = CAM_DIST;
    if (this.surfaces.length) {
      this.raycaster.set(_pivot, _dir.clone().negate());
      this.raycaster.far = CAM_DIST + 0.3;
      const hits = this.raycaster.intersectObjects(this.surfaces, false);
      for (const h of hits) {
        if (h.point.y < 0.35) continue; // ground: handled by the height clamp
        want = Math.max(0.7, h.distance - 0.3);
        break;
      }
    }
    // Snap in quickly, ease back out.
    const rate = want < this.camDist ? 30 : 4;
    this.camDist += (want - this.camDist) * (dt ? Math.min(1, dt * rate) : 1);

    const cam = this.camera;
    cam.position.copy(_pivot).addScaledVector(_dir, -this.camDist);
    if (cam.position.y < 0.3) cam.position.y = 0.3;
    cam.rotation.set(-this.pitch, this.yaw, 0);

    // Fade the ferret out if the camera gets right on top of it.
    const near = this.camDist < 1.2;
    if (near !== this._near) {
      this._near = near;
      this.ferret.visible = !near;
    }
  }
}
