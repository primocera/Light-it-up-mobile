import { itemIcon } from './icons.js';
import { drawPoster, SPOTS, MAP_W, MAP_H } from './mapart.js';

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
      dialog: $('dialog'),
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
    this.el.slotIco.innerHTML = itemIcon(def);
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
      b.innerHTML = `<b>${itemIcon(it)}</b><span>${it.name}</span>`;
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
   * Poster map of the town. Each neighbourhood is a cluster of cabins: grey
   * when locked, glowing once its cheer meter is full. Tap one, then Travel.
   */
  showMap({ levels, current = 0, maxUnlocked = 0, completed = {}, cheer = {}, townName = 'Bellflower' }, onTravel) {
    const m = this.el.map;
    const states = levels.map((_, i) => (i > maxUnlocked ? 'locked' : completed[i] ? 'done' : 'open'));
    let pick = current;

    const pins = levels.map((lv, i) => {
      const [x, y] = SPOTS[i] ?? [500, 340];
      const st = states[i];
      const c = Math.round((cheer[i] ?? (st === 'done' ? 1 : 0)) * 100);
      const sub = st === 'locked' ? '🔒 Locked' : st === 'done' ? '✨ Lit up' : `Cheer ${c}%`;
      // Small numbered badge over each playable neighbourhood; the name shows in the bar.
      const badge = st === 'locked' ? '🔒' : st === 'done' ? '★' : i + 1;
      return `<button class="mp-pin ${st}${i === current ? ' here' : ''}" data-town="${i}" style="left:${(x / MAP_W) * 100}%;top:${(y / MAP_H) * 100}%" aria-label="${lv.name}: ${sub}">
        <span class="mp-badge">${badge}</span>
        ${i === current ? '<span class="mp-me">🦦</span>' : ''}
      </button>`;
    }).join('');

    m.innerHTML = `
      <button class="mp-x" data-close aria-label="Close map">✕</button>
      <div class="mp-scroll"><div class="mp-poster"><canvas class="mp-canvas"></canvas>${pins}</div></div>
      <div class="mp-bar"></div>`;
    m.hidden = false;

    const bar = m.querySelector('.mp-bar');
    const render = () => {
      const i = pick, st = states[i], lv = levels[i];
      m.querySelectorAll('.mp-pin').forEach((b) => b.classList.toggle('sel', +b.dataset.town === i));
      let act, info;
      if (i === current) {
        info = 'You are here';
        act = '<button class="mp-go" data-back>Back to town</button>';
      } else if (st === 'locked') {
        info = `Fill the cheer meter in ${levels[i - 1]?.name ?? 'the last neighbourhood'} to unlock`;
        act = '<button class="mp-go" disabled>Locked</button>';
      } else {
        info = st === 'done' ? 'All lit up!' : `Cheer ${Math.round((cheer[i] ?? 0) * 100)}%`;
        act = '<button class="mp-go go" data-go>Travel</button>';
      }
      bar.innerHTML = `<div class="mp-info"><b>${lv.name}</b><span>${info}</span></div>${act}`;
      bar.querySelector('[data-back]')?.addEventListener('click', () => this.hideMap());
      bar.querySelector('[data-go]')?.addEventListener('click', () => { this.hideMap(); onTravel?.(i); });
    };
    render();

    m.querySelector('[data-close]').addEventListener('click', () => this.hideMap());
    m.querySelectorAll('[data-town]').forEach((b) => b.addEventListener('click', () => {
      pick = +b.dataset.town;
      if (states[pick] === 'locked') {
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
      }
      render();
    }));
    // In portrait the poster is wider than the screen: centre the current spot.
    const scroller = m.querySelector('.mp-scroll');
    const cv = m.querySelector('.mp-canvas');
    const paint = () => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      cv.width = Math.round(cv.clientWidth * dpr);
      cv.height = Math.round(cv.clientHeight * dpr);
      if (cv.width) drawPoster(cv, states, townName);
    };
    // Fonts first so the title isn't drawn in a fallback face.
    Promise.race([
      Promise.all([document.fonts?.load('18px Pacifico'), document.fonts?.load('bold 34px Georgia')]),
      new Promise((r) => setTimeout(r, 600)),
    ]).finally(() => requestAnimationFrame(paint));
    requestAnimationFrame(() => {
      const poster = m.querySelector('.mp-poster');
      const [x] = SPOTS[current] ?? [500];
      scroller.scrollLeft = Math.max(0, (x / MAP_W) * poster.clientWidth - scroller.clientWidth / 2);
    });
  }

  hideMap() { this.el.map.hidden = true; }

  get mapOpen() { return !this.el.map.hidden; }

  /** NPC speech box. onNext → shows a ▸ and tapping it calls onNext. */
  say(name, text, onNext = null) {
    const d = this.el.dialog;
    d.innerHTML = `<div class="dlg-name">${name}</div><div class="dlg-text">${text}</div>${onNext ? '<div class="dlg-next">Tap ▸</div>' : ''}`;
    d.hidden = false;
    d.classList.toggle('tappable', !!onNext);
    d.classList.remove('in');
    void d.offsetWidth;
    d.classList.add('in');
    d.onclick = onNext ? (e) => { e.stopPropagation(); onNext(); } : null;
  }

  hideSay() { this.el.dialog.hidden = true; this.el.dialog.onclick = null; }

  get sayOpen() { return !this.el.dialog.hidden; }

  /** Quick white slash streak along a swipe path. */
  slash(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'slash');
    svg.setAttribute('viewBox', `0 0 ${innerWidth} ${innerHeight}`);
    svg.innerHTML = `<polyline points="${path.map((p) => p.join(',')).join(' ')}"/>`;
    document.getElementById('hud').appendChild(svg);
    setTimeout(() => svg.remove(), 380);
  }

  showDecoPanel(v) { this.el.deco.hidden = !v; }

  toast(msg, ms = 2200) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  modal(html, actions = [], { dismissable = true, cls = '' } = {}) {
    this._dismissable = dismissable;
    this.el.card.className = `card${cls ? ` ${cls}` : ''}`;
    this.el.modal.classList.toggle('shop-open', cls === 'hw');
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
