// Tiny synthesized SFX — no audio files needed for the prototype.
let ctx = null;
let muted = false;

export function unlockAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch {
    ctx = null;
  }
}

export function setMuted(v) { muted = v; }

function tone(freq, dur, { type = 'sine', gain = 0.12, when = 0, slideTo = null } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch { /* ignore */ } };

export const sfx = {
  settle() { tone(1175, 0.18, { type: 'sine', gain: 0.035 }); tone(1568, 0.22, { type: 'sine', gain: 0.025, when: 0.05 }); },
  throw() { tone(420, 0.14, { type: 'triangle', gain: 0.05, slideTo: 980 }); },
  anchor() { tone(740, 0.09, { type: 'triangle', gain: 0.1 }); buzz(8); },
  toss() {
    tone(260, 0.22, { type: 'triangle', gain: 0.07, slideTo: 820 });
    tone(1560, 0.12, { type: 'sine', gain: 0.04, when: 0.2 });
    buzz(12);
  },
  coin() {
    tone(988, 0.08, { type: 'square', gain: 0.045 });
    tone(1319, 0.16, { type: 'square', gain: 0.045, when: 0.07 });
  },
  lit() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, { type: 'sine', gain: 0.09, when: i * 0.08 }));
    buzz([15, 40, 15]);
  },
  place() { tone(520, 0.12, { type: 'triangle', gain: 0.1 }); tone(780, 0.1, { gain: 0.05, when: 0.05 }); buzz(10); },
  denied() { tone(190, 0.18, { type: 'sawtooth', gain: 0.04 }); buzz(30); },
  undo() { tone(500, 0.12, { type: 'triangle', gain: 0.06, slideTo: 300 }); },
  win() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.6, { type: 'sine', gain: 0.08, when: i * 0.11 }));
  },
};
