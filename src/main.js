import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { LEVELS } from './levels.js';
import { buildLevel } from './town.js';
import { LightStrands, PALETTES } from './lights.js';
import { Coins } from './coins.js';
import { Decorations, DECOR_TYPES } from './decorations.js';
import { addSky, Snowfall, SKY_HORIZON } from './weather.js';
import { Hud } from './hud.js';
import { sfx, unlockAudio, setMuted } from './audio.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { disposeObject, clamp } from './util.js';

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
let save = loadSave();
setMuted(save.muted);

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_HORIZON);
scene.fog = new THREE.FogExp2(SKY_HORIZON, 0.021);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);

scene.add(new THREE.HemisphereLight(0x7088d0, 0x1a2040, 1.5));
const moonLight = new THREE.DirectionalLight(0xa8bbff, 0.9);
moonLight.position.set(-30, 40, -20);
scene.add(moonLight);
addSky(scene);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 5;
controls.maxDistance = 34;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = 1.42;
controls.screenSpacePanning = false;
controls.rotateSpeed = 0.7;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.95, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const snow = new Snowfall(scene);
const strands = new LightStrands(scene);
const coins = new Coins(scene);
const decos = new Decorations(scene);
const hud = new Hud();

function applyFx() {
  const high = save.fx === 'high';
  strands.setBoost(high ? 2.4 : 1.5);
  snow.setDensity(high ? 1 : 0.5);
}
applyFx();

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1 ? 62 : 50;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let level = null;
let levelIndex = 0;
let tool = 'lights';
let won = false;
let hintStage = 0;

function persist() { writeSave(save); }

function loadLevel(i) {
  if (level) {
    scene.remove(level.root);
    disposeObject(level.root);
  }
  strands.clear();
  coins.clear();
  decos.clear();
  hud.showDecoPanel(false);
  won = false;
  levelIndex = i;
  save.level = i;
  persist();

  const def = LEVELS[i];
  level = buildLevel(def);
  scene.add(level.root);
  coins.spawn(def.coins);

  frameCamera(def);

  hud.setLevel(`${i + 1}. ${def.name}`);
  updateMeter();
  hud.toast(def.subtitle, 2600);
}

/** Portrait screens see less width, so pull the camera back to fit the street. */
function frameCamera(def) {
  controls.target.fromArray(def.camera.target);
  const offset = new THREE.Vector3().fromArray(def.camera.pos).sub(controls.target);
  if (camera.aspect < 1) offset.multiplyScalar(clamp(1.0 / Math.max(camera.aspect, 0.4), 1, 1.45));
  if (offset.length() > controls.maxDistance) offset.setLength(controls.maxDistance);
  camera.position.copy(controls.target).add(offset);
  controls.update();
}

function updateMeter() {
  const lms = level.landmarks;
  const lit = lms.filter((l) => l.lit).length;
  const progress = lms.reduce((s, l) => s + l.progress, 0) / lms.length;
  hud.setMeter(lit, lms.length, progress);
}

function addCoins(n) {
  save.coins += n;
  hud.setCoins(save.coins, true);
  persist();
}

function setTool(t) {
  if (t !== 'lights' && !save.unlocked.includes(t)) {
    openShop(`${DECOR_TYPES[t].name} is locked — unlock it in the shop.`);
    return;
  }
  tool = t;
  if (t !== 'lights') strands.endChain();
  decos.deselect();
  hud.showDecoPanel(false);
  hud.setTool(tool, save.unlocked);
  if (t !== 'lights') hud.toast(`Tap a wall or roof to hang a ${DECOR_TYPES[t].name.toLowerCase()}`);
}

function setPalette(key) {
  save.palette = key;
  hud.setPalette(PALETTES[key]);
  persist();
}

