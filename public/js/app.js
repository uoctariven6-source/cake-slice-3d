// 3D Cake Slicing — main app: scene wiring, tactile knife input & free-angle aiming,
// irregular slicing, three-scale weight-comparison mission, viewpoint switcher,
// catalog drawer, three-scale result sheet & lightweight stats recording.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { CAKES, CAKE_COUNT } from './cakes50.js';
import { createCake } from './cakemodel.js';
import { createKnife } from './knife.js';
import {
  buildEnvironment, buildStudioEnvironment, buildTable, buildBoard, buildScales, buildAimGuide, buildContactShadow, buildDoily, CrumbField,
  BOARD_TOP, BOARD, PANS, PAN_COUNT,
} from './scene.js';
import { CakeAudio } from './audio.js';
import { PlatingSim, qYaw, qMul, qNorm, qSlerp, qFromAxisAngle } from './physics-core.js';
import { centroid, mulberry32, pointInPoly } from './geom2d.js';
import { createCut, stepCut, cutPose, cutPart, CUT_TIMING } from './slicing.js';
import { StageRegistry } from './stage.js';
import {
  isValidTarget, computePieceWeights, computeThreeScaleResult, computeAccuracy, formatGrams, formatPct,
} from './scale.js';
import { AIM, screenDirToGround, anchoredDir, computeAim } from './aim.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const els = {
  cakeNo: $('cakeNo'), cakeName: $('cakeName'), cakeTags: $('cakeTags'),
  btnRotate: $('btnRotate'), btnMute: $('btnMute'), icoOn: $('icoSoundOn'), icoOff: $('icoSoundOff'),
  hint: $('hint'), btnCatalog: $('btnCatalog'), btnDone: $('btnDone'), btnFinish: $('btnFinish'),
  drawer: $('catalogDrawer'), scrim: $('drawerScrim'), grid: $('catalogGrid'), btnCloseCatalog: $('btnCloseCatalog'),
  sheet: $('summarySheet'), btnNext: $('btnNext'), btnRetry: $('btnRetry'), loading: $('loading'),
  missionTarget: $('missionTarget'), missionCount: $('missionCount'), landChip: $('landChip'),
  nextChip: $('nextScaleChip'), nextNo: $('nextScaleNo'), nextDots: $('nextScaleDots'),
  viewTilt: $('viewTilt'), viewTop: $('viewTop'), viewSide: $('viewSide'), viewFree: $('viewFree'),
  resultLabel: $('resultLabel'), resultPct: $('resultPct'), resultMismatch: $('resultMismatch'),
  idealLabel: $('idealLabel'), resultBars: $('resultBars'), resultMaxDiff: $('resultMaxDiff'), resultFoot: $('resultFoot'),
};

// ------------------------------------------------------------------ renderer & scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); state.contextLost++; console.warn('[gl] context lost'); });
canvas.addEventListener('webglcontextrestored', () => {
  // three re-creates its GL bindings; the PMREM studio environment must be rebuilt and every
  // canvas/procedural texture flagged for re-upload (otherwise the restored frame loses its
  // marble, walnut, cake and LCD textures and turns dark).
  state.contextRestored++;
  try {
    const old = scene.environment;
    scene.environment = buildStudioEnvironment(renderer);
    scene.environmentIntensity = 0.4;
    if (old && old.dispose) old.dispose();
    const texKeys = ['map', 'bumpMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'normalMap', 'clearcoatRoughnessMap', 'aoMap', 'displacementMap'];
    scene.traverse((o) => {
      if (!o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of texKeys) { const tex = m[k]; if (tex && tex.isTexture) { try { tex.needsUpdate = true; } catch (_) {} } }
        try { m.needsUpdate = true; } catch (_) {}
      }
    });
    for (const u of scaleUnits) { try { u.lcdTexture.needsUpdate = true; } catch (_) {} }
  } catch (_) {}
  console.warn('[gl] context restored');
});
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
const CAM_TARGET = new THREE.Vector3(0, 0.72, 0.18);
const PLATING_TARGET = new THREE.Vector3(0, 0.36, 0.75); // centres the three scales + staging lanes
const controls = new OrbitControls(camera, canvas);
controls.enabled = false;
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.target.copy(CAM_TARGET);
controls.minDistance = 2.6; controls.maxDistance = 18;
controls.minPolarAngle = 0.03; controls.maxPolarAngle = 1.42; // 0.03 rad allows the overhead「위에서」view
controls.rotateSpeed = 0.62; controls.zoomSpeed = 0.8;

const env = buildEnvironment(renderer, scene);
buildTable(scene);
buildBoard(scene);
const scaleUnits = buildScales(scene); // three side-by-side 3D digital scales (저울 1 · 2 · 3)
const aimGuide = buildAimGuide(scene);
const doily = buildDoily(scene);
const cakeShadow = buildContactShadow(scene, 3.4, 0.62);
cakeShadow.position.set(0, BOARD_TOP + 0.003, 0);
const knife = createKnife();
knife.group.scale.setScalar(0.78);
scene.add(knife.group);
const crumbs = new CrumbField(scene, 900);
const audio = new CakeAudio();
// every object placed on the stage during plating (piece holders, fracture chunks) lives here so
// one clear() removes AND disposes all of them before the next cake is built
const stage = new StageRegistry();

// ------------------------------------------------------------------ state
const state = {
  phase: 'slicing',
  cakeIndex: 0,
  cake: null,
  cutPiecesCount: 0,
  sim: null,
  bodies: [],        // plating bodies with THREE holders
  grabbed: null,
  summaryShown: false,
  allRestTimer: 0,
  rotateMode: false,
  view: 'tilt',      // 'tilt' | 'top' | 'side'
  camTween: null,    // eased camera transition between viewpoint presets
  targetN: 3,        // v1.3.0: mission is always — balance the 3 digital scales equally
  weightInfo: null,  // { totalWeight, pieceWeights, idealWeight }
  accuracy: null,    // three-scale result snapshot computed when the result sheet opens
  pieceResults: [],  // [{ id, index, weight }]
  pieceIndexById: null,
  scalePlaced: 0,    // distinct pieces currently resting on any of the 3 pans
  onScaleTotal: 0,   // live grams across all 3 pans
  scaleTotals: [0, 0, 0],
  scaleCounts: [0, 0, 0],
  lcdWeight: [-1, -1, -1],
  lcdDrawn: [null, null, null],
  nextScale: 0,      // pan index that receives the next tap-dropped piece
  hoverPan: -1,      // pan currently highlighted while dragging a piece over it
  panFlash: [0, 0, 0],
  nextAfterLand: null, // pan index whose landing should re-pick the lightest next scale
  lastLandChip: '',
  lastResult: null,
  token: null,
  pointerInside: false,
  cutAnim: null,     // active slow cut stroke (slicing.js)
  cutTimeScale: 1,   // 1 = real-time stroke (debug/tests may slow it down)
  knifeRecover: false,
  finishedRecorded: false,
  frameCount: 0,
  contextLost: 0,
  contextRestored: 0,
  rng: mulberry32(Date.now() & 0xffff),
};
state.token = (() => {
  try {
    let t = localStorage.getItem('cake3d_token');
    if (!t) { t = 'c3d-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('cake3d_token', t); }
    return t;
  } catch (_) { return 'c3d-anon'; }
})();

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let cakeTopY = BOARD_TOP + 1.05;

function cakeTop() { return BOARD_TOP + (state.cake ? state.cake.H : 1.05); }

function setNdcFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
}
function planeHit(y) {
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  if (Math.abs(d.y) < 1e-5) return new THREE.Vector3(o.x, y, o.z);
  const t = (y - o.y) / d.y;
  return new THREE.Vector3(o.x + d.x * t, y, o.z + d.z * t);
}
function worldToScreen(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  const rect = canvas.getBoundingClientRect();
  return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
}

// ------------------------------------------------------------------ camera framing & viewpoints
// Viewpoint presets (smooth eased 0.35s transitions, works in both slicing & scale stages):
//   tilt — 비스듬히 (classic warm 3/4 hero angle)
//   top  — 위에서  (overhead ~86° — exact n-equal judging)
//   side — 옆에서  (low ~20° — sponge layers, drips & the 3D scale LCD)
//   free — 자유 회전 (OrbitControls: drag/pinch to orbit without accidentally slicing)
const VIEW_PRESETS = {
  tilt: { el: 36, distMul: 1.0 },
  top: { el: 86, distMul: 1.14 },
  side: { el: 20, distMul: 1.08 },
};
const CAM_TWEEN_DUR = 0.35; // seconds
const PLATING_WANT_W = 4.9; // world width the three scales must fit (mobile portrait)

function stageTarget() {
  return state.phase === 'plating' ? PLATING_TARGET.clone() : CAM_TARGET.clone();
}

function computeFraming(view = state.view) {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / h;
  const preset = VIEW_PRESETS[view] || VIEW_PRESETS.tilt;
  let fov, dist;
  if (aspect >= 1.05) {
    fov = 38; dist = 5.95 * Math.max(1, 1.05 / aspect * 0.9);
  } else if (aspect >= 0.75) {
    fov = 42; dist = 7.2 / aspect * 0.78;
  } else {
    fov = 46; dist = 3.3 / (2 * Math.tan((fov * Math.PI / 180) / 2) * aspect);
    dist = Math.max(dist, 8.0);
  }
  dist *= preset.distMul;
  let target = CAM_TARGET.clone();
  // weighing stage: centre the three scales and pull back just enough that the whole stage —
  // the three pans (x ±2.45) plus the front staging lanes (z → 4.15) and back lane (z = -2.5) —
  // stays inside the usable frame above the bottom bar on portrait AND landscape screens.
  if (state.phase === 'plating') {
    target = PLATING_TARGET.clone();
    const el = preset.el * Math.PI / 180;
    const s = Math.sin(el), c = Math.cos(el);
    const t = Math.tan((fov * Math.PI / 180) / 2);
    const ty = target.y, tz = target.z;
    const bf = -ty * c - (4.15 - tz) * s, af = ty * s - (4.15 - tz) * c;
    const dFront = Math.abs(bf) / (0.80 * t) - af;
    const bb = (1.3 - ty) * c - (-2.5 - tz) * s, ab = -(1.3 - ty) * s - (-2.5 - tz) * c;
    const dBack = bb / (0.74 * t) - ab;
    const dWidth = 2.45 / (t * aspect);
    dist = Math.max(dist, dWidth, dFront, dBack, 5.2);
  }
  const el = preset.el * Math.PI / 180;
  const dir = new THREE.Vector3(0, Math.sin(el), Math.cos(el));
  return { fov, pos: target.clone().addScaledVector(dir, dist), target };
}

function frameCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (state.rotateMode) { controls.update(); return; }
  const f = computeFraming(state.view);
  camera.fov = f.fov;
  camera.position.copy(f.pos);
  controls.target.copy(f.target);
  camera.lookAt(f.target);
  camera.updateProjectionMatrix();
  controls.update();
  state.camTween = null;
}

function updateViewBar() {
  if (!els.viewTilt) return;
  const on = (el, active) => { el.classList.toggle('active', active); el.setAttribute('aria-pressed', String(active)); };
  on(els.viewTilt, !state.rotateMode && state.view === 'tilt');
  on(els.viewTop, !state.rotateMode && state.view === 'top');
  on(els.viewSide, !state.rotateMode && state.view === 'side');
  on(els.viewFree, state.rotateMode);
  els.btnRotate.classList.toggle('active', state.rotateMode);
}

function setView(view, { animate = true } = {}) {
  if (!VIEW_PRESETS[view]) return;
  state.view = view;
  const tgt = stageTarget(view);
  if (state.rotateMode) { state.rotateMode = false; controls.enabled = false; controls.target.copy(tgt); }
  const f = computeFraming(view);
  camera.fov = f.fov;
  camera.updateProjectionMatrix();
  if (!animate) {
    camera.position.copy(f.pos); controls.target.copy(f.target); camera.lookAt(f.target); controls.update();
    state.camTween = null;
  } else {
    state.camTween = { t: 0, dur: CAM_TWEEN_DUR, fromPos: camera.position.clone(), toPos: f.pos, fromTarget: controls.target.clone(), toTarget: f.target };
  }
  updateViewBar();
}

function stepCameraTween(dt) {
  const tw = state.camTween; if (!tw) return;
  tw.t += dt / tw.dur;
  const p = Math.min(1, tw.t);
  const e = 1 - Math.pow(1 - p, 3); // cubic ease-out
  camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
  controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
  camera.lookAt(controls.target);
  if (p >= 1) {
    state.camTween = null;
    camera.position.copy(tw.toPos); controls.target.copy(tw.toTarget); camera.lookAt(controls.target);
  }
}

function setRotateMode(on) {
  state.rotateMode = !!on;
  controls.enabled = state.rotateMode;
  if (state.rotateMode) {
    state.camTween = null;
    controls.target.copy(stageTarget());
    controls.update();
    if (drag.active) cancelAimDrag();
    showHint('드래그로 시점을 돌려 보세요 · 다시 누르면 자르기');
  } else {
    controls.target.copy(stageTarget());
    setView(state.view, { animate: true });
    showHint(state.phase === 'plating' ? '조각을 저울로 끌어다 놓거나 탭해서 올리세요' : '케이크 위를 그어 자르세요', 2600);
  }
  updateViewBar();
}

function cancelAimDrag() {
  drag.active = false; drag.aim = null; drag.dir = null;
  aimGuide.hideAim();
  audio.stopSlice();
}

