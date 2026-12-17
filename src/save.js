const KEY = 'light-it-up-mobile:v2';

const DEFAULTS = {
  coins: 5,
  unlocked: ['warm', 'multi', 'candle', 'wreath'],
  selected: 'warm',
  level: 0,
  maxLevel: 0,
  rewarded: {},
  completed: {},
  muted: false,
  fx: 'high',
  seenIntro: false,
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    return { ...structuredClone(DEFAULTS), ...JSON.parse(raw) };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function writeSave(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode / storage blocked: progress just won't persist */
  }
}

export function resetSave() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  return structuredClone(DEFAULTS);
}