// ---------------------------------------------------------------------------
// Tap handling (tap vs. drag/pinch is told apart by movement + pointer count)
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pointers = new Map();
let tapCandidate = null;

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) tapCandidate = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  else tapCandidate = null;
});
canvas.addEventListener('pointermove', (e) => {
  if (tapCandidate && e.pointerId === tapCandidate.id) {
    if (Math.hypot(e.clientX - tapCandidate.x, e.clientY - tapCandidate.y) > 10) tapCandidate = null;
  }
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (tapCandidate && e.pointerId === tapCandidate.id && e.type === 'pointerup') {
    const quick = performance.now() - tapCandidate.t < 400;
    if (quick) handleTap(e.clientX, e.clientY);
  }
  if (tapCandidate && e.pointerId === tapCandidate.id) tapCandidate = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
document.addEventListener('gesturestart', (e) => e.preventDefault());

const _n = new THREE.Vector3();

function handleTap(x, y) {
  if (!level || hud.modalOpen) return;
  const rect = canvas.getBoundingClientRect();
  ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);

  // 1) Coins take priority — generous hit area.
  const coin = coins.hitTest(raycaster.ray);
  if (coin) {
    coins.collect(coin);
    sfx.coin();
    addCoins(1);
    return;
  }

  // 2) Decoration tools can select existing decorations.
  if (tool !== 'lights') {
    const d = decos.hitTest(raycaster);
    if (d) {
      decos.select(d);
      hud.showDecoPanel(true);
      return;
    }
  }

  // 3) Scene surfaces.
  const hit = raycaster.intersectObjects(level.surfaces, false)[0];
  if (!hit) return;
  _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);

  if (tool === 'lights') tossLights(hit.point.clone(), _n);
  else {
    decos.place(tool, hit.point, _n, camera);
    hud.showDecoPanel(true);
    sfx.place();
  }
}

function tossLights(point, normal) {
  const p = level.snap(point) ?? point.addScaledVector(normal, 0.05);
  const res = strands.toss(p, save.palette);
  switch (res.status) {
    case 'anchor':
      sfx.anchor();
      if (hintStage === 0) { hud.toast('Now tap another spot to toss lights there ✨'); hintStage = 1; }
      break;
    case 'ended':
      sfx.undo();
      hud.toast('Strand finished — tap anywhere to start a new one', 1600);
      break;
    case 'tooFar':
      sfx.denied();
      hud.toast('Too far to toss — pick a closer spot');
      break;
    case 'full':
      sfx.denied();
      hud.toast('Out of bulbs for this street!');
      break;
    case 'strand':
      sfx.toss();
      if (hintStage === 1) {
        hud.toast('Keep tapping to chain • ✂ ends a strand • drag to look around', 3200);
        hintStage = 2;
      }
      onBulbsAdded(res.bulbs);
      break;
  }
}

function onBulbsAdded(bulbs) {
  level.landmarks.forEach((lm, idx) => {
    if (lm.applyBulbs(bulbs) === 'lit') onLandmarkLit(lm, idx);
  });
  updateMeter();
}

function onLandmarkLit(lm, idx) {
  const key = `${levelIndex}:${idx}`;
  setTimeout(() => sfx.lit(), 250);
  if (!save.rewarded[key]) {
    save.rewarded[key] = true;
    addCoins(lm.reward);
    hud.toast(`${lm.name} is glowing! +${lm.reward} coins`);
  } else {
    hud.toast(`${lm.name} is glowing!`);
  }
  if (!won && level.landmarks.every((l) => l.lit)) {
    won = true;
    setTimeout(showWin, 1400);
  }
}

function recomputeCoverage() {
  const bulbs = strands.allBulbs();
  for (const lm of level.landmarks) lm.recompute(bulbs);
  updateMeter();
}

// ---------------------------------------------------------------------------
// HUD buttons
// ---------------------------------------------------------------------------
for (const b of document.querySelectorAll('.tool')) b.addEventListener('click', () => setTool(b.dataset.tool));

document.getElementById('btn-palette').addEventListener('click', () => {
  const owned = Object.keys(PALETTES).filter((k) => save.unlocked.includes(k));
  const next = owned[(owned.indexOf(save.palette) + 1) % owned.length];
  setPalette(next);
  hud.toast(`Palette: ${PALETTES[next].name}`, 1200);
});

document.getElementById('btn-end').addEventListener('click', () => {
  strands.endChain();
  hud.toast('Strand finished', 1000);
});

document.getElementById('btn-undo').addEventListener('click', () => {
  if (tool !== 'lights') {
    if (decos.removeLast()) { sfx.undo(); hud.showDecoPanel(false); }
    return;
  }
  if (strands.undo()) {
    sfx.undo();
    recomputeCoverage();
  }
});

document.getElementById('deco-panel').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.deco;
  if (act === 'rotate') decos.rotateSelected();
  else if (act === 'smaller') decos.scaleSelected(1 / 1.15);
  else if (act === 'bigger') decos.scaleSelected(1.15);
  else if (act === 'delete') { decos.deleteSelected(); hud.showDecoPanel(false); }
  else if (act === 'done') { decos.deselect(); hud.showDecoPanel(false); }
});

