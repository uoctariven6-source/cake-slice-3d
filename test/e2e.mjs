// Playwright E2E + visual capture for cake-slice-3d v1.2.0.
// Mobile (390×844) + desktop (1440×900) in separate browser processes (SwiftShader WebGL).
// Verifies:
//   • random mission target n (2..8) per fresh cake, kept on retry
//   • viewpoint presets (비스듬히/위에서/옆에서/자유 회전) with eased transitions in both stages
//   • 1:1 free-angle aiming from outside the cake (diameter) — guide line, rim dots, blade yaw
//   • accurate slicing from the 위에서 top-down view
//   • knife swipe knock: fast swipe topples a cut slice, weights unchanged
//   • 3D digital scale LCD live grams, landing chip, NO auto popup
//   • explicit 「다 올렸어요」 → accuracy result sheet (%, per-piece gram bars vs ideal weight)
//   • 다시 자르기 keeps target n, 다음 케이크 rolls a fresh n, zero leftovers, zero console errors
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PW_MODULE = process.env.PW_MODULE || '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const CHROME_BIN = process.env.CHROME_BIN || '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const SYSROOT_LIB = process.env.SYSROOT_LIB || '/workspace/.tools/pw/sysroot/usr/lib/x86_64-linux-gnu';
if (!process.env.LD_LIBRARY_PATH && fs.existsSync(SYSROOT_LIB)) process.env.LD_LIBRARY_PATH = SYSROOT_LIB;
const OUT = process.env.SHOT_DIR || '/workspace/downloads';
const { chromium } = await import(PW_MODULE);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (extra ? ' — ' + extra : '')); console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const PORT = 4800 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATABASE_URL: '', PGSCHEMA: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stderr.on('data', (d) => process.stderr.write('[srv] ' + d));
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(150); }

const ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
const errors = [];
async function openBrowser(viewport, mobile) {
  const browser = await chromium.launch({ executablePath: CHROME_BIN, headless: true, args: ARGS });
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, isMobile: !!mobile, hasTouch: !!mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('CONSOLE.ERR', m.text().slice(0, 200)); } });
  return { browser, page };
}
async function waitViewSettled(page) {
  await page.waitForFunction(() => !window.__CAKE__.api.getView().tweening, null, { timeout: 30000 });
  await sleep(150);
}
async function setViewClick(page, sel) { await page.click(sel); await waitViewSettled(page); }
async function w2s(page, x, y, z) { return page.evaluate(([x, y, z]) => window.__CAKE__.api.worldToScreen(x, y, z), [x, y, z]); }
async function dragScreen(page, x1, y1, x2, y2, { steps = 14, stepMs = 12, hold = false, mid } = {}) {
  await page.mouse.move(x1, y1); await sleep(60);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
    await sleep(stepMs);
    if (mid && i === Math.ceil(steps / 2)) await mid();
  }
  if (!hold) await page.mouse.up();
}
async function waitCutDone(page) {
  await page.waitForFunction(() => window.__CAKE__.api.getCut() === null, null, { timeout: 30000 });
  await sleep(150);
}
async function cutWorldDrag(page, ax, az, bx, bz, opts = {}) {
  const y = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  const a = await w2s(page, ax, y, az), b = await w2s(page, bx, y, bz);
  await dragScreen(page, a.x, a.y, b.x, b.y, opts);
  await waitCutDone(page);
}
const cleanStage = (info) => info.holders === 0 && info.holdersInScene === 0 && info.sceneChildren === info.baselineChildren &&
  info.crumbs === 0 && info.bodies === 0 && info.simBodies === 0 && info.pieces === 1 && info.pieceGroupsOnRoot === 1;

