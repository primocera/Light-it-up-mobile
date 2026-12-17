// Illustrated poster map of the town ("Welcome to Bellflower"): snowy
// ground packed with little pines, a river, winding roads, and one cluster
// of cabins per neighbourhood. Lit neighbourhoods glow; locked ones are grey.

export const MAP_W = 1000;
export const MAP_H = 680;

/** Neighbourhood (level) centres on the poster, in level order. */
export const SPOTS = [
  [215, 415],
  [445, 450],
  [750, 440],
  [615, 255],
  [335, 200],
];

const RIVER = [[262, -10], [240, 110], [150, 235], [100, 370], [118, 500], [70, 690]];
const ROADS = [
  [[-10, 560], [110, 500], [215, 435], [320, 470], [445, 465], [590, 490], [750, 455], [860, 425], [1010, 405]],
  [[750, 455], [715, 355], [615, 270], [470, 228], [335, 215], [200, 172], [110, 140], [40, 70], [-10, 40]],
  [[445, 465], [470, 365], [615, 270]],
  [[615, 270], [660, 165], [760, 110], [900, 135], [1010, 95]],
  [[335, 215], [365, 120], [430, 40], [470, -10]],
  [[860, 425], [885, 535], [960, 625], [1010, 645]],
];

// Seeded RNG so the poster is identical every time it opens.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** Catmull-Rom through points → SVG cubic path + dense samples. */
function spline(pts) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  const samples = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0]} ${p2[1]}`;
    for (let k = 0; k < 12; k++) {
      const t = k / 12, u = 1 - t;
      samples.push([
        u * u * u * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p2[0],
        u * u * u * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p2[1],
      ]);
    }
  }
  return { d, samples };
}

const ROOFS = ['#d9534f', '#e98b3a', '#7a5a9e', '#3f7fbf', '#8a5a3a', '#c0443a', '#4d8a5a'];
const WALLS = ['#f2c38b', '#c85a4a', '#efe6d4', '#f0a860', '#b8d0e8', '#e0b07a', '#a8c4a0'];
const BULBS = ['#ff4a4a', '#ffd23b', '#4fa8ff', '#5fff8a', '#ff8a3b'];
const LAYOUT = [[-66, -20], [-20, -40], [30, -22], [74, -4], [-46, 20], [6, 16], [54, 32]];

function cabin(x, y, w, h, roof, wall, lit) {
  const rh = h * 0.75;
  const win = lit ? '#ffd86b' : '#3b4a6b';
  let s = `<rect x="${x - w / 2}" y="${y - h}" width="${w}" height="${h}" fill="${wall}" stroke="#4a3a35" stroke-width="1.2"/>`;
  s += `<path d="M${x - w / 2 - 4} ${y - h} L${x} ${y - h - rh} L${x + w / 2 + 4} ${y - h}Z" fill="${roof}" stroke="#4a3a35" stroke-width="1.2" stroke-linejoin="round"/>`;
  s += `<path d="M${x - w / 2 - 4} ${y - h} L${x} ${y - h - rh} L${x + w / 2 + 4} ${y - h} L${x + w / 2} ${y - h + 2.5} L${x} ${y - h - rh + 5} L${x - w / 2} ${y - h + 2.5}Z" fill="#fbfdff"/>`;
  s += `<rect x="${x - 4}" y="${y - 12}" width="8" height="12" fill="#5a3a2a"/>`;
  s += `<rect x="${x - w / 2 + 4}" y="${y - h + 6}" width="8" height="8" fill="${win}"/><rect x="${x + w / 2 - 12}" y="${y - h + 6}" width="8" height="8" fill="${win}"/>`;
  if (lit) {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, bx = x - w / 2 - 4 + t * (w + 8);
      const by = y - h - rh * (1 - Math.abs(t - 0.5) * 2) + 2;
      s += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="2" fill="${BULBS[i % BULBS.length]}" stroke="#fff6" stroke-width="0.8"/>`;
    }
  }
  return s;
}

function cluster(i, [cx, cy], state) {
  const r = rng(101 + i * 37);
  const n = 5 + (i % 3);
  const lit = state === 'done';
  let s = '';
  if (lit) s += `<circle cx="${cx}" cy="${cy}" r="120" fill="url(#litglow)"/>`;
  const houses = LAYOUT.slice(0, n).map(([dx, dy], k) => ({ dx, dy, k })).sort((a, b) => a.dy - b.dy);
  for (const { dx, dy, k } of houses) {
    const w = 32 + r() * 14, h = 22 + r() * 9;
    s += cabin(cx + dx, cy + dy + 16, w, h, ROOFS[(i * 3 + k) % ROOFS.length], WALLS[(i * 2 + k * 3) % WALLS.length], lit);
  }
  return `<g class="mp-d ${state}">${s}</g>`;
}

function pines(avoid) {
  const r = rng(7);
  const out = [];
  for (let k = 0; k < 2600 && out.length < 820; k++) {
    const x = r() * MAP_W, y = 70 + r() * (MAP_H - 60);
    if (y > 560 && x > 300 && x < 700) continue; // title cartouche
    if (x > 870 && y > 560) continue; // compass
    if (avoid.some(([ax, ay, rad]) => (ax - x) ** 2 + (ay - y) ** 2 < rad * rad)) continue;
    if (out.some(([ox, oy]) => (ox - x) ** 2 + (oy - y) ** 2 < 150)) continue;
    out.push([x, y, 0.75 + r() * 0.5]);
  }
  out.sort((a, b) => a[1] - b[1]);
  return out.map(([x, y, s]) => `<use href="#pine" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s.toFixed(2)})"/>`).join('');
}

