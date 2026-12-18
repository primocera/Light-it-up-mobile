// Illustrated poster map of the town ("Welcome to Bellflower"), drawn on a
// canvas like the PC game's map: a mint snowfield packed with thousands of
// tiny pines, thin looping lanes with dashed edges, a river and lake, a row
// of mountains, ~20 little clusters of colourful buildings, a small title
// and a compass. Playable neighbourhoods glow once they're lit.

export const MAP_W = 1000;
export const MAP_H = 690;

/** Playable neighbourhood (level) centres, in level order. */
export const SPOTS = [
  [240, 455],
  [430, 520],
  [745, 470],
  [640, 265],
  [345, 220],
  [880, 300], // Frostfall Lake, by the lake on the poster
];

// --- Geography -------------------------------------------------------------
const RIVERS = [
  { pts: [[150, -10], [138, 60], [108, 140], [86, 240], [100, 340], [80, 440], [96, 540], [62, 700]], w: 22 },
  { pts: [[872, -10], [892, 70], [946, 160], [944, 250], [930, 318]], w: 16 },
];
const LAKES = [[934, 338, 48, 30], [690, 612, 40, 20]];

const LOOP = [[160, 175], [300, 128], [480, 140], [640, 112], [800, 150], [872, 255], [862, 385], [800, 475], [700, 545],
  [560, 566], [420, 566], [292, 545], [202, 470], [170, 360], [160, 265], [160, 175]];
const ROADS = [
  LOOP,
  [[292, 545], [330, 432], [420, 385], [520, 392], [600, 440], [700, 545]],
  [[420, 385], [440, 285], [480, 140]],
  [[520, 392], [560, 305], [640, 255], [800, 150]],
  [[170, 360], [260, 332], [335, 302], [440, 285]],
  [[640, 255], [760, 300], [862, 385]],
  [[160, 175], [90, 100], [30, 30]],
  [[872, 255], [960, 245], [1010, 236]],
  [[560, 566], [566, 640], [548, 700]],
  [[202, 470], [120, 512], [-10, 560]],
  [[640, 112], [662, 50], [680, -10]],
  [[330, 432], [270, 470], [262, 520], [292, 545]],
  [[600, 440], [690, 410], [760, 300]],
  [[300, 128], [270, 60], [300, -10]],
];

// Decorative clusters (not playable): [x, y, kind, count]
const DECOR = [
  [230, 300, 'mix', 4], [520, 215, 'church', 0], [560, 470, 'hall', 0], [790, 230, 'mix', 5],
  [655, 470, 'carousel', 0], [820, 560, 'mix', 4], [300, 620, 'mix', 4], [130, 600, 'mill', 0],
  [470, 70, 'mix', 3], [760, 90, 'mix', 4], [900, 470, 'mix', 3], [610, 360, 'shops', 4],
  [180, 395, 'mix', 3], [380, 360, 'shops', 3],
];

// --- Helpers ---------------------------------------------------------------
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Catmull-Rom → array of cubic segments + dense samples. */
function spline(pts) {
  const segs = [];
  const samples = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    segs.push([p1, c1, c2, p2]);
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, u = 1 - t;
      samples.push([
        u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0],
        u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1],
      ]);
    }
  }
  return { segs, samples };
}

function tracePath(g, segs) {
  g.beginPath();
  g.moveTo(segs[0][0][0], segs[0][0][1]);
  for (const [, c1, c2, p2] of segs) g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p2[0], p2[1]);
}

/** Coarse occupancy grid so pines stay off roads, water and buildings. */
class Mask {
  constructor(cell = 4) {
    this.cell = cell;
    this.w = Math.ceil(MAP_W / cell);
    this.h = Math.ceil(MAP_H / cell);
    this.a = new Uint8Array(this.w * this.h);
  }
  disc(x, y, r) {
    const c = this.cell;
    for (let gy = Math.max(0, Math.floor((y - r) / c)); gy <= Math.min(this.h - 1, Math.floor((y + r) / c)); gy++) {
      for (let gx = Math.max(0, Math.floor((x - r) / c)); gx <= Math.min(this.w - 1, Math.floor((x + r) / c)); gx++) {
        if ((gx * c - x) ** 2 + (gy * c - y) ** 2 <= r * r) this.a[gy * this.w + gx] = 1;
      }
    }
  }
  rect(x0, y0, x1, y1) {
    const c = this.cell;
    for (let gy = Math.max(0, Math.floor(y0 / c)); gy <= Math.min(this.h - 1, Math.floor(y1 / c)); gy++) {
      for (let gx = Math.max(0, Math.floor(x0 / c)); gx <= Math.min(this.w - 1, Math.floor(x1 / c)); gx++) this.a[gy * this.w + gx] = 1;
    }
  }
  test(x, y) {
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    if (gx < 0 || gy < 0 || gx >= this.w || gy >= this.h) return true;
    return !!this.a[gy * this.w + gx];
  }
}

