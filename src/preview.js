// Dev-only model preview (preview.html): one asset on snow, under the game's
// own lights and post chain, so models can be checked (and screenshotted by
// tools/shoot.mjs) without playing the game. Not part of the production build.
//
// URL params: kind=house | ferret | item:wreath ..., angle=<deg> (fixed view,
// otherwise it spins), night=0..1, lit=1, shot=1 (hide the UI),
// lights=<strand id> (e.g. multi): string every rope target with that strand.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildPreview, PREVIEW_KINDS } from './town.js';
import { Ferret } from './ferret.js';
import { ITEMS, ITEM_BY_ID, buildItemModel } from './items.js';
import { makeGrade } from './grade.js';
import { StrandSystem } from './strand.js';
import { setupAtmosphere } from './weather.js';

const P = new URLSearchParams(location.search);
const KINDS = [...PREVIEW_KINDS, 'ferret', ...ITEMS.filter((i) => i.kind === 'item').map((i) => `item:${i.id}`)];
const state = {
  kind: KINDS.includes(P.get('kind')) ? P.get('kind') : 'house',
  night: Number(P.get('night') ?? 0),
  lit: P.get('lit') === '1',
  spin: !P.has('angle'),
  angle: Number(P.get('angle') ?? 35),
  elev: Number(P.get('elev') ?? 0.32), // camera height angle (radians)
  zoom: Number(P.get('zoom') ?? 1),
  lights: P.get('lights'),
};
if (P.get('shot') === '1') document.body.classList.add('shot');

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
const atmosphere = setupAtmosphere(scene, renderer);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.35, 1.45));
composer.addPass(new OutputPass());
const grade = makeGrade();
composer.addPass(grade);

// Plain snowfield so shadows and the contact with the ground read.
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: 0xf4f6ff }),
);
ground.receiveShadow = true;
scene.add(ground);

const strands = new StrandSystem(scene, renderer);
strands.setBoost(1.7); // same bulb brightness as the game (main.js)
const _hand = new THREE.Vector3(0, -50, 0);

/** Hang lights along every rope target, hook to hook every ~2 m with a shallow droop. */
function hangLights() {
  strands.clear();
  const style = ITEM_BY_ID[state.lights]?.style;
  if (!style || !current) return;
  const spans = [];
  for (const lm of current.landmarks) {
    for (const [a, b] of lm.segments) {
      const n = Math.max(1, Math.round(a.distanceTo(b) / 2.0));
      for (let i = 0; i < n; i++) {
        const p = a.clone().lerp(b, i / n), q = a.clone().lerp(b, (i + 1) / n);
        spans.push([p.x, p.y, p.z, q.x, q.y, q.z, state.lights, p.distanceTo(q) * 1.025]);
      }
    }
  }
  strands.restore(spans, (id) => ITEM_BY_ID[id]?.style);
}

let current = null; // { root, update, landmarks, env }
const target = new THREE.Vector3();
let radius = 5;

function build(kind) {
  if (current) scene.remove(current.root);
  if (kind === 'ferret') {
    const f = new Ferret({ satchel: true });
    current = { root: f.group, landmarks: [], env: { night: 0 }, update: (dt, t) => f.update(dt, false, t) };
  } else if (kind.startsWith('item:')) {
    const g = new THREE.Group();
    g.add(buildItemModel(kind.slice(5)));
    current = { root: g, landmarks: [], env: { night: 0 }, update() {} };
  } else {
    current = buildPreview(kind);
  }
  current.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(current.root);
  frame();
  applyLit();
  hangLights();
  countStats();
}

/** Frame the camera on the solid meshes (glow decals and hit boxes excluded). */
function frame() {
  current.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  current.root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.material?.visible === false || o.material?.transparent) return;
    box.expandByObject(o);
  });
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(2, 2, 2));
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  target.copy(sphere.center);
  const fit = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  radius = (fit * (camera.aspect < 1 ? 1.15 / camera.aspect ** 0.6 : 1.05)) / state.zoom;
}

function applyLit() {
  for (const lm of current.landmarks) lm.lit = state.lit;
}

function countStats() {
  let meshes = 0, tris = 0;
  current.root.traverse((o) => {
    if (!o.isMesh || o.material?.visible === false) return;
    meshes++;
    const g = o.geometry;
    const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    tris += o.isInstancedMesh ? n * o.count : n;
  });
  const s = { kind: state.kind, meshes, triangles: Math.round(tris) };
  window.__stats = s;
  document.getElementById('stats').textContent = `${s.kind} · ${meshes} meshes · ${s.triangles.toLocaleString()} tris`;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  strands.setResolution(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (current) frame();
}
addEventListener('resize', resize);

// --- UI --------------------------------------------------------------------
const sel = document.getElementById('kind');
for (const k of KINDS) sel.add(new Option(k, k));
sel.value = state.kind;
const nightIn = document.getElementById('night');
const litIn = document.getElementById('lit');
const spinIn = document.getElementById('spin');
nightIn.value = state.night;
litIn.checked = state.lit;
spinIn.checked = state.spin;
const syncUrl = () => {
  const q = new URLSearchParams({ kind: state.kind });
  if (state.night) q.set('night', state.night);
  if (state.lit) q.set('lit', '1');
  history.replaceState(null, '', `?${q}`);
};
sel.onchange = () => { state.kind = sel.value; build(state.kind); syncUrl(); };
nightIn.oninput = () => { state.night = Number(nightIn.value); syncUrl(); };
litIn.onchange = () => { state.lit = litIn.checked; applyLit(); syncUrl(); };
spinIn.onchange = () => { state.spin = spinIn.checked; };

// --- Loop ------------------------------------------------------------------
resize();
build(state.kind);
function step(dt, t) {
  if (state.spin) state.angle += dt * 20;
  atmosphere.setNight(state.night);
  grade.setNight(state.night);
  current.env.night = state.night;
  current.update(dt, t);
  strands.update(dt, _hand);
  const a = THREE.MathUtils.degToRad(state.angle);
  const elev = state.elev;
  camera.position.set(
    target.x + Math.sin(a) * Math.cos(elev) * radius,
    target.y + Math.sin(elev) * radius,
    target.z + Math.cos(a) * Math.cos(elev) * radius,
  );
  camera.lookAt(target);
}

if (document.body.classList.contains('shot')) {
  // Screenshots: advance 3 s of animation (lit glows ease in), render once.
  for (let i = 1; i <= 90; i++) step(1 / 30, i / 30);
  composer.render();
  requestAnimationFrame(() => { window.__ready = true; });
} else {
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    step(Math.min(clock.getDelta(), 0.05), clock.elapsedTime);
    composer.render();
  });
}