/**
 * @param states per-level 'locked' | 'open' | 'done'
 */
export function posterSVG(states, townName) {
  const river = spline(RIVER);
  const roads = ROADS.map(spline);
  const avoid = [
    ...river.samples.map(([x, y]) => [x, y, 24]),
    ...roads.flatMap((r) => r.samples.map(([x, y]) => [x, y, 15])),
    ...SPOTS.map(([x, y]) => [x, y + 6, 100]),
    [150, 92, 30],
  ];

  let mountains = '';
  for (let i = 0; i < 14; i++) {
    const x = i * 78 - 20, h = 50 + ((i * 37) % 30);
    mountains += `<path d="M${x - 60} 85 L${x} ${85 - h} L${x + 60} 85Z" fill="#f4f9fc"/><path d="M${x} ${85 - h} L${x + 60} 85 L${x + 12} 85Z" fill="#c9dcef"/>`;
  }

  return `<svg class="mp-svg" viewBox="0 0 ${MAP_W} ${MAP_H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <symbol id="pine" overflow="visible">
      <path d="M0 -15 L7 -4 L4 -4 L9 4 L-9 4 L-4 -4 L-7 -4Z" fill="#1f6e63"/>
      <path d="M0 -15 L3.5 -9.5 L-3.5 -9.5Z M-7 -4 L-2 -4 L-4 -1Z" fill="#f2fbf9"/>
      <rect x="-1.2" y="4" width="2.4" height="3" fill="#6b4a33"/>
    </symbol>
    <radialGradient id="litglow"><stop offset="0" stop-color="#ffe9a0" stop-opacity="0.85"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient>
    <pattern id="snowtex" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="4" cy="6" r="1" fill="#fff" opacity="0.5"/><circle cx="15" cy="16" r="0.8" fill="#fff" opacity="0.4"/></pattern>
  </defs>
  <rect width="${MAP_W}" height="${MAP_H}" fill="#cde9e3"/>
  <rect width="${MAP_W}" height="${MAP_H}" fill="url(#snowtex)"/>
  ${mountains}
  <path d="${river.d}" fill="none" stroke="#2f6fbf" stroke-width="30" stroke-linecap="round"/>
  <path d="${river.d}" fill="none" stroke="#5aa2e6" stroke-width="22" stroke-linecap="round"/>
  <path d="${river.d}" fill="none" stroke="#a9d4f5" stroke-width="3" stroke-dasharray="10 14" stroke-linecap="round"/>
  ${roads.map((r) => `<path d="${r.d}" fill="none" stroke="#93bdb6" stroke-width="17" stroke-linecap="round"/>`).join('')}
  ${roads.map((r) => `<path d="${r.d}" fill="none" stroke="#f4fbfa" stroke-width="12" stroke-linecap="round"/>`).join('')}
  ${roads.map((r) => `<path d="${r.d}" fill="none" stroke="#c9e2de" stroke-width="1.5" stroke-dasharray="6 8"/>`).join('')}
  <g class="mp-bridge"><rect x="90" y="494" width="46" height="18" rx="3" fill="#a0724a" stroke="#6b4a2e" stroke-width="1.5" transform="rotate(-30 113 503)"/><rect x="172" y="155" width="44" height="17" rx="3" fill="#a0724a" stroke="#6b4a2e" stroke-width="1.5" transform="rotate(20 194 163)"/></g>
  ${pines(avoid)}
  <g class="mp-mill" transform="translate(150 98)">
    <rect x="-9" y="-4" width="18" height="26" fill="#e98b3a" stroke="#4a3a35" stroke-width="1.2"/>
    <path d="M-11 -4 L0 -16 L11 -4Z" fill="#c0443a" stroke="#4a3a35" stroke-width="1.2"/>
    <g class="mp-sails"><path d="M0 -10 L-4 -36 L4 -36Z M0 -10 L26 -14 L26 -6Z M0 -10 L4 16 L-4 16Z M0 -10 L-26 -6 L-26 -14Z" fill="#f4ead6" stroke="#4a3a35" stroke-width="1"/></g>
  </g>
  ${SPOTS.map((p, i) => cluster(i, p, states[i] ?? 'locked')).join('')}
  <g class="mp-compass" transform="translate(930 615)">
    <circle r="34" fill="none" stroke="#d98a5a" stroke-width="2"/>
    <circle r="26" fill="none" stroke="#d98a5a" stroke-width="1"/>
    <path d="M0 -40 L6 -6 L40 0 L6 6 L0 40 L-6 6 L-40 0 L-6 -6Z" fill="#f2c38b" stroke="#c0443a" stroke-width="1.5"/>
    <path d="M0 -40 L6 -6 L0 0Z M40 0 L6 6 L0 0Z M0 40 L-6 6 L0 0Z M-40 0 L-6 -6 L0 0Z" fill="#c0443a"/>
  </g>
  <g class="mp-title" transform="translate(500 606)">
    <rect x="-180" y="-34" width="360" height="92" rx="12" fill="#f6efdc" opacity="0.85"/>
    <text y="-6" text-anchor="middle" class="mp-welcome">Welcome to</text>
    <text y="42" text-anchor="middle" class="mp-town mp-town-edge">${townName.toUpperCase()}</text>
    <text y="42" text-anchor="middle" class="mp-town">${townName.toUpperCase()}</text>
  </g>
</svg>`;
}