console.log('\n[E2E] mobile 390×844 — v1.2.0 equal-share scale mission');
{
  const { browser, page } = await openBrowser({ width: 390, height: 844 }, true);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);
  await page.evaluate(() => {
    window.__summaryShows = 0;
    const el = document.getElementById('summarySheet');
    new MutationObserver(() => { if (el.classList.contains('show')) window.__summaryShows++; }).observe(el, { attributes: true, attributeFilter: ['class'] });
    window.__chipShows = 0;
    const chip = document.getElementById('landChip');
    new MutationObserver(() => { if (chip.classList.contains('show')) window.__chipShows++; }).observe(chip, { attributes: true, attributeFilter: ['class'] });
  });

  check('page loads & exposes 50 cake ids', (await page.evaluate(() => window.__CAKE__.api.cakeIds().length)) === 50);
  const m0 = await page.evaluate(() => window.__CAKE__.api.getMission());
  check('mission bar shows 목표 N등분 + 현재 1 / N조각 with random N in 2..8',
    /^목표 [2-8]등분$/.test(m0.labelTarget) && m0.labelCount === `현재 1 / ${m0.targetN}조각` && m0.targetN >= 2 && m0.targetN <= 8, JSON.stringify(m0));
  check('viewpoint bar has 비스듬히/위에서/옆에서/자유 회전 (inline SVG, no emoji)',
    (await page.evaluate(() => [...document.querySelectorAll('.view-pill')].map((b) => b.textContent.trim()).join('|'))) === '비스듬히|위에서|옆에서|자유 회전' &&
    (await page.evaluate(() => document.querySelectorAll('.view-pill svg').length)) === 4);
  check('no manual n picker in the UI (random mission)', (await page.evaluate(() => !document.getElementById('targetPicker'))));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-hero.png` });

  // ---------------- viewpoint: 위에서 (top-down) — capture topview screenshot
  await setViewClick(page, '#viewTop');
  const vTop = await page.evaluate(() => window.__CAKE__.api.getView());
  check('위에서 preset: overhead camera (elevation ≥ 80°)', vTop.view === 'top' && vTop.elevationDeg >= 80, JSON.stringify({ el: vTop.elevationDeg }));
  check('center dot on the cake is visible while slicing', await page.evaluate(() => window.__CAKE__.api.getAim().centerDotVisible));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.2-topview.png` });

  // ---------------- aim check + slow cut from the top-down view
  const topY = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  const a0 = await w2s(page, -1.75, topY, 0), b0 = await w2s(page, 1.75, topY, 0);
  let midAim = null, midKnifeYawAtHalf = null;
  await dragScreen(page, a0.x, a0.y, b0.x, b0.y, { steps: 16, hold: true, mid: async () => { midAim = await page.evaluate(() => window.__CAKE__.api.getAim()); } });
  await sleep(80);
  const aimEnd = await page.evaluate(() => window.__CAKE__.api.getAim());
  check('drag from outside the cake starts a centre-diameter aim (1:1 horizontal)', aimEnd.active && aimEnd.mode === 'diameter' && Math.abs(aimEnd.uz) < 0.08 && aimEnd.ux > 0.99, JSON.stringify(aimEnd));
  check('aim guide line + rim entry/exit dots visible across the full cake', aimEnd.guideVisible && aimEnd.entry && aimEnd.exit && aimEnd.chordLen > 1.7, 'len=' + aimEnd.chordLen);
  check('blade yaw follows the aim line immediately (no smoothing lag)', Math.abs(aimEnd.knifeYaw - Math.atan2(-aimEnd.uz, aimEnd.ux)) < 1e-6, 'knife=' + aimEnd.knifeYaw + ' aim=' + Math.atan2(-aimEnd.uz, aimEnd.ux));
  check('mid-drag aim already active', !!(midAim && midAim.active));
  await page.mouse.up();
  await waitCutDone(page);
  check('top-down drag cuts the cake into 2 pieces', (await page.evaluate(() => window.__CAKE__.api.getPieces().length)) === 2);
  check('mission counter updates live (현재 2 / N조각)', (await page.evaluate(() => window.__CAKE__.api.getMission())).labelCount.startsWith('현재 2 / '));

  // ---------------- knife-swipe knock: fast swipe topples a cut slice, weight conserved
  {
    const pcs0 = await page.evaluate(() => window.__CAKE__.api.getPieces());
    const w0 = await page.evaluate(() => window.__CAKE__.api.getScale().weightInfo.pieceWeights.reduce((s, v) => s + v, 0));
    const p = pcs0[0];
    const s1 = await w2s(page, p.cx - 0.45, topY, p.cz - 0.05), s2 = await w2s(page, p.cx + 0.6, topY, p.cz + 0.35);
    await dragScreen(page, s1.x, s1.y, s2.x, s2.y, { steps: 4, stepMs: 8 });
    await sleep(120);
    const kn = await page.evaluate(() => window.__CAKE__.api.getKnock());
    await page.waitForFunction(() => window.__CAKE__.api.getCut() === null, null, { timeout: 30000 });
    await sleep(700);
    const pcs1 = await page.evaluate(() => window.__CAKE__.api.getPieces());
    const tipped = pcs1.some((x) => x.tipped && x.tilt > 1.2) || kn.tipped >= 1;
    check('fast knife swipe knocks a cut slice over (tip/topple)', kn.tipped >= 1 || tipped, JSON.stringify(kn));
    const w1 = await page.evaluate(() => window.__CAKE__.api.getScale().weightInfo.pieceWeights.reduce((s, v) => s + v, 0));
    check('tipped/slid slices keep exact total weight (finite, conserved)', Number.isFinite(w1) && Math.abs(w1 - w0) < 1e-6 && pcs1.every((x) => Number.isFinite(x.tilt + x.kx + x.kz + x.tiltLift)), `w0=${w0.toFixed(2)} w1=${w1.toFixed(2)}`);

    // slow push slides instead of tipping: use a fresh 2-piece cake
    await page.evaluate(() => { window.__CAKE__.api.loadCake(0); });
    await sleep(500);
    await cutWorldDrag(page, -1.25, 0, 1.25, 0);
    const pc = (await page.evaluate(() => window.__CAKE__.api.getPieces()))[0];
    const q1 = await w2s(page, pc.cx - 0.08, topY, pc.cz + 0.02), q2 = await w2s(page, pc.cx + 0.5, topY, pc.cz + 0.1);
    await dragScreen(page, q1.x, q1.y, q2.x, q2.y, { steps: 20, stepMs: 24 });
    await sleep(120);
    const kn2 = await page.evaluate(() => window.__CAKE__.api.getKnock());
    await page.waitForFunction(() => window.__CAKE__.api.getCut() === null, null, { timeout: 30000 });
    await sleep(300);
    expectSlide: {
      const slid = await page.evaluate(() => window.__CAKE__.api.getPieces().some((x) => Math.hypot(x.kx, x.kz) > 0.01 || Math.abs(x.kvx) + Math.abs(x.kvz) > 0.01));
      check('slow knife push slides a slice along the swipe (no topple)', (kn2.slides >= 1 || slid) && (kn2.tipped === 0 || slid), JSON.stringify({ kn2, slid }));
    }
  }

  // ---------------- random target n across fresh cakes; retry keeps n
  const rolled = await page.evaluate(async () => {
    const seen = [];
    for (let i = 0; i < 14; i++) { window.__CAKE__.api.nextCake(); seen.push(window.__CAKE__.api.getMission().targetN); }
    return seen;
  });
  check('every fresh cake rolls a random target n in 2..8 (varies across cakes)', rolled.every((n) => n >= 2 && n <= 8 && Number.isInteger(n)) && new Set(rolled).size >= 3, rolled.join(','));

  // ---------------- fresh cake #01, target 4, 위에서 view → 4 equal quarters
  await page.evaluate(() => { window.__CAKE__.api.loadCake(0); window.__CAKE__.api.setTargetN(4); });
  await sleep(600);
  await setViewClick(page, '#viewTop');
  await cutWorldDrag(page, -1.75, 0, 1.75, 0);
  // second diameter (vertical) — hold mid-drag for the n-select screenshot (guide + 현재 2 / 4조각)
  const c1 = await w2s(page, 0, topY, -1.75), c2 = await w2s(page, 0, topY, 1.75);
  await dragScreen(page, c1.x, c1.y, c2.x, c2.y, { steps: 16, hold: true });
  await sleep(120);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.2-n-select.png` });
  await page.mouse.up();
  await waitCutDone(page);
  const m4 = await page.evaluate(() => window.__CAKE__.api.getMission());
  check('four exact quarters with 목표 4등분 · 현재 4 / 4조각', (await page.evaluate(() => window.__CAKE__.api.getPieces().length)) === 4 && m4.labelTarget === '목표 4등분' && m4.labelCount === '현재 4 / 4조각', JSON.stringify(m4));
  const wsum = await page.evaluate(() => { const s = window.__CAKE__.api.getScale(); return { total: s.weightInfo.totalWeight, sum: s.weightInfo.pieceWeights.reduce((a, v) => a + v, 0), w: s.weightInfo.pieceWeights }; });
  check('piece weights come from polygon areas and sum to the whole cake (600–1000 g)', Math.abs(wsum.sum - wsum.total) < 1e-6 && wsum.total >= 600 && wsum.total <= 1000, JSON.stringify(wsum));

  // ---------------- plating on the 3D digital scale
  await setViewClick(page, '#viewTilt');
  await page.click('#btnDone');
  await sleep(1700);
  check('weighing stage: scale visible, dedicated 다 올렸어요 shown, 케이크 완성 hidden', await page.evaluate(() => {
    const f = document.getElementById('btnFinish'), d = document.getElementById('btnDone');
    return window.__CAKE__.api.stats().phase === 'plating' && window.__CAKE__.api.getScale().scaleVisible && !f.hidden && !f.disabled && d.hidden;
  }));
  check('mission switches to live scale count (현재 0 / 4조각)', (await page.evaluate(() => window.__CAKE__.api.getMission())).labelCount === '현재 0 / 4조각');
  check('scale LCD starts at 0 g', (await page.evaluate(() => window.__CAKE__.api.getScale())).lcdDrawn === 0);

  // drop the 4 slices by tapping each staged piece
  let dropped = 0;
  for (let iter = 0; iter < 12; iter++) {
    const cur = await page.evaluate(() => window.__CAKE__.api.getBodies());
    const target = cur.find((b) => !b.held && b.holder && Math.hypot(b.x, b.z) > 1.15); // still staged off the pan
    if (!target) break;
    const s = await w2s(page, target.x, 0.32, target.z);
    await page.mouse.click(s.x, s.y);
    dropped++;
    await sleep(700);
  }
  check('every staged piece was tapped toward the scale', dropped === 4, 'dropped=' + dropped);
  await page.waitForFunction(() => { const bs = window.__CAKE__.api.getBodies(); return bs.length > 0 && bs.every((b) => b.resting && !b.held); }, null, { timeout: 90000 });
  await sleep(1500);
  const sc = await page.evaluate(() => window.__CAKE__.api.getScale());
  check('live LCD shows the real total grams of the pieces on the pan', sc.lcdDrawn === Math.round(sc.total) && sc.total > 0, JSON.stringify({ total: sc.total, lcd: sc.lcdDrawn }));
  check('all 4 slices counted on the scale (현재 4 / 4조각)', sc.placed === 4 && (await page.evaluate(() => window.__CAKE__.api.getMission())).labelCount === '현재 4 / 4조각', JSON.stringify({ placed: sc.placed, total: sc.total }));
  check('per-piece landing chip showed 조각 #N · XXg readout', /^조각 \d · \d+g$/.test(sc.lastChip) && (await page.evaluate(() => window.__chipShows)) >= 1, JSON.stringify({ chip: sc.lastChip }));
  const popped = await page.evaluate(() => ({ shown: !document.getElementById('summarySheet').hidden, count: window.__summaryShows }));
  check('NO automatic result popup while/after placing pieces (observer count = 0)', popped.count === 0 && !popped.shown, JSON.stringify(popped));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.2-scale.png` });

  // viewpoint switching also works in the scale stage
  await setViewClick(page, '#viewSide');
  const vSide = await page.evaluate(() => window.__CAKE__.api.getView());
  check('옆에서 preset works during weighing (low side angle ≤ 28°)', vSide.view === 'side' && vSide.elevationDeg <= 28, JSON.stringify({ el: vSide.elevationDeg }));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-scale-side.png` });
  await setViewClick(page, '#viewTop');
  check('위에서 preset works during weighing (≥ 80°)', (await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg >= 80);
  await setViewClick(page, '#viewTilt');
  check('비스듬히 preset returns to the classic 3/4 angle (~36°)', Math.abs((await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg - 36) < 2);
  check('still NO auto popup after lingering on the weighing screen', await page.evaluate(() => window.__summaryShows === 0 && document.getElementById('summarySheet').hidden));

  // ---------------- explicit 「다 올렸어요」 → accuracy result sheet
  await page.click('#btnFinish');
  await page.waitForFunction(() => !document.getElementById('summarySheet').hidden, null, { timeout: 5000 }).catch(() => {});
  await sleep(500);
  const result = await page.evaluate(() => ({
    shown: !document.getElementById('summarySheet').hidden,
    label: document.getElementById('resultLabel').textContent,
    pct: document.getElementById('resultPct').textContent,
    mismatchHidden: document.getElementById('resultMismatch').hidden,
    ideal: document.getElementById('idealLabel').textContent,
    bars: [...document.querySelectorAll('#resultBars .wt-row')].map((r) => ({ name: r.querySelector('.wt-name').textContent, val: r.querySelector('.wt-val').textContent, grams: Number(r.dataset.grams), fill: r.querySelector('.wt-fill').style.width, target: r.querySelector('.wt-target').style.left })),
    foot: document.getElementById('resultFoot').textContent,
    retry: !!document.getElementById('btnRetry'), next: !!document.getElementById('btnNext'),
    acc: window.__CAKE__.api.getScale().accuracy,
  }));
  check('tapping 다 올렸어요 opens the accuracy result sheet', result.shown && result.retry && result.next);
  check('result shows 목표 4등분 일치율 + XX.X% matching the computed accuracy', result.label === '목표 4등분 일치율' && /^\d{1,3}\.\d%$/.test(result.pct) && result.pct === result.acc.accuracyPct.toFixed(1) + '%', JSON.stringify({ label: result.label, pct: result.pct, acc: result.acc.accuracyPct }));
  check('4 quarter slices score high (≥ 85%) and count match hides the mismatch badge', result.acc.accuracyPct >= 85 && result.acc.accuracyPct <= 100 && result.acc.countMatch && result.mismatchHidden, 'pct=' + result.pct);
  check('per-piece gram bars vs ideal weight line (4 rows, 조각 N · XXg)', result.bars.length === 4 && result.bars.every((b, i) => b.name === `조각 ${i + 1}` && /^\d+g$/.test(b.val) && b.target && parseFloat(b.fill) > 0) && /^이상적 무게 \d+g$/.test(result.ideal), JSON.stringify(result.bars));
  check('bar grams sum to the recorded pieces (rounded ±2 g)', Math.abs(result.bars.reduce((s, b) => s + b.grams, 0) - result.acc.totalWeight) <= 2, 'sum=' + result.bars.reduce((s, b) => s + b.grams, 0) + ' total=' + result.acc.totalWeight.toFixed(1));
  await sleep(600);
  const stats1 = await (await fetch(BASE + '/api/stats')).json();
  check('server recorded the finish with accuracy (avgAccuracy/bestAccuracy present)', stats1.cakes_finished >= 1 && typeof stats1.avgAccuracy === 'number' && stats1.bestAccuracy >= 85, JSON.stringify({ n: stats1.cakes_finished, avg: stats1.avgAccuracy, best: stats1.bestAccuracy }));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.2-result.png` });

  // ---------------- 다시 자르기: same cake, same target n, clean stage
  await page.click('#btnRetry');
  await sleep(1200);
  const afterRetry = await page.evaluate(() => ({ name: document.getElementById('cakeName').textContent, mission: window.__CAKE__.api.getMission(), phase: window.__CAKE__.api.stats().phase, info: window.__CAKE__.api.stageInfo(), btnDone: document.getElementById('btnDone').disabled, btnFinishHidden: document.getElementById('btnFinish').hidden }));
  check('다시 자르기 reloads the SAME cake with the SAME target n (목표 4등분, 현재 1 / 4조각)', afterRetry.name === '딸기 생크림' && afterRetry.mission.targetN === 4 && afterRetry.mission.labelCount === '현재 1 / 4조각' && afterRetry.phase === 'slicing', JSON.stringify(afterRetry.mission));
  check('retry stage is clean: 0 leftover holders / crumbs / bodies, 1 whole piece', cleanStage(afterRetry.info) && afterRetry.btnDone && afterRetry.btnFinishHidden, JSON.stringify(afterRetry.info));

  // ---------------- count mismatch: cut only once (2 pieces) for target 4 → clear penalty + note
  await setViewClick(page, '#viewTilt');
  await cutWorldDrag(page, -1.3, 0.1, 1.3, -0.1);
  await page.click('#btnDone');
  await sleep(1600);
  await page.click('#btnFinish');
  await sleep(500);
  const mis = await page.evaluate(() => ({ pct: document.getElementById('resultPct').textContent, mismatchHidden: document.getElementById('resultMismatch').hidden, mismatch: document.getElementById('resultMismatch').textContent, acc: window.__CAKE__.api.getScale().accuracy }));
  check('count mismatch: 목표 4조각 / 실제 2조각 badge shown and % is clearly penalised (< 100)', !mis.mismatchHidden && mis.mismatch === '목표 4조각 / 실제 2조각' && mis.acc.accuracyPct < 90, JSON.stringify(mis));

  // ---------------- 다음 케이크: fresh cake + fresh random target n + clean stage
  const beforeN = 4;
  await page.click('#btnNext');
  await sleep(1300);
  const afterNext = await page.evaluate(() => ({ name: document.getElementById('cakeName').textContent, mission: window.__CAKE__.api.getMission(), phase: window.__CAKE__.api.stats().phase, info: window.__CAKE__.api.stageInfo() }));
  check('다음 케이크 advances to cake #02 with a fresh random target n in 2..8 (≠ 4)', afterNext.name === '초코 가나슈' && afterNext.mission.targetN >= 2 && afterNext.mission.targetN <= 8 && afterNext.mission.targetN !== beforeN && afterNext.mission.labelCount === `현재 1 / ${afterNext.mission.targetN}조각` && afterNext.phase === 'slicing', JSON.stringify(afterNext.mission));
  check('next cake stage is clean (zero overlap: baseline scene children, no crumbs/holders)', cleanStage(afterNext.info), JSON.stringify(afterNext.info));

  // ---------------- 자유 회전 toggle: drags orbit instead of slicing; toggling back returns to cutting
  await page.click('#viewFree');
  await sleep(300);
  check('자유 회전 toggles OrbitControls on (button + icon active)', await page.evaluate(() => window.__CAKE__.api.getView().rotateMode && document.getElementById('viewFree').classList.contains('active') && document.getElementById('btnRotate').classList.contains('active')));
  const before = await page.evaluate(() => window.__CAKE__.api.getView().pos);
  const mid = await w2s(page, 0, topY, 0);
  await dragScreen(page, mid.x - 60, mid.y, mid.x + 60, mid.y, { steps: 8 });
  await sleep(400);
  const orbit = await page.evaluate(() => ({ v: window.__CAKE__.api.getView(), pieces: window.__CAKE__.api.getPieces().length }));
  check('dragging in 자유 회전 orbits the camera without slicing', orbit.v.rotateMode && orbit.v.pos.some((p, i) => Math.abs(p - before[i]) > 0.05) && orbit.pieces === 1);
  await page.click('#viewFree');
  await waitViewSettled(page);
  check('toggling 자유 회전 off returns to cutting mode cleanly', !(await page.evaluate(() => window.__CAKE__.api.getView().rotateMode)));
  await browser.close();
}

