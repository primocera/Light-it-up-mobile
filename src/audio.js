// Synthesized sound design (no audio files): the original winter wind +
// footsteps, with action sounds (rope whoosh, clip-on clack, snip, light
// chimes) modelled on the PC game.
let ctx = null;
let master = null;
let sfxBus = null; // dry effects
let verb = null; // reverb send (chimes, music)
let muted = false;
let noiseBuf = null;
let whiteBuf = null;
let ambienceOn = false;

export function unlockAudio() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      // Soft hall reverb from a generated decaying-noise impulse.
      verb = ctx.createConvolver();
      const len = ctx.sampleRate * 2.4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      verb.buffer = ir;
      const verbOut = ctx.createGain();
      verbOut.gain.value = 0.55;
      verb.connect(verbOut).connect(master);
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
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; // brown-ish: soft, wind-like
    d[i] = last * 3.5;
  }
  return noiseBuf;
}
function white() {
  if (whiteBuf) return whiteBuf;
  const len = ctx.sampleRate;
  whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = whiteBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return whiteBuf;
}

/** Filtered noise burst. */
function burst({ buf = 'white', type = 'bandpass', freq = 1000, q = 1, gain = 0.1, attack = 0.005, dur = 0.1, when = 0, sweepTo = null, out = null } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = buf === 'white' ? white() : noise();
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(out ?? sfxBus);
  src.start(t0, Math.random() * 0.5, dur + 0.05);
}

function tone(freq, dur, { type = 'sine', gain = 0.12, when = 0, slideTo = null, wet = 0 } = {}) {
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
  osc.connect(g).connect(sfxBus);
  if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s).connect(verb); }
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Bell / music-box note: a few inharmonic partials with a long soft tail. */
function bell(freq, { gain = 0.05, when = 0, dur = 1.6, wet = 0.6, out = null } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  g.connect(out ?? sfxBus);
  if (wet) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s).connect(verb); }
  for (const [m, a] of [[1, 1], [2.0, 0.35], [3.01, 0.14], [4.2, 0.06]]) {
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.frequency.value = freq * m;
    og.gain.value = a;
    o.connect(og).connect(g);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
}

/** Jingle-bell shimmer: shaken high noise + a couple of tiny bells. */
function jingle({ gain = 0.05, when = 0, dur = 0.5 } = {}) {
  if (!ctx || muted) return;
  for (let i = 0; i < 5; i++) burst({ type: 'bandpass', freq: 6500 + Math.random() * 2500, q: 6, gain: gain * (1 - i * 0.15), attack: 0.003, dur: 0.09, when: when + i * (dur / 6) });
  bell(2637, { gain: gain * 0.6, when, dur: 0.6, wet: 0.5 });
  bell(3136, { gain: gain * 0.4, when: when + 0.07, dur: 0.6, wet: 0.5 });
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

const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch { /* ignore */ } };

export const sfx = {
  // Lights finished swinging into place: a little jingle.
  settle() { jingle({ gain: 0.03, dur: 0.35 }); },
  // The rope leaves your paws: a falling whoosh.
  throw() {
    burst({ type: 'bandpass', freq: 2200, sweepTo: 420, q: 1.2, gain: 0.09, attack: 0.03, dur: 0.38 });
    tone(520, 0.3, { type: 'sine', gain: 0.025, slideTo: 260 });
  },
  // First hook bites: a crisp clack with a tiny metal ping.
  anchor() {
    burst({ type: 'highpass', freq: 2500, gain: 0.12, attack: 0.002, dur: 0.035 });
    tone(150, 0.07, { gain: 0.09, slideTo: 90 });
    bell(2200, { gain: 0.025, dur: 0.25, wet: 0.2 });
    buzz(8);
  },
  // A span lands: clack, then the bulbs flicker on in a sparkly cascade.
  toss() {
    sfx.anchor();
    [1568, 1760, 2093, 2349, 2637].forEach((f, i) => bell(f, { gain: 0.018, when: 0.06 + i * 0.045, dur: 0.7, wet: 0.6 }));
    buzz(12);
  },
  coin() {
    bell(1319, { gain: 0.05, dur: 0.5, wet: 0.3 });
    bell(1976, { gain: 0.05, when: 0.07, dur: 0.7, wet: 0.4 });
  },
  // A whole house lights up: warm arpeggio + jingle.
  lit() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => bell(f, { gain: 0.05, when: i * 0.09, dur: 1.8, wet: 0.7 }));
    jingle({ gain: 0.04, when: 0.35, dur: 0.6 });
    buzz([15, 40, 15]);
  },
  place() { burst({ type: 'lowpass', freq: 900, gain: 0.08, dur: 0.08 }); bell(1047, { gain: 0.03, dur: 0.5, wet: 0.4 }); buzz(10); },
  open() { bell(880, { gain: 0.04, dur: 0.6, wet: 0.4 }); bell(1175, { gain: 0.035, when: 0.08, dur: 0.7, wet: 0.4 }); },
  buy() {
    jingle({ gain: 0.04, dur: 0.4 });
    [784, 988, 1175, 1568].forEach((f, i) => bell(f, { gain: 0.045, when: 0.1 + i * 0.07, dur: 1.0, wet: 0.5 }));
    buzz([10, 30, 10]);
  },
  jump() { burst({ type: 'bandpass', freq: 600, sweepTo: 1400, q: 1, gain: 0.05, attack: 0.02, dur: 0.18 }); tone(330, 0.14, { type: 'triangle', gain: 0.04, slideTo: 560 }); },
  land(k = 0.5) { burst({ buf: 'brown', type: 'lowpass', freq: 380, gain: 0.08 + 0.1 * k, attack: 0.005, dur: 0.16 }); footstep(); buzz(12); },
  tension(t) { tone(420 + t * 520, 0.06, { type: 'triangle', gain: 0.03 }); burst({ type: 'bandpass', freq: 3000, q: 4, gain: 0.015, dur: 0.04 }); },
  snip() { burst({ type: 'highpass', freq: 3500, gain: 0.09, attack: 0.002, dur: 0.05 }); burst({ type: 'highpass', freq: 4200, gain: 0.07, attack: 0.002, dur: 0.05, when: 0.07 }); buzz(15); },
  boing() { tone(160, 0.35, { type: 'sine', gain: 0.11, slideTo: 480 }); tone(320, 0.28, { type: 'triangle', gain: 0.035, slideTo: 880, when: 0.02 }); buzz(18); },
  // Soft twinkle when you're near lights you've hung.
  sparkle(k = 1) {
    const notes = [2637, 3136, 3520, 3951, 4186];
    for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
      bell(notes[Math.floor(Math.random() * notes.length)], { gain: 0.011 * k, when: i * (0.07 + Math.random() * 0.08), dur: 0.9, wet: 0.8 });
    }
  },
  tap() { bell(1568, { gain: 0.02, dur: 0.2, wet: 0.1 }); },
  denied() { tone(190, 0.18, { type: 'triangle', gain: 0.05 }); buzz(30); },
  undo() { burst({ type: 'bandpass', freq: 800, sweepTo: 300, gain: 0.06, dur: 0.18 }); },
  win() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => bell(f, { gain: 0.06, when: i * 0.12, dur: 2.2, wet: 0.8 }));
    jingle({ gain: 0.05, when: 0.7, dur: 0.9 });
  },
};
