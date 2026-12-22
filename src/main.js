import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { LightPool } from './glow.js';

import { LEVELS, TOWN_NAME } from './levels.js';
import { buildLevel } from './town.js';
import { StrandSystem } from './strand.js';
import { ITEMS, ITEM_BY_ID, STARTER, Placer } from './items.js';
import { itemIcon } from './icons.js';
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
// Drop anything no longer sold (older saves) and make sure the starter strand is there.
save.unlocked = [...new Set([...STARTER, ...save.unlocked.filter((id) => ITEM_BY_ID[id])])];
if (!ITEM_BY_ID[save.selected] || !save.unlocked.includes(save.selected)) save.selected = STARTER[0];
setMuted(save.muted);

const canvas = document.getElementById('game');
// Phones: everything is done by tapping, so the screen stays clear.
const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;
document.body.classList.toggle('touch', TOUCH);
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
const atmosphere = setupAtmosphere(scene, renderer);

// MSAA render target: the post chain otherwise drops anti-aliasing (jaggy, soft look).
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }));
composer.addPass(new RenderPass(scene, camera));
// Only HDR bulbs cross the threshold; the bright snow must not bloom.
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.35, 1.45);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// Soft vignette + a touch of warmth in the highlights, like a holiday postcard.
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb += vec3(0.05, 0.025, -0.02) * smoothstep(0.55, 1.0, l);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - smoothstep(0.45, 0.95, length(d * vec2(1.15, 1.0))) * 0.3;
      gl_FragColor = c;
    }`,
}));

const snow = new Snowfall(scene);
const strands = new StrandSystem(scene, renderer);
const placer = new Placer(scene);
const spill = new LightPool(scene, 6);
const hud = new Hud();
const player = new Player(camera, scene);
const controls = new TouchControls(canvas, {
  onTap: (x, y) => handleTap(x, y),
  onLook: (dx, dy, touch) => player.look(dx, dy, touch),
  onFlickUp: () => doJump(),
  onSlash: (path) => trySlash(path),
  onTension: (dy) => dragTension(dy),
  canTension: () => !!strands.anchor || strands.placed.length > 0,
  onFirstInput: unlockAudio,
  joy: document.getElementById('joy'),
  knob: document.getElementById('joy-knob'),
});

function applyFx() {
  const high = save.fx === 'high';
  strands.setBoost(high ? 2.2 : 1.7);
  spill.setActive(high ? 6 : 3);
  snow.setDensity(high ? 1 : 0.5);
}
applyFx();

function resize() {
  // Size from the layout viewport: if iOS ever pinch/double-tap zooms the
  // page, innerWidth shrinks, and the game used to shrink into a corner.
  const zoom = window.visualViewport?.scale ?? 1;
  const w = Math.round(window.innerWidth * zoom);
  const h = Math.round(window.innerHeight * zoom);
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
let lastHolding = null;
let pendingToss = null;
const projectiles = [];
const _hand = new THREE.Vector3();
const _coil = new THREE.Vector3();

const selected = () => ITEM_BY_ID[save.selected];
function persist() { writeSave(save); }
const goalOf = (i) => LEVELS[i].goal ?? 0.7;

function loadLevel(i) {
  if (level && decorDirty) saveDecor();
  if (level) {
    scene.remove(level.root);
    disposeObject(level.root);
  }
  strands.clear();
  placer.clear();
  prints.count = 0;
  for (const p of projectiles) scene.remove(p.mesh);
  projectiles.length = 0;
  pendingToss = null;
  hud.showDecoPanel(false);
  hud.hideSay();
  tutWait = 1.2;
  insideShop = false;
  snow.points.visible = true;
  player.maxCam = 5.6;
  if (driving) { driving = false; document.body.classList.remove('driving'); driveBtn.textContent = '🚜 Drive'; }
  player.hidden = false;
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
  strands.setObstacles(level.ropeObstacles);
  // Floating coins: skip ones already collected; lift any that would sit inside a roof.
  const taken = new Set(save.coinsTaken?.[i] ?? []);
  for (const c of level.coins) {
    if (taken.has(c.userData.i)) { c.visible = false; c.userData.taken = true; continue; }
    if (c.userData.base > 2) {
      const roofTop = player.supportAt(c.position.x, c.position.z, 100);
      if (roofTop > c.userData.base - 0.8) c.userData.base = roofTop + 0.9;
      c.position.y = c.userData.base;
    }
  }
  player.spawn(...def.spawn);
  player.bounds = (def.forestInner ?? 36) + 3;

  // Bring back the lights and decorations you hung here last time.
  const saved = save.decor?.[i];
  if (saved) {
    strands.restore(saved.s ?? [], (id) => ITEM_BY_ID[id]?.style);
    placer.restore(saved.i ?? []);
    const sets = [[strands.allBulbs(), 0.6], ...placer.lightSets()];
    for (const lm of level.landmarks) lm.recompute(sets);
  }
  decorDirty = false;

  hud.setLevel(def.name);
  updateCheer(!save.completed[i]);
  hud.toast(def.subtitle, 2600);
}

/** Town cheer = weighted coverage of everything you can decorate (houses count most). */
function cheerFraction() {
  // Each house / lamp / car counts fully once it's lit (partial progress
  // before that), so hard-to-reach edges like back eaves can't stall the meter.
  const lms = level.landmarks;
  const w = lms.reduce((s, l) => s + l.weight, 0);
  return lms.reduce((s, l) => s + l.progress * l.weight, 0) / w;
}

function updateCheer(allowWin = true) {
  const lms = level.landmarks.filter((l) => l.kind === 'house' || l.kind === 'tree');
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

let shopPick = null; // tile the player last tapped

/** Bellflower Hardware: grid of tiles, owned ones green with a check. */
function openMerchant({ keepScroll = false } = {}) {
  const prevScroll = keepScroll ? hud.el.card.querySelector('.hw-well')?.scrollTop ?? 0 : 0;
  if (!keepScroll) { sfx.open(); shopPick = save.selected; }
  const tile = (it) => {
    const owned = save.unlocked.includes(it.id);
    const cls = ['hw-tile', owned ? 'owned' : '', save.selected === it.id ? 'held' : '', shopPick === it.id ? 'sel' : '',
      !owned && it.cost > save.coins ? 'poor' : ''].join(' ');
    const tag = owned ? '<span class="hw-check" aria-label="Owned">✓</span>' : `<span class="hw-price"><i class="coin"></i>${it.cost}</span>`;
    return `<button class="${cls}" data-id="${it.id}" aria-label="${it.name}"><span class="hw-ico">${itemIcon(it)}</span>${tag}</button>`;
  };
  const p = ITEM_BY_ID[shopPick] ?? selected();
  const owned = save.unlocked.includes(p.id);
  let act;
  if (save.selected === p.id) act = '<span class="hw-inhand">In your paws</span>';
  else if (owned) act = `<button class="hw-btn" data-use="${p.id}">Hold it</button>`;
  else if (p.cost > save.coins) act = `<button class="hw-btn" disabled><i class="coin"></i> ${p.cost}</button><span class="hw-need">Need ${p.cost - save.coins} more</span>`;
  else act = `<button class="hw-btn buy" data-buy="${p.id}">Buy <i class="coin"></i> ${p.cost}</button>`;

  hud.modal(
    `<div class="hw-head"><h2>${TOWN_NAME} Hardware</h2><span class="hw-purse"><i class="coin"></i>${save.coins}</span><button class="hw-x" data-close aria-label="Close">✕</button></div>
     <div class="hw-well"><div class="hw-grid">${ITEMS.map(tile).join('')}</div></div>
     <div class="hw-foot"><span class="hw-ico sm">${itemIcon(p)}</span><div class="hw-info"><b>${p.name}</b><span>${p.desc ?? ''}</span></div><div class="hw-act">${act}</div></div>`,
    [],
    { cls: 'hw' },
  );
  const el = hud.el.card;
  const well = el.querySelector('.hw-well');
  well.scrollTop = prevScroll;
  if (!keepScroll) el.querySelector('.hw-tile.sel')?.scrollIntoView({ block: 'nearest' });
  el.querySelector('[data-close]').addEventListener('click', () => hud.closeModal());
  el.querySelectorAll('.hw-tile').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.id;
    sfx.tap();
    // Owned: tapping puts it in your paws. Not owned: select it, buy from the footer.
    if (save.unlocked.includes(id) && save.selected !== id) equip(id, false);
    shopPick = id;
    openMerchant({ keepScroll: true });
  }));
  el.querySelector('[data-buy]')?.addEventListener('click', () => {
    const def = ITEM_BY_ID[shopPick];
    if (save.coins < def.cost) { sfx.denied(); return; }
    save.coins -= def.cost;
    save.unlocked.push(def.id);
    hud.setCoins(save.coins, true);
    sfx.buy();
    equip(def.id, false);
    openMerchant({ keepScroll: true });
    el.querySelector(`[data-id="${def.id}"]`)?.classList.add('just-bought');
    hud.toast(`${def.name} bought! It's in your paws.`, 1800);
  });
  el.querySelector('[data-use]')?.addEventListener('click', () => {
    equip(shopPick, false);
    openMerchant({ keepScroll: true });
  });
  el.querySelector('[disabled]') && el.querySelector('.hw-act').addEventListener('click', () => sfx.denied());
}

