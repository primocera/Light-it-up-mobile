import * as THREE from 'three';
import { clamp } from './util.js';
import { Ferret } from './ferret.js';

const RADIUS = 0.3;
const PIVOT_H = 1.35; // camera orbits a point this high above the ferret's feet
const CAM_DIST = 4.4; // high and behind, looking down on the ferret like the PC game
const PITCH_MIN = -0.7; // looking up
const PITCH_MAX = 1.15; // looking down
const TURN_RATE = 12;
const GRAVITY = 24;
const JUMP_V = 7.6; // apex ≈ 1.2 m: enough to hop onto a car hood or a boulder
const STEP_UP = 0.32; // ledges lower than this are walked onto
const EYE_H = 0.82; // first-person eye height above the feet

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _d = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _v2 = new THREE.Vector3();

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
    this.model = new Ferret({ satchel: true });
    this.ferret = this.model.group;
    scene.add(this.ferret);

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0.42;
    this.facing = 0;
    this.targetFacing = 0;
    this.faceHold = 0;
    this.speed = 4.6;
    this.vel = new THREE.Vector3(); // horizontal velocity (momentum)
    this.launch = null; // trampoline arc carrying you onto a roof
    this.moving = 0;
    this.bobPhase = 0;
    this.colliders = [];
    this.bounds = 30;
    this.surfaces = [];
    this.camDist = CAM_DIST;
    this.maxCam = CAM_DIST; // shortened indoors
    this.raycaster = new THREE.Raycaster();
    this.vy = 0;
    this.grounded = true;
    this.firstPerson = false;
    this.onLand = null; // (impactSpeed) → void
    this.onJump = null; // auto-jumps (touch) report here for the sound
    this.autoJump = false; // phones: walking into a rock / car hops onto it
    this._autoCd = 0;
  }

  /** Returns true if the jump started (you can't double-jump). */
  jump() {
    if (!this.grounded) return false;
    this.vy = JUMP_V;
    this.grounded = false;
    this.model.playJump();
    return true;
  }

  setFirstPerson(v) {
    this.firstPerson = v;
    if (!v) this.pitch = clamp(this.pitch, PITCH_MIN, PITCH_MAX);
    if (v) this.facing = this.targetFacing = this.yaw;
    this._near = undefined;
  }

  /** Something you could hop onto right in front of you (a rock or car, not a wall)? */
  _ledgeAhead(dir) {
    const x = this.pos.x + dir.x * (RADIUS + 0.35), z = this.pos.z + dir.z * (RADIUS + 0.35);
    for (const c of this.colliders) {
      if (c.top === undefined) continue;
      const rise = c.top - this.pos.y;
      if (rise <= STEP_UP || rise > 1.15) continue;
      if (inside(c, x, z)) return true;
    }
    return false;
  }

  /** Height you'd stand at here: the snow, or the top of a rock / car under you. */
  supportAt(x, z, feet) {
    let top = 0;
    this._supportC = null;
    for (const c of this.colliders) {
      let h;
      if (c.roof) h = roofHeight(c, x, z);
      else if (c.top !== undefined && inside(c, x, z, c.type === 'circle' ? c.r * 0.8 : 0)) h = c.top;
      if (h === undefined || h > feet + STEP_UP || h <= top) continue;
      top = h;
      this._supportC = c;
    }
    return top;
  }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, 0, z);
    this.vy = 0;
    this.grounded = true;
    this.yaw = yaw;
    this.facing = this.targetFacing = yaw;
    this.pitch = 0.42;
    this.moving = 0;
    this.vel.set(0, 0, 0);
    this.launch = null;
    this.faceHold = 0;
    this.camDist = Math.min(this.maxCam, CAM_DIST);
    this._apply(0);
  }

  look(dx, dy, touch) {
    const s = touch ? 0.0062 : 0.0042;
    this.yaw -= dx * s;
    const lo = this.firstPerson ? -1.35 : PITCH_MIN, hi = this.firstPerson ? 1.35 : PITCH_MAX;
    this.pitch = clamp(this.pitch + dy * s, lo, hi);
  }

  faceToward(point) {
    const dx = point.x - this.pos.x, dz = point.z - this.pos.z;
    if (dx * dx + dz * dz < 1e-4) return;
    this.targetFacing = Math.atan2(-dx, -dz);
    this.faceHold = 0.7;
  }

  playThrow() { this.model.playThrow(); }

  handWorld(out) { return this.model.handWorld(out); }

  coilWorld(out) { return this.model.coilWorld(out); }

  setHeld(def) { this.model.setHeld(def); }

  update(dt, move) {
    _fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _d.set(0, 0, 0).addScaledVector(_fwd, move.y).addScaledVector(_right, move.x);
    const mag = Math.min(1, _d.length());
    if (mag > 0.05) {
      this.targetFacing = Math.atan2(-_d.x, -_d.z);
      this.faceHold = 0;
      _d.normalize();
      if (this.autoJump && this.grounded && this._autoCd <= 0 && this._ledgeAhead(_d)) {
        if (this.jump()) { this.onJump?.(); this._autoCd = 0.5; }
      }
    } else if (this.faceHold > 0) {
      this.faceHold -= dt;
    }
    // Momentum: ease up to speed and glide to a stop (less grip in the air).
    _v2.copy(_d).multiplyScalar(mag > 0.05 ? mag * this.speed : 0);
    if (this.launch) {
      // Trampoline arc: carried toward the roof, you can still nudge it.
      _v2.multiplyScalar(0.25).add(this.launch);
      this.vel.copy(_v2);
    } else {
      const grip = this.grounded ? (mag > 0.05 ? 10 : 7) : 2.5;
      this.vel.lerp(_v2, Math.min(1, dt * grip));
    }
    this.pos.addScaledVector(this.vel, dt);
    this._autoCd -= dt;
    this._collide();
    // In first person the body always faces where you look.
    if (this.firstPerson && this.faceHold <= 0) this.targetFacing = this.yaw;
    this.facing += angDiff(this.facing, this.targetFacing) * Math.min(1, dt * TURN_RATE);

    // Vertical: gravity, jumping, landing on rocks / cars.
    const support = this.supportAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.grounded && support < this.pos.y - 0.05) {
      // Walking down a roof slope: stick to it. Off an edge: fall.
      if (this.pos.y - support < 0.4 && support > 0.05) this.pos.y = support;
      else this.grounded = false;
    }
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= support) {
        const impact = -this.vy;
        this.pos.y = support;
        this.vy = 0;
        this.grounded = true;
        if (this.launch) { this.vel.multiplyScalar(0.3); this.launch = null; }
        const c = this._supportC;
        if (c?.bounce) {
          // Trampoline: boing! Arcs you up onto the roof it stands beside.
          this.vy = c.bounce;
          this.grounded = false;
          c.squash = 1;
          if (c.aim) {
            // Time until we come back down to roof height, then aim there.
            const H = c.aim.y - this.pos.y, a = GRAVITY / 2;
            const t = (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy - 4 * a * H))) / (2 * a);
            this.launch = new THREE.Vector3((c.aim.x - this.pos.x) / t, 0, (c.aim.z - this.pos.z) / t);
          }
          this.model.playJump();
          this.onBounce?.();
        } else {
          this.model.playLand(Math.min(1, impact / 9));
          this.onLand?.(impact);
        }
      }
    } else {
      this.pos.y = support; // step up small ledges
    }

    const spd = Math.hypot(this.vel.x, this.vel.z) / this.speed;
    this.moving += (Math.min(1, spd) - this.moving) * Math.min(1, dt * 8);
    this.bobPhase += dt * 11 * this.moving;
    this._apply(dt);
  }

  _collide() {
    const p = this.pos;
    for (const c of this.colliders) {
      // Anything you're standing on (or above) doesn't block you sideways.
      if (c.noblock || (c.top !== undefined && p.y >= c.top - STEP_UP)) continue;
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
    this.model.update(dt, this.grounded ? this.moving : 0, this.bobPhase, this.grounded ? 0 : this.vy);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    _dir.set(-Math.sin(this.yaw) * cp, -sp, -Math.cos(this.yaw) * cp);
    const cam = this.camera;

    if (this.firstPerson) {
      // Eyes just in front of the ferret's face; the body is hidden.
      cam.position.set(
        this.pos.x - Math.sin(this.yaw) * 0.12,
        this.pos.y + EYE_H + Math.sin(this.bobPhase * 2) * 0.02 * this.moving,
        this.pos.z - Math.cos(this.yaw) * 0.12,
      );
      cam.rotation.set(-this.pitch, this.yaw, 0);
      if (this._near !== true) { this._near = true; this.ferret.visible = false; }
      return;
    }

    // Third person: orbit behind the pivot along the view direction.
    _pivot.set(this.pos.x, this.pos.y + PIVOT_H + Math.sin(this.bobPhase) * 0.015 * this.moving, this.pos.z);

    // Pull in if a wall / roof / tree is between the pivot and the camera.
    let want = this.maxCam;
    if (this.surfaces.length) {
      this.raycaster.set(_pivot, _dir.clone().negate());
      this.raycaster.far = this.maxCam + 0.3;
      const hits = this.raycaster.intersectObjects(this.surfaces, false);
      for (const h of hits) {
        if (h.point.y < this.pos.y + 0.35) continue; // whatever you stand on: handled by the height clamp
        want = Math.max(0.7, h.distance - 0.3);
        break;
      }
    }
    // Snap in quickly, ease back out.
    const rate = want < this.camDist ? 30 : 4;
    this.camDist += (want - this.camDist) * (dt ? Math.min(1, dt * rate) : 1);

    cam.position.copy(_pivot).addScaledVector(_dir, -this.camDist);
    if (cam.position.y < this.pos.y + 0.3) cam.position.y = this.pos.y + 0.3;
    cam.rotation.set(-this.pitch, this.yaw, 0);

    // Fade the ferret out if the camera gets right on top of it.
    const near = this.camDist < 1.2 || this.hidden; // hidden: sitting in a vehicle
    if (near !== this._near) {
      this._near = near;
      this.ferret.visible = !near;
    }
  }
}