// --- Buildings ---------------------------------------------------------------
const WALLS = ['#b5483b', '#e3883f', '#e9c14d', '#efe3c8', '#4f9a94', '#4a72b0', '#8a6aa8', '#a8623e', '#d66a5a', '#6aa86e'];
const ROOFS = ['#7d2b26', '#5e3a28', '#46506a', '#2f6b66', '#b9552a', '#6a3d6e'];
const BULBS = ['#ff4a4a', '#ffd23b', '#4fa8ff', '#5fff8a', '#ff8a3b'];
const INK = '#3a2a26';

function windowsRow(g, x, y, w, n, lit, size = 4) {
  g.fillStyle = lit ? '#ffd86b' : '#2c3a5a';
  const gap = w / (n + 1);
  for (let i = 1; i <= n; i++) g.fillRect(x + gap * i - size / 2, y, size, size + 1);
}

function stringLights(g, pts, lit) {
  if (!lit) return;
  let k = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 4));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      g.fillStyle = BULBS[k++ % BULBS.length];
      g.beginPath();
      g.arc(ax + (bx - ax) * t, ay + (by - ay) * t + 1.2, 1.3, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Front-elevation cabin / house. (x, y) = bottom centre. */
function house(g, x, y, w, h, wall, roof, lit, stories = 1) {
  const rh = w * 0.42;
  g.lineWidth = 1;
  g.strokeStyle = INK;
  g.fillStyle = wall;
  g.fillRect(x - w / 2, y - h, w, h);
  g.strokeRect(x - w / 2, y - h, w, h);
  // roof
  g.fillStyle = roof;
  g.beginPath();
  g.moveTo(x - w / 2 - 3, y - h);
  g.lineTo(x, y - h - rh);
  g.lineTo(x + w / 2 + 3, y - h);
  g.closePath();
  g.fill();
  g.stroke();
  // snow on the roof
  g.fillStyle = '#fbfdff';
  g.beginPath();
  g.moveTo(x - w / 2 - 3, y - h);
  g.lineTo(x, y - h - rh);
  g.lineTo(x + w / 2 + 3, y - h);
  g.lineTo(x + w / 2 - 1, y - h + 2.5);
  g.lineTo(x, y - h - rh + 5);
  g.lineTo(x - w / 2 + 1, y - h + 2.5);
  g.closePath();
  g.fill();
  // door + windows
  g.fillStyle = '#4a2e22';
  g.fillRect(x - 2.5, y - 8, 5, 8);
  for (let s = 0; s < stories; s++) windowsRow(g, x - w / 2, y - h + 4 + s * 11, w, Math.max(2, Math.round(w / 10)), lit);
  stringLights(g, [[x - w / 2 - 3, y - h], [x, y - h - rh], [x + w / 2 + 3, y - h]], lit);
}

/** Flat-roof shop with a striped awning. */
function shop(g, x, y, w, h, wall, lit) {
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.fillStyle = wall;
  g.fillRect(x - w / 2, y - h, w, h);
  g.strokeRect(x - w / 2, y - h, w, h);
  g.fillStyle = '#fbfdff';
  g.fillRect(x - w / 2 - 1.5, y - h - 3, w + 3, 3.5);
  windowsRow(g, x - w / 2, y - h + 4, w, Math.max(2, Math.round(w / 9)), lit);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#fff4e0' : '#c83a3a';
    g.fillRect(x - w / 2 + (w / 6) * i, y - 11, w / 6, 3);
  }
  g.fillStyle = lit ? '#ffe9a0' : '#3a4a6a';
  g.fillRect(x - w / 4, y - 7, w / 2, 7);
  stringLights(g, [[x - w / 2, y - h - 2], [x + w / 2, y - h - 2]], lit);
}

function church(g, x, y, lit) {
  house(g, x + 6, y, 26, 18, '#efe3c8', '#46506a', lit);
  g.strokeStyle = INK;
  g.fillStyle = '#efe3c8';
  g.fillRect(x - 14, y - 34, 11, 34);
  g.strokeRect(x - 14, y - 34, 11, 34);
  g.fillStyle = '#46506a';
  g.beginPath();
  g.moveTo(x - 16, y - 34); g.lineTo(x - 8.5, y - 54); g.lineTo(x - 1, y - 34);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = lit ? '#ffd86b' : '#2c3a5a';
  g.beginPath(); g.arc(x - 8.5, y - 26, 3, 0, Math.PI * 2); g.fill();
}