shopBtn.addEventListener('click', () => openMerchant());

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
  if (!level || hud.modalOpen || pendingToss || driving) return;
  const rect = canvas.getBoundingClientRect();
  ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);

  const hit = raycaster.intersectObjects(level.surfaces, false)[0];
  if (hit && level.guide && hit.object === level.guide.hit) {
    const st = TUT[Math.min(save.tut ?? 0, TUT.length - 1)];
    hud.say('Old Pip', st.say, () => hud.hideSay());
    return;
  }
  if (hit && level.merchant?.meshes.includes(hit.object) && hit.point.distanceTo(player.pos) < 8) {
    openMerchant();
    return;
  }
  // Tap the ratrak when you're close: hop in and drive.
  const rt = level.ratrak;
  if (rt && Math.hypot(player.pos.x - rt.g.position.x, player.pos.z - rt.g.position.z) < 7) {
    const rh = raycaster.intersectObject(rt.g, true)[0];
    if (rh && (!hit || rh.distance <= hit.distance + 0.5)) { setDriving(true); return; }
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
    const target = level.snap(hit.point) ?? level.snapRay(raycaster.ray, hit.distance) ?? hit.point.clone().addScaledVector(normal, 0.05);
    if (_hand.distanceTo(target) > 15) {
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
    hud.toast('Too far from the last hook. Toss closer, or ✂ to start fresh', 2000);
  } else if (res === 'far') {
    sfx.denied();
    hud.toast('Too far to throw — walk closer', 1400);
  } else if (res === 'ended') {
    tutEvent('cut');
    sfx.undo();
    hud.toast('Strand finished', 1000);
  } else if (res === 'first' || res === 'chain') {
    sfx.throw();
  }
}