/** Is (x, z) inside collider c (shrunk by `shrink` for circles)? */
function inside(c, x, z, shrinkR = 0) {
  if (c.type === 'circle') {
    const r = shrinkR || c.r;
    return (x - c.x) ** 2 + (z - c.z) ** 2 < r * r;
  }
  const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
  const dx = x - c.x, dz = z - c.z;
  return Math.abs(dx * cs - dz * sn) < c.hw && Math.abs(dx * sn + dz * cs) < c.hd;
}

/** Height of a walkable roof at (x, z), or undefined if outside it. */
function roofHeight(c, x, z) {
  const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
  const dx = x - c.x, dz = z - c.z;
  const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  const r = c.roof;
  if (r.type === 'flat') {
    if (Math.abs(lx) > r.E || Math.abs(lz) > r.halfD) return undefined;
    return r.h;
  }
  if (r.type === 'gableZ') {
    if (Math.abs(lx) > r.E || Math.abs(lz) > r.halfD) return undefined;
    return r.h + r.rh * (1 - Math.abs(lx) / r.E);
  }
  if (r.type === 'gable') {
    if (Math.abs(lx) > r.E || Math.abs(lz) > r.halfD) return undefined;
    return r.h + r.rh * (1 - Math.abs(lz) / r.halfD);
  }
  if (Math.abs(lx) > c.hw || Math.abs(lz) > c.hd) return undefined;
  return r.y0 + (r.y1 - r.y0) * ((lz + c.hd) / (2 * c.hd));
}
