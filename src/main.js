import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { LEVELS } from './levels.js';
import { buildLevel } from './town.js';
import { LightStrands } from './lights.js';
import { Coins } from './coins.js';
import { ITEMS, ITEM_BY_ID, Placer, buildItemModel } from './items.js';
import { addSky, Snowfall, SKY_HORIZON } from './weather.js';
import { Player } from './player.js';
import { TouchControls } from './controls.js';
import { ViewModel } from './viewmodel.js';
import { Hud } from './hud.js';
import { sfx, unlockAudio, setMuted, footstep } from './audio.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { disposeObject, clamp, glowTexture, hdr } from './util.js';

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
let save = loadSave();
if (!ITEM_BY_ID[save.selected] || !save.unlocked.includes(save.selected)) save.selected = 'warm';
setMuted(save.muted);

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY_HORIZON);
scene.fog = new THREE.FogExp2(SKY_HORIZON, 0.03);

const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
scene.add(camera);

scene.add(new THREE.HemisphereLight(0x7a92dc, 0x1a2040, 1.7));
const moonLight = new THREE.DirectionalLight(0xa8bbff, 0.9);
moonLight.position.set(-30, 40, -20);
scene.add(moonLight);
addSky(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const snow = new Snowfall(scene);
const strands = new LightStrands(scene);
strands.onSettle = () => sfx.settle();
// Town's own festive lights (pre-decorated, not part of the player's undo stack).
const townLights = new LightStrands(scene, { capacity: 4000, pointLights: 0 });
townLights.maxLen = 30;
const townDecor = new THREE.Group();
scene.add(townDecor);
const coins = new Coins(scene);
const placer = new Placer(scene);
const hud = new Hud();
const player = new Player(camera);
const viewModel = new ViewModel(camera);
const controls = new TouchControls(canvas, {
  onTap: (x, y) => handleTap(x, y),
  onLook: (dx, dy, touch) => player.look(dx, dy, touch),
  onFirstInput: unlockAudio,
  joy: document.getElementById('joy'),
  knob: document.getElementById('joy-knob'),
});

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
  camera.fov = camera.aspect < 1 ? 82 : 68; // portrait needs a taller FOV to see enough sideways
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let level = null;
let levelIndex = 0;
let won = false;
let hintStage = 0;
const projectiles = [];

const selected = () => ITEM_BY_ID[save.selected];
function persist() { writeSave(save); }

function loadLevel(i) {
  if (level) {
    scene.remove(level.root);
    disposeObject(level.root);
  }
  strands.clear();
  townLights.clear();
  townDecor.clear();
  coins.clear();
  placer.clear();
  for (const p of projectiles) scene.remove(p.mesh);
  projectiles.length = 0;
  hud.showDecoPanel(false);
  controls.reset();
  won = false;
  levelIndex = i;
  save.level = i;
  persist();

  const def = LEVELS[i];
  level = buildLevel(def);
  scene.add(level.root);
  coins.spawn(def.coins);
  player.colliders = level.colliders;
  player.spawn(...def.spawn);
  decorateTown(def);

  hud.setLevel(`${i + 1}. ${def.name}`);
  updateMeter();
  hud.toast(def.subtitle, 2600);
}

/** The town already has festive touches when you arrive; the houses are yours to light. */
function decorateTown(def) {
  const multi = ITEM_BY_ID.multi.style;
  const warm = ITEM_BY_ID.warm.style;
  const string = (pts, style) => {
    townLights.endChain();
    for (const p of pts) townLights.toss(p, style, { instant: true });
    townLights.endChain();
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // Lights strung between neighbouring lamp posts, across the street.
  const lamps = (def.lamps ?? []).map(([x, z]) => V(x, 2.62, z));
  for (let i = 0; i < lamps.length - 1; i++) {
    if (lamps[i].distanceTo(lamps[i + 1]) <= 14) string([lamps[i], lamps[i + 1]], warm);
  }
  if (lamps.length === 4 && def.bigTree) string([lamps[1], lamps[3]], warm);

  // Spiral of lights on a few pine trees.
  for (const [tx, tz, s = 1] of (def.trees ?? []).slice(0, 3)) {
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const y = (0.6 + t * 1.9) * s;
      const r = (0.95 - t * 0.7) * s + 0.08;
      const a = t * Math.PI * 2 * 2.5;
      pts.push(V(tx + Math.cos(a) * r, y, tz + Math.sin(a) * r));
    }
    string(pts, multi);
  }

  // Merchant stall: lights around the awning + a sign.
  const m = level.merchant;
  if (m) {
    string(m.posts, multi);
    townDecor.add(makeSign('LIGHTS', m.sign));
  }

  // Wreaths on every front door.
  for (const d of level.doors) {
    const w = buildItemModel('wreath');
    w.position.copy(d.pos).addScaledVector(d.normal, 0.06);
    w.lookAt(w.position.clone().add(d.normal));
    w.scale.setScalar(0.8);
    townDecor.add(w);
  }
}

function makeSign(text, pos) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(40,20,10,0.85)';
  g.beginPath();
  g.roundRect(4, 4, 248, 88, 20);
  g.fill();
  g.strokeStyle = '#ffcf7a';
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = '#ffe2a6';
  g.font = 'bold 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(1.6, 1.6, 1.6) }));
  s.scale.set(1.8, 0.68, 1);
  s.position.copy(pos);
  return s;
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

function refreshHotbar() {
  hud.renderHotbar(ITEMS.filter((i) => save.unlocked.includes(i.id)), save.unlocked, save.selected, pickItem);
}

function equip(id, announce = true) {
  const prev = selected();
  save.selected = id;
  persist();
  const def = selected();
  if (prev?.kind === 'strand' && def.kind !== 'strand') strands.endChain();
  if (prev?.kind === 'strand' && def.kind === 'strand' && prev.id !== def.id) strands.endChain();
  placer.deselect();
  hud.showDecoPanel(false);
  viewModel.setItem(def);
  hud.setHolding(def);
  refreshHotbar();
  if (announce) {
    hud.toast(def.kind === 'strand'
      ? `${def.name}: tap a roof edge, then tap more spots to string them`
      : `${def.name}: tap a wall, roof or the snow to place it`, 2400);
  }
}

function pickItem(id) {
  if (save.unlocked.includes(id)) equip(id);
}

// ---------------------------------------------------------------------------
// Merchant
// ---------------------------------------------------------------------------
const shopBtn = document.getElementById('btn-shop');
let nearMerchant = false;

let shopTab = 'strand';

function openMerchant() {
  sfx.open();
  const card = (it) => {
    const owned = save.unlocked.includes(it.id);
    const holding = save.selected === it.id;
    const short = it.cost - save.coins;
    const preview = it.style ? strandPreview(it.style) : `<div class="ico">${it.icon}</div>`;
    let action;
    if (holding) action = '<span class="tag on">In hand</span>';
    else if (owned) action = `<button class="btn" data-use="${it.id}">Use</button>`;
    else if (short > 0) action = `<button class="btn" disabled><i class="coin"></i> ${it.cost}</button><span class="need">need ${short} more</span>`;
    else action = `<button class="btn primary" data-buy="${it.id}"><i class="coin"></i> ${it.cost}</button>`;
    return `<div class="shop-card${holding ? ' holding' : ''}${owned ? ' owned' : ''}" data-id="${it.id}">
      <div class="preview">${preview}</div>
      <div class="info"><div class="name">${it.name}</div><div class="desc">${it.desc ?? ''}</div></div>
      <div class="act">${action}</div></div>`;
  };
  const list = ITEMS.filter((i) => i.kind === shopTab);
  hud.modal(
    `<div class="shop-head"><h2>Light Merchant</h2><span class="purse"><i class="coin"></i> ${save.coins}</span><button class="x-btn" data-close aria-label="Close">✕</button></div>
     <p class="quote">"Evening! Fresh strands, just in for the festival."</p>
     <div class="tabs">
       <button class="tab${shopTab === 'strand' ? ' on' : ''}" data-tab="strand">String lights</button>
       <button class="tab${shopTab === 'item' ? ' on' : ''}" data-tab="item">Decorations</button>
     </div>
     <div class="shop-list">${list.map(card).join('')}</div>
     <p class="hint">Light houses and grab floating coins to earn more.</p>`,
    [{ label: 'Bye!', onClick: () => hud.closeModal() }],
  );
  const el = hud.el.card;
  el.querySelector('[data-close]').addEventListener('click', () => hud.closeModal());
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    shopTab = b.dataset.tab;
    openMerchant();
  }));
  el.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => {
    const def = ITEM_BY_ID[b.dataset.buy];
    if (save.coins < def.cost) { sfx.denied(); return; }
    save.coins -= def.cost;
    save.unlocked.push(def.id);
    hud.setCoins(save.coins, true);
    sfx.buy();
    equip(def.id, false);
    const scroll = el.scrollTop;
    openMerchant();
    el.scrollTop = scroll;
    el.querySelector(`[data-id="${def.id}"]`)?.classList.add('just-bought');
    hud.toast(`${def.name} bought! It's in your hand.`, 1800);
  }));
  el.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
    equip(b.dataset.use, false);
    const scroll = el.scrollTop;
    openMerchant();
    el.scrollTop = scroll;
  }));
}