function cameraElevationDeg() {
  const dy = camera.position.y - controls.target.y;
  const dh = Math.hypot(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  return Math.atan2(dy, dh) * 180 / Math.PI;
}

// ------------------------------------------------------------------ UI: catalog
function buildCatalog() {
  els.grid.innerHTML = '';
  CAKES.forEach((c, i) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'cat-item'; btn.dataset.index = String(i);
    const topCol = (c.top && c.top.color) || '#fff6ea';
    const sideCol = c.sideColor || topCol;
    btn.innerHTML = `<span class="cat-swatch" style="background:radial-gradient(circle at 35% 30%, ${lighten(topCol, 0.25)}, ${topCol} 55%, ${darken(topCol, 0.22)} 100%)"><i style="background:radial-gradient(circle at 35% 30%, ${lighten(c.accent, 0.3)}, ${c.accent} 70%, ${darken(c.accent, 0.25)})"></i></span>` +
      `<span class="cat-text"><b>${c.name}</b><span>${c.tags.join(' · ')}</span></span>`;
    btn.addEventListener('click', () => { closeCatalog(); loadCake(i); });
    els.grid.appendChild(btn);
  });
}
function hexToRgb(h) { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lighten(h, a) { const [r, g, b] = hexToRgb(h); const f = (v) => Math.round(v + (255 - v) * a); return `rgb(${f(r)},${f(g)},${f(b)})`; }
function darken(h, a) { const [r, g, b] = hexToRgb(h); const f = (v) => Math.round(v * (1 - a)); return `rgb(${f(r)},${f(g)},${f(b)})`; }

function openCatalog() {
  els.scrim.hidden = false; els.drawer.hidden = false;
  requestAnimationFrame(() => els.drawer.classList.add('open'));
  const cur = els.grid.querySelector('.cat-item.current'); if (cur) cur.scrollIntoView({ block: 'center' });
}
function closeCatalog() {
  els.drawer.classList.remove('open');
  els.scrim.hidden = true;
  setTimeout(() => { if (!els.drawer.classList.contains('open')) els.drawer.hidden = true; }, 280);
}
function markCatalogCurrent() {
  els.grid.querySelectorAll('.cat-item').forEach((b) => b.classList.toggle('current', Number(b.dataset.index) === state.cakeIndex));
}

// ------------------------------------------------------------------ load / reset cake
// Single thorough cleanup routine: cancels any in-flight cut stroke, removes AND disposes every
// staging holder (plain pieces, fractured parents, fracture chunks), clears crumbs/particles,
// resets stage props and disposes the old cake. Runs before every new cake — no leftovers.
function clearStageObjects() {
  // 1. cancel any in-flight cut stroke & aim guide
  state.cutAnim = null;
  drag.active = false; drag.aim = null; drag.dir = null;
  aimGuide.hideAim(); aimGuide.setCenter(false);
  // 2. remove & dispose every registered stage holder (incl. fractured parents)
  stage.clear();
  // defensive sweep: any plating holder still parented to the scene
  for (let i = scene.children.length - 1; i >= 0; i--) {
    const o = scene.children[i];
    if (o.userData && o.userData.platingHolder) {
      scene.remove(o);
      o.traverse((m) => { if (m.isMesh && m.geometry && m.userData && m.userData.cakeGeo) { try { m.geometry.dispose(); } catch (_) {} } });
    }
  }
  // 3. drop physics & plating state
  state.bodies = [];
  state.sim = null;
  state.grabbed = null;
  state.autoDrop = null;
  state.summaryShown = false;
  state.allRestTimer = 0;
  state.droppedAny = false;
  state.totalPieces = 0;
  state.finishedRecorded = false;
  state.accuracy = null;
  state.pieceResults = [];
  state.pieceIndexById = null;
  state.scalePlaced = 0;
  state.onScaleTotal = 0;
  state.scaleTotals = [0, 0, 0];
  state.scaleCounts = [0, 0, 0];
  state.lcdWeight = [-1, -1, -1];
  state.lcdDrawn = [null, null, null];
  state.nextScale = 0;
  state.hoverPan = -1;
  state.panFlash = [0, 0, 0];
  state.nextAfterLand = null;
  state.lastResult = null;
  state.knockTipped = 0; state.knockSlides = 0; state.lastKnock = null;
  state.bladePrev.valid = false;
  lastStats = null;
  pickCache = null;
  // 4. crumbs / particles
  crumbs.clear();
  // 5. reset stage props (all three scales: LCDs back to 0g, no highlight, no tween)
  scaleTween.active = false; scaleTween.t = 0;
  for (const u of scaleUnits) {
    u.group.visible = false; u.shadow.visible = false;
    u.group.scale.setScalar(1); u.group.position.set(u.pan.x, BOARD_TOP, u.pan.groupZ);
    u.hl = 0; u.setHighlight(0);
    u.drawLcd(0);
  }
  hideLandChip();
  hideNextChip();
  knife.group.visible = true;
  knife.group.rotation.set(0, 0, 0);
  // 6. old cake (its remaining pieces are still parented under cake.root)
  disposeCake();
}
function disposeCake() {
  if (state.cake) {
    scene.remove(state.cake.root);
    state.cake.dispose();
    state.cake = null;
  }
}
function loadCake(index, opts = {}) {
  const fromPlating = state.phase === 'plating';
  clearStageObjects();
  state.phase = 'slicing';
  hideSummary();
  cakeShadow.visible = true;
  doily.visible = true;
  knife.group.visible = true;
  state.cakeIndex = ((index % CAKE_COUNT) + CAKE_COUNT) % CAKE_COUNT;
  const recipe = CAKES[state.cakeIndex];
  // Mission: always balance the 3 digital scales (targetN = 3). `keepTarget` kept for API compat.
  state.targetN = 3;
  const cake = createCake(recipe);
  cake.root.position.set(0, BOARD_TOP, 0);
  scene.add(cake.root);
  state.cake = cake;
  state.cutPiecesCount = 1;
  refreshWeights();
  cakeTopY = cakeTop();
  // shadow sized to cake footprint (oval/loaf wider)
  const w = cake.topUV.maxX - cake.topUV.minX, d = cake.topUV.maxZ - cake.topUV.minZ;
  cakeShadow.scale.set(Math.max(1, (w + 0.9) / 2.2), Math.max(1, (d + 0.9) / 2.2), 1);
  const rr = Math.hypot(w / 2, d / 2) / 1.24;
  doily.scale.set(Math.max(1.02, rr + 0.05), 1, Math.max(1.02, rr + 0.05));

  els.cakeNo.textContent = String(state.cakeIndex + 1).padStart(2, '0');
  els.cakeName.textContent = recipe.name;
  els.cakeTags.textContent = recipe.tags.join(' · ');
  els.btnDone.disabled = true; els.btnDone.hidden = false;
  els.btnFinish.hidden = true;
  showHint('케이크 위를 그어 자르세요');
  markCatalogCurrent();
  aimGuide.setCenter(true, cakeTop());
  updateMission();
  if (!state.rotateMode) {
    // restore the slicing-stage framing (the weighing stage uses a slightly wider frame)
    setView(state.view, { animate: fromPlating && state.frameCount > 0 });
  }
  // knife rest pose near front-right of the cake (smoothed trackers reset too)
  knifePose.pos.set(2.42, cakeTop() + 0.14, 1.46);
  knifePose.yaw = -0.55; knifePose.tilt = 0; knifePose.pitch = 0;
  knifeSmoothed.copy(knifePose.pos);
  knifeYawS = knifePose.yaw; knifeTiltS = 0; knifePitchS = 0;
  state.knifeYaw = knifePose.yaw;
  state.knifeRecover = false;
  pickCache = null;
  if (window.__CAKE__) window.__CAKE__.state.cakeReady = true;
}

// Splits the cake's weight across its current pieces by real polygon area (+ topping share).
// Purely area-based, so sliding / tipping a slice never changes its weight.
function refreshWeights() {
  if (!state.cake) { state.weightInfo = null; return null; }
  const info = computePieceWeights(state.cake.pieces, CAKES[state.cakeIndex]);
  state.weightInfo = info;
  state.cake.pieces.forEach((p, i) => { p.weightG = info.pieceWeights[i] || 0; });
  return info;
}

// Compact mission line: 「목표 3개 저울 균형」 + live piece / placed counter
function updateMission() {
  els.missionTarget.textContent = '목표 3개 저울 균형';
  if (state.phase === 'plating') {
    const m = state.scalePlaced || 0;
    const n = state.totalPieces || (state.cake ? state.cake.pieces.length : 1);
    els.missionCount.textContent = `올린 조각 ${m} / ${n}`;
    els.missionCount.classList.toggle('done', n > 0 && m >= n);
  } else {
    const m = state.cake ? state.cake.pieces.length : 1;
    els.missionCount.textContent = `현재 ${m}조각`;
    els.missionCount.classList.toggle('done', m >= 3);
  }
}

// ------------------------------------------------------------------ next-scale chip (tap placement)
function hideNextChip() { if (els.nextChip) els.nextChip.hidden = true; }
function updateNextChip({ flash = false } = {}) {
  if (!els.nextChip) return;
  els.nextChip.hidden = state.phase !== 'plating';
  if (els.nextNo) els.nextNo.textContent = String(state.nextScale + 1);
  if (els.nextDots) [...els.nextDots.children].forEach((d, i) => d.classList.toggle('on', i === state.nextScale));
  if (flash) {
    els.nextChip.classList.remove('bump'); void els.nextChip.offsetWidth; els.nextChip.classList.add('bump');
    state.panFlash[state.nextScale] = 1;
  }
}
// Lightest scale by live grams; ties resolve to the next scale in cyclic order after `afterIdx`.
function pickLightestScale(afterIdx = -1) {
  let best = 0, bestW = null, bestCyc = null;
  for (let i = 0; i < PAN_COUNT; i++) {
    const w = Math.round((state.scaleTotals[i] || 0) * 10) / 10;
    const cyc = afterIdx < 0 ? i : (((i - afterIdx + PAN_COUNT) % PAN_COUNT) || PAN_COUNT);
    if (bestW === null || w < bestW - 0.05 || (Math.abs(w - bestW) <= 0.05 && cyc < bestCyc)) {
      best = i; bestW = w; bestCyc = cyc;
    }
  }
  return best;
}
function setNextScale(i, { flash = true, fromTap = false } = {}) {
  const idx = Math.max(0, Math.min(PAN_COUNT - 1, Number(i) || 0));
  state.nextScale = idx;
  updateNextChip({ flash });
  if (fromTap) audio.tapWood(0.28);
}

let hintTimer = null;
function showHint(text, fadeAfter = 0) {
  els.hint.textContent = text; els.hint.classList.remove('fade');
  if (hintTimer) clearTimeout(hintTimer);
  if (fadeAfter > 0) hintTimer = setTimeout(() => els.hint.classList.add('fade'), fadeAfter);
}
let landChipTimer = null;
function showLandChip(text) {
  state.lastLandChip = text;
  els.landChip.textContent = text;
  els.landChip.hidden = false;
  requestAnimationFrame(() => els.landChip.classList.add('show'));
  if (landChipTimer) clearTimeout(landChipTimer);
  landChipTimer = setTimeout(() => {
    els.landChip.classList.remove('show');
    setTimeout(() => { if (!els.landChip.classList.contains('show')) els.landChip.hidden = true; }, 220);
  }, 1700);
}
function hideLandChip() {
  if (landChipTimer) clearTimeout(landChipTimer);
  els.landChip.classList.remove('show'); els.landChip.hidden = true;
}
function hideSummary() { els.sheet.classList.remove('show'); setTimeout(() => { if (!els.sheet.classList.contains('show')) els.sheet.hidden = true; }, 230); }

// Three-scale comparison result sheet — ONLY shown after the user taps 「다 올렸어요」.
function showResult() {
  const acc = state.accuracy;
  if (!acc) return;
  const ws = acc.scaleWeights;
  els.resultLabel.textContent = '세 저울 일치율';
  els.resultPct.textContent = formatPct(acc.accuracyPct);
  const notes = [];
  if (acc.emptyScales > 0) notes.push(`빈 저울 ${acc.emptyScales}개`);
  const unplaced = Math.max(0, (state.totalPieces || 0) - (state.scalePlaced || 0));
  if (unplaced > 0) notes.push(`남은 조각 ${unplaced}개`);
  if (notes.length) { els.resultMismatch.hidden = false; els.resultMismatch.textContent = notes.join(' · '); }
  else { els.resultMismatch.hidden = true; els.resultMismatch.textContent = ''; }
  els.idealLabel.textContent = `이상적 무게 (${formatGrams(acc.idealWeight)})`;
  const maxW = Math.max(acc.idealWeight * 1.28, ...ws, 1);
  const tgtPct = Math.max(0, Math.min(100, (acc.idealWeight / maxW) * 100));
  els.resultBars.innerHTML = '';
  for (let i = 0; i < PAN_COUNT; i++) {
    const w = ws[i] || 0;
    const cnt = state.scaleCounts[i] || 0;
    const row = document.createElement('div');
    row.className = 'wt-row' + (w > acc.idealWeight * 1.02 ? ' over' : '') + (w < 0.5 ? ' empty' : '');
    row.dataset.scale = String(i + 1);
    row.dataset.grams = String(Math.round(w));
    row.dataset.pieces = String(cnt);
    const fillPct = w > 0 ? Math.max(2.5, Math.min(100, (w / maxW) * 100)) : 0;
    row.innerHTML = `<div class="wt-head"><span class="wt-name">저울 ${i + 1} · ${formatGrams(w)}</span><span class="wt-tag">${cnt}조각</span></div>` +
      `<div class="wt-track"><div class="wt-fill" style="width:${fillPct.toFixed(1)}%"></div><div class="wt-target" style="left:${tgtPct.toFixed(1)}%"></div></div>`;
    els.resultBars.appendChild(row);
  }
  if (els.resultMaxDiff) els.resultMaxDiff.textContent = `최대 차이 ${formatGrams(acc.maxDiff)}`;
  const lr = state.lastResult || { spilled: 0, broken: 0 };
  els.resultFoot.textContent = `총 ${formatGrams(acc.totalWeight)} · 올린 조각 ${state.scalePlaced} / ${state.totalPieces} · 부서짐 ${lr.broken}개`;
  els.sheet.hidden = false;
  requestAnimationFrame(() => els.sheet.classList.add('show'));
}

// ------------------------------------------------------------------ input: knife (slicing)
const knifePose = { pos: new THREE.Vector3(2.42, BOARD_TOP + 1.3, 1.46), yaw: -0.55, tilt: 0, pitch: 0 };
const knifeSmoothed = new THREE.Vector3().copy(knifePose.pos);
let knifeYawS = -0.55, knifeTiltS = 0, knifePitchS = 0;
const drag = {
  active: false, sx: 0, sz: 0, lx: 0, lz: 0, cx: 0, cz: 0, moved: 0, crumbAcc: 0, pointerId: null, startedAt: 0,
  startClientX: 0, startClientY: 0, movedPx: 0,
  mode: 'diameter', anchorX: 0, anchorZ: 0, aim: null, dir: null, knifeX: 0, knifeZ: 0,
};
state.bladePrev = { x: 0, z: 0, valid: false };
let hoverX = 2.42, hoverZ = 1.46;

// camera's ground basis (screen right / screen up projected onto the table plane)
function groundBasis() {
  camera.updateMatrixWorld();
  const m = camera.matrixWorld.elements;
  const rx = m[0], rz = m[2];   // camera local X in world
  const ux = m[4], uz = m[6];   // camera local Y in world
  const rl = Math.hypot(rx, rz) || 1, ul = Math.hypot(ux, uz) || 1;
  return { right: [rx / rl, rz / rl], up: [ux / ul, uz / ul] };
}

// World-space polygons of the current slices (includes cut separation & knife-knock slide).
function cakePolygons() {
  if (!state.cake) return [];
  return state.cake.pieces.map((p) => p.poly.map((q) => [
    q[0] + p.cx + (p.dx || 0) + (p.kx || 0), q[1] + p.cz + (p.dz || 0) + (p.kz || 0),
  ]));
}
function pointOnCake(x, z) {
  if (!state.cake) return false;
  return state.cake.pieces.some((p) => pointInPoly(p.poly.map((q) => [
    q[0] + p.cx + (p.dx || 0) + (p.kx || 0), q[1] + p.cz + (p.dz || 0) + (p.kz || 0),
  ]), x, z));
}

// 1:1 immediate aim update — the guide line, rim dots and the blade follow the pointer exactly.
// v1.3.0: every drag is free — the cut line runs strictly through pStart (pointer-down on the
// cake-top plane) and pEnd (current pointer on the same plane). No snapping through (0, 0).
function updateAim(e, p) {
  if (!state.cake) return;
  drag.movedPx = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
  // dead zone: < 8px is a tap, or the finger pulled back to cancel → release does nothing
  if (drag.movedPx < AIM.deadZonePx) {
    drag.aim = null; drag.dir = null;
    aimGuide.hideAim();
    return;
  }
  // direction from the actual starting point to the current pointer's plane hit
  const dir = anchoredDir(drag.anchorX, drag.anchorZ, p.x, p.z, 0.04) || drag.dir;
  if (!dir) { drag.aim = null; aimGuide.hideAim(); return; }
  drag.dir = dir;
  const aim = computeAim({ mode: 'free', anchor: [drag.anchorX, drag.anchorZ], dir, center: [0, 0], polygons: cakePolygons() });
  drag.aim = aim.active ? aim : null;
  if (drag.aim) {
    state.knifeYaw = aim.yaw; // blade aligns with the cut line immediately (no sluggish smoothing)
    aimGuide.setAim(aim, cakeTop(), Math.min(1, drag.movedPx / 40));
    if (aim.chord) {
      const t = (p.x - aim.px) * aim.ux + (p.z - aim.pz) * aim.uz;
      const tc = Math.max(aim.chord.tMin - 0.25, Math.min(aim.chord.tMax + 0.25, t));
      drag.knifeX = aim.px + aim.ux * tc; drag.knifeZ = aim.pz + aim.uz * tc;
    } else { drag.knifeX = p.x; drag.knifeZ = p.z; }
  } else {
    aimGuide.hideAim();
    drag.knifeX = p.x; drag.knifeZ = p.z;
  }
}

// v1.2.1: knife-swipe knock is DISABLED. Swinging the blade near/over already-cut slices never
// slides, shifts, pushes or topples them — cut pieces stay firmly planted where they were cut
// (only the tiny gentle separation gap from the cut itself remains).
function applyBladeSwipe(px, pz, vx, vz, dt) {
  state.swipeCalls = (state.swipeCalls || 0) + 1;
  return 'none';
}

function spawnCrumb(x, y, z, vx, vy, vz, color, size) {
  crumbs.spawn(x, y, z, vx, vy, vz, color, size);
}
function randomCrumbColor() {
  const cols = state.cake ? state.cake.crumbColors : ['#e8c88a'];
  return cols[Math.floor(Math.random() * cols.length)];
}
function crumbBurst(x, y, z, n, spread = 1, up = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, r = Math.random();
    spawnCrumb(x + (Math.random() - 0.5) * 0.12, y + Math.random() * 0.08, z + (Math.random() - 0.5) * 0.12,
      Math.cos(a) * r * spread, 0.4 + Math.random() * up, Math.sin(a) * r * spread,
      randomCrumbColor(), 0.7 + Math.random() * 0.7);
  }
}