strands.onArrive = ({ mode, section }) => {
  tutEvent(mode === 'first' ? 'hook' : 'span');
  if (mode === 'first') {
    sfx.anchor();
    if (hintStage === 0) { hud.toast('Hooked! Now toss along the roof edge to hang lights'); hintStage = 1; }
    return;
  }
  sfx.toss();
  if (hintStage === 1) { hud.toast(TOUCH ? 'Keep tossing along the edge. Slash across the rope to cut it' : 'Keep tossing along the edge. R or tap the last hook to finish', 2800); hintStage = 2; }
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

// ---------------------------------------------------------------------------
// Saving hung lights + decorations (per street). Written a moment after any
// change, and right away when the page is hidden (phones kill tabs).
// ---------------------------------------------------------------------------
let decorDirty = false;
let decorTimer = 0;
function saveDecor() {
  if (!level) return;
  (save.decor ??= {})[levelIndex] = { s: strands.serialize(), i: placer.serialize() };
  persist();
  decorDirty = false;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) saveDecor(); });
window.addEventListener('pagehide', saveDecor);

function onLightsAdded(points, radius) {
  decorDirty = true;
  level.landmarks.forEach((lm, idx) => {
    if (lm.applyPoints(points, radius) === 'lit') onLandmarkLit(lm, idx);
  });
  updateCheer();
}

