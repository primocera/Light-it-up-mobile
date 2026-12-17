const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      name: $('lvl-name'),
      coinBtn: $('btn-coins'),
      coins: $('coin-count'),
      toast: $('toast'),
      deco: $('deco-panel'),
      slot: $('slot'),
      slotIco: $('slot-ico'),
      slotName: $('slot-name'),
      picker: $('picker'),
      gauge: $('gauge'),
      gaugeFill: $('gauge-fill'),
      needle: $('gauge-needle'),
      pct: $('gauge-pct'),
      sub: $('gauge-sub'),
      banner: $('banner'),
      map: $('map'),
      modal: $('modal'),
      card: $('modal-card'),
    };
    this._toastTimer = 0;
    this._bannerTimer = 0;
    this._slotCb = null;
    this._cheerShown = 0;
    this._cheerTarget = 0;
    this._raf = 0;

    this.el.modal.addEventListener('click', (e) => {
      if (e.target === this.el.modal && this._dismissable) this.closeModal();
    });
    this.el.slot.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.el.picker.hidden) { this.hidePicker(); return; }
      this._slotCb?.();
    });
    // Tap anywhere else closes the picker.
    document.addEventListener('pointerdown', (e) => {
      if (!this.el.picker.hidden && !e.target.closest('.slot-wrap')) this.hidePicker();
    }, true);
    this.setCheer(0, { lit: 0, total: 0 });
  }

  setLevel(name) { this.el.name.textContent = name; }

  /** progress: 0..1 of the town's goal. */
  setCheer(progress, { lit = 0, total = 0 } = {}) {
    const p = Math.max(0, Math.min(1, progress || 0));
    this._cheerTarget = p;
    this.el.pct.textContent = `${Math.round(p * 100)}%`;
    this.el.sub.textContent = `${lit}/${total} houses`;
    this.el.gauge.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    this.el.gauge.classList.toggle('full', p >= 1);
    if (!this._raf) this._raf = requestAnimationFrame(() => this._animGauge());
  }

  _animGauge() {
    this._raf = 0;
    const d = this._cheerTarget - this._cheerShown;
    this._cheerShown += Math.abs(d) < 0.002 ? d : d * 0.12;
    const v = this._cheerShown;
    // Needle wobbles a touch around its value, like a real dial settling.
    const ang = -90 + v * 180;
    this.el.needle.style.transform = `rotate(${ang}deg)`;
    this.el.gaugeFill.style.strokeDasharray = `${(v * 100).toFixed(2)} 100`;
    if (this._cheerShown !== this._cheerTarget) this._raf = requestAnimationFrame(() => this._animGauge());
  }

  setCoins(n, bump = false) {
    this.el.coins.textContent = n;
    if (bump) {
      this.el.coinBtn.classList.remove('bump');
      void this.el.coinBtn.offsetWidth;
      this.el.coinBtn.classList.add('bump');
    }
  }

  setSlot(def) {
    if (!def) return;
    this.el.slotIco.textContent = def.icon ?? '💡';
    this.el.slotName.textContent = def.name ?? '';
    this.el.slot.classList.remove('pop');
    void this.el.slot.offsetWidth;
    this.el.slot.classList.add('pop');
  }

  onSlotTap(cb) { this._slotCb = cb; }

  showPicker(items, selectedId, onPick) {
    const p = this.el.picker;
    p.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.className = `pick${it.id === selectedId ? ' on' : ''}`;
      b.innerHTML = `<b>${it.icon ?? '💡'}</b><span>${it.name}</span>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.hidePicker();
        onPick(it.id);
      });
      p.appendChild(b);
    }
    p.hidden = false;
    p.querySelector('.pick.on')?.scrollIntoView({ block: 'nearest' });
  }

  hidePicker() { this.el.picker.hidden = true; }

  /** Holiday-themed banner, auto-hides. */
  celebrate(text, ms = 3200) {
    const b = this.el.banner;
    b.innerHTML = `<div class="banner-inner"><span class="sparkle">✨</span><span>${text}</span><span class="sparkle">✨</span></div>`;
    b.hidden = false;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => { b.classList.remove('show'); b.hidden = true; }, ms);
  }

  /**
   * Full-screen town map. Towns sit on a winding snowy path that climbs the
   * screen (town 1 at the bottom).
   */
  showMap({ levels, current = 0, maxUnlocked = 0, completed = {}, cheer = {} }, onTravel) {
    const m = this.el.map;
    const n = levels.length;
    const rowH = 150;
    const H = Math.max(n * rowH + 120, 600);
    const W = 360;
    // Node positions: zig-zag up the path.
    const pts = levels.map((_, i) => ({
      x: W / 2 + Math.sin(i * 1.9 + 0.4) * 105,
      y: H - 90 - i * rowH,
    }));
    let d = `M${pts[0].x} ${H + 20}`;
    pts.forEach((p, i) => {
      const prev = i ? pts[i - 1] : { x: pts[0].x, y: H + 20 };
      const my = (prev.y + p.y) / 2;
      d += ` C${prev.x} ${my} ${p.x} ${my} ${p.x} ${p.y}`;
    });
    const last = pts[n - 1];
    d += ` C${last.x} ${last.y - 60} ${W / 2} ${last.y - 60} ${W / 2} ${last.y - 120}`;

    // Decorative pines + snow mounds scattered around the path.
    let deco = '';
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < n * 7; i++) {
      const x = rnd() * W, y = rnd() * H;
      const near = pts.some((p) => Math.hypot(p.x - x, p.y - y) < 62);
      if (near) continue;
      const s = 0.6 + rnd() * 0.8;
      deco += `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s.toFixed(2)})" class="m-pine"><path d="M0 -26 L13 0 L-13 0Z"/><path d="M0 -16 L16 10 L-16 10Z"/><rect x="-2.5" y="10" width="5" height="6"/><path class="cap" d="M0 -26 L5 -16 L-5 -16Z"/></g>`;
    }

    const nodes = levels.map((lv, i) => {
      const p = pts[i];
      const locked = i > maxUnlocked;
      const done = !!completed[i];
      const here = i === current;
      const c = Math.round((cheer[i] ?? (done ? 1 : 0)) * 100);
      const cls = ['m-node', locked ? 'locked' : '', done ? 'done' : '', here ? 'here' : ''].join(' ');
      const prevName = i > 0 ? levels[i - 1].name : '';
      const label = locked
        ? `<span class="m-lock">🔒 Fill the cheer meter in ${prevName} to unlock</span>`
        : `<span class="m-sub">${done ? '✨ Glowing' : `Cheer ${c}%`}</span>`;
      const side = p.x > W / 2 ? 'left' : 'right';
      return `<button class="${cls}" data-town="${i}" style="left:${(p.x / W) * 100}%;top:${p.y}px" ${locked ? 'aria-disabled="true"' : ''}>
        <span class="m-dot"><span class="m-house">${locked ? '🔒' : done ? '🏡' : '🏠'}</span>${here ? '<span class="m-me" title="You are here">🦦</span>' : ''}</span>
        <span class="m-card ${side}"><b>${i + 1}. ${lv.name}</b>${label}</span>
      </button>`;
    }).join('');

    m.innerHTML = `
      <div class="map-head">
        <h2>Town Map</h2>
        <button class="x-btn" data-close aria-label="Close map">✕</button>
      </div>
      <div class="map-scroll">
        <div class="map-world" style="height:${H}px">
          <svg class="map-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">
            ${deco}
            <path class="m-path-edge" d="${d}"/>
            <path class="m-path" d="${d}"/>
          </svg>
          ${nodes}
        </div>
      </div>
      <p class="map-hint">Light up each town to fill its cheer meter, then head up the road to the next one.</p>`;
    m.hidden = false;
    m.querySelector('[data-close]').addEventListener('click', () => this.hideMap());
    m.querySelectorAll('[data-town]').forEach((b) => b.addEventListener('click', () => {
      const i = +b.dataset.town;
      if (i > maxUnlocked) {
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
        return;
      }
      this.hideMap();
      onTravel?.(i);
    }));
    // Scroll so the current town is in view.
    const scroller = m.querySelector('.map-scroll');
    requestAnimationFrame(() => {
      scroller.scrollTop = Math.max(0, pts[current].y - scroller.clientHeight * 0.6);
    });
  }

  hideMap() { this.el.map.hidden = true; }

  get mapOpen() { return !this.el.map.hidden; }

  showDecoPanel(v) { this.el.deco.hidden = !v; }

  toast(msg, ms = 2200) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  modal(html, actions = [], { dismissable = true } = {}) {
    this._dismissable = dismissable;
    this.el.card.innerHTML = html;
    if (actions.length) {
      const row = document.createElement('div');
      row.className = 'row';
      for (const a of actions) {
        const b = document.createElement('button');
        b.className = `btn${a.primary ? ' primary' : ''}`;
        b.textContent = a.label;
        b.disabled = !!a.disabled;
        b.addEventListener('click', a.onClick);
        row.appendChild(b);
      }
      this.el.card.appendChild(row);
    }
    this.el.modal.hidden = false;
    this.el.card.scrollTop = 0;
  }

  closeModal() { this.el.modal.hidden = true; }

  get modalOpen() { return !this.el.modal.hidden || !this.el.map.hidden; }
}