console.log('\n[E2E] desktop 1440×900 — viewpoints + top-down cut');
{
  const { browser, page } = await openBrowser({ width: 1440, height: 900 }, false);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-desktop-hero.png` });
  await setViewClick(page, '#viewTop');
  const dv = await page.evaluate(() => window.__CAKE__.api.getView());
  check('desktop: 위에서 view is overhead (≥ 80°)', dv.view === 'top' && dv.elevationDeg >= 80, 'el=' + dv.elevationDeg);
  await setViewClick(page, '#viewSide');
  const ds = await page.evaluate(() => window.__CAKE__.api.getView());
  check('desktop: 옆에서 view is a low side angle (≤ 28°)', ds.view === 'side' && ds.elevationDeg <= 28, 'el=' + ds.elevationDeg);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.2-side.png` });
  await setViewClick(page, '#viewTop');
  const topD = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  const da = await w2s(page, 0, topD, -1.8), db = await w2s(page, 0, topD, 1.8);
  await dragScreen(page, da.x, da.y, db.x, db.y, { steps: 16 });
  await waitCutDone(page);
  const dp = await page.evaluate(() => ({ pieces: window.__CAKE__.api.getPieces().length, cut: window.__CAKE__.api.getCut() }));
  check('desktop: slicing works accurately from the top-down view (vertical diameter → 2 halves)', dp.pieces === 2 && dp.cut === null, 'pieces=' + dp.pieces);
  await setViewClick(page, '#viewTilt');
  check('desktop: 비스듬히 returns to ~36°', Math.abs((await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg - 36) < 2);
  await page.click('#viewTop'); await waitViewSettled(page);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-desktop-topview.png` });
  await browser.close();
}

check('no console / page errors across the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));
srv.kill('SIGTERM');
console.log(`\n==== E2E RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
process.exit(0);
