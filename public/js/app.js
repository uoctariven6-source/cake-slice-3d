// 3D Cake Slicing — main app: scene wiring, tactile knife input & free-angle aiming,
// irregular slicing, N-equal-share mission, 3D digital scale weighing, viewpoint switcher,
// catalog drawer, accuracy result sheet & lightweight stats recording.
import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { CAKES, CAKE_COUNT } from './cakes50.js';
import { createCake } from './cakemodel.js';
import { createKnife } from './knife.js';
import {
  buildEnvironment, buildStudioEnvironment, buildTable, buildBoard, buildScale, buildAimGuide, buildContactShadow, buildDoily, CrumbField,
  BOARD_TOP, BOARD, BOWL,
} from './scene.js';
import { CakeAudio } from './audio.js';
import { PlatingSim, qYaw, qMul, qNorm, qSlerp, qFromAxisAngle } from './physics-core.js';
import { centroid, mulberry32, pointInPoly } from './geom2d.js';
import { createCut, stepCut, cutPose, cutPart, CUT_TIMING } from './slicing.js';
import { StageRegistry } from './stage.js';
import {
  randomTargetN, isValidTarget, computePieceWeights, computeAccuracy, formatGrams, formatPct,
} from './scale.js';
import { AIM, screenDirToGround, anchoredDir, computeAim } from './aim.js';
import { KNOCK, bladeTouches, applyKnock } from './knock.js';