document.getElementById('btn-coins').addEventListener('click', () => openShop());
document.getElementById('btn-menu').addEventListener('click', openMenu);

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

function openShop(note = '') {
  const paletteRows = Object.entries(PALETTES)
    .map(([k, p]) => {
      const owned = save.unlocked.includes(k);
      const dots = p.colors.map((c) => `<i style="background:${hex(c)};box-shadow:0 0 6px ${hex(c)}"></i>`).join('');
      const right = save.palette === k
        ? '<span class="equipped">Equipped</span>'
        : `<button class="btn${owned ? '' : ' primary'}" data-shop="palette:${k}" ${!owned && save.coins < p.cost ? 'disabled' : ''}>${owned ? 'Use' : `<i class="coin"></i> ${p.cost}`}</button>`;
      return `<div class="shop-item"><div class="info"><div class="name">${p.name}</div><div class="dots">${dots}</div></div>${right}</div>`;
    })
    .join('');
  const decoRows = Object.entries(DECOR_TYPES)
    .map(([k, d]) => {
      const owned = save.unlocked.includes(k);
      const right = owned
        ? `<button class="btn" data-shop="decor:${k}">Use</button>`
        : `<button class="btn primary" data-shop="decor:${k}" ${save.coins < d.cost ? 'disabled' : ''}><i class="coin"></i> ${d.cost}</button>`;
      return `<div class="shop-item"><div class="ico">${d.icon}</div><div class="info"><div class="name">${d.name}</div><div class="sub">${owned ? 'Unlocked' : 'Locked'}</div></div>${right}</div>`;
    })
    .join('');

  hud.modal(
    `<h2>Workshop</h2><p>You have <i class="coin"></i> <b>${save.coins}</b>. Collect coins around town and light houses to earn more.</p>
     ${note ? `<p style="color:var(--warm)">${note}</p>` : ''}
     <h3>Light palettes</h3>${paletteRows}<h3>Decorations</h3>${decoRows}`,
    [{ label: 'Close', onClick: () => hud.closeModal() }],
  );

  hud.el.card.querySelectorAll('[data-shop]').forEach((b) =>
    b.addEventListener('click', () => {
      const [kind, key] = b.dataset.shop.split(':');
      const item = kind === 'palette' ? PALETTES[key] : DECOR_TYPES[key];
      if (!save.unlocked.includes(key)) {
        if (save.coins < item.cost) { sfx.denied(); return; }
        save.coins -= item.cost;
        save.unlocked.push(key);
        hud.setCoins(save.coins);
        sfx.lit();
      }
      if (kind === 'palette') setPalette(key);
      persist();
      hud.setTool(tool, save.unlocked);
      if (kind === 'decor') { hud.closeModal(); setTool(key); return; }
      openShop();
    }),
  );
}

function openMenu() {
  const levels = LEVELS.map((l, i) => {
    const locked = i > save.maxLevel;
    const done = save.completed[i] ? '✨' : '';
    return `<button class="btn" data-level="${i}" ${locked ? 'disabled' : ''}><span>${i + 1}. ${l.name}</span><span>${locked ? '🔒' : done}</span></button>`;
  }).join('');
  hud.modal(
    `<h2>Light It Up</h2>
     <h3>Streets</h3><div class="level-list">${levels}</div>
     <h3>Settings</h3>
     <div class="level-list">
       <button class="btn" id="opt-sound"><span>Sound</span><span>${save.muted ? 'Off' : 'On'}</span></button>
       <button class="btn" id="opt-fx"><span>Glow effects</span><span>${save.fx === 'high' ? 'High' : 'Battery saver'}</span></button>
       <button class="btn" id="opt-help"><span>How to play</span><span>?</span></button>
       <button class="btn" id="opt-reset"><span>Reset progress</span><span>↺</span></button>
     </div>`,
    [{ label: 'Close', onClick: () => hud.closeModal() }],
  );
  const card = hud.el.card;
  card.querySelectorAll('[data-level]').forEach((b) =>
    b.addEventListener('click', () => { hud.closeModal(); loadLevel(+b.dataset.level); }),
  );
  card.querySelector('#opt-sound').addEventListener('click', () => {
    save.muted = !save.muted; setMuted(save.muted); persist(); openMenu();
  });
  card.querySelector('#opt-fx').addEventListener('click', () => {
    save.fx = save.fx === 'high' ? 'low' : 'high'; applyFx(); persist(); openMenu();
  });
  card.querySelector('#opt-help').addEventListener('click', showIntro);
  card.querySelector('#opt-reset').addEventListener('click', () => {
    if (!confirm('Reset all coins and unlocks?')) return;
    save = resetSave();
    save.seenIntro = true;
    setMuted(false);
    hud.setCoins(0);
    setPalette('warm');
    hud.setTool('lights', save.unlocked);
    tool = 'lights';
    hud.closeModal();
    loadLevel(0);
  });
}