function hall(g, x, y, lit) {
  g.strokeStyle = INK;
  g.lineWidth = 1;
  g.fillStyle = '#f2ece0';
  g.fillRect(x - 26, y - 22, 52, 22);
  g.strokeRect(x - 26, y - 22, 52, 22);
  g.fillStyle = '#d9cfbd';
  for (let i = 0; i < 6; i++) g.fillRect(x - 22 + i * 8.4, y - 19, 3, 19);
  g.fillStyle = '#f2ece0';
  g.beginPath(); g.moveTo(x - 29, y - 22); g.lineTo(x, y - 34); g.lineTo(x + 29, y - 22); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#5a7d9a';
  g.beginPath(); g.arc(x, y - 36, 9, Math.PI, 0); g.fill(); g.stroke();
  g.fillStyle = '#fbfdff';
  g.beginPath(); g.arc(x, y - 36, 9, Math.PI, Math.PI * 1.5); g.lineTo(x, y - 36); g.fill();
  stringLights(g, [[x - 29, y - 22], [x, y - 34], [x + 29, y - 22]], lit);
}

function carousel(g, x, y) {
  g.strokeStyle = INK;
  g.fillStyle = '#f4e6c8';
  g.fillRect(x - 15, y - 12, 30, 12);
  g.strokeRect(x - 15, y - 12, 30, 12);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#fff4e0' : '#d9463b';
    g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x - 18 + i * 6, y - 12); g.lineTo(x - 12 + i * 6, y - 12); g.closePath(); g.fill();
  }
  g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x - 18, y - 12); g.lineTo(x + 18, y - 12); g.closePath(); g.stroke();
  g.fillStyle = '#ffd23b';
  g.beginPath(); g.arc(x, y - 31, 2, 0, Math.PI * 2); g.fill();
}

function windmill(g, x, y) {
  g.strokeStyle = INK;
  g.fillStyle = '#e98b3a';
  g.beginPath(); g.moveTo(x - 7, y); g.lineTo(x - 5, y - 24); g.lineTo(x + 5, y - 24); g.lineTo(x + 7, y); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#b9552a';
  g.beginPath(); g.moveTo(x - 7, y - 24); g.lineTo(x, y - 32); g.lineTo(x + 7, y - 24); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#f4ead6';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    g.save(); g.translate(x, y - 26); g.rotate(a);
    g.fillRect(-2, -20, 4, 18); g.strokeRect(-2, -20, 4, 18);
    g.restore();
  }
}

/** One cluster. Returns its rough footprint radius for the pine mask. */
function cluster(g, x, y, kind, count, seed, lit) {
  const r = rng(seed);
  if (kind === 'church') return church(g, x, y, lit), 34;
  if (kind === 'hall') return hall(g, x, y, lit), 36;
  if (kind === 'carousel') return carousel(g, x, y), 24;
  if (kind === 'mill') return windmill(g, x, y), 26;
  // Rows of houses / shops, back row first.
  const items = [];
  for (let i = 0; i < count; i++) {
    const row = i % 2;
    const col = Math.floor(i / 2) - (count - 1) / 4;
    items.push({ dx: col * 30 + row * 14 + (r() - 0.5) * 6, dy: row * 15 - 6, i });
  }
  items.sort((a, b) => a.dy - b.dy);
  for (const { dx, dy, i } of items) {
    const wall = WALLS[Math.floor(r() * WALLS.length)];
    const roof = ROOFS[Math.floor(r() * ROOFS.length)];
    const w = 18 + r() * 12, h = 12 + r() * 8;
    if (kind === 'shops' || (kind === 'mix' && r() < 0.3)) shop(g, x + dx, y + dy, w + 4, h + 6, wall, lit);
    else house(g, x + dx, y + dy, w, h + (r() < 0.3 ? 10 : 0), wall, roof, lit, r() < 0.3 ? 2 : 1);
  }
  return 18 + count * 8;
}

