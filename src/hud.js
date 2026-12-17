const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      name: $('lvl-name'),
      fill: $('glow-fill'),
      glowText: $('glow-text'),
      coinBtn: $('btn-coins'),
      coins: $('coin-count'),
      toast: $('toast'),
      deco: $('deco-panel'),
      paletteName: $('palette-name'),
      swatch: $('palette-swatch'),
      modal: $('modal'),
      card: $('modal-card'),
      tools: [...document.querySelectorAll('.tool')],
    };
    this._toastTimer = 0;
    this.el.modal.addEventListener('click', (e) => {
      if (e.target === this.el.modal && this._dismissable) this.closeModal();
    });
  }

  setLevel(name) { this.el.name.textContent = name; }

  setMeter(lit, total, progress) {
    this.el.fill.style.width = `${Math.round(progress * 100)}%`;
    this.el.glowText.textContent = `${lit}/${total} lit`;
  }

  setCoins(n, bump = false) {
    this.el.coins.textContent = n;
    if (bump) {
      this.el.coinBtn.classList.remove('bump');
      void this.el.coinBtn.offsetWidth;
      this.el.coinBtn.classList.add('bump');
    }
  }

  setTool(tool, unlocked) {
    for (const b of this.el.tools) {
      b.classList.toggle('active', b.dataset.tool === tool);
      b.classList.toggle('locked', b.dataset.tool !== 'lights' && !unlocked.includes(b.dataset.tool));
    }
  }

  setPalette(p) {
    this.el.paletteName.textContent = p.name;
    const stops = p.colors.map((c) => `#${c.toString(16).padStart(6, '0')}`);
    this.el.swatch.style.background = stops.length > 1 ? `conic-gradient(${stops.join(',')},${stops[0]})` : stops[0];
  }

  showDecoPanel(v) { this.el.deco.hidden = !v; }

  toast(msg, ms = 2200) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  /** html: card body; actions: [{label, primary?, onClick, disabled?}] */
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

  get modalOpen() { return !this.el.modal.hidden; }
}
