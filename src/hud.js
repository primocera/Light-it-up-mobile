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
      hotbar: $('hotbar'),
      holding: $('holding'),
      modal: $('modal'),
      card: $('modal-card'),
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

  /** Build the scrollable hotbar of everything you can hold. */
  renderHotbar(items, unlocked, selected, onPick) {
    const bar = this.el.hotbar;
    const prevScroll = bar.scrollLeft;
    bar.innerHTML = '';
    let lastKind = null;
    for (const it of items) {
      if (lastKind && it.kind !== lastKind) {
        const sep = document.createElement('div');
        sep.className = 'hotbar-sep';
        bar.appendChild(sep);
      }
      lastKind = it.kind;
      const owned = unlocked.includes(it.id);
      const b = document.createElement('button');
      b.className = `slot${it.id === selected ? ' active' : ''}${owned ? '' : ' locked'}`;
      b.innerHTML = `<b>${it.icon}</b><span>${it.name}</span>${owned ? '' : `<em><i class="coin"></i>${it.cost}</em>`}`;
      b.addEventListener('click', () => onPick(it.id));
      bar.appendChild(b);
    }
    bar.scrollLeft = prevScroll;
  }

  scrollToSelected() {
    this.el.hotbar.querySelector('.slot.active')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  setHolding(def) {
    this.el.holding.textContent = def.name;
  }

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

  get modalOpen() { return !this.el.modal.hidden; }
}