// --- Pine sprite -------------------------------------------------------------
let PINE = null;
function pineSprite() {
  if (PINE) return PINE;
  const c = document.createElement('canvas');
  c.width = 40; c.height = 52;
  const g = c.getContext('2d');
  g.scale(2, 2);
  g.translate(10, 24);
  g.fillStyle = '#1f6e62';
  g.beginPath();
  g.moveTo(0, -22); g.lineTo(6, -13); g.lineTo(3.5, -13); g.lineTo(8.5, -5); g.lineTo(5, -5); g.lineTo(9.5, 2);
  g.lineTo(-9.5, 2); g.lineTo(-5, -5); g.lineTo(-8.5, -5); g.lineTo(-3.5, -13); g.lineTo(-6, -13); g.closePath();
  g.fill();
  g.fillStyle = '#2f8c7c';
  g.beginPath(); g.moveTo(0, -22); g.lineTo(6, -13); g.lineTo(3.5, -13); g.lineTo(8.5, -5); g.lineTo(5, -5); g.lineTo(9.5, 2); g.lineTo(0, 2); g.closePath(); g.fill();
  g.fillStyle = '#f4fbf9';
  g.beginPath(); g.moveTo(0, -22); g.lineTo(2.6, -18); g.lineTo(-2.6, -18); g.closePath(); g.fill();
  g.fillRect(-6, -13.6, 3.5, 1.3); g.fillRect(2.8, -5.6, 3.6, 1.3); g.fillRect(-8, 1.2, 4, 1.2);
  g.fillStyle = '#5a3d2a';
  g.fillRect(-1, 2, 2, 2.5);
  PINE = c;
  return c;
}

// --- Poster ------------------------------------------------------------------
/**
 * Draw the whole poster into `canvas` (sized by the caller in device pixels).
 * @param states per-level 'locked' | 'open' | 'done'
 */