function onLandmarkLit(lm, idx) {
  if (lm.kind === 'house') tutEvent('lit');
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
  decorDirty = true;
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
      townName: TOWN_NAME,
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
  if (strands.anchor) tutEvent('cut');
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
  decorDirty = true;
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
  hud.toast(`You have ${save.coins} coins. Hazel sells new lights in her shop in Frostbrook Lane (walk in through her door).`),
);
document.getElementById('btn-menu').addEventListener('click', openMenu);
document.getElementById('btn-map').addEventListener('click', openMap);
// iOS ignores user-scalable=no: block pinch / double-tap zoom ourselves, and
// snap back if Safari zooms anyway.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => {
  if ((e.touches.length > 1 || (e.scale ?? 1) !== 1) && !e.target.closest?.('.hw-well, .mp-scroll')) e.preventDefault();
}, { passive: false });
const vp = document.querySelector('meta[name="viewport"]');
window.visualViewport?.addEventListener('resize', () => {
  if (window.visualViewport.scale > 1.01 && vp) {
    // Re-applying the viewport meta makes iOS drop back to 100%.
    const c = vp.content;
    vp.content = c.replace(/maximum-scale=[^,]*/, 'maximum-scale=1.0');
    requestAnimationFrame(() => { vp.content = c; resize(); });
  }
  resize();
});

// Desktop: number keys pick items, Q/E cycle, Space jump, F / click toss,
// R cut the strand, Z undo, V first person, M map, mouse wheel rope tension.
window.addEventListener('keydown', (e) => {
  if (hud.modalOpen || e.repeat) return;
  const owned = ownedItems();
  const idx = owned.findIndex((i) => i.id === save.selected);
  if (e.code === 'KeyE' || e.code === 'KeyQ') {
    equip(owned[(idx + (e.code === 'KeyE' ? 1 : owned.length - 1)) % owned.length].id, false);
  } else if (/^Digit[1-9]$/.test(e.code)) {
    const n = owned[+e.code.slice(5) - 1];
    if (n) equip(n.id, false);
  } else if (e.code === 'Space') {
    e.preventDefault();
    doJump();
  } else if (e.code === 'KeyF' || e.code === 'Enter') {
    document.getElementById('btn-toss').click();
  } else if (e.code === 'KeyZ') {
    document.getElementById('btn-undo').click();
  } else if (e.code === 'KeyR' || e.code === 'KeyX') {
    document.getElementById('btn-end').click();
  } else if (e.code === 'KeyV') {
    toggleView();
  } else if (e.code === 'KeyM') {
    openMap();
  }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (hud.modalOpen) return;
  setTension(strands.adjustTension(e.deltaY < 0 ? 0.1 : -0.1));
}, { passive: false });

// Phones: hold still, then drag down to tighten / up to loosen (like the PC game).
let tensionAcc = 0;
function dragTension(dy) {
  if (dy === 0) { tensionAcc = 0; setTension(strands.tension); return; }
  tensionAcc += dy;
  if (Math.abs(tensionAcc) < 18) return;
  const step = tensionAcc > 0 ? 0.1 : -0.1;
  tensionAcc = 0;
  setTension(strands.adjustTension(step));
}

function setTension(t) {
  recomputeCoverage();
  const bars = Math.round(t * 10);
  hud.toast(`Rope ${t >= 0.95 ? 'pulled tight' : t <= 0.05 ? 'loose' : 'tension'}  ${'▮'.repeat(bars)}${'▯'.repeat(10 - bars)}`, 900);
  sfx.tension(t);
}

// ---------------------------------------------------------------------------
// Slash to cut: a fast swipe whose path crosses a rope on screen.
// ---------------------------------------------------------------------------
const _sp = new THREE.Vector3();
function toScreen(v) {
  _sp.copy(v).project(camera);
  if (_sp.z > 1) return null;
  return [(_sp.x + 1) / 2 * innerWidth, (1 - _sp.y) / 2 * innerHeight];
}
function segHit(a, b, c, d) {
  const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d2 = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const d3 = (d[0] - c[0]) * (a[1] - c[1]) - (d[1] - c[1]) * (a[0] - c[0]);
  const d4 = (d[0] - c[0]) * (b[1] - c[1]) - (d[1] - c[1]) * (b[0] - c[0]);
  return d1 * d2 <= 0 && d3 * d4 <= 0 && (d1 !== 0 || d2 !== 0);
}
function trySlash(path) {
  if (!level || hud.modalOpen || strands.busy) return false;
  for (const { sec, kind } of strands.cuttables()) {
    const pts = sec.rope.pos.map(toScreen);
    for (let i = 0; i < pts.length - 1; i++) {
      if (!pts[i] || !pts[i + 1]) continue;
      for (let j = 0; j < path.length - 1; j++) {
        if (!segHit(path[j], path[j + 1], pts[i], pts[i + 1])) continue;
        hud.slash(path);
        sfx.snip();
        if (kind === 'tail') {
          strands.cutTail();
          tutEvent('cut');
          hud.toast('Snip! Strand finished', 1000);
        } else {
          strands.cutSection(sec);
          recomputeCoverage();
          hud.toast('Snip! That span fell off', 1100);
        }
        return true;
      }
    }
  }
  return false;
}