/** Little SVG of a sagging strand in the light's real colours, bulb size and spacing. */
function strandPreview(style) {
  const W = 120, H = 46, sag = 16;
  const y = (x) => 8 + sag * 4 * (x / W) * (1 - x / W);
  const n = Math.max(3, Math.round(W / (style.spacing * 70)));
  const r = Math.max(2.2, style.bulb * 42);
  const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
  let bulbs = '';
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * W;
    const c = hex(style.colors[i % style.colors.length]);
    bulbs += `<circle cx="${x.toFixed(1)}" cy="${(y(x) + r * 0.6).toFixed(1)}" r="${r.toFixed(1)}" fill="${c}" filter="url(#gl)"/>`;
    if (style.icicle) {
      for (let k = 1; k <= 1 + (i % 3); k++) bulbs += `<circle cx="${x.toFixed(1)}" cy="${(y(x) + r * 0.6 + k * 6).toFixed(1)}" r="${(r * 0.8).toFixed(1)}" fill="${c}" filter="url(#gl)"/>`;
    }
  }
  const path = `M0 8 Q${W / 2} ${8 + sag * 2} ${W} 8`;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">
    <defs><filter id="gl" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <path d="${path}" fill="none" stroke="${style.garland ? '#2d6b40' : '#11150f'}" stroke-width="${style.garland ? 6 : 1.5}"/>${bulbs}</svg>`;
}
shopBtn.addEventListener('click', openMerchant);

function updateMerchantProximity() {
  const m = level?.merchant;
  const near = !!m && Math.hypot(player.pos.x - m.pos.x, player.pos.z - m.pos.z) < 4.5;
  if (near !== nearMerchant) {
    nearMerchant = near;
    shopBtn.hidden = !near;
    if (near) sfx.anchor();
  }
}

// ---------------------------------------------------------------------------
// Tossing
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const _n = new THREE.Vector3();
const projGeo = new THREE.SphereGeometry(0.07, 10, 8);
const projMat = new THREE.MeshBasicMaterial({ color: hdr(0xffd9a0, 3) });
const projHalo = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const HAND = new THREE.Vector3(0.28, -0.25, -0.55);
const MAX_REACH = 24;

function handleTap(x, y) {
  if (!level || hud.modalOpen) return;
  const rect = canvas.getBoundingClientRect();
  ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);

  const coin = coins.hitTest(raycaster.ray);
  if (coin) {
    coins.collect(coin);
    sfx.coin();
    addCoins(1);
    return;
  }

  const hit = raycaster.intersectObjects(level.surfaces, false)[0];
  if (hit && level.merchant?.meshes.includes(hit.object) && hit.distance < 10) {
    openMerchant();
    return;
  }

  const def = selected();
  if (def.kind === 'item') {
    const it = placer.hitTest(raycaster);
    if (it) {
      placer.select(it);
      hud.showDecoPanel(true);
      return;
    }
  }

  if (!hit) return;
  if (hit.distance > MAX_REACH) {
    sfx.denied();
    hud.toast('Too far to throw — walk closer');
    return;
  }
  _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
  const normal = _n.clone();

  if (def.kind === 'strand') {
    const target = level.snap(hit.point) ?? hit.point.clone().addScaledVector(normal, 0.05);
    throwTo(target, () => arriveStrand(target, def));
  } else {
    const spot = def.mount === 'stand' ? level.nearestWindow(hit.point) : null;
    const target = spot ? spot.pos.clone() : hit.point.clone();
    throwTo(target, () => arriveItem(def, hit.point, normal, spot));
  }
}

function throwTo(to, onArrive) {
  const from = camera.localToWorld(HAND.clone());
  const dist = from.distanceTo(to);
  const mesh = new THREE.Mesh(projGeo, projMat);
  const halo = new THREE.Sprite(projHalo);
  halo.scale.setScalar(0.6);
  mesh.add(halo);
  mesh.position.copy(from);
  scene.add(mesh);
  projectiles.push({ mesh, from, to: to.clone(), t: 0, dur: clamp(dist / 28, 0.12, 0.5), h: Math.min(2.5, dist * 0.12), onArrive });
  viewModel.kick();
  sfx.throw();
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.t += dt / p.dur;
    const t = Math.min(1, p.t);
    p.mesh.position.lerpVectors(p.from, p.to, t);
    p.mesh.position.y += p.h * 4 * t * (1 - t);
    if (p.t >= 1) {
      scene.remove(p.mesh);
      projectiles.splice(i, 1);
      p.onArrive();
    }
  }
}

function arriveStrand(point, def) {
  const res = strands.toss(point, def.style);
  switch (res.status) {
    case 'anchor':
      sfx.anchor();
      if (hintStage === 0) { hud.toast('Hooked! Now tap another spot to string lights to it ✨'); hintStage = 1; }
      break;
    case 'restart':
      sfx.anchor();
      hud.toast('Too far from the last hook — started a new strand here', 1800);
      break;
    case 'ended':
      sfx.undo();
      hud.toast('Strand finished', 1200);
      break;
    case 'full':
      sfx.denied();
      hud.toast('Out of bulbs for this street!');
      break;
    case 'strand':
      sfx.toss();
      if (hintStage === 1) {
        hud.toast('Keep tapping to chain • ✂ ends the strand • tap the same spot twice to finish', 3200);
        hintStage = 2;
      }
      onLightsAdded(res.bulbs, 0.65);
      break;
  }
}

function arriveItem(def, point, normal, spot) {
  const item = placer.place(def, point, normal, camera, spot);
  sfx.place();
  hud.showDecoPanel(true);
  if (def.glow) onLightsAdded([placer.lightPoint(item)], def.radius);
}

function onLightsAdded(points, radius) {
  level.landmarks.forEach((lm, idx) => {
    if (lm.applyPoints(points, radius) === 'lit') onLandmarkLit(lm, idx);
  });
  updateMeter();
}

function onLandmarkLit(lm, idx) {
  const key = `${levelIndex}:${idx}`;
  setTimeout(() => sfx.lit(), 200);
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
  const sets = [[strands.allBulbs(), 0.65], ...placer.lightSets()];
  for (const lm of level.landmarks) lm.recompute(sets);
  updateMeter();
}

// ---------------------------------------------------------------------------
// HUD buttons
// ---------------------------------------------------------------------------
document.getElementById('btn-toss').addEventListener('click', () => {
  const r = canvas.getBoundingClientRect();
  handleTap(r.left + r.width / 2, r.top + r.height / 2);
});

document.getElementById('btn-end').addEventListener('click', () => {
  strands.endChain();
  hud.toast('Strand finished', 1000);
});

document.getElementById('btn-undo').addEventListener('click', () => {
  if (selected().kind === 'item') {
    if (placer.removeLast()) {
      sfx.undo();
      hud.showDecoPanel(false);
      recomputeCoverage();
    }
    return;
  }
  if (strands.undo()) {
    sfx.undo();
    recomputeCoverage();
  }
});

document.getElementById('deco-panel').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.deco;
  if (act === 'rotate') placer.rotateSelected();
  else if (act === 'smaller') placer.scaleSelected(1 / 1.15);
  else if (act === 'bigger') placer.scaleSelected(1.15);
  else if (act === 'delete') {
    if (placer.deleteSelected()) recomputeCoverage();
    hud.showDecoPanel(false);
  } else if (act === 'done') {
    placer.deselect();
    hud.showDecoPanel(false);
  }
});

document.getElementById('btn-coins').addEventListener('click', () =>
  hud.toast(`You have ${save.coins} coins. Buy new lights at the merchant's stall (look for the LIGHTS sign).`),
);
document.getElementById('btn-menu').addEventListener('click', openMenu);
document.addEventListener('gesturestart', (e) => e.preventDefault());

