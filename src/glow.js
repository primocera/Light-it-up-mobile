import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Colour spill: a small fixed pool of point lights that follow the hung
// strands (and lit lamps) closest to the player, so the bulbs actually tint
// the walls, roof edges and snow around them. The count never changes, so no
// shader recompiles; unused lights fade to zero.
// ---------------------------------------------------------------------------
const _c = new THREE.Color();
const _sum = new THREE.Color();

export class LightPool {
  constructor(scene, count = 6) {
    this.lights = [];
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffc27a, 0, 7.5, 1.6);
      l.userData = { want: 0, wantColor: new THREE.Color(0xffc27a), key: null };
      scene.add(l);
      this.lights.push(l);
    }
    this.active = count;
    this.timer = 0;
  }

  /** Use only the first n lights (battery saver). */
  setActive(n) { this.active = Math.min(n, this.lights.length); }

  /**
   * @param center player position
   * @param sources [{ pos, colors?|color?, n, strength? }]
   */
  update(dt, center, sources) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.2;
      // Nearest sources win; merge ones that sit almost on top of each other.
      const picked = [];
      sources
        .map((s) => ({ s, d: s.pos.distanceToSquared(center) }))
        .sort((a, b) => a.d - b.d)
        .forEach(({ s }) => {
          if (picked.length >= this.active) return;
          if (picked.some((p) => p.pos.distanceToSquared(s.pos) < 2.2 * 2.2)) return;
          picked.push(s);
        });
      this.lights.forEach((l, i) => {
        const s = picked[i];
        if (!s) { l.userData.want = 0; return; }
        if (s.colors) {
          _sum.setRGB(0, 0, 0);
          for (const c of s.colors) _sum.add(_c.setHex(c));
          _sum.multiplyScalar(1 / s.colors.length);
          // Keep some saturation so mixed strands don't turn grey.
          const hsl = {};
          _sum.getHSL(hsl);
          _sum.setHSL(hsl.h, Math.min(1, hsl.s * 1.8 + 0.15), 0.55);
          l.userData.wantColor.copy(_sum);
        } else {
          l.userData.wantColor.setHex(s.color);
        }
        const strength = s.strength ?? Math.min(4.5, 1.5 + s.n * 0.18);
        // Jump straight to a new spot when switching sources (no light sliding across town).
        if (l.userData.key !== s && l.intensity < 0.3) l.position.copy(s.pos);
        l.userData.key = s;
        l.userData.target = s.pos;
        l.userData.want = strength;
      });
    }
    for (const l of this.lights) {
      const u = l.userData;
      if (u.target) l.position.lerp(u.target, Math.min(1, dt * 8));
      l.intensity += (u.want - l.intensity) * Math.min(1, dt * 4);
      l.color.lerp(u.wantColor, Math.min(1, dt * 4));
    }
  }
}
