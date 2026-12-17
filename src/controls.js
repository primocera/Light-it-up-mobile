import * as THREE from 'three';

const JOY_MAX = 56;

/**
 * Mobile: left side of the screen = floating joystick, right side = drag to look,
 * quick tap anywhere on the right = toss at that spot.
 * Desktop: WASD / arrows to walk, drag to look, click to toss.
 */
export class TouchControls {
  constructor(canvas, { onTap, onLook, onFirstInput, onFlickUp, onSlash, onTension, canTension, joy, knob }) {
    this.onTension = onTension; // hold still, then drag up/down → rope tension
    this.canTension = canTension;
    this.canvas = canvas;
    this.onTap = onTap;
    this.onFlickUp = onFlickUp; // quick upward flick → jump
    this.onSlash = onSlash; // fast swipe → (screen path) → true if it cut something
    this.onLook = onLook;
    this.onFirstInput = onFirstInput;
    this.joyEl = joy;
    this.knobEl = knob;
    this.move = new THREE.Vector2();
    this.keyMove = new THREE.Vector2();
    this.keys = new Set();
    this.roles = new Map();
    this.joyId = null;
    this.enabled = true;

    canvas.addEventListener('pointerdown', (e) => this._down(e));
    canvas.addEventListener('pointermove', (e) => this._move(e));
    canvas.addEventListener('pointerup', (e) => this._up(e, true));
    canvas.addEventListener('pointercancel', (e) => this._up(e, false));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  _down(e) {
    this.onFirstInput?.();
    if (!this.enabled) return;
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const touch = e.pointerType !== 'mouse';
    // Joystick zone: lower-left of the screen. The top-left stays free so you can
    // still tap roof edges there; a quick tap inside the zone also counts as a toss.
    const inJoyZone = e.clientX < window.innerWidth * 0.45 && e.clientY > window.innerHeight * 0.4;
    if (touch && this.joyId === null && inJoyZone) {
      this.joyId = e.pointerId;
      this.roles.set(e.pointerId, { type: 'joy', cx: e.clientX, cy: e.clientY, t: performance.now(), tap: true });
      this.joyEl.style.left = `${e.clientX}px`;
      this.joyEl.style.top = `${e.clientY}px`;
      this.joyEl.classList.add('active');
      this.knobEl.style.transform = 'translate(-50%, -50%)';
      return;
    }
    this.roles.set(e.pointerId, {
      type: 'look', touch, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), tap: true,
      path: [[e.clientX, e.clientY]], lookX: 0, lookY: 0,
    });
  }

  _move(e) {
    const r = this.roles.get(e.pointerId);
    if (!r) return;
    if (r.type === 'joy') {
      let dx = e.clientX - r.cx, dy = e.clientY - r.cy;
      const len = Math.hypot(dx, dy);
      if (len > 10) r.tap = false;
      if (len > JOY_MAX) { dx *= JOY_MAX / len; dy *= JOY_MAX / len; }
      this.knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.move.set(dx / JOY_MAX, -dy / JOY_MAX);
      return;
    }
    const dx = e.clientX - r.x, dy = e.clientY - r.y;
    if (r.type === 'tension') {
      r.x = e.clientX;
      r.y = e.clientY;
      this.onTension?.(dy);
      return;
    }
    // Held still for a moment, then started dragging: adjust the rope instead of looking.
    if (r.touch && r.tap && performance.now() - r.t > 380 && Math.hypot(e.clientX - r.sx, e.clientY - r.sy) > 8 && this.canTension?.()) {
      r.type = 'tension';
      r.x = e.clientX;
      r.y = e.clientY;
      this.onTension?.(0);
      return;
    }
    r.x = e.clientX;
    r.y = e.clientY;
    if (r.path.length < 64) r.path.push([e.clientX, e.clientY]);
    if (r.tap && Math.hypot(e.clientX - r.sx, e.clientY - r.sy) > 10) r.tap = false;
    if (!r.tap) {
      this.onLook(dx, dy, r.touch);
      r.lookX += dx;
      r.lookY += dy;
    }
  }

  _up(e, real) {
    const r = this.roles.get(e.pointerId);
    this.roles.delete(e.pointerId);
    if (!r) return;
    const dt = performance.now() - r.t;
    if (r.type === 'joy') {
      this.joyId = null;
      this.move.set(0, 0);
      this.joyEl.classList.remove('active');
      if (real && r.tap && dt < 300) this.onTap(e.clientX, e.clientY);
      // Quick flick up on the stick also hops.
      else if (real && dt < 260 && e.clientY - r.cy < -40) this.onFlickUp?.();
      return;
    }
    if (!real || r.type === 'tension') return;
    if (r.tap && dt < 400) { this.onTap(e.clientX, e.clientY); return; }
    if (r.tap || !r.touch) return;
    // Gestures: a fast swipe across a rope cuts it; a quick flick up jumps.
    // Either way the camera nudge the swipe caused is put back.
    const ddx = e.clientX - r.sx, ddy = e.clientY - r.sy;
    const len = Math.hypot(ddx, ddy);
    const fast = dt < 320 && len > 55 && len / dt > 0.35;
    if (!fast) return;
    r.path.push([e.clientX, e.clientY]);
    let used = !!this.onSlash?.(r.path);
    if (!used && ddy < -60 && Math.abs(ddx) < Math.abs(ddy) * 0.7) {
      this.onFlickUp?.();
      used = true;
    }
    if (used) this.onLook(-r.lookX, -r.lookY, r.touch);
  }

  reset() {
    this.roles.clear();
    this.joyId = null;
    this.move.set(0, 0);
    this.joyEl.classList.remove('active');
  }

  moveVector() {
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (x || y) return this.keyMove.set(x, y).normalize();
    return this.move;
  }
}
