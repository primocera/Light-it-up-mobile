// SVG icons for the shop tiles, held-item slot and picker, drawn like the
// store art: a dark tile with a coloured hill, a green wire arching over it
// and the bulbs fanning out from the wire.

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
let uid = 0;

function strandIcon(def) {
  const st = def.style;
  const id = `ig${uid++}`;
  const cx = 34, cy = 64, R = 30;
  const pt = (deg, r) => [cx + Math.cos((deg * Math.PI) / 180) * r, cy + Math.sin((deg * Math.PI) / 180) * r];
  const [ax, ay] = pt(-178, R), [bx, by] = pt(-8, R);
  const wire = `M${ax.toFixed(1)} ${ay.toFixed(1)} A${R} ${R} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}`;
  let bulbs = '';

  if (st.neon) {
    const c = hex(st.colors[0]);
    bulbs = `<path d="${wire}" fill="none" stroke="${c}" stroke-width="11" stroke-linecap="round" opacity="0.45" filter="url(#${id})"/>
      <path d="${wire}" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>
      <path d="${wire}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity="0.85"/>`;
    return frame(def, id, bulbs, '');
  }

  const n = st.bulb > 0.15 ? 5 : st.bulb < 0.07 ? 9 : 7;
  for (let i = 0; i < n; i++) {
    const a = -165 + (150 * i) / (n - 1);
    const c = hex(st.colors[i % st.colors.length]);
    if (st.icicle && def.id === 'drops') {
      // Drops hang straight down from the wire.
      const [x, y] = pt(a, R);
      bulbs += `<ellipse cx="${x.toFixed(1)}" cy="${(y + 9).toFixed(1)}" rx="3.6" ry="7.5" fill="${c}" transform="rotate(${(-a - 90) * 0.25} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    } else if (st.icicle) {
      const [x1, y1] = pt(a, R + 2), [x2, y2] = pt(a, R + 13 + (i % 2) * 5);
      bulbs += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`;
    } else {
      const big = st.bulb > 0.15 ? 1.35 : st.bulb < 0.07 ? 0.75 : 1;
      const [x, y] = pt(a, R + 8 * big);
      bulbs += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(4.4 * big).toFixed(1)}" ry="${(7 * big).toFixed(1)}" fill="${c}" transform="rotate(${(a + 90).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
    }
  }
  const glow = `<g filter="url(#${id})" opacity="0.8">${bulbs}</g>`;
  const wireSvg = `<path d="${wire}" fill="none" stroke="#17171c" stroke-width="4.5" stroke-linecap="round"/>`;
  return frame(def, id, `${glow}${wireSvg}${bulbs}`, '');
}

function frame(def, id, body) {
  return `<svg viewBox="0 0 64 64" aria-hidden="true">
    <defs><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
    <clipPath id="${id}c"><rect width="64" height="64" rx="12"/></clipPath></defs>
    <g clip-path="url(#${id}c)">
      <rect width="64" height="64" fill="${def.bg}"/>
      <circle cx="34" cy="64" r="30" fill="${def.hill}"/>
      ${body}
    </g></svg>`;
}

const DECO = {
  candycane: `<path d="M38 54 V24 a8 8 0 0 0 -16 0" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
    <path d="M38 54 V24 a8 8 0 0 0 -16 0" fill="none" stroke="#e8344a" stroke-width="7" stroke-linecap="round" stroke-dasharray="4 5"/>`,
  wreath: `<circle cx="32" cy="33" r="15" fill="none" stroke="#ff4a3a" stroke-width="9" opacity="0.4" filter="url(#dg)"/>
    <circle cx="32" cy="33" r="15" fill="none" stroke="#ff5a46" stroke-width="5"/>
    <circle cx="32" cy="33" r="15" fill="none" stroke="#ffd0c0" stroke-width="1.6"/>`,
  littree: (() => {
    let s = '<path d="M32 12 L46 52 L18 52Z" fill="#2c6a3e" opacity="0.55"/>';
    const cols = ['#ff4a4a', '#ffd23b', '#4fa8ff', '#5fff8a', '#ff8a3b', '#b36bff'];
    for (let i = 0; i < 16; i++) {
      const t = i / 15, y = 16 + t * 34, w = 2 + t * 12;
      const x = 32 + Math.sin(i * 2.4) * w;
      s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${cols[i % cols.length]}"/>`;
    }
    return `${s}<path d="M32 4 l2.4 5 5.4 0.6 -4 3.7 1.1 5.3 -4.9 -2.7 -4.9 2.7 1.1 -5.3 -4 -3.7 5.4 -0.6Z" fill="#ffd23b"/>`;
  })(),
  neontree: `<path d="M30 54 V48 H16 L26 36 H20 L28 25 H23 L32 10 L41 25 H36 L44 36 H38 L48 48 H34 V54" fill="none" stroke="#5fff8a" stroke-width="5" stroke-linejoin="round" opacity="0.4" filter="url(#dg)"/>
    <path d="M30 54 V48 H16 L26 36 H20 L28 25 H23 L32 10 L41 25 H36 L44 36 H38 L48 48 H34 V54" fill="none" stroke="#7dffa0" stroke-width="2.6" stroke-linejoin="round"/>`,
  star: `<path d="M32 9 l6.6 13.6 15 2 -11 10.4 2.7 14.8 -13.3 -7.2 -13.3 7.2 2.7 -14.8 -11 -10.4 15 -2Z" fill="#f3e6a0" opacity="0.5" stroke="#5a3f9a" stroke-width="3" stroke-linejoin="round"/>`,
};

function decoIcon(def) {
  return `<svg viewBox="0 0 64 64" aria-hidden="true">
    <defs><filter id="dg" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>
    <rect width="64" height="64" rx="12" fill="#a68fb4"/>
    ${DECO[def.id] ?? ''}</svg>`;
}

export function itemIcon(def) {
  return def.kind === 'strand' ? strandIcon(def) : decoIcon(def);
}