// Twinkly sparkle sound when you're near lights you've hung.
let sparkleT = 2;
function updateSparkle(dt) {
  sparkleT -= dt;
  if (sparkleT > 0 || !level || insideShop) return;
  sparkleT = 2.2 + Math.random() * 2.8;
  let near = Infinity;
  for (const sec of strands.placed) near = Math.min(near, sec.a.distanceTo(player.pos), sec.b.distanceTo(player.pos));
  if (near < 14) sfx.sparkle(1 - near / 16);
}

// Colour spill from the strands and lit lamps nearest the player.
const _glowSrc = [];
function updateSpill(dt) {
  _glowSrc.length = 0;
  strands.glowSources(_glowSrc);
  // Hang each light a little in front of and below its strand (toward you),
  // so it washes the wall and snow instead of burning a spot into the eave.
  for (const g of _glowSrc) {
    const dx = player.pos.x - g.pos.x, dz = player.pos.z - g.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    g.pos.set(g.pos.x + (dx / d) * 1.1, g.pos.y - 0.6, g.pos.z + (dz / d) * 1.1);
  }
  for (const lm of level?.landmarks ?? []) {
    if (lm.lit && lm.kind === 'lamp') _glowSrc.push({ pos: lm.segments[1][0], color: 0xffc27a, strength: 5 });
  }
  spill.update(dt, player.pos, _glowSrc);
  // Halos bloom out more as it gets dark.
  strands.haloMat.uniforms.uOpacity.value = 0.6 + 0.25 * atmosphere.night;
}

// Coins: spin, bob, and pop with a sparkle when you touch one.
const burstMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe08a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const bursts = [];
const _chest = new THREE.Vector3();
function updateCoins(dt) {
  if (!level) return;
  _chest.set(player.pos.x, player.pos.y + 0.55, player.pos.z);
  for (const c of level.coins) {
    if (c.userData.taken) continue;
    c.rotation.y += dt * 2.6;
    c.position.y = c.userData.base + Math.sin(elapsed * 2 + c.userData.phase) * 0.1;
    if (c.position.distanceToSquared(_chest) < 0.8 * 0.8) {
      c.userData.taken = true;
      c.visible = false;
      (save.coinsTaken ??= {})[levelIndex] = [...(save.coinsTaken[levelIndex] ?? []), c.userData.i];
      addCoins(1);
      sfx.coin();
      const b = new THREE.Sprite(burstMat.clone());
      b.position.copy(c.position);
      scene.add(b);
      bursts.push({ b, t: 0 });
    }
  }
  for (let k = bursts.length - 1; k >= 0; k--) {
    const u = bursts[k];
    u.t += dt;
    const f = u.t / 0.45;
    u.b.scale.setScalar(0.4 + f * 2.2);
    u.b.material.opacity = Math.max(0, 1 - f);
    if (f >= 1) { scene.remove(u.b); u.b.material.dispose(); bursts.splice(k, 1); }
  }
}

