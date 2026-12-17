import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { LEVELS } from './levels.js';
import { buildLevel } from './town.js';
import { StrandSystem } from './strand.js';
import { ITEMS, ITEM_BY_ID, Placer } from './items.js';
import { setupAtmosphere, Snowfall } from './weather.js';
import { Player } from './player.js';
import { TouchControls } from './controls.js';
import { Hud } from './hud.js';
import { sfx, unlockAudio, setMuted, footstep } from './audio.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { disposeObject, clamp, glowTexture, hdr } from './util.js';

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
let save = loadSave();
if (!ITEM_BY_ID[save.selected] || !save.unlocked.includes(save.selected)) save.selected = 'multi';
setMuted(save.muted);

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 400);
scene.add(camera);
const atmosphere = setupAtmosphere(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// Only HDR bulbs cross the threshold; the bright snow must not bloom.
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.45, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const snow = new Snowfall(scene);
const strands = new StrandSystem(scene, renderer);
const placer = new Placer(scene);
const hud = new Hud();
const player = new Player(camera, scene);
const controls = new TouchControls(canvas, {
  onTap: (x, y) => handleTap(x, y),
  onLook: (dx, dy, touch) => player.look(dx, dy, touch),
  onFirstInput: unlockAudio,
  joy: document.getElementById('joy'),
  knob: document.getElementById('joy-knob'),
});

function applyFx() {
  const high = save.fx === 'high';
  strands.setBoost(high ? 2.6 : 1.8);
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
  strands.setResolution(w, h);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1 ? 74 : 58; // portrait needs a taller FOV to see enough sideways
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Game state
// ---------------------------------------------------------------------------
let level = null;
let levelIndex = 0;
let townDone = false;
let hintStage = 0;
let pendingToss = null;
const projectiles = [];
const _hand = new THREE.Vector3();

const selected = () => ITEM_BY_ID[save.selected];
function persist() { writeSave(save); }
const goalOf = (i) => LEVELS[i].goal ?? 0.7;

function loadLevel(i) {
  if (level) {
    scene.remove(level.root);
    disposeObject(level.root);
  }
  strands.clear();
  placer.clear();
  for (const p of projectiles) scene.remove(p.mesh);
  projectiles.length = 0;
  pendingToss = null;
  hud.showDecoPanel(false);
  controls.reset();
  levelIndex = i;
  townDone = !!save.completed[i];
  save.level = i;
  persist();

  const def = LEVELS[i];
  level = buildLevel(def);
  scene.add(level.root);
  player.colliders = level.colliders;
  player.surfaces = level.surfaces;
  player.spawn(...def.spawn);

  hud.setLevel(def.name);
  updateCheer(false);
  hud.toast(def.subtitle, 2600);
}

/** Town cheer = average roof coverage over every house; the goal needs most of the town. */
function cheerFraction() {
  const lms = level.landmarks;
  return lms.reduce((s, l) => s + l.coverage, 0) / lms.length;
}

function updateCheer(allowWin = true) {
  const lms = level.landmarks;
  const lit = lms.filter((l) => l.lit).length;
  const frac = cheerFraction();
  const progress = Math.min(1, frac / goalOf(levelIndex));
  hud.setCheer(progress, { lit, total: lms.length });
  save.cheer = save.cheer ?? {};
  if ((save.cheer[levelIndex] ?? 0) < progress) {
    save.cheer[levelIndex] = progress;
    persist();
  }
  if (allowWin && !townDone && progress >= 1) {
    townDone = true;
    setTimeout(townComplete, 900);
  }
}

function addCoins(n) {
  save.coins += n;
  hud.setCoins(save.coins, true);
  persist();
}

function ownedItems() { return ITEMS.filter((i) => save.unlocked.includes(i.id)); }

function equip(id, announce = true) {
  const prev = selected();
  save.selected = id;
  persist();
  const def = selected();
  if (prev?.id !== def.id) strands.endChain();
  placer.deselect();
  hud.showDecoPanel(false);
  player.setHeld(def);
  hud.setSlot(def);
  if (announce) {
    hud.toast(def.kind === 'strand'
      ? `${def.name}: aim at a roof edge and toss`
      : `${def.name}: tap a wall, roof or the snow to place it`, 2200);
  }
}

hud.onSlotTap(() => hud.showPicker(ownedItems(), save.selected, (id) => equip(id)));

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
     <p class="hint">Light up houses to earn coins.</p>`,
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
    hud.toast(`${def.name} bought! It's in your paws.`, 1800);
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
    <path d="${path}" fill="none" stroke="${style.garland ? '#2d6b40' : '#2f6b33'}" stroke-width="${style.garland ? 6 : 1.5}"/>${bulbs}</svg>`;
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
const TOSS_DELAY = 0.12; // the rope leaves the paws at the top of the flick

function handleTap(x, y) {
  if (!level || hud.modalOpen || pendingToss) return;
  const rect = canvas.getBoundingClientRect();
  ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);

  const hit = raycaster.intersectObjects(level.surfaces, false)[0];
  if (hit && level.merchant?.meshes.includes(hit.object) && hit.point.distanceTo(player.pos) < 8) {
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
  _n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
  const normal = _n.clone();
  player.handWorld(_hand);

  if (def.kind === 'strand') {
    if (strands.busy) return;
    const target = level.snap(hit.point) ?? hit.point.clone().addScaledVector(normal, 0.05);
    if (_hand.distanceTo(target) > 13) {
      sfx.denied();
      hud.toast('Too far to throw — walk closer', 1400);
      return;
    }
    player.faceToward(target);
    player.playThrow();
    pendingToss = { t: TOSS_DELAY, target, def };
  } else {
    if (_hand.distanceTo(hit.point) > 13) {
      sfx.denied();
      hud.toast('Too far to throw — walk closer', 1400);
      return;
    }
    const spot = def.mount === 'stand' ? level.nearestWindow(hit.point) : null;
    const target = spot ? spot.pos.clone() : hit.point.clone();
    player.faceToward(target);
    player.playThrow();
    throwItem(target, () => arriveItem(def, hit.point, normal, spot));
  }
}

function releaseToss() {
  const { target, def } = pendingToss;
  pendingToss = null;
  player.handWorld(_hand);
  const res = strands.toss(target, _hand, def.style);
  if (res === 'span') {
    sfx.denied();
    hud.toast('Too far from the last hook — toss closer, or ✂ to start fresh', 2000);
  } else if (res === 'far') {
    sfx.denied();
    hud.toast('Too far to throw — walk closer', 1400);
  } else if (res === 'ended') {
    sfx.undo();
    hud.toast('Strand finished', 1000);
  } else if (res === 'first' || res === 'chain') {
    sfx.throw();
  }
}

strands.onArrive = ({ mode, section }) => {
  if (mode === 'first') {
    sfx.anchor();
    if (hintStage === 0) { hud.toast('Hooked! Now toss along the roof edge to hang lights'); hintStage = 1; }
    return;
  }
  sfx.toss();
  if (hintStage === 1) { hud.toast('Keep tossing along the edge • ✂ finishes the strand', 2600); hintStage = 2; }
  onLightsAdded(section.cover, 0.6);
};
strands.onSettle = () => sfx.settle();
strands.onDrop = () => hud.toast('You walked too far — the strand dropped', 1800);

function throwItem(to, onArrive) {
  const from = player.handWorld(new THREE.Vector3());
  const dist = from.distanceTo(to);
  const mesh = new THREE.Mesh(projGeo, projMat);
  const halo = new THREE.Sprite(projHalo);
  halo.scale.setScalar(0.6);
  mesh.add(halo);
  mesh.position.copy(from);
  scene.add(mesh);
  projectiles.push({ mesh, from, to: to.clone(), t: 0, dur: clamp(dist / 22, 0.15, 0.55), h: Math.min(2.5, dist * 0.15), onArrive });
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
  updateCheer();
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
}

function recomputeCoverage() {
  const sets = [[strands.allBulbs(), 0.6], ...placer.lightSets()];
  for (const lm of level.landmarks) lm.recompute(sets);
  updateCheer(false);
}

// ---------------------------------------------------------------------------
// Town complete + map
// ---------------------------------------------------------------------------
function townComplete() {
  const first = !save.completed[levelIndex];
  save.completed[levelIndex] = true;
  save.maxLevel = Math.min(LEVELS.length - 1, Math.max(save.maxLevel, levelIndex + 1));
  if (first) addCoins(15);
  persist();
  sfx.win();
  const hasNext = levelIndex + 1 < LEVELS.length;
  hud.celebrate(hasNext ? `${LEVELS[levelIndex].name} is glowing! Next town unlocked` : `${LEVELS[levelIndex].name} is glowing!`);
  hud.modal(
    `<h2>${LEVELS[levelIndex].name} is glowing! ✨</h2>
     <p>The cheer meter is full.${first ? ' Town bonus: <b>+15 <i class="coin"></i></b>' : ''}</p>
     ${hasNext ? `<p>The road to <b>${LEVELS[levelIndex + 1].name}</b> is open.</p>` : "<p>That's every town for now — more coming soon!</p>"}`,
    [
      { label: 'Keep decorating', onClick: () => hud.closeModal() },
      ...(hasNext ? [{ label: 'Open map', primary: true, onClick: openMap }] : []),
    ],
  );
}

function openMap() {
  hud.closeModal();
  hud.showMap(
    {
      levels: LEVELS.map((l) => ({ name: l.name, subtitle: l.subtitle })),
      current: levelIndex,
      maxUnlocked: save.maxLevel,
      completed: save.completed,
      cheer: save.cheer ?? {},
    },
    (idx) => {
      hud.closeModal();
      if (idx !== levelIndex) loadLevel(idx);
    },
  );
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
  if (strands.undo(player.handWorld(_hand))) {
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
  hud.toast(`You have ${save.coins} coins. Buy new lights at the merchant's cart.`),
);
document.getElementById('btn-menu').addEventListener('click', openMenu);
document.getElementById('btn-map').addEventListener('click', openMap);
document.addEventListener('gesturestart', (e) => e.preventDefault());

// Desktop: number keys pick items, Q/E cycle, Space toss, Z undo, X end, M map.
window.addEventListener('keydown', (e) => {
  if (hud.modalOpen) return;
  const owned = ownedItems();
  const idx = owned.findIndex((i) => i.id === save.selected);
  if (e.code === 'KeyE' || e.code === 'KeyQ') {
    equip(owned[(idx + (e.code === 'KeyE' ? 1 : owned.length - 1)) % owned.length].id, false);
  } else if (/^Digit[1-9]$/.test(e.code)) {
    const n = owned[+e.code.slice(5) - 1];
    if (n) equip(n.id, false);
  } else if (e.code === 'Space') {
    document.getElementById('btn-toss').click();
  } else if (e.code === 'KeyZ') {
    document.getElementById('btn-undo').click();
  } else if (e.code === 'KeyX') {
    document.getElementById('btn-end').click();
  } else if (e.code === 'KeyM') {
    openMap();
  }
});

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function openMenu() {
  hud.modal(
    `<h2>Light It Up</h2>
     <div class="level-list">
       <button class="btn" id="opt-map"><span>Town map</span><span>🗺</span></button>
       <button class="btn" id="opt-sound"><span>Sound</span><span>${save.muted ? 'Off' : 'On'}</span></button>
       <button class="btn" id="opt-fx"><span>Glow effects</span><span>${save.fx === 'high' ? 'High' : 'Battery saver'}</span></button>
       <button class="btn" id="opt-help"><span>How to play</span><span>?</span></button>
       <button class="btn" id="opt-reset"><span>Reset progress</span><span>↺</span></button>
     </div>`,
    [{ label: 'Close', onClick: () => hud.closeModal() }],
  );
  const card = hud.el.card;
  card.querySelector('#opt-map').addEventListener('click', openMap);
  card.querySelector('#opt-sound').addEventListener('click', () => {
    save.muted = !save.muted; setMuted(save.muted); persist(); openMenu();
  });
  card.querySelector('#opt-fx').addEventListener('click', () => {
    save.fx = save.fx === 'high' ? 'low' : 'high'; applyFx(); persist(); openMenu();
  });
  card.querySelector('#opt-help').addEventListener('click', showIntro);
  card.querySelector('#opt-reset').addEventListener('click', () => {
    if (!confirm('Reset all coins, unlocks and towns?')) return;
    save = resetSave();
    save.seenIntro = true;
    setMuted(false);
    hud.setCoins(save.coins);
    equip('multi', false);
    hud.closeModal();
    loadLevel(0);
  });
}

function showIntro() {
  hud.modal(
    `<h2>Light It Up ✨</h2>
     <p>The town is dark and the Winter Festival is coming. Every light is up to you!</p>
     <ul>
       <li><b>Left thumb</b>: walk (WASD on desktop). <b>Drag</b>: look around.</li>
       <li>Aim at a <b>roof edge</b> and <b>TOSS</b> (or tap it) to hook your lights.</li>
       <li>Keep tossing along the edge — the strand stays in your paws and hangs between hooks.</li>
       <li>Fill the <b>cheer meter</b> to unlock the next town on the <b>map</b>.</li>
       <li>Lit houses pay <b><i class="coin"></i> coins</b>. Spend them at the <b>merchant's cart</b> on new lights.</li>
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

  if (pendingToss) {
    pendingToss.t -= dt;
    if (pendingToss.t <= 0) releaseToss();
  }
  strands.update(dt, player.handWorld(_hand));
  updateProjectiles(dt);
  updateMerchantProximity();
  placer.update(dt, elapsed);
  level?.update(dt, elapsed);
  snow.update(dt, elapsed, player.pos);
  atmosphere.update?.(dt, elapsed, player.pos);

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

if (import.meta.env.DEV) {
  window.__game = { player, strands, camera, get level() { return level; }, save: () => save, handleTap };
}

// Dev-only smoke test: /?autotest walks up to house 1 and strings its front eave.
if (import.meta.env.DEV && location.search.includes('autotest')) {
  hud.closeModal();
  const lm = level.landmarks[0];
  const [a, b] = lm.segments[0];
  const mid = a.clone().lerp(b, 0.5);
  const out = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3(0, 1, 0)).normalize();
  // Stand on the side of the eave that faces away from the house centre.
  const centre = lm.segments[1] ? lm.segments[1][0].clone().lerp(lm.segments[1][1], 0.5) : mid;
  if (out.dot(new THREE.Vector3().subVectors(mid, centre)) < 0) out.negate();
  const px = mid.x + out.x * 5.5, pz = mid.z + out.z * 5.5;
  player.spawn(px, pz, Math.atan2(-(mid.x - px), -(mid.z - pz)));
  if (!location.search.includes('shop')) {
    const pts = [];
    for (let i = 0; i <= 5; i++) pts.push(a.clone().lerp(b, i / 5));
    let k = 0;
    const next = () => {
      if (k >= pts.length) {
        console.log('[autotest] cheer:', cheerFraction().toFixed(2), level.landmarks.map((l) => `${l.name}=${(l.coverage * 100) | 0}%`).join(', '));
        return;
      }
      player.handWorld(_hand);
      player.faceToward(pts[k]);
      player.playThrow();
      pendingToss = { t: TOSS_DELAY, target: pts[k].clone(), def: selected() };
      k++;
      setTimeout(next, Number(new URLSearchParams(location.search).get('gap') || 900));
    };
    setTimeout(next, 600);
  } else {
    const mp = level.merchant.pos;
    const sx = mp.x - 2, sz = mp.z + 3;
    player.spawn(sx, sz, Math.atan2(-(mp.x - sx), -(mp.z - sz)));
  }
}