function showIntro() {
  hud.modal(
    `<h2>Light It Up ✨</h2>
     <p>The town is dark and the Winter Festival is tonight. String up lights until every house glows!</p>
     <ul>
       <li><b>Tap</b> a glowing dotted edge to plant your lights.</li>
       <li><b>Tap again</b> somewhere else to toss a strand there. Keep tapping to chain.</li>
       <li><b>Tap the same spot twice</b> or ✂ to finish a strand.</li>
       <li><b>Drag</b> to look around, <b>pinch</b> to zoom, <b>two fingers</b> to pan.</li>
       <li>Grab floating <b><i class="coin"></i> coins</b> to unlock palettes and decorations.</li>
     </ul>`,
    [{
      label: "Let's go",
      primary: true,
      onClick: () => {
        unlockAudio();
        save.seenIntro = true;
        persist();
        hud.closeModal();
      },
    }],
    { dismissable: false },
  );
}

function showWin() {
  const first = !save.completed[levelIndex];
  const bonus = first ? 10 : 0;
  save.completed[levelIndex] = true;
  save.maxLevel = Math.min(LEVELS.length - 1, Math.max(save.maxLevel, levelIndex + 1));
  if (bonus) addCoins(bonus);
  persist();
  sfx.win();
  const hasNext = levelIndex + 1 < LEVELS.length;
  hud.modal(
    `<h2>${LEVELS[levelIndex].name} is glowing! ✨</h2>
     <p>Every house is lit up for the festival.${bonus ? ` Street bonus: <b>+${bonus} <i class="coin"></i></b>` : ''}</p>
     ${hasNext ? '' : '<p>That\'s every street in this prototype — more coming soon!</p>'}`,
    [
      { label: 'Keep decorating', onClick: () => hud.closeModal() },
      ...(hasNext ? [{ label: 'Next street →', primary: true, onClick: () => { hud.closeModal(); loadLevel(levelIndex + 1); } }] : []),
    ],
  );
}

// ---------------------------------------------------------------------------
// Main loop (+ adaptive resolution for weaker phones)
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;
let perfWindow = { frames: 0, time: 0, checks: 0 };

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  controls.update();
  const tg = controls.target;
  tg.x = clamp(tg.x, -16, 16);
  tg.z = clamp(tg.z, -16, 16);
  tg.y = clamp(tg.y, 0.5, 6);

  strands.update(dt);
  coins.update(dt, elapsed);
  decos.update(dt, elapsed);
  level?.update(dt, elapsed);
  snow.update(dt, elapsed, tg);

  if (save.fx === 'high') composer.render(dt);
  else renderer.render(scene, camera);

  // After a few seconds, drop resolution if the device is struggling.
  perfWindow.frames++;
  perfWindow.time += dt;
  if (perfWindow.time > 3 && perfWindow.checks < 3) {
    const fps = perfWindow.frames / perfWindow.time;
    if (fps < 40 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      resize();
    }
    perfWindow = { frames: 0, time: 0, checks: perfWindow.checks + 1 };
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
hud.setCoins(save.coins);
hud.setTool(tool, save.unlocked);
setPalette(PALETTES[save.palette] && save.unlocked.includes(save.palette) ? save.palette : 'warm');
loadLevel(clamp(save.level, 0, Math.min(save.maxLevel, LEVELS.length - 1)));
if (!save.seenIntro) showIntro();
renderer.setAnimationLoop(frame);

// Dev-only smoke test: /?autotest strings lights around the first house.
if (import.meta.env.DEV && location.search.includes('autotest')) {
  hud.closeModal();
  const [a, b, c, d] = [0, 1, 2, 4].map((k) => level.landmarks[0].segments[k]);
  for (const p of [a[0], a[1], d[1], b[1], b[0], c[1], a[0]]) tossLights(p.clone(), new THREE.Vector3(0, 1, 0));
  console.log('[autotest] lit:', level.landmarks.map((l) => `${l.name}=${l.lit} (${(l.coverage * 100) | 0}%)`).join(', '));
}