// Footprints pressed into the snow behind you (ring buffer, oldest reused).
const PRINTS = 180;
const prints = new THREE.InstancedMesh(
  new THREE.CircleGeometry(0.07, 10).rotateX(-Math.PI / 2).scale(1, 1, 1.6),
  new THREE.MeshBasicMaterial({ color: 0x6f76b8, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  PRINTS,
);
prints.count = 0;
prints.frustumCulled = false;
prints.renderOrder = 1;
scene.add(prints);
let printIdx = 0, printSide = 1;
const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _pv = new THREE.Vector3(), _ps = new THREE.Vector3(1, 1, 1);
function addFootprint() {
  printSide = -printSide;
  const f = player.facing;
  _pv.set(player.pos.x + Math.cos(f) * 0.08 * printSide, 0.025, player.pos.z - Math.sin(f) * 0.08 * printSide);
  _pq.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, f);
  prints.setMatrixAt(printIdx, _pm.compose(_pv, _pq, _ps));
  printIdx = (printIdx + 1) % PRINTS;
  prints.count = Math.min(PRINTS, prints.count + 1);
  prints.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Chapter 1 tutorial with Old Pip, and meeting Hazel the shopkeeper.
// ---------------------------------------------------------------------------
const TUT = [
  { say: "Evening! I'm Old Pip. The festival is tonight and the whole hollow is dark. Let's light it up together!", next: true },
  { say: TOUCH ? 'Use the stick on the left to walk over to Birch Cabin.' : 'Walk over to Birch Cabin (WASD).', done: () => level.landmarks[0].samples[0].distanceTo(player.pos) < 9 },
  { say: TOUCH ? 'Tap the edge of the roof to hook your lights on.' : 'Click the edge of the roof to hook your lights on.', event: 'hook' },
  { say: TOUCH ? 'Now tap further along the edge. The lights hang between the hooks.' : 'Now click further along the edge. The lights hang between the hooks.', event: 'span' },
  { say: TOUCH ? 'Keep going until the whole cabin glows! Tip: hold still, then drag down to pull the rope tighter.' : 'Keep going until the whole cabin glows! Tip: scroll to pull the rope tighter.', event: 'lit' },
  { say: TOUCH ? 'Lovely! Now slash across the rope in your paws to cut it.' : 'Lovely! Press R to cut the rope in your paws.', event: 'cut' },
  { say: TOUCH ? 'Flick up to jump. Bounce on a trampoline to get up onto the roofs!' : 'Press Space to jump. Bounce on a trampoline to get up onto the roofs!', event: 'jump' },
  { say: 'Now light up the other cabins to fill the cheer meter, and grab coins on the way. My friend Hazel in Frostbrook Lane sells new lights!', next: true },
];
const tutFired = new Set();
let tutWait = 0;
const tutActive = () => levelIndex === 0 && (save.tut ?? 0) < TUT.length;

function tutEvent(name) {
  tutFired.add(name);
  if (!tutActive()) return;
  if (TUT[save.tut ?? 0].event === name) tutAdvance();
}
function tutAdvance() {
  save.tut = (save.tut ?? 0) + 1;
  persist();
  hud.hideSay();
  tutWait = 0.7; // a beat before the next line
}
function tutShow() {
  const st = TUT[save.tut ?? 0];
  if (st.event && tutFired.has(st.event)) { tutAdvance(); return; }
  hud.say('Old Pip', st.say, st.next ? () => tutAdvance() : null);
}
function updateTutorial(dt) {
  if (!tutActive() || hud.modalOpen) return;
  if (tutWait > 0) { tutWait -= dt; if (tutWait <= 0) tutShow(); return; }
  const st = TUT[save.tut ?? 0];
  if (!hud.sayOpen) tutShow();
  else if (st.done?.()) tutAdvance();
}

// ---------------------------------------------------------------------------
// Walking in and out of Hazel's shop (the room is built off to the side).
// ---------------------------------------------------------------------------
let insideShop = false;
let doorCd = 0;
const fadeEl = document.getElementById('fade');
function doorway(toInside) {
  const m = level.merchant;
  fadeEl.classList.add('on');
  sfx.open();
  setTimeout(() => {
    strands.endChain();
    insideShop = toInside;
    const at = toInside ? m.inside : m.outside;
    player.maxCam = toInside ? 1.9 : 5.6; // close camera indoors
    player.spawn(at.x, at.z, at.yaw);
    player.pitch = toInside ? 0.38 : 0.42;
    if (!toInside) atmosphere.setNight(atmosphere.night); // bring the mist back
    player.bounds = toInside ? Infinity : (level.def.forestInner ?? 36) + 3;
    snow.points.visible = !toInside;
    doorCd = 1.2;
    setTimeout(() => fadeEl.classList.remove('on'), 60);
  }, 260);
}
function updateDoorway(dt) {
  const m = level?.merchant;
  doorCd -= dt;
  if (!m?.enter || doorCd > 0 || hud.modalOpen || fadeEl.classList.contains('on')) return;
  const spot = insideShop ? m.exit : m.enter;
  if (Math.hypot(player.pos.x - spot.x, player.pos.z - spot.z) < 0.85 && player.pos.y < 0.5) doorway(!insideShop);
}

// ---------------------------------------------------------------------------
// Driving the ratrak: walk up, tap Drive, the critter hops out; the stick
// drives (up/down = throttle, left/right = steer). Plow through drifts.
// ---------------------------------------------------------------------------
let driving = false;
const driveBtn = document.getElementById('btn-drive');
function setDriving(on) {
  const rt = level?.ratrak;
  if (!rt) return;
  driving = on;
  document.body.classList.toggle('driving', on);
  driveBtn.textContent = on ? 'Get out' : '🚜 Drive';
  if (on) {
    strands.endChain();
    if (rt.mode === 'auto') rt.takeOver();
    rt.mode = 'player';
    player.hidden = true;
    player.maxCam = 8;
    player.pitch = 0.35;
    hud.toast(TOUCH ? 'Stick forward to drive, left / right to steer' : 'W/S to drive, A/D to steer', 2200);
    if (!save.drovePlow && level.drifts.length) { save.drovePlow = true; persist(); }
  } else {
    rt.park();
    player.hidden = false;
    player.maxCam = 5.6;
    const h = rt.heading;
    player.spawn(rt.g.position.x + Math.sin(h) * 2.8, rt.g.position.z + Math.cos(h) * 2.8, player.yaw);
  }
}
driveBtn.addEventListener('click', () => setDriving(!driving));
let driftHint = 0;
function updateDriving(dt) {
  const rt = level?.ratrak;
  if (!rt) { driveBtn.hidden = true; return; }
  if (driving) {
    const mv = hud.modalOpen ? { x: 0, y: 0 } : controls.moveVector();
    rt.drive(dt, mv, level.colliders, player.bounds - 2);
    player.pos.set(rt.g.position.x, 0, rt.g.position.z);
    // Camera settles in behind the ratrak.
    let d = (rt.heading - Math.PI / 2) - player.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    player.yaw += d * Math.min(1, dt * 2.5);
    player._apply(dt);
    driveBtn.hidden = false;
    return;
  }
  const dist = Math.hypot(player.pos.x - rt.g.position.x, player.pos.z - rt.g.position.z);
  // The critter driver stops and waits when you walk up, so it's easy to catch.
  rt.wait = rt.mode === 'auto' && dist < 8;
  const near = dist < 6.5;
  driveBtn.hidden = !near || insideShop;
  // Hint at the drifts the first time you bump into one.
  driftHint -= dt;
  if (driftHint <= 0) {
    for (const d of level.drifts) {
      if (d.amount > 0 && Math.hypot(player.pos.x - d.x, player.pos.z - d.z) < d.r0 + 1.2) {
        hud.toast('Deep snow! The ratrak could plow through this.', 2200);
        driftHint = 12;
        break;
      }
    }
  }
}

// Hazel greets you the first time you walk up to her counter.
function updateKeeperMeet() {
  const m = level?.merchant;
  if (!m || save.metKeeper || hud.modalOpen) return;
  if (m.pos.distanceTo(player.pos) < 7) {
    save.metKeeper = true;
    persist();
    hud.say('Hazel', `Oh, hello! Come in, come in, out of the cold! I'm Hazel, and this is ${TOWN_NAME} Hardware. Have a look at my lights!`, () => { hud.hideSay(); openMerchant(); });
  }
}

function doJump() {
  if (driving) return;
  if (player.jump()) { sfx.jump(); tutEvent('jump'); }
}
document.getElementById('btn-jump').addEventListener('click', doJump);
player.autoJump = TOUCH;
player.onJump = () => { sfx.jump(); tutEvent('jump'); };
player.onBounce = () => { sfx.boing(); tutEvent('jump'); };
player.onLand = (v) => { if (v > 3) sfx.land(Math.min(1, v / 9)); };

function toggleView() {
  player.setFirstPerson(!player.firstPerson);
  document.getElementById('btn-view').classList.toggle('on', player.firstPerson);
  document.body.classList.toggle('fp', player.firstPerson);
  hud.toast(player.firstPerson ? 'First person (V to switch back)' : 'Third person', 1200);
}
document.getElementById('btn-view').addEventListener('click', toggleView);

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
       <button class="btn" id="opt-view"><span>Camera</span><span>${player.firstPerson ? 'First person' : 'Third person'}</span></button>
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
  card.querySelector('#opt-view').addEventListener('click', () => { toggleView(); openMenu(); });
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
       <li><b>Flick up</b> to jump (Space on PC). Walking into a rock or car hops onto it.</li>
       <li><b>Slash across a rope</b> to cut it: the one in your paws ends the strand, a hung one falls off.</li>
       <li>Lamp posts and parked cars can be decorated too.</li>
       <li>PC: <b>scroll wheel</b> pulls the rope tighter or looser, <b>R</b> cuts the strand, <b>V</b> switches to first person, <b>F</b> or click tosses.</li>
       <li>Fill the <b>cheer meter</b> to unlock the next town on the <b>map</b>.</li>
       <li>Lit houses pay <b><i class="coin"></i> coins</b>. Spend them at <b>Hazel's porch shop</b> (from Frostbrook Lane on) on new lights.</li>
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
  if (!driving) player.update(dt, hud.modalOpen ? { x: 0, y: 0 } : controls.moveVector());
  updateDriving(dt);
  if (Math.floor(player.bobPhase / Math.PI) !== stepBefore && player.moving > 0.3) {
    footstep();
    if (player.grounded && player.pos.y < 0.05) addFootprint();
  }

  if (pendingToss) {
    pendingToss.t -= dt;
    if (pendingToss.t <= 0) releaseToss();
  }
  strands.update(dt, player.handWorld(_hand));
  updateSpill(dt);
  updateSparkle(dt);
  updateCoins(dt);
  updateTutorial(dt);
  updateDoorway(dt);
  updateKeeperMeet();
  decorTimer -= dt;
  if (decorDirty && decorTimer <= 0 && !strands.busy) { decorTimer = 1.5; saveDecor(); }
  const holding = !!strands.anchor || strands.busy;
  if (holding !== lastHolding) { lastHolding = holding; document.body.classList.toggle('has-strand', holding); }
  updateProjectiles(dt);
  updateMerchantProximity();
  placer.update(dt, elapsed);
  if (level) level.env.night = atmosphere.night;
  level?.update(dt, elapsed);
  snow.update(dt, elapsed, player.pos);
  atmosphere.update?.(dt, elapsed, player.pos);
  if (insideShop) scene.fog.density = 0.002; // no night mist indoors

  if (save.fx === 'high') composer.render(dt);
  else renderer.render(scene, camera);

  perf.frames++;
  perf.time += dt;
  if (perf.time > 3 && perf.checks < 3) {
    const floor = (window.devicePixelRatio || 1) >= 2 ? 1.5 : 1;
    if (perf.frames / perf.time < 32 && pixelRatio > floor) {
      pixelRatio = Math.max(floor, pixelRatio - 0.25);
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
// First launch: Old Pip's tutorial in chapter 1 replaces the old intro card.
if (!save.seenIntro && levelIndex !== 0) showIntro();
save.seenIntro = true;
renderer.setAnimationLoop(frame);

if (import.meta.env.DEV) {
  window.__game = { player, strands, camera, get level() { return level; }, save: () => save, handleTap, openShop: () => openMerchant(), openMap, equip, atmosphere, trySlash, driveState: () => ({ driving, mode: level?.ratrak?.mode, rt: level?.ratrak ? [level.ratrak.g.position.x.toFixed(1), level.ratrak.g.position.z.toFixed(1)] : null, drifts: level?.drifts.map((d) => d.amount.toFixed(2)) }), shopState: () => ({ insideShop, doorCd, fade: fadeEl.classList.contains("on"), modal: hud.modalOpen }), tut: () => ({ wait: tutWait, active: tutActive(), say: hud.sayOpen, lvl: levelIndex, modal: hud.modalOpen }) };
  const nq = new URLSearchParams(location.search).get('night');
  if (nq !== null) atmosphere.setNight(+nq);
  // /?frame=<house index>: stand in the front yard facing that house (screenshot tool).
  const fq = new URLSearchParams(location.search).get('frame');
  const fh = fq !== null ? level.def.houses[+fq] : null;
  if (fh) {
    hud.closeModal();
    const [fx, fz] = fh.face ?? [fh.x, fh.z + 9];
    const len = Math.hypot(fx - fh.x, fz - fh.z) || 1;
    const dist = fh.d / 2 + 11;
    const px = fh.x + ((fx - fh.x) / len) * dist, pz = fh.z + ((fz - fh.z) / len) * dist;
    player.spawn(px, pz, Math.atan2(-(fh.x - px), -(fh.z - pz)));
  }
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
    const mp = level.merchant?.pos ?? player.pos;
    const sx = mp.x - 2, sz = mp.z + 3;
    player.spawn(sx, sz, Math.atan2(-(mp.x - sx), -(mp.z - sz)));
  }
}
