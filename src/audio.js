// Tiny synthesized SFX — no audio files needed for the prototype.
let ctx = null;
let master = null;
let muted = false;
let noiseBuf = null;
let ambienceOn = false;

export function unlockAudio() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    startAmbience();
  } catch {
    ctx = null;
  }
}

export function setMuted(v) {
  muted = v;
  if (master) master.gain.setTargetAtTime(v ? 0 : 1, ctx.currentTime, 0.05);
}

function noise() {
  if (noiseBuf) return noiseBuf;
  const len = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    // Brown-ish noise: soft, wind-like.
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  return noiseBuf;
}

/** Quiet winter night: wind that swells and fades, with the odd distant chime. */
function startAmbience() {
  if (ambienceOn || !ctx) return;
  ambienceOn = true;
  const src = ctx.createBufferSource();
  src.buffer = noise();
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 520;
  const g = ctx.createGain();
  g.gain.value = 0.05;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.03;
  lfo.connect(lfoGain).connect(g.gain);
  const lfo2 = ctx.createOscillator();
  lfo2.frequency.value = 0.11;
  const lfo2Gain = ctx.createGain();
  lfo2Gain.gain.value = 220;
  lfo2.connect(lfo2Gain).connect(lp.frequency);
  src.connect(lp).connect(g).connect(master);
  src.start();
  lfo.start();
  lfo2.start();

  // Sparse, soft chimes on a pentatonic scale.
  const scale = [784, 880, 1047, 1175, 1319, 1568, 1760];
  const chime = () => {
    if (!muted && document.visibilityState === 'visible') {
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const f = scale[Math.floor(Math.random() * scale.length)];
        tone(f, 1.6, { gain: 0.012, when: i * 0.22 });
        tone(f * 2, 0.8, { gain: 0.004, when: i * 0.22 });
      }
    }
    setTimeout(chime, 5000 + Math.random() * 9000);
  };
  setTimeout(chime, 3000);
}

/** Crunchy snow footstep. */
export function footstep() {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 900 + Math.random() * 500;
  bp.Q.value = 0.9;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
  src.connect(bp).connect(g).connect(master);
  src.start(t0, Math.random() * 1.5, 0.16);
}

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
  osc.connect(g).connect(master);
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
  open() { tone(660, 0.1, { type: 'triangle', gain: 0.06 }); tone(880, 0.14, { type: 'triangle', gain: 0.05, when: 0.07 }); },
  buy() {
    tone(1319, 0.09, { type: 'square', gain: 0.04 });
    tone(1760, 0.2, { type: 'square', gain: 0.04, when: 0.08 });
    [784, 988, 1175].forEach((f, i) => tone(f, 0.3, { gain: 0.06, when: 0.18 + i * 0.06 }));
    buzz([10, 30, 10]);
  },
  jump() { tone(330, 0.16, { type: 'triangle', gain: 0.07, slideTo: 620 }); },
  land(k = 0.5) { tone(140, 0.12, { type: 'sine', gain: 0.06 + 0.08 * k, slideTo: 80 }); buzz(12); },
  tension(t) { tone(500 + t * 500, 0.06, { type: 'triangle', gain: 0.035 }); },
  snip() { tone(2400, 0.05, { type: 'square', gain: 0.03, slideTo: 1200 }); tone(1800, 0.06, { type: 'square', gain: 0.025, when: 0.06, slideTo: 900 }); buzz(15); },
  boing() { tone(180, 0.32, { type: 'sine', gain: 0.12, slideTo: 520 }); tone(360, 0.25, { type: 'triangle', gain: 0.04, slideTo: 900, when: 0.02 }); buzz(18); },
  tap() { tone(980, 0.05, { type: 'triangle', gain: 0.04 }); },
  denied() { tone(190, 0.18, { type: 'sawtooth', gain: 0.04 }); buzz(30); },
  undo() { tone(500, 0.12, { type: 'triangle', gain: 0.06, slideTo: 300 }); },
  win() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, 0.6, { type: 'sine', gain: 0.08, when: i * 0.11 }));
  },
};
