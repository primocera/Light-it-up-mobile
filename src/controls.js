import * as THREE from 'three';

const JOY_MAX = 56;

/**
 * Mobile: left side of the screen = floating joystick, right side = drag to look,
 * quick tap anywhere on the right = toss at that spot.
 * Desktop: WASD / arrows to walk, drag to look, click to toss.
 */
export class TouchControls {
  constructor(canvas, { onTap, onLook, onFirstInput, joy, knob }) {
    this.canvas = canvas;
    this.onTap = onTap;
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
    r.x = e.clientX;
    r.y = e.clientY;
    if (r.tap && Math.hypot(e.clientX - r.sx, e.clientY - r.sy) > 10) r.tap = false;
    if (!r.tap) this.onLook(dx, dy, r.touch);
  }

  _up(e, real) {
    const r = this.roles.get(e.pointerId);
    this.roles.delete(e.pointerId);
    if (!r) return;
    if (r.type === 'joy') {
      this.joyId = null;
      this.move.set(0, 0);
      this.joyEl.classList.remove('active');
      if (real && r.tap && performance.now() - r.t < 300) this.onTap(e.clientX, e.clientY);
      return;
    }
    if (real && r.tap && performance.now() - r.t < 400) this.onTap(e.clientX, e.clientY);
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