// Desktop: number keys pick hotbar slots, Q/E cycle.
window.addEventListener('keydown', (e) => {
  if (hud.modalOpen) return;
  const owned = ITEMS.filter((i) => save.unlocked.includes(i.id));
  const idx = owned.findIndex((i) => i.id === save.selected);
  if (e.code === 'KeyE' || e.code === 'KeyQ') {
    const n = owned[(idx + (e.code === 'KeyE' ? 1 : owned.length - 1)) % owned.length];
    equip(n.id, false);
    hud.scrollToSelected();
  } else if (/^Digit[1-9]$/.test(e.code)) {
    const n = owned[+e.code.slice(5) - 1];
    if (n) { equip(n.id, false); hud.scrollToSelected(); }
  } else if (e.code === 'Space') {
    document.getElementById('btn-toss').click();
  } else if (e.code === 'KeyZ') {
    document.getElementById('btn-undo').click();
  } else if (e.code === 'KeyX') {
    document.getElementById('btn-end').click();
  }
});

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function openMenu() {
  const levels = LEVELS.map((l, i) => {
    const locked = i > save.maxLevel;
    return `<button class="btn" data-level="${i}" ${locked ? 'disabled' : ''}><span>${i + 1}. ${l.name}</span><span>${locked ? '🔒' : save.completed[i] ? '✨' : ''}</span></button>`;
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
    hud.setCoins(save.coins);
    equip('warm', false);
    hud.closeModal();
    loadLevel(0);
  });
}