function onPointerDown(e) {
  if (state.rotateMode) return;
  audio.ensure();
  if (state.phase === 'slicing') {
    if (state.cutAnim) return; // one blade stroke at a time — ignore overlapping cuts mid-stroke
    setNdcFromEvent(e);
    const hit = planeHit(cakeTop());
    drag.active = true; drag.pointerId = e.pointerId; drag.startedAt = performance.now();
    drag.startClientX = e.clientX; drag.startClientY = e.clientY; drag.movedPx = 0;
    drag.sx = hit.x; drag.sz = hit.z; drag.lx = hit.x; drag.lz = hit.z; drag.cx = hit.x; drag.cz = hit.z;
    drag.knifeX = hit.x; drag.knifeZ = hit.z;
    drag.moved = 0; drag.crumbAcc = 0;
    drag.mode = 'free'; // v1.3.0: free cuts everywhere — the line passes through this exact point
    drag.anchorX = hit.x; drag.anchorZ = hit.z;
    drag.aim = null; drag.dir = null;
    drag.lastMoveT = 0;
    state.bladePrev.valid = false;
    state.knifeRecover = false;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    audio.startSlice(); audio.updateSlice(0.26);
    aimGuide.hideAim();
  } else if (state.phase === 'plating') {
    tryPlatingGrab(e);
  }
}
function onPointerMove(e) {
  if (state.rotateMode) return;
  setNdcFromEvent(e);
  const ct = cakeTop();
  if (state.phase === 'slicing') {
    if (state.cutAnim) return; // blade stroke in progress — pointer only comes back once it is done
    const hv = planeHit(ct + 0.16);
    hoverX = hv.x; hoverZ = hv.z; state.pointerInside = true; state.knifeRecover = false;
    if (drag.active && e.pointerId === drag.pointerId) {
      const p = planeHit(ct);
      const stepD = Math.hypot(p.x - drag.lx, p.z - drag.lz);
      drag.moved += stepD;
      drag.lx = p.x; drag.lz = p.z; drag.cx = p.x; drag.cz = p.z;
      updateAim(e, p);
      // v1.2.1: knife-swipe knock removed — pointer motion during slicing never applies an impulse
      // to cut pieces (they stay put; see applyBladeSwipe / knock.js KNOCK.enabled=false)
      if (state.cake.pieces.length >= 2 && !state.rotateMode) {
        state.swipeCalls = (state.swipeCalls || 0) + 1;
      }
      // live audio based on pointer speed
      const sp = stepD / Math.max(0.008, 1 / 60);
      audio.updateSlice(Math.min(1.5, sp * 0.5 + 0.15));
      // crumbs along the cut trail
      drag.crumbAcc += stepD;
      while (drag.crumbAcc > 0.085) {
        drag.crumbAcc -= 0.085;
        const px = drag.lx + (Math.random() - 0.5) * 0.05, pz = drag.lz + (Math.random() - 0.5) * 0.05;
        spawnCrumb(px, ct + 0.02, pz, (Math.random() - 0.5) * 0.5, 0.15 + Math.random() * 0.35, (Math.random() - 0.5) * 0.5, randomCrumbColor(), 0.42 + Math.random() * 0.5);
      }
    }
  } else if (state.phase === 'plating') {
    if (state.grabbed) movePlatingGrab(e);
  }
}
function onPointerUp(e) {
  if (state.rotateMode) return;
  if (state.phase === 'slicing' && drag.active && e.pointerId === drag.pointerId) {
    drag.active = false;
    aimGuide.hideAim();
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    if (!state.cutAnim) {
      const aim = drag.aim;
      drag.aim = null;
      if (aim && aim.chord && aim.chord.len >= CUT_TIMING.minLen) {
        beginCut(aim.chord.entry[0], aim.chord.entry[1], aim.chord.exit[0], aim.chord.exit[1]);
      } else {
        // tap or pulled back inside the dead zone: no cut
        audio.stopSlice();
        if (drag.movedPx < AIM.deadZonePx) audio.tapWood(0.45);
      }
    }
    state.bladePrev.valid = false;
  } else if (state.phase === 'plating') {
    if (state.grabbed) releasePlatingGrab(e);
  }
  state.pointerInside = false; // knife returns to its resting spot after each stroke
}

// Start the weighted, multi-beat cut stroke: split the shapes quietly (gap 0) and let the
// animator ease the halves apart while the blade presses / draws through / plunges to the board.
function beginCut(ax, az, bx, bz) {
  if (!state.cake || state.cutAnim) return false;
  const dragMs = Math.max(1, performance.now() - (drag.startedAt || performance.now()));
  const dragSpeed = Math.hypot(bx - ax, bz - az) / (dragMs / 1000);
  const speedK = Math.max(0.88, Math.min(1.15, 1.24 - dragSpeed * 0.045));
  const cut = createCut({ ax, az, bx, bz, topY: BOARD_TOP + state.cake.H, boardTop: BOARD_TOP, speedK });
  if (!cut) { audio.stopSlice(); audio.tapWood(0.5); return false; }
  const res = state.cake.slice(ax, az, bx, bz, { quiet: true });
  if (!res.cuts) { audio.stopSlice(); audio.tapWood(0.55); return false; }
  cut.pieces = res.pieces;
  cut.crumbSpawns = res.crumbSpawns;
  state.cutAnim = cut;
  state.knifeYaw = Math.atan2(-cut.uz, cut.ux);
  state.knifeRecover = false;
  audio.updateSlice(0.55);
  return true;
}