const $ = (id) => document.getElementById(id);
const canvas = $('gl');
const els = {
  cakeNo: $('cakeNo'), cakeName: $('cakeName'), cakeTags: $('cakeTags'),
  btnRotate: $('btnRotate'), btnMute: $('btnMute'), icoOn: $('icoSoundOn'), icoOff: $('icoSoundOff'),
  hint: $('hint'), btnCatalog: $('btnCatalog'), btnDone: $('btnDone'), btnFinish: $('btnFinish'),
  drawer: $('catalogDrawer'), scrim: $('drawerScrim'), grid: $('catalogGrid'), btnCloseCatalog: $('btnCloseCatalog'),
  sheet: $('summarySheet'), btnNext: $('btnNext'), btnRetry: $('btnRetry'), loading: $('loading'),
  missionTarget: $('missionTarget'), missionCount: $('missionCount'), landChip: $('landChip'),
  viewTilt: $('viewTilt'), viewTop: $('viewTop'), viewSide: $('viewSide'), viewFree: $('viewFree'),
  resultLabel: $('resultLabel'), resultPct: $('resultPct'), resultMismatch: $('resultMismatch'),
  idealLabel: $('idealLabel'), resultBars: $('resultBars'), resultFoot: $('resultFoot'),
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
  // three re-uploads its own textures/geometries; the PMREM studio environment must be rebuilt
  state.contextRestored++;
  try {
    const old = scene.environment;
    scene.environment = buildStudioEnvironment(renderer);
    scene.environmentIntensity = 0.4;
    if (old && old.dispose) old.dispose();
  } catch (_) {}
  console.warn('[gl] context restored');
});
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
const CAM_TARGET = new THREE.Vector3(0, 0.72, 0.18);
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
const scaleUnit = buildScale(scene);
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
  targetN: 4,        // mission: random 2..8 per fresh cake, fixed on retry
  weightInfo: null,  // { totalWeight, pieceWeights, idealWeight }
  accuracy: null,    // snapshot computed when plating starts
  pieceResults: [],  // [{ id, index, weight }]
  pieceIndexById: null,
  scalePlaced: 0,    // distinct pieces currently on the scale pan
  onScaleTotal: 0,   // live grams on the pan
  lcdWeight: -1,     // last value drawn on the scale LCD
  lcdDrawn: null,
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
  // slightly wider frame in the weighing stage so every staging slice around the scale stays on screen
  if (state.phase === 'plating') dist *= 1.45;
  const el = preset.el * Math.PI / 180;
  const target = CAM_TARGET.clone();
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
  if (state.rotateMode) { state.rotateMode = false; controls.enabled = false; controls.target.copy(CAM_TARGET); }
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
    controls.target.copy(CAM_TARGET);
    controls.update();
    if (drag.active) cancelAimDrag();
    showHint('드래그로 시점을 돌려 보세요 · 다시 누르면 자르기');
  } else {
    controls.target.copy(CAM_TARGET);
    setView(state.view, { animate: true });
    showHint(state.phase === 'plating' ? '조각을 저울 위로 올리세요' : '케이크를 그어 자르세요', 2600);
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
  state.lcdWeight = -1;
  state.lcdDrawn = null;
  state.lastResult = null;
  state.knockTipped = 0; state.knockSlides = 0; state.lastKnock = null;
  state.bladePrev.valid = false;
  lastStats = null;
  pickCache = null;
  // 4. crumbs / particles
  crumbs.clear();
  // 5. reset stage props (scale tween, knife pose)
  scaleTween.active = false; scaleTween.t = 0;
  scaleUnit.group.visible = false; scaleUnit.shadow.visible = false;
  scaleUnit.group.scale.setScalar(1); scaleUnit.group.position.set(BOWL.x, BOWL.baseY, BOWL.z);
  scaleUnit.drawLcd(0);
  hideLandChip();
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
  // Mission: every fresh cake gets a random n (2..8). Retrying the same cake keeps its n.
  if (!opts.keepTarget || !isValidTarget(state.targetN)) {
    state.targetN = randomTargetN(Math.random, opts.keepTarget ? null : (isValidTarget(state.targetN) ? state.targetN : null));
  }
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

// Compact mission line: 「목표 N등분」 + live 「현재 M / N조각」
function updateMission() {
  const n = state.targetN || 4;
  els.missionTarget.textContent = `목표 ${n}등분`;
  const m = state.phase === 'plating' ? (state.scalePlaced || 0) : (state.cake ? state.cake.pieces.length : 1);
  els.missionCount.textContent = `현재 ${m} / ${n}조각`;
  els.missionCount.classList.toggle('done', m === n);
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

// Accuracy result sheet — ONLY shown after the user taps 「다 올렸어요」.
function showResult() {
  const acc = state.accuracy;
  if (!acc) return;
  const pieces = state.pieceResults;
  els.resultLabel.textContent = `목표 ${acc.targetN}등분 일치율`;
  els.resultPct.textContent = formatPct(acc.accuracyPct);
  if (!acc.countMatch) {
    els.resultMismatch.hidden = false;
    els.resultMismatch.textContent = `목표 ${acc.targetN}조각 / 실제 ${acc.actualN}조각`;
  } else {
    els.resultMismatch.hidden = true; els.resultMismatch.textContent = '';
  }
  els.idealLabel.textContent = `이상적 무게 ${formatGrams(acc.idealWeight)}`;
  const maxW = Math.max(acc.idealWeight * 1.25, ...pieces.map((p) => p.weight), 1);
  const tgtPct = Math.max(0, Math.min(100, (acc.idealWeight / maxW) * 100));
  els.resultBars.innerHTML = '';
  pieces.forEach((p, i) => {
    const row = document.createElement('div');
    row.className = 'wt-row' + (p.weight > acc.idealWeight * 1.005 ? ' over' : '');
    row.dataset.piece = String(i + 1);
    row.dataset.grams = String(Math.round(p.weight));
    const fillPct = Math.max(3, Math.min(100, (p.weight / maxW) * 100));
    row.innerHTML = `<span class="wt-name">조각 ${i + 1}</span>` +
      `<div class="wt-track"><div class="wt-fill" style="width:${fillPct.toFixed(1)}%"></div><div class="wt-target" style="left:${tgtPct.toFixed(1)}%"></div></div>` +
      `<span class="wt-val">${formatGrams(p.weight)}</span>`;
    els.resultBars.appendChild(row);
  });
  const lr = state.lastResult || { spilled: 0, broken: 0 };
  els.resultFoot.textContent = `총 ${formatGrams(acc.totalWeight)} · 넘침 ${lr.spilled}개 · 부서짐 ${lr.broken}개`;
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
function updateAim(e, p) {
  if (!state.cake) return;
  drag.movedPx = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
  // dead zone: < 8px is a tap, or the finger pulled back to cancel → release does nothing
  if (drag.movedPx < AIM.deadZonePx) {
    drag.aim = null; drag.dir = null;
    aimGuide.hideAim();
    return;
  }
  let dir = null;
  if (drag.mode === 'diameter') {
    // started on the board / outside the cake: the cut is a diameter through the cake centre,
    // rotated by the swipe gesture direction (stable & jitter-free in every camera preset)
    dir = screenDirToGround(e.clientX - drag.startClientX, e.clientY - drag.startClientY, groundBasis());
  } else {
    // started on the cake: free-angle cut pivoting around that exact point
    dir = anchoredDir(drag.anchorX, drag.anchorZ, p.x, p.z, 0.04) || drag.dir;
  }
  if (!dir) { drag.aim = null; aimGuide.hideAim(); return; }
  drag.dir = dir;
  const aim = computeAim({ mode: drag.mode, anchor: [drag.anchorX, drag.anchorZ], dir, center: [0, 0], polygons: cakePolygons() });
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

// Swinging the blade across already-cut slices knocks them: slow → slide, fast → topple.
function applyBladeSwipe(px, pz, vx, vz, dt) {
  state.swipeCalls = (state.swipeCalls || 0) + 1;
  if (!state.cake || state.cake.pieces.length < 2 || state.cutAnim || state.rotateMode) return;
  const v = Math.hypot(vx, vz);
  if (!Number.isFinite(v) || v < KNOCK.hitMinSpeed) return;
  const dx = vx / v, dz = vz / v;
  // sample points along the blade edge (local +X follows knife yaw)
  const bx = Math.cos(state.knifeYaw), bz = -Math.sin(state.knifeYaw);
  const samples = [-0.3, 0.05, 0.42];
  const pieces = state.cake.pieces;
  const polys = cakePolygons();
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const poly = polys[i];
    let touched = false;
    for (const s of samples) {
      if (bladeTouches(poly, px + bx * s, pz + bz * s, KNOCK.bladeRadius)) { touched = true; break; }
    }
    if (!touched) continue;
    const cx = p.cx + (p.dx || 0) + (p.kx || 0), cz = p.cz + (p.dz || 0) + (p.kz || 0);
    if ((cx - px) * dx + (cz - pz) * dz < -0.12) continue; // blade is moving away from the slice
    const out = applyKnock(p, dx, dz, Math.min(12, v), p.poly);
    if (out === 'tip') {
      state.knockTipped = (state.knockTipped || 0) + 1; state.lastKnock = 'tip';
      audio.dropCake(0.85); audio.tapWood(0.35);
      crumbBurst(cx, cakeTop() + 0.08, cz, 9, 0.9, 0.8);
    } else if (out === 'slide') {
      state.knockSlides = (state.knockSlides || 0) + 1; state.lastKnock = 'slide';
      audio.dropCake(0.3);
      crumbBurst(cx, cakeTop() - 0.02, cz, 3, 0.5, 0.4);
    }
  }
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
    // start anywhere on the board: on the cake → free-angle pivot; outside → centre diameter
    drag.mode = pointOnCake(hit.x, hit.z) ? 'free' : 'diameter';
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
      // knife-swipe knock: measured per pointer event (frame-rate independent) — a slow touch
      // slides an already-cut slice, a fast swipe topples it
      if (state.cake.pieces.length >= 2 && !state.rotateMode) {
        const nowT = performance.now();
        if (drag.lastMoveT) {
          const dtm = (nowT - drag.lastMoveT) / 1000;
          if (dtm > 0.003) {
            const vx = (p.x - drag.lastMoveX) / dtm, vz = (p.z - drag.lastMoveZ) / dtm;
            applyBladeSwipe(p.x, p.z, vx, vz, Math.min(0.05, dtm));
          }
        }
        drag.lastMoveT = nowT; drag.lastMoveX = p.x; drag.lastMoveZ = p.z;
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

// ------------------------------------------------------------------ plating stage
function startPlating() {
  if (state.phase !== 'slicing' || !state.cake || state.cake.totalCuts < 1 || state.cutAnim) return;
  const cake = state.cake;
  state.phase = 'plating';
  drag.active = false; drag.aim = null;
  aimGuide.hideAim(); aimGuide.setCenter(false);
  if (!state.rotateMode) setView(state.view, { animate: true }); // widen the frame for the scale stage
  knife.group.visible = false;
  cakeShadow.visible = false;
  doily.visible = false;
  els.btnDone.disabled = true; els.btnDone.hidden = true;
  els.btnFinish.hidden = false;
  audio.transition(); audio.tapWood(0.5);
  // 3D digital kitchen scale pops in on the board
  scaleUnit.group.visible = true; scaleUnit.shadow.visible = true;
  scaleTween.t = 0; scaleTween.active = true;
  state.lcdWeight = -1; state.scalePlaced = 0; state.onScaleTotal = 0;
  scaleUnit.drawLcd(0);
  showHint('조각을 저울 위에 올려 보세요', 5200);

  // Equal-share accuracy snapshot: weights come from the real polygon areas (unaffected by tilt/slide)
  const info = refreshWeights();
  const weights = info ? info.pieceWeights.slice() : [];
  state.accuracy = computeAccuracy(weights, state.targetN);
  state.pieceResults = cake.pieces.map((p, i) => ({ id: p.id, index: i + 1, weight: weights[i] || 0 }));
  state.pieceIndexById = new Map(state.pieceResults.map((r) => [r.id, r.index]));

  const sim = new PlatingSim({
    bowl: { x: BOWL.x, z: BOWL.z, innerR: BOWL.innerR, outerR: BOWL.outerR, rimTop: BOWL.rimTop, floorY: BOWL.floorY },
    tableY: BOARD_TOP, gravity: 15, breakSpeed: 3.8, seed: 1000 + state.cakeIndex,
  });
  state.sim = sim;
  const pieces = cake.pieces.slice();
  const n = pieces.length;
  state.bodies = [];
  state.summaryShown = false; state.allRestTimer = 0;
  const stageRng = mulberry32(777 + state.cakeIndex);
  // staging ring: clamp to the frame width of the (widened) weighing view, keep around the scale
  const fr = computeFraming(state.view);
  const frDist = fr.pos.distanceTo(fr.target);
  const visHalfW = frDist * Math.tan((fr.fov * Math.PI / 180) / 2) * (window.innerWidth / Math.max(1, window.innerHeight));
  const stageRx = Math.max(1.52, Math.min(1.95, visHalfW - 0.46));
  const stageRz = Math.max(1.45, Math.min(1.88, stageRx * 0.98));
  for (let i = 0; i < n; i++) {
    const piece = pieces[i];
    // start from the slice's current (possibly pushed / toppled) board position
    const kx = piece.kx || 0, kz = piece.kz || 0;
    const absPoly = cake.pieceAbsPoly(piece).map((p) => [p[0] + piece.dx + kx, p[1] + piece.dz + kz]);
    const c = centroid(absPoly);
    const body = sim.addBody({ poly: absPoly, h: cake.H, x: c[0], z: c[1], y: BOARD_TOP + 0.001, q: qYaw(piece.rotY), tag: piece.id });
    body.weightG = weights[i] || 0;
    body.isReal = true;
    body.landNotified = false;
    // staging slot on an ellipse around the scale, sized to stay inside the visible frame
    const ang = (i / n) * Math.PI * 2 + 0.35;
    let sx = BOWL.x + Math.cos(ang) * stageRx, sz = BOWL.z + Math.sin(ang) * stageRz;
    // holder (piece stands upright again when laid out around the scale)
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
    body.staging = { fx: body.x, fz: body.z, fy: body.y, tx: sx, tz: sz, ty: BOARD_TOP + 0.001, t: -i * 0.018, dur: 0.42, q0: body.q, q1: qYaw(stageRng() * 6.28) };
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

function collectBodyMeshes() {
  const list = [];
  for (const b of state.bodies) if (b.holder) b.holder.traverse((o) => { if (o.isMesh) { o.userData.bodyId = b.id; list.push(o); } });
  return list;
}
let pickCache = null;
function tryPlatingGrab(e) {
  if (!state.sim) return;
  setNdcFromEvent(e);
  if (!pickCache) pickCache = collectBodyMeshes();
  const hits = raycaster.intersectObjects(pickCache, false);
  let body = null, hitPoint = null;
  for (const h of hits) {
    const id = h.object.userData.bodyId;
    const b = state.sim.bodies.find((x) => x.id === id);
    if (b) { body = b; hitPoint = h.point; break; }
  }
  if (!body) return;
  // finish any pending tap-drop first so nothing is left hanging in the air
  if (state.autoDrop) {
    const a = state.autoDrop; state.autoDrop = null;
    a.body.x = a.tx; a.body.y = a.ty; a.body.z = a.tz;
    a.body.vx = 0; a.body.vy = -1.0; a.body.vz = 0;
    state.sim.release(a.body);
    state.droppedAny = true;
  }
  if (body.staging && body.staging.t < body.staging.dur) { body.staging.t = body.staging.dur; body.x = body.staging.tx; body.z = body.staging.tz; body.y = body.staging.ty; body.q = body.staging.q1; }
  state.sim.hold(body);
  state.grabbed = body;
  grab.px = e.clientX; grab.py = e.clientY; grab.moved = 0;
  grab.offX = body.x - (planeHit(BOWL.rimTop + 0.86).x);
  grab.offZ = body.z - (planeHit(BOWL.rimTop + 0.86).z);
  let maxTop = BOWL.rimTop;
  for (const x of state.sim.bodies) { if (x === body || x.removed || !x.holder || x.held) continue; if (Math.hypot(x.x - BOWL.x, x.z - BOWL.z) > BOWL.innerR + 0.05) continue; maxTop = Math.min(BOWL.rimTop + 1.4, Math.max(maxTop, x.y + x.h * x.squash)); }
  grab.hoverY = Math.max(BOWL.rimTop + 0.8, maxTop + 0.5);
  grab.lastT = 0;
  body.y = Math.max(body.y, grab.hoverY - 0.15);
  state.autoDrop = null;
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
  // keep the carried piece within reach of the dish
  const dr = Math.hypot(tx - BOWL.x, tz - BOWL.z);
  if (dr > 3.0) { tx = BOWL.x + (tx - BOWL.x) * 3.0 / dr; tz = BOWL.z + (tz - BOWL.z) * 3.0 / dr; }
  const now = performance.now();
  const dt = Math.max(1 / 120, Math.min(1 / 24, (now - (grab.lastT || now - 16)) / 1000));
  grab.lastT = now;
  const nx = b.x + (tx - b.x) * 0.6, nz = b.z + (tz - b.z) * 0.6;
  state.sim.moveHeld(b, nx, grab.hoverY, nz, dt);
  // gentle turn while carried
  b.q = qNorm(qMul(qYaw(0.8 * dt), b.q));
}
function releasePlatingGrab(e) {
  const b = state.grabbed; if (!b) return;
  const sim = state.sim;
  state.grabbed = null;
  state.droppedAny = true;
  if (grab.moved < 8) {
    // tap → gentle auto-drop onto the roomiest free spot on the pan (spreads pieces, no tower)
    const spot = findDropSpot(b);
    state.autoDrop = {
      body: b, t: 0, dur: 0.32,
      fx: b.x, fy: b.y, fz: b.z,
      tx: spot.tx, tz: spot.tz, ty: Math.max(BOWL.rimTop + 0.36, spot.ty + 0.34),
      qFrom: b.q, qTo: spot.q,
    };
  } else {
    // gentle hand-throw: keep only a soft sideways drift
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 1.6) { b.vx *= 1.6 / sp; b.vz *= 1.6 / sp; }
    if (b.vy > 0.5) b.vy = 0.5;
    sim.release(b);
    b.resting = false;
  }
}

// Choose the calmest free landing spot on the scale pan for a tap-dropped piece: prefer the
// lowest pile layer, spread around the pan (avoids stacking every slice into one tall tower).
function findDropSpot(b) {
  const sim = state.sim; if (!sim) return { tx: BOWL.x, tz: BOWL.z, ty: BOWL.floorY, q: qYaw(0) };
  const margin = 0.08 + (b.rMax || 0.5) * 0.42;
  const R = Math.max(0.12, BOWL.innerR - margin);
  const savedX = b.x, savedZ = b.z, savedQ = b.q;
  let best = null;
  const rings = [0, 0.55, 1.0];
  for (let ri = 0; ri < rings.length; ri++) {
    const rad = R * rings[ri];
    const cnt = ri === 0 ? 1 : 8;
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2 + ri * 0.39 + (b.id || 1) * 1.31;
      const tx = BOWL.x + Math.cos(a) * rad, tz = BOWL.z + Math.sin(a) * rad;
      const tq = qYaw(a + 0.7);
      b.x = tx; b.z = tz; b.q = tq;
      let top = BOWL.floorY;
      for (const o of sim.bodies) {
        if (o === b || o.removed || o.held) continue;
        if (Math.abs(o.x - tx) > 2.2 || Math.abs(o.z - tz) > 2.2) continue;
        if (sim.overlapRatio(b, o) >= 0.14) top = Math.max(top, o.y + o.h * o.squash);
      }
      const score = top * 10 + rad * 0.06;
      if (!best || score < best.score - 1e-6) best = { tx, tz, ty: top, score, q: tq };
    }
  }
  b.x = savedX; b.z = savedZ; b.q = savedQ;
  return best || { tx: BOWL.x, tz: BOWL.z, ty: BOWL.floorY, q: qYaw(0) };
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
  const sum = sim.summary();
  lastStats = { pieces: state.totalPieces, spilled: sum.spilled, broken: sim.stats.broken };
  state.lastResult = lastStats;
  if (!state.accuracy) {
    state.accuracy = computeAccuracy(state.pieceResults.map((p) => p.weight), state.targetN);
  }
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
// Retry the SAME cake with the SAME target n — beat your own equal-share score.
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

  // ---- plating update
  if (state.phase === 'plating' && state.sim) {
    const sim = state.sim;
    if (scaleTween.active) {
      scaleTween.t += dt / 0.34;
      const p = Math.min(1, scaleTween.t);
      const e = 1 - Math.pow(1 - p, 3);
      scaleUnit.group.scale.setScalar(0.78 + 0.22 * e);
      scaleUnit.group.position.y = BOWL.baseY + 0.32 * (1 - e);
      if (p >= 1) { scaleTween.active = false; scaleUnit.group.scale.setScalar(1); scaleUnit.group.position.y = BOWL.baseY; }
    }
    // auto-drop tween (tap-to-drop)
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
        sim.release(a.body);
        state.autoDrop = null;
      }
    }
    // staging tween for freshly laid out pieces
    for (const b of sim.bodies) {
      if (!b.staging) continue;
      b.staging.t += dt;
      if (b.staging.t < 0) continue;
      const p = Math.min(1, b.staging.t / b.staging.dur);
      const e = 1 - Math.pow(1 - p, 3);
      b.x = b.staging.fx + (b.staging.tx - b.staging.fx) * e;
      b.z = b.staging.fz + (b.staging.tz - b.staging.fz) * e;
      // little hop while sliding
      b.y = b.staging.fy + (b.staging.ty - b.staging.fy) * e + Math.sin(p * Math.PI) * 0.12;
      b.q = qSlerp(b.staging.q0, b.staging.q1, e);
      if (p >= 1) { b.x = b.staging.tx; b.z = b.staging.tz; b.y = b.staging.ty; b.q = b.staging.q1; b.staging = null; b.resting = true; b.vx = b.vy = b.vz = 0; }
    }
    const ev = sim.step(dt);
    for (const e of ev) {
      if (e.type === 'impact') {
        const s = Math.min(1.5, e.speed * 0.24);
        if (e.surface === 'rim') { audio.clink(0.7 + s * 0.4); audio.dropCake(0.4 + s * 0.4); }
        else if (e.surface === 'bowl') { audio.dropCake(0.7 + s * 0.5); if (e.speed > 1.6) audio.clink(0.3); }
        else audio.dropCake(0.35 + s * 0.4);
        // first landing on the scale pan → quiet live readout chip 「조각 #2 · 152g」 (never a popup)
        const lb = e.body;
        if (lb && lb.isReal && !lb.landNotified && lb.tag != null) {
          const ld = Math.hypot(lb.x - BOWL.x, lb.z - BOWL.z);
          if (ld < BOWL.innerR && lb.y < BOWL.floorY + 0.9) {
            lb.landNotified = true;
            const idx = state.pieceIndexById ? state.pieceIndexById.get(lb.tag) : null;
            if (idx) showLandChip(`조각 ${idx} · ${formatGrams(lb.weightG)}`);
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

    // live digital scale readout: total grams + placed piece count
    {
      let total = 0; const ids = new Set();
      for (const b of sim.bodies) {
        if (b.removed || b.held) continue;
        const d = Math.hypot(b.x - BOWL.x, b.z - BOWL.z);
        if (d > BOWL.innerR + 0.02) continue;
        if (b.y < BOWL.floorY - 0.04 || b.y > BOWL.floorY + 0.9) continue;
        total += b.weightG || 0;
        if (b.tag != null) ids.add(b.tag);
      }
      state.onScaleTotal = total;
      if (ids.size !== state.scalePlaced) { state.scalePlaced = ids.size; updateMission(); }
      if (state.lcdWeight < 0 || Math.abs(total - state.lcdWeight) >= 0.5) {
        state.lcdWeight = total;
        state.lcdDrawn = Math.round(total);
        scaleUnit.drawLcd(total);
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
    getBodies: () => state.sim ? state.sim.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, resting: b.resting, held: b.held, squash: b.squash, squashRest: b.squashRest, area: b.area, holder: !!b.holder, staging: !!b.staging, sp: Math.hypot(b.vx, b.vy, b.vz), nps: !!b.noPileSupport })) : [],
    getPieces: () => state.cake ? state.cake.pieces.map((p) => ({ id: p.id, cx: p.cx + p.dx + (p.kx || 0), cz: p.cz + p.dz + (p.kz || 0), area: p.area, n: p.poly.length, decor: p.decor.length, weightG: p.weightG || 0, kx: p.kx || 0, kz: p.kz || 0, kvx: p.kvx || 0, kvz: p.kvz || 0, tilt: p.tilt || 0, tiltLift: p.tiltLift || 0, tipped: !!p.tipped })) : [],
    getAim: () => {
      const a = drag.aim;
      return {
        dragging: drag.active, mode: drag.mode, movedPx: drag.movedPx,
        active: !!(a && a.active), ux: a ? a.ux : 0, uz: a ? a.uz : 0, yaw: a ? a.yaw : null,
        px: a ? a.px : null, pz: a ? a.pz : null,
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
      total: state.onScaleTotal, lcdDrawn: state.lcdDrawn, placed: state.scalePlaced,
      onScalePieces: state.pieceIndexById ? [...state.pieceIndexById.keys()].filter((id) => state.sim && state.sim.bodies.some((b) => b.tag === id && !b.removed && !b.held && Math.hypot(b.x - BOWL.x, b.z - BOWL.z) <= BOWL.innerR + 0.02 && b.y >= BOWL.floorY - 0.04 && b.y <= BOWL.floorY + 0.9)).length : 0,
      weightInfo: state.weightInfo ? { totalWeight: state.weightInfo.totalWeight, pieceWeights: state.weightInfo.pieceWeights.slice(), idealWeight: state.weightInfo.idealWeight } : null,
      pieceResults: state.pieceResults.map((p) => ({ ...p })),
      accuracy: state.accuracy ? { ...state.accuracy } : null,
      lastChip: state.lastLandChip,
      scaleVisible: scaleUnit.group.visible,
    }),
    getKnock: () => ({ tipped: state.knockTipped || 0, slides: state.knockSlides || 0, last: state.lastKnock || null, calls: state.swipeCalls || 0 }),
    // test helper: give the blade a knock impulse on the nearest slice at board point (x,z)
    knockAt: (x, z, dx, dz, speed) => {
      if (!state.cake) return 'none';
      const polys = cakePolygons(); let best = -1, bd = Infinity;
      state.cake.pieces.forEach((p, i) => {
        if (!bladeTouches(polys[i], x, z, KNOCK.bladeRadius)) return;
        const d = Math.hypot(p.cx + p.kx - x, p.cz + p.kz - z);
        if (d < bd) { bd = d; best = i; }
      });
      if (best < 0) return 'none';
      const out = applyKnock(state.cake.pieces[best], dx, dz, speed, state.cake.pieces[best].poly);
      if (out === 'tip') state.knockTipped = (state.knockTipped || 0) + 1;
      if (out === 'slide') state.knockSlides = (state.knockSlides || 0) + 1;
      state.lastKnock = out;
      return out;
    },
    sliceWorld: (ax, az, bx, bz) => state.cake.slice(ax, az, bx, bz),
    screenPointOnPlane: (sx, sy, y) => {
      ndc.x = sx; ndc.y = sy; raycaster.setFromCamera(ndc, camera);
      const p = planeHit(y); return { x: p.x, z: p.z };
    },
    dbgProject: (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(camera); const r = canvas.getBoundingClientRect(); return { ndc: [v.x, v.y, v.z], rect: [r.left, r.top, r.width, r.height], inner: [window.innerWidth, window.innerHeight], mwi: Array.from(camera.matrixWorldInverse.elements), mw: Array.from(camera.matrixWorld.elements) }; },
    cameraInfo: () => ({ pos: camera.position.toArray(), rot: camera.rotation.toArray(), fov: camera.fov, aspect: camera.aspect, zoom: camera.zoom, near: camera.near, far: camera.far, target: controls.target.toArray(), el: [camera.matrixWorld.elements[12], camera.matrixWorld.elements[13], camera.matrixWorld.elements[14]] }),
    stats: () => { const s = state.sim ? state.sim.summary() : null; return { phase: state.phase, pieces: state.cutPiecesCount, totalPieces: state.totalPieces, ...(s || {}) }; },
    dropAt: (bodyId, x, z, height) => {
      // teleport-hold & drop for tests
      const sim = state.sim; const b = sim.bodies.find((q) => q.id === bodyId); if (!b) return false;
      sim.hold(b); b.x = x; b.z = z; b.y = BOWL.rimTop + height; b.q = qYaw(0); sim.moveHeld(b, x, BOWL.rimTop + height, z, 1);
      sim.release(b); state.droppedAny = true; return true;
    },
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