function showIntro() {
  hud.modal(
    `<h2>Light It Up ✨</h2>
     <p>The town is dark and the Winter Festival is tonight. Walk the streets and light up every house!</p>
     <ul>
       <li><b>Left thumb</b>: walk (WASD on desktop). <b>Drag right side</b>: look around.</li>
       <li><b>Tap</b> a glowing dotted roof edge to throw your lights and hook them there.</li>
       <li><b>Tap more spots</b> to string lights between them. ✂ finishes a strand.</li>
       <li>You start with <b>multicolor lights</b>. Walk to the <b>merchant's stall</b> to buy more kinds.</li>
       <li>Walk into floating <b><i class="coin"></i> coins</b> (or tap high ones) and light houses to earn more.</li>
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
     ${hasNext ? '' : "<p>That's every street in this prototype — more coming soon!</p>"}`,
    [
      { label: 'Keep decorating', onClick: () => hud.closeModal() },
      ...(hasNext ? [{ label: 'Next street →', primary: true, onClick: () => { hud.closeModal(); loadLevel(levelIndex + 1); } }] : []),
    ],
  );
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;
let perf = { frames: 0, time: 0, checks: 0 };

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  const stepBefore = Math.floor(player.bobPhase / Math.PI);
  player.update(dt, hud.modalOpen ? { x: 0, y: 0 } : controls.moveVector());
  if (Math.floor(player.bobPhase / Math.PI) !== stepBefore && player.moving > 0.3) footstep();
  viewModel.update(dt, elapsed, player);
  updateProjectiles(dt);
  strands.update(dt);
  coins.update(dt, elapsed);
  for (const c of coins.items) {
    if (!c.userData.collecting && c.position.y < 2.2 && Math.hypot(c.position.x - player.pos.x, c.position.z - player.pos.z) < 1.1) {
      coins.collect(c);
      sfx.coin();
      addCoins(1);
    }
  }
  townLights.update(dt);
  updateMerchantProximity();
  placer.update(dt, elapsed);
  level?.update(dt, elapsed);
  snow.update(dt, elapsed, player.pos);

  if (save.fx === 'high') composer.render(dt);
  else renderer.render(scene, camera);

  perf.frames++;
  perf.time += dt;
  if (perf.time > 3 && perf.checks < 3) {
    if (perf.frames / perf.time < 40 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      resize();
    }
    perf = { frames: 0, time: 0, checks: perf.checks + 1 };
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
hud.setCoins(save.coins);
equip(save.selected, false);
loadLevel(clamp(save.level, 0, Math.min(save.maxLevel, LEVELS.length - 1)));
if (!save.seenIntro) showIntro();
renderer.setAnimationLoop(frame);

if (import.meta.env.DEV) window.__game = { player, strands, get level() { return level; }, save: () => save };

// Dev-only smoke test: /?autotest walks up and strings lights + candles on house 1.
if (import.meta.env.DEV && location.search.includes('autotest')) {
  hud.closeModal();
  const lm = level.landmarks[0];
  const eaves = lm.segments.slice(-6);
  const style = ITEM_BY_ID.multi.style;
  for (const p of [eaves[0][0], eaves[0][1], eaves[4][1], eaves[1][1], eaves[1][0], eaves[2][1], eaves[0][0]]) arriveStrand(p.clone(), { style });
  if (location.search.includes('shop')) {
    { const mp = level.merchant.pos; const px = mp.x - 2.5, pz = mp.z + 3; player.spawn(px, pz, Math.atan2(-(mp.x - px), -(mp.z - pz))); }
  } else {
    player.spawn(-4.5, 5.5, 0.55);
  }
  console.log('[autotest] lit:', level.landmarks.map((l) => `${l.name}=${l.lit} (${(l.coverage * 100) | 0}%)`).join(', '));
}