function finishCut(cut) {
  // final exact separation, ready for the spring settle
  for (const ch of cut.pieces) {
    ch.restX = ch.baseRestX + ch.sepX; ch.restZ = ch.baseRestZ + ch.sepZ; ch.restRot = ch.baseRestRot + ch.sepRot;
  }
  audio.stopSlice();
  audio.tapWood(1); audio.crumbScatter(1);
  for (const c of cut.crumbSpawns) {
    const col = randomCrumbColor();
    spawnCrumb(c.x, BOARD_TOP + Math.max(0.05, c.y), c.z, (Math.random() - 0.5) * 1.3, 0.2 + Math.random() * 0.8, (Math.random() - 0.5) * 1.3, col, 0.55 + Math.random() * 0.7);
    if (Math.random() < 0.55) spawnCrumb(c.x + (Math.random() - 0.5) * 0.08, BOARD_TOP + c.y * 0.6, c.z + (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.9, Math.random() * 0.3, (Math.random() - 0.5) * 0.9, randomCrumbColor(), 0.5 + Math.random() * 0.6);
  }
  state.cutAnim = null;
  state.knifeRecover = true;
  state.cutPiecesCount = state.cake.pieces.length;
  refreshWeights();
  updateMission();
  els.btnDone.disabled = false;
  showHint('더 자르거나 「케이크 완성」을 누르세요', 4200);
}
function onPointerLeave() { state.pointerInside = false; }

canvas.addEventListener('pointerdown', onPointerDown);
canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('pointerup', onPointerUp);
canvas.addEventListener('pointercancel', onPointerUp);
canvas.addEventListener('pointerleave', onPointerLeave);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ------------------------------------------------------------------ plating stage (3 digital scales)
function startPlating() {
  if (state.phase !== 'slicing' || !state.cake || state.cake.totalCuts < 1 || state.cutAnim) return;
  const cake = state.cake;
  state.phase = 'plating';
  drag.active = false; drag.aim = null;
  aimGuide.hideAim(); aimGuide.setCenter(false);
  if (!state.rotateMode) setView(state.view, { animate: true }); // reframe on the three scales
  knife.group.visible = false;
  cakeShadow.visible = false;
  doily.visible = false;
  els.btnDone.disabled = true; els.btnDone.hidden = true;
  els.btnFinish.hidden = false;
  audio.transition(); audio.tapWood(0.5);
  // the three 3D digital scales pop in side by side on the board
  for (const u of scaleUnits) {
    u.group.visible = true; u.shadow.visible = true;
    u.group.scale.setScalar(1); u.group.position.set(u.pan.x, BOARD_TOP, u.pan.groupZ);
    u.drawLcd(0);
  }
  scaleTween.t = 0; scaleTween.active = true;
  state.scaleTotals = [0, 0, 0]; state.scaleCounts = [0, 0, 0];
  state.lcdWeight = [-1, -1, -1]; state.lcdDrawn = [null, null, null];
  state.scalePlaced = 0; state.onScaleTotal = 0;
  state.hoverPan = -1; state.panFlash = [0, 0, 0]; state.nextAfterLand = null;
  state.nextScale = 0;
  updateNextChip();
  showHint('조각을 저울로 끌어 올리거나, 탭해서 올리세요', 5200);

  // Piece weights come from the real polygon areas (unaffected by tilt/slide)
  const info = refreshWeights();
  const weights = info ? info.pieceWeights.slice() : [];
  state.pieceResults = cake.pieces.map((p, i) => ({ id: p.id, index: i + 1, weight: weights[i] || 0 }));
  state.pieceIndexById = new Map(state.pieceResults.map((r) => [r.id, r.index]));

  const sim = new PlatingSim({
    pans: PANS.map((p) => ({ x: p.x, z: p.z, innerR: p.innerR, outerR: p.outerR, rimTop: p.rimTop, floorY: p.floorY })),
    board: { hw: BOARD.w / 2, hd: BOARD.d / 2 },
    tableY: BOARD_TOP, marbleY: 0.0,
    gravity: 15, breakSpeed: 10.5, rimBreakFactor: 0.9, seed: 1000 + state.cakeIndex,
  });
  state.sim = sim;
  const pieces = cake.pieces.slice();
  const n = pieces.length;
  state.bodies = [];
  state.summaryShown = false; state.allRestTimer = 0;
  const stageRng = mulberry32(777 + state.cakeIndex);

  // --- staging layout: pieces wait in a lane in front of the scales (marble table) or, once that
  // lane is full, in a lane behind the scales on the board. They stay pickable until dropped
  // onto one of the three pans.
  const items = pieces.map((piece, i) => {
    const kx = piece.kx || 0, kz = piece.kz || 0;
    const absPoly = cake.pieceAbsPoly(piece).map((p) => [p[0] + piece.dx + kx, p[1] + piece.dz + kz]);
    const c = centroid(absPoly);
    const localPoly = absPoly.map((p) => [p[0] - c[0], p[1] - c[1]]);
    const yaw = preferredYaw(localPoly, (stageRng() - 0.5) * 0.36);
    const ext = polyExtents(localPoly, yaw);
    return { i, piece, absPoly, c, yaw, ext, hw: Math.max(-ext.minX, ext.maxX), hf: ext.maxZ, hb: -ext.minZ };
  });
  const slots = computeStagingSlots(items);

  for (let i = 0; i < n; i++) {
    const item = items[i];
    const piece = item.piece;
    const body = sim.addBody({ poly: item.absPoly, h: cake.H, x: item.c[0], z: item.c[1], y: BOARD_TOP + 0.001, q: qYaw(piece.rotY), tag: piece.id });
    body.weightG = weights[i] || 0;
    body.isReal = true;
    body.landNotified = false;
    // holder (piece stands upright again when laid out around the scales)
    const holder = new THREE.Group();
    holder.userData.bodyId = body.id;
    holder.userData.platingHolder = true;
    cake.root.remove(piece.group);
    piece.kx = 0; piece.kz = 0; piece.kvx = 0; piece.kvz = 0; piece.tilt = 0; piece.tiltVel = 0; piece.tiltLift = 0;
    piece.group.position.set(0, 0, 0); piece.group.rotation.set(0, 0, 0);
    holder.add(piece.group);
    scene.add(holder);
    stage.add(holder);
    body.holder = holder;
    body.piece = piece;
    const slot = slots[i];
    const q1 = qYaw(slot.yaw);
    const q0 = qNorm(body.q);
    const dot = q1[3] * q0[3] + q1[0] * q0[0] + q1[1] * q0[1] + q1[2] * q0[2];
    const glideDist = Math.hypot(slot.x - body.x, slot.z - body.z);
    body.staging = {
      fx: body.x, fz: body.z, fy: body.y, tx: slot.x, tz: slot.z, ty: slot.y,
      t: -i * 0.03, dur: 0.5, q0: dot < 0 ? [-q0[0], -q0[1], -q0[2], -q0[3]] : q0, q1,
      lift: Math.min(0.8, 0.12 + glideDist * 0.26),
    };
    body.resting = true; body.held = false;
    state.bodies.push(body);
  }
  state.totalPieces = n;
  state.droppedAny = false;
  state.autoDrop = null;
  pickCache = null;
  updateMission();
}
const scaleTween = { active: false, t: 0 };

// Direction of the piece's farthest vertex (its rim / arc side) relative to its centroid.
// preferredYaw rotates the piece so that side points toward the back (-z): big slices then stand
// narrow side by side and never crowd the neighbouring scales.
function preferredYaw(localPoly, jitter = 0) {
  let best = -1, bx = 0, bz = 0;
  for (const p of localPoly) { const d = p[0] * p[0] + p[1] * p[1]; if (d > best) { best = d; bx = p[0]; bz = p[1]; } }
  if (!(best > 1e-9)) return jitter;
  return Math.atan2(bx, -bz) + jitter;
}
function polyExtents(localPoly, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of localPoly) {
    const x = p[0] * cs + p[1] * sn, z = -p[0] * sn + p[1] * cs;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

// Staging lanes: A = front marble lane, B = back board lane behind the scales,
// C = a second front lane further out on the marble, D = second back lane on the marble.
// Greedy fill in order; every lane is centred along X.
function computeStagingSlots(items) {
  const GAP = 0.07;
  const scaleBackZ = PANS[0].z - PANS[0].bodyHD;
  const lanes = [
    { zone: 'front', anchorZ: BOARD.d / 2 + 0.05, maxW: 3.7, y: 0.001, items: [] },
    { zone: 'front', after: 0, maxW: 3.7, y: 0.001, items: [] },
    { zone: 'back', anchorZ: scaleBackZ - 0.08, maxW: 4.3, y: BOARD_TOP + 0.001, items: [] },
    { zone: 'back', after: 2, maxW: 4.6, y: 0.001, items: [] },
  ];
  const order = items.slice().sort((a, b) => (b.hw * 2) - (a.hw * 2) || a.i - b.i);
  for (const it of order) {
    let placed = false;
    for (const lane of lanes) {
      const w = lane.items.reduce((s, x) => s + x.hw * 2, 0) + GAP * lane.items.length + it.hw * 2;
      if (lane.items.length === 0 || w <= lane.maxW) { lane.items.push(it); it.lane = lane; placed = true; break; }
    }
    if (!placed) { lanes[lanes.length - 1].items.push(it); it.lane = lanes[lanes.length - 1]; }
  }
  const slots = new Array(items.length);
  const laneEdge = new Map();
  for (let li = 0; li < lanes.length; li++) {
    const lane = lanes[li];
    if (!lane.items.length) continue;
    lane.items.sort((a, b) => a.i - b.i);
    const totalW = lane.items.reduce((s, x) => s + x.hw * 2, 0) + GAP * (lane.items.length - 1);
    let cursor = -totalW / 2;
    let frontMost = -Infinity, backMost = Infinity;
    for (const it of lane.items) {
      const x = cursor + it.hw; cursor += it.hw * 2 + GAP;
      let z;
      if (lane.zone === 'front') {
        const baseZ = lane.after != null ? laneEdge.get(lane.after) + 0.07 : lane.anchorZ;
        z = baseZ + it.hb; // the slice's back edge clears the board / previous lane
        frontMost = Math.max(frontMost, z + it.hf);
      } else {
        const baseZ = lane.after != null ? laneEdge.get(lane.after) - 0.07 : lane.anchorZ;
        z = baseZ - it.hf; // the slice's front edge clears the scale backs / previous lane
        backMost = Math.min(backMost, z - it.hb);
      }
      slots[it.i] = { x, z, y: lane.y, yaw: it.yaw };
    }
    laneEdge.set(li, lane.zone === 'front' ? frontMost : backMost);
  }
  return slots;
}

function collectBodyMeshes() {
  const list = [];
  for (const b of state.bodies) if (b.holder) b.holder.traverse((o) => { if (o.isMesh) { o.userData.bodyId = b.id; list.push(o); } });
  return list;
}
let pickCache = null;
function pickPanAt(hit) {
  let best = -1, bd = 1e9;
  for (let i = 0; i < PAN_COUNT; i++) {
    const p = PANS[i]; const d = Math.hypot(hit.x - p.x, hit.z - p.z);
    if (d < p.innerR + 0.14 && d < bd) { bd = d; best = i; }
  }
  return best;
}
function tryPlatingGrab(e) {
  if (!state.sim) return;
  setNdcFromEvent(e);
  if (!pickCache) pickCache = collectBodyMeshes();
  const hits = raycaster.intersectObjects(pickCache, false);
  let body = null;
  for (const h of hits) {
    const id = h.object.userData.bodyId;
    const b = state.sim.bodies.find((x) => x.id === id);
    if (b && !b.removed && b.holder) { body = b; break; }
  }
  if (!body) {
    // forgiving fallback: a tap right on a slice's polygon seam / tip edge still picks that slice —
    // find the slice whose footprint the finger's ground line passes over at slice height.
    const ro = raycaster.ray.origin, rd = raycaster.ray.direction;
    const hl = Math.hypot(rd.x, rd.z) || 1e-6;
    const ux = rd.x / hl, uz = rd.z / hl;
    let best = null, bd = 1e9;
    for (const b of state.sim.bodies) {
      if (b.removed || b.held || !b.holder) continue;
      const t = (b.x - ro.x) * ux + (b.z - ro.z) * uz;
      if (!(t > 0)) continue;
      const dist = Math.abs((b.x - ro.x) * uz - (b.z - ro.z) * ux);
      const yAt = ro.y + (rd.y / hl) * t;
      if (yAt < b.y - 0.15 || yAt > b.y + (b.h || 1) + 0.4) continue;
      const tol = Math.max(0.14, (b.rMax || 0.4) * 0.56);
      if (dist < tol && dist < bd) { bd = dist; best = b; }
    }
    if (best) body = best;
  }
  if (!body) {
    // nothing under the finger: tapping one of the pans chooses it for the next tap-drop
    const hp = planeHit(PANS[0].floorY + 0.02);
    const pi = pickPanAt(hp);
    if (pi >= 0) setNextScale(pi, { fromTap: true });
    return;
  }
  // finish any pending tap-drop first so nothing is left hanging in the air
  if (state.autoDrop) {
    const a = state.autoDrop; state.autoDrop = null;
    a.body.x = a.tx; a.body.y = a.ty; a.body.z = a.tz;
    a.body.vx = 0; a.body.vy = -1.0; a.body.vz = 0;
    state.sim.release(a.body);
    state.droppedAny = true;
  }
  if (body.staging) {
    const st = body.staging;
    body.x = st.tx; body.z = st.tz; body.y = st.ty; body.q = st.q1;
    body.staging = null; body.resting = true; body.vx = body.vy = body.vz = 0;
  }
  state.sim.hold(body);
  state.grabbed = body;
  grab.px = e.clientX; grab.py = e.clientY; grab.moved = 0;
  const gp = planeHit(PANS[0].floorY + 0.86);
  grab.offX = body.x - gp.x;
  grab.offZ = body.z - gp.z;
  let maxTop = PANS[0].floorY;
  for (const x of state.sim.bodies) {
    if (x === body || x.removed || !x.holder || x.held) continue;
    if (!PANS.some((p) => Math.hypot(x.x - p.x, x.z - p.z) < p.innerR + 0.05)) continue;
    maxTop = Math.min(PANS[0].floorY + 1.4, Math.max(maxTop, x.y + x.h * x.squash));
  }
  grab.hoverY = Math.max(PANS[0].floorY + 0.8, maxTop + 0.5);
  grab.lastT = 0;
  body.y = Math.max(body.y, grab.hoverY - 0.15);
  state.autoDrop = null;
  state.hoverPan = -1;
  if (state.summaryShown) { state.summaryShown = false; hideSummary(); }
  audio.tapWood(0.3);
}
const grab = { px: 0, py: 0, moved: 0, offX: 0, offZ: 0, hoverY: 1.7, lastT: 0 };

function movePlatingGrab(e) {
  const b = state.grabbed; if (!b) return;
  grab.moved = Math.max(grab.moved, Math.hypot(e.clientX - grab.px, e.clientY - grab.py));
  setNdcFromEvent(e);
  const p = planeHit(grab.hoverY);
  let tx = p.x + grab.offX, tz = p.z + grab.offZ;
  // keep the carried piece within reach of the scales
  const dr = Math.hypot(tx, tz);
  if (dr > 3.0) { tx = tx * 3.0 / dr; tz = tz * 3.0 / dr; }
  const now = performance.now();
  const dt = Math.max(1 / 120, Math.min(1 / 24, (now - (grab.lastT || now - 16)) / 1000));
  grab.lastT = now;
  const nx = b.x + (tx - b.x) * 0.6, nz = b.z + (tz - b.z) * 0.6;
  state.sim.moveHeld(b, nx, grab.hoverY, nz, dt);
  // which pan is the carried piece hovering over? (subtle ring highlight)
  let hp = -1, hd = 1e9;
  for (let i = 0; i < PAN_COUNT; i++) {
    const pan = PANS[i]; const d = Math.hypot(nx - pan.x, nz - pan.z);
    if (d < pan.innerR + 0.46 && d < hd) { hd = d; hp = i; }
  }
  state.hoverPan = hp;
  // gentle turn while carried
  b.q = qNorm(qMul(qYaw(0.5 * dt), b.q));
}
function releasePlatingGrab(e) {
  const b = state.grabbed; if (!b) return;
  const sim = state.sim;
  state.grabbed = null;
  state.droppedAny = true;
  state.hoverPan = -1;
  if (grab.moved < 8) {
    // tap → gentle auto-drop onto the pan shown in the next-scale chip (the lightest scale)
    const panIdx = state.nextScale;
    const pan = PANS[panIdx];
    const spot = findDropSpot(b, panIdx);
    state.autoDrop = {
      body: b, pan: panIdx, t: 0, dur: 0.34,
      fx: b.x, fy: b.y, fz: b.z,
      tx: spot.tx, tz: spot.tz, ty: Math.max(pan.floorY + 0.3, spot.ty + 0.3),
      qFrom: b.q, qTo: spot.q,
    };
  } else {
    // free hand-drop where the finger let go (on the pan highlighted while dragging)
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 1.6) { b.vx *= 1.6 / sp; b.vz *= 1.6 / sp; }
    if (b.vy > 0.5) b.vy = 0.5;
    sim.release(b);
    b.resting = false;
  }
}

// Choose the calmest free landing spot on one pan for a tap-dropped piece: prefer the lowest
// pile layer, spread around the pan, and always turn the rim side toward the back.
function findDropSpot(b, panIdx) {
  const sim = state.sim;
  const pan = PANS[panIdx];
  const baseYaw = preferredYaw(b.poly, 0);
  if (!sim) return { tx: pan.x, tz: pan.z, ty: pan.floorY, q: qYaw(baseYaw) };
  const margin = 0.05 + (b.rMax || 0.5) * 0.40;
  const R = Math.max(0.03, pan.innerR - margin);
  const savedX = b.x, savedZ = b.z, savedQ = b.q;
  let best = null;
  const rings = [0, 0.55, 1.0];
  for (let ri = 0; ri < rings.length; ri++) {
    const rad = R * rings[ri];
    const cnt = ri === 0 ? 1 : 8;
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2 + ri * 0.39 + (b.id || 1) * 1.31;
      const tx = pan.x + Math.cos(a) * rad, tz = pan.z + Math.sin(a) * rad;
      const tq = qYaw(baseYaw + (ri === 0 ? 0 : Math.cos(a) * 0.22));
      b.x = tx; b.z = tz; b.q = tq;
      let top = pan.floorY;
      for (const o of sim.bodies) {
        if (o === b || o.removed || o.held) continue;
        if (Math.hypot(o.x - pan.x, o.z - pan.z) > pan.outerR + 0.45) continue;
        if (sim.overlapRatio(b, o) >= 0.14) top = Math.max(top, o.y + o.h * o.squash);
      }
      const score = top * 10 + rad * 0.06;
      if (!best || score < best.score - 1e-6) best = { tx, tz, ty: top, score, q: tq };
    }
  }
  b.x = savedX; b.z = savedZ; b.q = savedQ;
  return best || { tx: pan.x, tz: pan.z, ty: pan.floorY, q: qYaw(baseYaw) };
}