export function drawPoster(canvas, states, townName) {
  const g = canvas.getContext('2d');
  const sx = canvas.width / MAP_W, sy = canvas.height / MAP_H;
  g.setTransform(sx, 0, 0, sy, 0, 0);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const mask = new Mask(4);

  // Ground.
  g.fillStyle = '#d4eee8';
  g.fillRect(0, 0, MAP_W, MAP_H);
  const tex = rng(3);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 900; i++) g.fillRect(tex() * MAP_W, tex() * MAP_H, 1.4, 1.4);

  // Mountains across the top.
  const mr = rng(11);
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < 18; i++) {
      const x = i * 60 - 20 + layer * 30 + (mr() - 0.5) * 20;
      const base = 62 + layer * 12, hgt = 34 + mr() * 30 - layer * 8;
      g.fillStyle = layer ? '#eef6fb' : '#e2eef7';
      g.beginPath(); g.moveTo(x - 46, base); g.lineTo(x, base - hgt); g.lineTo(x + 46, base); g.closePath(); g.fill();
      g.fillStyle = layer ? '#bcd3e8' : '#a9c4de';
      g.beginPath(); g.moveTo(x, base - hgt); g.lineTo(x + 46, base); g.lineTo(x + 10, base); g.closePath(); g.fill();
    }
  }
  mask.rect(0, 0, MAP_W, 70);

  // Water.
  for (const rv of RIVERS) {
    const { segs, samples } = spline(rv.pts);
    g.strokeStyle = '#2f6fbf'; g.lineWidth = rv.w + 6; tracePath(g, segs); g.stroke();
    g.strokeStyle = '#4a8fdc'; g.lineWidth = rv.w; tracePath(g, segs); g.stroke();
    g.strokeStyle = '#8cc4f2'; g.lineWidth = 2; g.setLineDash([10, 14]); tracePath(g, segs); g.stroke(); g.setLineDash([]);
    for (const [x, y] of samples) mask.disc(x, y, rv.w / 2 + 8);
  }
  for (const [x, y, rx, ry] of LAKES) {
    g.fillStyle = '#2f6fbf'; g.beginPath(); g.ellipse(x, y, rx + 3, ry + 3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#4a8fdc'; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#8cc4f2'; g.lineWidth = 2; g.beginPath(); g.ellipse(x - 4, y - 3, rx * 0.6, ry * 0.45, 0, 3.6, 5.4); g.stroke();
    mask.disc(x, y, Math.max(rx, ry) + 8);
  }

  // Roads: pale lanes with dashed dark edges, like the poster.
  const roads = ROADS.map(spline);
  g.strokeStyle = '#b6dcd5'; g.lineWidth = 15;
  for (const r of roads) { tracePath(g, r.segs); g.stroke(); }
  // Dashed band, then the pale lane on top: leaves tick marks along both edges.
  g.lineCap = 'butt';
  g.strokeStyle = '#4f8c82'; g.lineWidth = 13; g.setLineDash([1.6, 3.2]);
  for (const r of roads) { tracePath(g, r.segs); g.stroke(); }
  g.setLineDash([]);
  g.lineCap = 'round';
  g.strokeStyle = '#f1faf8'; g.lineWidth = 9;
  for (const r of roads) { tracePath(g, r.segs); g.stroke(); }
  for (const r of roads) for (const [x, y] of r.samples) mask.disc(x, y, 10);

  // Bridges where lanes cross the river.
  g.fillStyle = '#a0724a'; g.strokeStyle = '#6b4a2e'; g.lineWidth = 1.5;
  for (const [x, y, a] of [[100, 128, 0.75], [92, 498, -0.35]]) {
    g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-20, -6, 40, 12); g.strokeRect(-20, -6, 40, 12); g.restore();
  }

  // Title + compass areas stay clear of trees.
  mask.rect(370, 600, 630, MAP_H);
  mask.disc(938, 628, 40);

  // Buildings: decor first (to know footprints), then the playable spots.
  const drawn = [];
  DECOR.forEach(([x, y, kind, n], i) => drawn.push({ x, y, kind, n, seed: 50 + i * 13, lit: (i * 7) % 3 === 0 }));
  SPOTS.forEach(([x, y], i) => drawn.push({ x, y, kind: 'mix', n: 6 + (i % 2), seed: 300 + i * 29, lit: states[i] === 'done', spot: i }));
  const BS = 1.3; // building scale
  for (const d of drawn) {
    const rad = (d.kind === 'mix' || d.kind === 'shops' ? 16 + d.n * 7 : 30) * BS;
    mask.disc(d.x, d.y - 14, rad);
  }

  // Pines: jittered grid, skipping masked cells; drawn top to bottom.
  const pr = rng(7);
  const sprite = pineSprite();
  const step = 9.5;
  for (let y = 74; y < MAP_H + 10; y += step * 0.82) {
    for (let x = -4; x < MAP_W + 4; x += step) {
      const px = x + (pr() - 0.5) * step * 0.9, py = y + (pr() - 0.5) * step * 0.6;
      if (mask.test(px, py)) continue;
      if (pr() < 0.08) continue; // a few gaps of open snow
      const s = 0.42 + pr() * 0.18;
      g.drawImage(sprite, px - 10 * s, py - 24 * s, 20 * s, 26 * s);
    }
  }

  // Warm glow under lit neighbourhoods, then the buildings on top.
  for (const d of drawn) {
    if (!d.lit || d.spot === undefined) continue;
    const grd = g.createRadialGradient(d.x, d.y - 12, 4, d.x, d.y - 12, 95);
    grd.addColorStop(0, 'rgba(255,226,140,0.75)');
    grd.addColorStop(1, 'rgba(255,226,140,0)');
    g.fillStyle = grd;
    g.fillRect(d.x - 95, d.y - 107, 190, 190);
  }
  drawn.sort((a, b) => a.y - b.y);
  for (const d of drawn) {
    const locked = d.spot !== undefined && states[d.spot] === 'locked';
    if (locked) g.filter = 'saturate(0.35) brightness(1.08)';
    g.save();
    g.translate(d.x, d.y);
    g.scale(BS, BS);
    cluster(g, 0, 0, d.kind, d.n, d.seed, d.lit);
    g.restore();
    g.filter = 'none';
  }

  // Compass rose.
  g.save();
  g.translate(938, 628);
  g.strokeStyle = '#d98a5a'; g.lineWidth = 1.5;
  g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, 18, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    g.fillStyle = '#f2c38b';
    g.beginPath(); g.moveTo(0, -30); g.lineTo(5, -5); g.lineTo(0, 0); g.closePath(); g.fill();
    g.fillStyle = '#c0443a';
    g.beginPath(); g.moveTo(0, -30); g.lineTo(-5, -5); g.lineTo(0, 0); g.closePath(); g.fill();
  }
  g.restore();

  // Title.
  g.textAlign = 'center';
  g.fillStyle = '#2f5f58';
  g.font = '18px Pacifico, cursive';
  g.fillText('Welcome to', 500, 628);
  g.font = 'bold 34px Georgia, "Times New Roman", serif';
  const title = townName.toUpperCase().split('').join(String.fromCharCode(8202));
  g.lineWidth = 6; g.strokeStyle = '#fff7e8'; g.strokeText(title, 500, 664);
  g.fillStyle = '#d9463b'; g.fillText(title, 500, 664);
  g.lineWidth = 1; g.strokeStyle = '#8a2a22'; g.strokeText(title, 500, 664);
}