// Live readout for the three pans: total grams + distinct piece count each, and how many
// distinct pieces have been placed on any pan. Updates the mission counter when that changes.
function measureScales() {
  const sim = state.sim;
  if (!sim) return;
  const totals = new Array(PAN_COUNT).fill(0);
  const tags = Array.from({ length: PAN_COUNT }, () => new Set());
  const allIds = new Set();
  for (const b of sim.bodies) {
    if (b.removed || b.held) continue;
    for (let i = 0; i < PAN_COUNT; i++) {
      const p = PANS[i];
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d <= p.innerR + 0.02 && b.y >= p.floorY - 0.04 && b.y <= p.floorY + 0.9) {
        totals[i] += Number.isFinite(b.weightG) ? b.weightG : 0;
        tags[i].add(b.tag != null ? b.tag : 'b' + b.id);
        if (b.tag != null) allIds.add(b.tag);
        break;
      }
    }
  }
  state.scaleTotals = totals;
  state.scaleCounts = tags.map((s) => s.size);
  state.onScaleTotal = totals.reduce((a, v) => a + v, 0);
  if (state.scalePlaced !== allIds.size) { state.scalePlaced = allIds.size; updateMission(); }
}

function ensureFractureHolders() {
  const sim = state.sim; if (!sim) return;
  const cake = state.cake;
  for (const b of sim.bodies) {
    if (b.holder || b.removed) continue;
    // new fractured child: build a chunk mesh with torn (cut) sides on every edge
    const pseudo = {
      id: b.id, poly: b.poly, cx: 0, cz: 0,
      edges: b.poly.map((_, i) => ({ cut: true, seed: (b.id * 131 + i * 17) % 9973, amp: 1.25 })),
      decor: [],
    };
    const mesh = new THREE.Mesh(cake._buildPieceGeometry(pseudo), cake.mats.list);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.cakeGeo = true;
    const holder = new THREE.Group(); holder.userData.bodyId = b.id; holder.userData.platingHolder = true;
    holder.add(mesh); scene.add(holder);
    stage.add(holder);
    b.holder = holder; b.isChild = true;
    state.bodies.push(b);
  }
  pickCache = null;
}

// A fractured parent is removed from the physics world — remove and dispose its holder too,
// otherwise the old chunk would stay glued to the scene and overlap the next cake.
function dropRemovedBodies() {
  let removedAny = false;
  for (const b of state.bodies) {
    if (b.removed && b.holder) {
      stage.remove(b.holder);
      b.holder = null;
      removedAny = true;
    }
  }
  if (removedAny) { state.bodies = state.bodies.filter((b) => !b.removed); pickCache = null; }
}

function syncBodies() {
  if (window.__TRACE_ON__ && state.sim) {
    const b = state.sim.bodies.find((x) => !x.resting && (x.airT || 0) > 0.6) || state.sim.bodies.find((x) => !x.resting);
    if (b) { (window.__TRACE__ = window.__TRACE__ || []).push([b.id, +(performance.now() / 1000).toFixed(2), +b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2), +b.vx.toFixed(2), +b.vy.toFixed(2), +b.vz.toFixed(2), b.resting ? 1 : 0, b.supportSurface, +(b.airT || 0).toFixed(2), b.noPileSupport ? 1 : 0, +(b.noCreepUntil||0).toFixed(0), +b.squash.toFixed(2)]); if (window.__TRACE__.length > 400) window.__TRACE__.shift(); }
  }
  for (const b of state.bodies) {
    if (!b.holder || b.removed) continue;
    b.holder.position.set(b.x, b.y, b.z);
    b.holder.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
    const sx = 1 + (1 - b.squash) * 0.36;
    b.holder.scale.set(sx, b.squash, sx);
  }
}

function recordFinish() {
  const stats = lastStats;
  if (!stats) return;
  const recipe = CAKES[state.cakeIndex];
  const acc = state.accuracy;
  try {
    fetch('/api/finish', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: state.token, cakeId: recipe.id, pieces: stats.pieces, spilled: stats.spilled, broken: stats.broken,
        targetN: state.targetN, actualN: acc ? acc.actualN : stats.pieces, accuracyPct: acc ? acc.accuracyPct : null,
      }),
    }).catch(() => {});
  } catch (_) {}
}
let lastStats = null;

// Explicit 「다 올렸어요」 button — the ONLY way the weighing stage is wrapped up. Nothing pops up on
// its own while pieces are being placed, landing or settling.
function finishPlating() {
  if (state.phase !== 'plating' || !state.sim) return;
  const sim = state.sim;
  measureScales(); // make sure the three pan totals are exact for this moment
  const sum = sim.summary();
  lastStats = { pieces: state.totalPieces, spilled: sum.spilled, broken: sim.stats.broken };
  state.lastResult = lastStats;
  const totalW = state.weightInfo ? state.weightInfo.totalWeight : 0;
  state.accuracy = computeThreeScaleResult(state.scaleTotals, totalW);
  state.accuracy.actualN = state.scalePlaced;
  if (!state.finishedRecorded) { state.finishedRecorded = true; recordFinish(); }
  state.summaryShown = true;
  els.btnFinish.hidden = true;
  showResult();
  audio.tapWood(0.4);
}

function nextCake() {
  hideSummary();
  loadCake(state.cakeIndex + 1);
}
// Retry the SAME cake — cut again and re-balance the three scales.
function retryCake() {
  hideSummary();
  loadCake(state.cakeIndex, { keepTarget: true });
}

// ------------------------------------------------------------------ UI events
els.btnDone.addEventListener('click', () => { audio.ensure(); startPlating(); });
els.btnFinish.addEventListener('click', () => { audio.ensure(); finishPlating(); });
els.btnNext.addEventListener('click', () => { audio.ensure(); nextCake(); });
els.btnRetry.addEventListener('click', () => { audio.ensure(); retryCake(); });
els.btnCatalog.addEventListener('click', () => { audio.ensure(); if (els.drawer.hidden) openCatalog(); else closeCatalog(); });
els.btnCloseCatalog.addEventListener('click', closeCatalog);
els.scrim.addEventListener('click', closeCatalog);
els.btnRotate.addEventListener('click', () => { setRotateMode(!state.rotateMode); });
els.viewTilt.addEventListener('click', () => { audio.ensure(); setView('tilt'); });
els.viewTop.addEventListener('click', () => { audio.ensure(); setView('top'); });
els.viewSide.addEventListener('click', () => { audio.ensure(); setView('side'); });
els.viewFree.addEventListener('click', () => { audio.ensure(); setRotateMode(!state.rotateMode); });
els.btnMute.addEventListener('click', () => {
  audio.ensure();
  audio.setMuted(!audio.muted);
  els.icoOn.style.display = audio.muted ? 'none' : '';
  els.icoOff.style.display = audio.muted ? '' : 'none';
});

window.addEventListener('resize', frameCamera);

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
function tick() {
  state.frameCount++;
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  stepCameraTween(dt);

  // ---- slicing: either the slow cut stroke is playing, or the knife follows the finger
  if (state.phase === 'slicing' && state.cake) {
    if (state.cutAnim) {
      const cut = state.cutAnim;
      stepCut(cut, dt * state.cutTimeScale);
      const pose = cutPose(cut);
      // ease the freshly split halves apart along the cut normal as the blade passes
      const gap = cutPart(cut);
      for (const ch of cut.pieces) {
        ch.restX = ch.baseRestX + ch.sepX * gap;
        ch.restZ = ch.baseRestZ + ch.sepZ * gap;
        ch.restRot = ch.baseRestRot + ch.sepRot * gap;
      }
      // crumbs shed along the blade while it draws through the cake
      if (pose.phase === 'draw' && pose.progress > 0.12 && pose.depth > 0) {
        cut.crumbAcc += dt * 15;
        while (cut.crumbAcc >= 1) {
          cut.crumbAcc -= 1;
          spawnCrumb(pose.x + (Math.random() - 0.5) * 0.07, cut.topY - 0.02, pose.z + (Math.random() - 0.5) * 0.07,
            (Math.random() - 0.5) * 0.4, 0.04 + Math.random() * 0.22, (Math.random() - 0.5) * 0.4, randomCrumbColor(), 0.4 + Math.random() * 0.5);
        }
        // audio follows the sawing resistance of the slower blade
        const sawK = 0.45 + 0.55 * Math.abs(Math.cos(pose.progress * Math.PI * CUT_TIMING.sawFreq));
        audio.updateSlice(0.35 + 0.75 * sawK);
      } else if (pose.phase === 'plunge') {
        audio.updateSlice(0.9);
      }
      knife.group.position.set(pose.x, pose.y, pose.z);
      knife.group.rotation.set(0, pose.yaw, 0);
      knife.group.rotateZ(pose.tilt);
      knife.group.rotateX(pose.roll);
      knifeSmoothed.set(pose.x, pose.y, pose.z);
      knifeYawS = pose.yaw; knifeTiltS = 0; knifePitchS = 0;
      if (cut.done) finishCut(cut);
    } else {
      const ct = cakeTop();
      let tx, ty, tz, tyaw, ttilt = 0, tpitch = 0;
      if (drag.active) {
        // 1:1 immediate: the blade sits on the aim line under the finger and rotates with it
        tx = drag.aim ? drag.knifeX : drag.cx; ty = ct - 0.03; tz = drag.aim ? drag.knifeZ : drag.cz; tyaw = state.knifeYaw;
        ttilt = 0.06; tpitch = 0.02;
        knifeSmoothed.set(tx, ty, tz);
        knifeYawS = tyaw; knifeTiltS = ttilt; knifePitchS = tpitch;
      } else if (state.pointerInside && !state.rotateMode) {
        tx = hoverX; ty = ct + 0.14; tz = hoverZ;
        // yaw faces the cake center softly
        const ang = Math.atan2(-(0 - tz), 0 - tx) + Math.PI;
        tyaw = ang;
        ttilt = -0.1; tpitch = 0;
      } else {
        tx = knifePose.pos.x; ty = knifePose.pos.y; tz = knifePose.pos.z; tyaw = knifePose.yaw; ttilt = 0; tpitch = 0;
      }
      if (!drag.active) {
        // after a stroke the knife lifts back to its rest spot slowly instead of snapping
        const k = 1 - Math.exp(-(state.knifeRecover ? 6.5 : 22) * dt);
        knifeSmoothed.x += (tx - knifeSmoothed.x) * k;
        knifeSmoothed.y += (ty - knifeSmoothed.y) * k;
        knifeSmoothed.z += (tz - knifeSmoothed.z) * k;
        let dy = tyaw - knifeYawS; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        knifeYawS += dy * (1 - Math.exp(-16 * dt));
        knifeTiltS += (ttilt - knifeTiltS) * k;
        knifePitchS += (tpitch - knifePitchS) * k;
      }
      knife.group.position.copy(knifeSmoothed);
      knife.group.rotation.set(0, knifeYawS, 0);
      knife.group.rotateZ(knifeTiltS);
    }
    state.cake.update(dt);
  }

  // ---- plating update (three digital scales)
  if (state.phase === 'plating' && state.sim) {
    const sim = state.sim;
    if (scaleTween.active) {
      scaleTween.t += dt / 0.42;
      let done = true;
      for (let i = 0; i < scaleUnits.length; i++) {
        const u = scaleUnits[i];
        const p = Math.max(0, Math.min(1, scaleTween.t - i * 0.07));
        const e = 1 - Math.pow(1 - p, 3);
        u.group.scale.setScalar(0.8 + 0.2 * e);
        u.group.position.y = BOARD_TOP + 0.3 * (1 - e);
        if (p < 1) done = false;
      }
      if (done) {
        scaleTween.active = false;
        for (const u of scaleUnits) { u.group.scale.setScalar(1); u.group.position.y = BOARD_TOP; }
      }
    }
    // highlight rings: the pan hovered while dragging, or the freshly picked next-tap pan
    for (let i = 0; i < scaleUnits.length; i++) {
      const u = scaleUnits[i];
      if (state.panFlash[i] > 0) state.panFlash[i] = Math.max(0, state.panFlash[i] - dt * 2.0);
      const target = i === state.hoverPan ? 1 : Math.min(1, state.panFlash[i]);
      u.hl += (target - u.hl) * Math.min(1, dt * 16);
      u.setHighlight(u.hl);
    }
    // auto-drop tween (tap-to-drop onto the next scale)
    if (state.autoDrop) {
      const a = state.autoDrop;
      a.t += dt / a.dur;
      const p = Math.min(1, a.t);
      const e = 1 - Math.pow(1 - p, 2);
      const nx = a.fx + (a.tx - a.fx) * e, ny = a.fy + (a.ty - a.fy) * e, nz = a.fz + (a.tz - a.fz) * e;
      sim.moveHeld(a.body, nx, ny, nz, 1 / 60);
      if (a.qFrom && a.qTo) a.body.q = qSlerp(a.qFrom, a.qTo, e);
      if (p >= 1) {
        a.body.vx = 0; a.body.vz = 0; a.body.vy = -1.2;
        state.nextAfterLand = a.pan;
        sim.release(a.body);
        state.autoDrop = null;
      }
    }
    // staging tween for freshly laid out pieces (front marble lane / back board lane)
    for (const b of sim.bodies) {
      if (!b.staging) continue;
      b.staging.t += dt;
      if (b.staging.t < 0) continue;
      const p = Math.min(1, b.staging.t / b.staging.dur);
      const e = 1 - Math.pow(1 - p, 3);
      b.x = b.staging.fx + (b.staging.tx - b.staging.fx) * e;
      b.z = b.staging.fz + (b.staging.tz - b.staging.fz) * e;
      // little hop while sliding
      b.y = b.staging.fy + (b.staging.ty - b.staging.fy) * e + Math.sin(p * Math.PI) * (b.staging.lift ?? 0.12);
      b.q = qSlerp(b.staging.q0, b.staging.q1, e);
      b.vx = 0; b.vy = 0; b.vz = 0;
      if (p >= 1) { b.x = b.staging.tx; b.z = b.staging.tz; b.y = b.staging.ty; b.q = b.staging.q1; b.staging = null; b.resting = true; b.vx = b.vy = b.vz = 0; }
    }
    const ev = sim.step(dt);
    for (const e of ev) {
      if (e.type === 'impact') {
        const s = Math.min(1.5, e.speed * 0.24);
        if (e.surface === 'rim') { audio.clink(0.7 + s * 0.4); audio.dropCake(0.4 + s * 0.4); }
        else if (e.surface === 'bowl') { audio.dropCake(0.7 + s * 0.5); if (e.speed > 1.6) audio.clink(0.3); }
        else audio.dropCake(0.35 + s * 0.4);
        // first landing on one of the pans → live chip 「조각 3 · 152g · 저울 2」, re-pick the next pan
        const lb = e.body;
        if (lb && lb.isReal && !lb.landNotified && lb.tag != null) {
          let panIdx = -1;
          for (let i = 0; i < PAN_COUNT; i++) {
            const p = PANS[i];
            if (Math.hypot(lb.x - p.x, lb.z - p.z) < p.innerR && lb.y < p.floorY + 0.9) { panIdx = i; break; }
          }
          if (panIdx >= 0) {
            lb.landNotified = true;
            const idx = state.pieceIndexById ? state.pieceIndexById.get(lb.tag) : null;
            if (idx) showLandChip(`조각 ${idx} · ${formatGrams(lb.weightG)} · 저울 ${panIdx + 1}`);
            state.nextAfterLand = panIdx;
          }
        }
        if (e.speed > 1.1) {
          for (let i = 0; i < Math.min(10, 2 + e.speed * 1.8); i++) {
            const a = Math.random() * 6.283, r = 0.4 + Math.random();
            spawnCrumb(e.body.x + (Math.random() - 0.5) * 0.25, e.body.y + 0.06, e.body.z + (Math.random() - 0.5) * 0.25, Math.cos(a) * r, 0.5 + Math.random() * 0.9, Math.sin(a) * r, randomCrumbColor(), 0.6 + Math.random() * 0.7);
          }
        }
      } else if (e.type === 'fracture') {
        audio.crack(0.8 + Math.min(0.6, e.speed * 0.1)); audio.dropCake(0.5);
        const bp = e.body;
        crumbBurst(bp.x, bp.y + 0.1, bp.z, 14, 1.2, 1.1);
        // a shattered slice keeps its weight: children inherit the parent's grams by area share
        const kids = e.children || [];
        let sumA = 0; for (const c of kids) sumA += c.area || 0;
        const pw = Number.isFinite(bp.weightG) ? bp.weightG : 0;
        for (const c of kids) {
          c.weightG = sumA > 0 ? pw * ((c.area || 0) / sumA) : 0;
          c.isReal = false; c.landNotified = true;
        }
        // the shattered parent is gone: detach and dispose its holder right away
        if (bp.holder) { stage.remove(bp.holder); bp.holder = null; }
      }
    }
    ensureFractureHolders();
    // drop bodies removed by fracture from state.bodies render list (and their holders)
    dropRemovedBodies();
    syncBodies();

    // live three-scale readouts: grams + piece counts per pan, LCD refreshed on change (≥0.5 g)
    measureScales();
    if (state.nextAfterLand != null) {
      const landed = state.nextAfterLand; state.nextAfterLand = null;
      setNextScale(pickLightestScale(landed), { flash: true });
    }
    for (let i = 0; i < PAN_COUNT; i++) {
      const tot = state.scaleTotals[i];
      if (state.lcdWeight[i] < 0 || Math.abs(tot - state.lcdWeight[i]) >= 0.5) {
        state.lcdWeight[i] = tot;
        state.lcdDrawn[i] = Math.round(tot);
        scaleUnits[i].drawLcd(tot);
      }
    }

    // NOTE: no automatic result popup here — the user finishes weighing only by tapping the
    // dedicated 「다 올렸어요」 button (finishPlating).
  }

  crumbs.update(dt);
  if (state.rotateMode) controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ debug / test API
window.__CAKE__ = {
  state,
  drag,
  scene, camera,
  api: {
    loadCake, cakeIds: () => CAKES.map((c) => c.id), loadCakeById: (id) => { const i = CAKES.findIndex((c) => c.id === id); if (i >= 0) loadCake(i); }, startPlating, finishPlating, nextCake, knife: (v) => { knife.group.visible = v; }, setView: (px, py, pz, tx, ty, tz) => { camera.position.set(px, py, pz); controls.target.set(tx, ty, tz); camera.lookAt(tx, ty, tz); controls.update(); },
    worldToScreen, cakeTop, planeHit, setCutTimeScale: (v) => { state.cutTimeScale = Math.max(0.05, Math.min(2, Number(v) || 1)); },
    getCut: () => {
      const c = state.cutAnim;
      if (!c) return null;
      const pose = cutPose(c);
      return { phase: c.phase, t: c.t, drawDur: c.drawDur, totalDur: c.totalDur, progress: c.t / c.totalDur, gap: cutPart(c), pose: { x: pose.x, y: pose.y, z: pose.z, tilt: pose.tilt, roll: pose.roll }, knifeY: knife.group.position.y };
    },
    stageInfo: () => ({
      phase: state.phase,
      holders: stage.size,
      holdersInScene: scene.children.filter((o) => o.userData && o.userData.platingHolder).length,
      sceneChildren: scene.children.length,
      baselineChildren: stageBaseline,
      crumbs: crumbs.items.length,
      bodies: state.bodies.length,
      simBodies: state.sim ? state.sim.bodies.length : 0,
      pieceGroupsOnRoot: state.cake ? state.cake.root.children.length : 0,
      pieces: state.cake ? state.cake.pieces.length : 0,
      cakeIndex: state.cakeIndex,
    }),
    diag: () => ({ frames: state.frameCount, contextLost: state.contextLost, contextRestored: state.contextRestored, programs: renderer.info.programs ? renderer.info.programs.length : -1, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, bodies: state.bodies.length, crumbs: crumbs.items.length }),
    getBodies: () => state.sim ? state.sim.bodies.map((b) => ({ id: b.id, tag: b.tag, weightG: b.weightG || 0, x: b.x, y: b.y, z: b.z, resting: b.resting, held: b.held, squash: b.squash, squashRest: b.squashRest, area: b.area, holder: !!b.holder, staging: !!b.staging, sp: Math.hypot(b.vx, b.vy, b.vz), nps: !!b.noPileSupport })) : [],
    getPieces: () => state.cake ? state.cake.pieces.map((p) => ({ id: p.id, cx: p.cx + p.dx + (p.kx || 0), cz: p.cz + p.dz + (p.kz || 0), area: p.area, n: p.poly.length, decor: p.decor.length, weightG: p.weightG || 0, kx: p.kx || 0, kz: p.kz || 0, kvx: p.kvx || 0, kvz: p.kvz || 0, tilt: p.tilt || 0, tiltLift: p.tiltLift || 0, tipped: !!p.tipped })) : [],
    getAim: () => {
      const a = drag.aim;
      return {
        dragging: drag.active, mode: drag.mode, movedPx: drag.movedPx,
        active: !!(a && a.active), ux: a ? a.ux : 0, uz: a ? a.uz : 0, yaw: a ? a.yaw : null,
        px: a ? a.px : null, pz: a ? a.pz : null,
        anchor: a && a.anchor ? a.anchor.slice() : null,
        entry: a && a.entry ? a.entry.slice() : null, exit: a && a.exit ? a.exit.slice() : null,
        chordLen: a && a.chord ? a.chord.len : 0,
        knifeYaw: state.knifeYaw, guideVisible: aimGuide.group.visible, centerDotVisible: aimGuide.centerGroup.visible,
      };
    },
    getView: () => ({
      view: state.view, rotateMode: state.rotateMode, tweening: !!state.camTween, elevationDeg: cameraElevationDeg(),
      pos: camera.position.toArray(), target: controls.target.toArray(),
      activePreset: state.rotateMode ? 'free' : state.view,
    }),
    setView: (v, opts) => setView(v, opts || { animate: true }),
    setTargetN: (n) => { if (isValidTarget(n)) { state.targetN = Number(n); updateMission(); } return state.targetN; },
    getMission: () => ({
      targetN: state.targetN,
      labelTarget: els.missionTarget.textContent, labelCount: els.missionCount.textContent,
      count: state.phase === 'plating' ? state.scalePlaced : (state.cake ? state.cake.pieces.length : 0),
    }),
    getScale: () => ({
      totals: state.scaleTotals.slice(),
      counts: state.scaleCounts.slice(),
      lcdDrawn: state.lcdDrawn.slice(),
      total: state.onScaleTotal, placed: state.scalePlaced, totalPieces: state.totalPieces,
      nextScale: state.nextScale, hoverPan: state.hoverPan,
      scaleVisible: scaleUnits.every((u) => u.group.visible),
      scalesVisible: scaleUnits.map((u) => u.group.visible),
      scalePos: PANS.map((p) => ({ x: p.x, z: p.z, innerR: p.innerR, outerR: p.outerR, floorY: p.floorY })),
      weightInfo: state.weightInfo ? { totalWeight: state.weightInfo.totalWeight, pieceWeights: state.weightInfo.pieceWeights.slice(), idealWeight: state.weightInfo.idealWeight } : null,
      pieceResults: state.pieceResults.map((p) => ({ ...p })),
      accuracy: state.accuracy ? { ...state.accuracy } : null,
      liveResult: state.weightInfo ? computeThreeScaleResult(state.scaleTotals, state.weightInfo.totalWeight) : null,
      lastChip: state.lastLandChip,
      nextChip: els.nextChip ? { hidden: els.nextChip.hidden, text: els.nextChip.textContent.replace(/\s+/g, ' ').trim() } : null,
    }),
    getKnock: () => ({ tipped: state.knockTipped || 0, slides: state.knockSlides || 0, last: state.lastKnock || null, calls: state.swipeCalls || 0 }),
    // v1.2.1: knife knock is disabled — the test helper never moves a slice any more.
    knockAt: () => 'none',
    sliceWorld: (ax, az, bx, bz) => state.cake.slice(ax, az, bx, bz),
    screenPointOnPlane: (sx, sy, y) => {
      ndc.x = sx; ndc.y = sy; raycaster.setFromCamera(ndc, camera);
      const p = planeHit(y); return { x: p.x, z: p.z };
    },
    dbgProject: (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(camera); const r = canvas.getBoundingClientRect(); return { ndc: [v.x, v.y, v.z], rect: [r.left, r.top, r.width, r.height], inner: [window.innerWidth, window.innerHeight], mwi: Array.from(camera.matrixWorldInverse.elements), mw: Array.from(camera.matrixWorld.elements) }; },
    cameraInfo: () => ({ pos: camera.position.toArray(), rot: camera.rotation.toArray(), fov: camera.fov, aspect: camera.aspect, zoom: camera.zoom, near: camera.near, far: camera.far, target: controls.target.toArray(), el: [camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]] }),
    stats: () => { const s = state.sim ? state.sim.summary() : null; return { phase: state.phase, pieces: state.cutPiecesCount, totalPieces: state.totalPieces, ...(s || {}) }; },
    dropAt: (bodyId, x, z, height = 0.5) => {
      // teleport-hold & drop for tests
      const sim = state.sim; const b = sim.bodies.find((q) => q.id === bodyId); if (!b) return false;
      sim.hold(b); b.staging = null; b.x = x; b.z = z; b.y = PANS[0].floorY + height; b.q = qYaw(0);
      sim.moveHeld(b, x, b.y, z, 1); b.vx = 0; b.vy = 0; b.vz = 0;
      sim.release(b); state.droppedAny = true; return true;
    },
    dropOnScale: (bodyId, panIdx, dx = 0, dz = 0, height = 0.45, yawJitter = 0) => {
      // teleport a piece above one specific pan and release it (physics still lands it)
      const sim = state.sim; const b = sim.bodies.find((q) => q.id === bodyId); if (!b) return false;
      const pan = PANS[panIdx]; if (!pan) return false;
      sim.hold(b); b.staging = null;
      b.x = pan.x + dx; b.z = pan.z + dz; b.y = pan.floorY + height;
      b.q = qYaw(preferredYaw(b.poly, yawJitter));
      sim.moveHeld(b, b.x, b.y, b.z, 1); b.vx = 0; b.vy = 0; b.vz = 0;
      sim.release(b); state.droppedAny = true; return true;
    },
    setNextScale: (i) => { setNextScale(i, { flash: true }); return state.nextScale; },
    getGrab: () => ({ active: !!state.grabbed, hoverY: grab.hoverY, offX: grab.offX, offZ: grab.offZ, moved: grab.moved, hoverPan: state.hoverPan }),
    pickDebug: (clientX, clientY) => {
      setNdcFromEvent({ clientX, clientY });
      const list = pickCache || collectBodyMeshes();
      const hits = raycaster.intersectObjects(list, false);
      return { cache: list.length, meshes: collectBodyMeshes().length, hits: hits.slice(0, 5).map((h) => ({ id: h.object.userData.bodyId, d: +h.distance.toFixed(2), pt: [+h.point.x.toFixed(2), +h.point.y.toFixed(2), +h.point.z.toFixed(2)] })) };
    },
    getStaging: () => state.sim ? state.sim.bodies.filter((b) => b.staging === null || b.staging === undefined).map((b) => ({ id: b.id, tag: b.tag, weightG: b.weightG, x: b.x, y: b.y, z: b.z, resting: b.resting, held: b.held, isReal: !!b.isReal })) : [],
  },
};

// ------------------------------------------------------------------ boot
buildCatalog();
frameCamera();
updateViewBar();
loadCake(0);
const stageBaseline = scene.children.length; // scene children with a clean stage (no holders/leftovers)
const params = new URLSearchParams(location.search);
if (params.get('cake')) {
  const idx = CAKES.findIndex((c) => c.id === params.get('cake'));
  if (idx >= 0) loadCake(idx);
}
requestAnimationFrame(tick);
setTimeout(() => els.loading.classList.add('hide'), 260);
window.__CAKE_READY__ = true;
