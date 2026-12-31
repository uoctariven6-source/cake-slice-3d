// Playwright E2E + visual capture for cake-slice-3d v1.3.0.
// Mobile (390×844 @2x) + desktop (1440×900) in separate browser processes (SwiftShader WebGL).
// Verifies:
//   • three side-by-side 3D digital scales (저울 1·2·3) with large live LCD grams + labels
//   • free off-centre cutting even when the drag starts on the board outside the cake (no centre snap)
//   • staging lanes (front marble + back board), tap-to-lightest-scale placement with next chip
//   • drag a piece directly onto a chosen pan (hover highlight) and drop it there
//   • tapping an empty pan selects the next-tap target
//   • NO auto popup; explicit 「다 올렸어요」 → three-scale comparison sheet
//     (serif %, 3 bars vs ideal line, piece-count tags, 최대 차이)
//   • low score + '빈 저울' note when everything is piled on one scale
//   • clean reset on 다시 자르기 / 다음 케이크 (LCDs back to 0g, zero leftovers)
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
const PART = process.env.E2E_PART || 'all';
const T0 = Date.now();
const stamp = (label) => console.log(`  · ${label} @ ${((Date.now() - T0) / 1000).toFixed(1)}s`);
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
async function openBrowser(viewport, { mobile = false, dsf = 1 } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME_BIN, headless: true, args: ARGS });
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('CONSOLE.ERR', m.text().slice(0, 200)); } });
  return { browser, page };
}
async function shot(page, file, opts) {
  for (let i = 0; i < 4; i++) {
    try { await page.screenshot({ path: file, ...(opts || {}) }); return true; }
    catch (e) { console.log('  (screenshot retry ' + (i + 1) + ': ' + String(e.message || e).slice(0, 80) + ')'); await sleep(700); }
  }
  return false;
}
async function waitViewSettled(page) {
  await page.waitForFunction(() => !window.__CAKE__.api.getView().tweening, null, { timeout: 30000, polling: 100 });
  await sleep(150);
}
async function setViewClick(page, sel) { await page.click(sel); await waitViewSettled(page); }
async function w2s(page, x, y, z) { return page.evaluate(([x, y, z]) => window.__CAKE__.api.worldToScreen(x, y, z), [x, y, z]); }
async function dragScreen(page, x1, y1, x2, y2, { steps = 12, stepMs = 10, hold = false, mid } = {}) {
  await page.mouse.move(x1, y1); await sleep(50);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
    await sleep(stepMs);
    if (mid && i === Math.ceil(steps / 2)) await mid();
  }
  if (!hold) await page.mouse.up();
}
async function waitCutDone(page) {
  await page.waitForFunction(() => window.__CAKE__.api.getCut() === null, null, { timeout: 30000, polling: 120 });
  await sleep(120);
}
async function cutWorldDrag(page, ax, az, bx, bz, opts = {}) {
  const y = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  const a = await w2s(page, ax, y, az), b = await w2s(page, bx, y, bz);
  await dragScreen(page, a.x, a.y, b.x, b.y, opts);
  await waitCutDone(page);
}
const cleanStage = (info) => info.holders === 0 && info.holdersInScene === 0 && info.sceneChildren === info.baselineChildren &&
  info.crumbs === 0 && info.bodies === 0 && info.simBodies === 0 && info.pieces === 1 && info.pieceGroupsOnRoot === 1;
const sum3 = (a) => a.reduce((s, v) => s + v, 0);
async function waitStagingDone(page, timeout = 60000) {
  await page.waitForFunction(() => { const bs = window.__CAKE__.api.getBodies(); return bs.length > 0 && bs.every((b) => !b.staging && b.resting && !b.held); }, null, { timeout, polling: 150 });
  await sleep(250);
}
async function waitAllResting(page, timeout = 60000) {
  await page.waitForFunction(() => { const bs = window.__CAKE__.api.getBodies(); return bs.length > 0 && bs.every((b) => b.resting && !b.held); }, null, { timeout, polling: 150 });
  await sleep(500);
}
async function stagedBodies(page) {
  return page.evaluate(() => {
    const api = window.__CAKE__.api; const pans = api.getScale().scalePos;
    return api.getBodies().filter((b) => b.holder && !b.held && !pans.some((p) => Math.hypot(b.x - p.x, b.z - p.z) < p.outerR + 0.05));
  });
}

if (PART === 'all' || PART === 'mobile') {
console.log('\n[E2E] mobile 390×844 — v1.3.0 three-scale weight comparison');
{
  const { browser, page } = await openBrowser({ width: 390, height: 844 }, { mobile: true, dsf: 1 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2400);
  await page.evaluate(() => {
    window.__summaryShows = 0;
    const el = document.getElementById('summarySheet');
    new MutationObserver(() => { if (el.classList.contains('show')) window.__summaryShows++; }).observe(el, { attributes: true, attributeFilter: ['class'] });
  });

  stamp('loaded');
  check('page loads & exposes 50 cake ids', (await page.evaluate(() => window.__CAKE__.api.cakeIds().length)) === 50);
  const m0 = await page.evaluate(() => window.__CAKE__.api.getMission());
  check('mission bar: 목표 3개 저울 균형 · 현재 1조각 (targetN = 3)', m0.labelTarget === '목표 3개 저울 균형' && m0.labelCount === '현재 1조각' && m0.targetN === 3, JSON.stringify(m0));
  check('viewpoint bar has 비스듬히/위에서/옆에서/자유 회전 (inline SVG, no emoji)',
    (await page.evaluate(() => [...document.querySelectorAll('.view-pill')].map((b) => b.textContent.trim()).join('|'))) === '비스듬히|위에서|옆에서|자유 회전' &&
    (await page.evaluate(() => document.querySelectorAll('.view-pill svg').length)) === 4);
  check('next-scale chip is hidden during slicing', await page.evaluate(() => document.getElementById('nextScaleChip').hidden));
  await shot(page, `${OUT}/cake-slice-3d-v1.3-hero.png`);

  // ---------------- v1.3.0 free aim: drag started OUTSIDE the cake is NOT pulled through the centre
  await setViewClick(page, '#viewTop');
  const topY = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  check('위에서 preset: overhead camera (elevation ≥ 80°) and centre reference dot visible',
    (await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg >= 80 && (await page.evaluate(() => window.__CAKE__.api.getAim().centerDotVisible)));
  {
    const a = await w2s(page, -1.60, topY, -0.55), b = await w2s(page, 1.60, topY, -0.55);
    let midAim = null;
    await dragScreen(page, a.x, a.y, b.x, b.y, { steps: 14, hold: true, mid: async () => { midAim = await page.evaluate(() => window.__CAKE__.api.getAim()); } });
    await sleep(80);
    const aimEnd = await page.evaluate(() => window.__CAKE__.api.getAim());
    check('outside-start drag: cut line passes through the actual dragged points (no snap to (0,0))',
      aimEnd.active && aimEnd.guideVisible && Math.abs(aimEnd.pz + 0.55) < 0.06 && Math.abs(aimEnd.px + 1.6) < 0.06 && Math.abs(aimEnd.anchor[1] + 0.55) < 0.06, JSON.stringify({ px: aimEnd.px, pz: aimEnd.pz }));
    check('outside-start drag: guide chord spans the off-centre line (not a diameter) and stays horizontal',
      aimEnd.chordLen > 1.4 && aimEnd.chordLen < 1.9 && Math.abs(aimEnd.uz) < 0.06, 'len=' + aimEnd.chordLen.toFixed(2));
    check('mid-drag aim already active off-centre', !!(midAim && midAim.active && Math.abs(midAim.pz + 0.55) < 0.08), JSON.stringify(midAim && { px: midAim.px, pz: midAim.pz }));
    await page.mouse.up();
    await waitCutDone(page);
    const pcs = await page.evaluate(() => window.__CAKE__.api.getPieces());
    check('off-centre cut splits the cake into 2 clearly unequal pieces (not halves)', pcs.length === 2 && Math.min(pcs[0].area, pcs[1].area) / Math.max(pcs[0].area, pcs[1].area) < 0.45, JSON.stringify(pcs.map((p) => +p.area.toFixed(2))));
  }

  stamp('free-aim test done');
  // ---------------- fresh cake: 3 real free cuts through the centre → 6 slices
  await page.evaluate(() => { window.__CAKE__.api.loadCake(0); });
  await sleep(500);
  await setViewClick(page, '#viewTop');
  await cutWorldDrag(page, -1.30, 0, 1.30, 0);
  await cutWorldDrag(page, -0.65, -1.13, 0.65, 1.13);
  await cutWorldDrag(page, 0.65, -1.13, -0.65, 1.13);
  const pieces6 = await page.evaluate(() => window.__CAKE__.api.getPieces());
  check('three free cuts produce 6 slices; mission live count 현재 6조각', pieces6.length === 6 && (await page.evaluate(() => window.__CAKE__.api.getMission())).labelCount === '현재 6조각', 'pieces=' + pieces6.length);
  await shot(page, `${OUT}/cake-slice-3d-v1.3-sliced.png`);

  stamp('3 cuts done');
  // ---------------- enter weighing stage (three scales)
  await setViewClick(page, '#viewTilt');
  await page.click('#btnDone');
  await sleep(900);
  await waitStagingDone(page);
  const st0 = await page.evaluate(() => ({ scale: window.__CAKE__.api.getScale(), mission: window.__CAKE__.api.getMission(), stats: window.__CAKE__.api.stats(), bodies: window.__CAKE__.api.getBodies(), btnF: !document.getElementById('btnFinish').hidden, btnD: document.getElementById('btnDone').hidden }));
  check('weighing stage: ALL 3 scales visible + dedicated 다 올렸어요 shown, 케이크 완성 hidden',
    st0.stats.phase === 'plating' && st0.scale.scalesVisible.length === 3 && st0.scale.scalesVisible.every(Boolean) && st0.btnF && st0.btnD);
  check('all three LCDs start at 0g', JSON.stringify(st0.scale.lcdDrawn) === '[0,0,0]' && JSON.stringify(st0.scale.totals) === '[0,0,0]', JSON.stringify(st0.scale.lcdDrawn));
  check('mission switches to 올린 조각 0 / 6', st0.mission.labelCount === '올린 조각 0 / 6', st0.mission.labelCount);
  check('next-scale chip visible: 다음: 저울 1 (저울 1 highlighted)', st0.scale.nextChip && st0.scale.nextChip.hidden === false && st0.scale.nextChip.text.includes('다음: 저울 1') && await page.evaluate(() => [...document.querySelectorAll('#nextScaleDots i')].map((i) => i.classList.contains('on')).join()) === 'true,false,false', JSON.stringify(st0.scale.nextChip));
  check('all 6 slices staged OFF the pans (front marble lane + back board lane), resting & pickable',
    st0.bodies.length === 6 && st0.bodies.every((b) => b.holder && b.resting && !b.held && st0.scale.scalePos.every((p) => Math.hypot(b.x - p.x, b.z - p.z) > p.outerR + 0.05)), JSON.stringify(st0.bodies.map((b) => [+b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2)])));
  const stagedGeom = await page.evaluate(() => { const bs = window.__CAKE__.api.getBodies(); return { front: bs.filter((b) => b.z > 1.8).length, back: bs.filter((b) => b.z < -0.5).length }; });
  check('staging fills the two front marble lanes (6 small slices → all 6 in front, none hidden behind the scales)', stagedGeom.front === 6 && stagedGeom.back === 0, JSON.stringify(stagedGeom));
  await shot(page, `${OUT}/cake-slice-3d-v1.3-start.png`);

  stamp('staged');
  // ---------------- tapping an empty pan selects it as the next-tap target
  const pans = st0.scale.scalePos;
  {
    const s = await w2s(page, pans[1].x, pans[1].floorY, pans[1].z);
    await page.mouse.click(s.x, s.y);
    await sleep(350);
    const sel = await page.evaluate(() => ({ sc: window.__CAKE__.api.getScale(), chip: document.getElementById('nextScaleChip').textContent.replace(/\s+/g, ' ').trim() }));
    check('tapping empty pan 2 selects it: next chip → 다음: 저울 2, pan 2 dot active', sel.sc.nextScale === 1 && sel.chip.includes('다음: 저울 2') && await page.evaluate(() => [...document.querySelectorAll('#nextScaleDots i')].map((i) => i.classList.contains('on')).join()) === 'false,true,false', JSON.stringify(sel));
  }

  // ---------------- drag a staged piece directly onto pan 3 (hover highlight + free drop)
  {
    const staged = (await stagedBodies(page)).sort((p, q) => q.z - p.z);
    const target = staged[0];
    const s0 = await w2s(page, target.x, target.y + 0.35, target.z);
    await page.mouse.move(s0.x, s0.y); await sleep(80);
    await page.mouse.down();
    await sleep(120);
    const g = await page.evaluate(() => window.__CAKE__.api.getGrab());
    check('pointer-down on a staged slice grabs it (hover height)', g.active && g.hoverY > 0.9, JSON.stringify(g));
    // move the pointer so the carried slice centre sits over pan 3
    const goal = await w2s(page, pans[2].x - g.offX, g.hoverY, pans[2].z - g.offZ);
    await page.mouse.move(goal.x, goal.y, { steps: 6 }); await sleep(150);
    await page.mouse.move(goal.x, goal.y, { steps: 3 }); await sleep(150);
    const hover = await page.evaluate(() => window.__CAKE__.api.getScale());
    check('dragging over pan 3 highlights it (hoverPan = 2, ring target)', hover.hoverPan === 2, 'hoverPan=' + hover.hoverPan);
    await page.mouse.up();
    await waitAllResting(page);
    const after = await page.evaluate(() => window.__CAKE__.api.getScale());
    check('dropped slice lands on pan 3 only: totals[2] = its weight, counts [0,0,1]', Math.abs(after.totals[2] - target.weightG) < 0.9 && after.counts[2] === 1 && after.counts[0] === 0 && after.counts[1] === 0, JSON.stringify({ t: after.totals, c: after.counts, w: target.weightG }));
    check('LCD 3 shows the rounded grams, others stay 0', after.lcdDrawn[2] === Math.round(after.totals[2]) && after.lcdDrawn[0] === 0 && after.lcdDrawn[1] === 0, JSON.stringify(after.lcdDrawn));
    check('landing chip readout: 조각 N · XXg · 저울 3', /^조각 \d+ · \d+g · 저울 3$/.test(after.lastChip), after.lastChip);
  }

  stamp('drag drop done');
  // ---------------- tap the remaining 5 slices: each goes to the pan shown in the next chip (lightest)
  let taps = 0;
  for (let iter = 0; iter < 9; iter++) {
    const sc = await page.evaluate(() => window.__CAKE__.api.getScale());
    if (sc.placed >= 6) break;
    const staged = (await stagedBodies(page)).sort((p, q) => q.z - p.z);
    if (!staged.length) break;
    const b = staged[0]; // front-most first (nothing in front of it can cover the tap point)
    const before = sc.nextScale;
    const s = await w2s(page, b.x, b.y + 0.42, b.z);
    await page.mouse.click(s.x, s.y);
    taps++;
    await page.waitForFunction((p) => window.__CAKE__.api.getScale().placed > p, sc.placed, { timeout: 20000, polling: 150 }).catch(() => {});
    await sleep(350);
    const after = await page.evaluate(() => window.__CAKE__.api.getScale());
    if (!(after.totals[before] > sc.totals[before] + 1)) { check('tap drop went to the pan shown in the next chip', false, `expected pan ${before} → totals ${JSON.stringify(sc.totals)} → ${JSON.stringify(after.totals)}`); }
  }
  await waitAllResting(page);
  const sc = await page.evaluate(() => window.__CAKE__.api.getScale());
  check('all 5 remaining slices tapped onto the scales (6 placed)', sc.placed === 6 && sc.counts.reduce((a, v) => a + v, 0) === 6 && taps === 5, JSON.stringify({ placed: sc.placed, counts: sc.counts, taps }));
  check('weight conservation: 3 scale totals sum to the whole cake weight (600–1000g)', Math.abs(sum3(sc.totals) - sc.weightInfo.totalWeight) < 0.6 && sc.weightInfo.totalWeight >= 600 && sc.weightInfo.totalWeight <= 1000, JSON.stringify({ sum: sum3(sc.totals), total: sc.weightInfo.totalWeight }));
  check('live LCDs match the 3 pan totals (rounded grams)', sc.totals.every((t, i) => sc.lcdDrawn[i] === Math.round(t)), JSON.stringify({ t: sc.totals, l: sc.lcdDrawn }));
  check('tap placement balances the scales (live accuracy ≥ 88%)', sc.liveResult && sc.liveResult.accuracyPct >= 88, 'live=' + (sc.liveResult && sc.liveResult.accuracyPct));
  check('mission shows 올린 조각 6 / 6', (await page.evaluate(() => window.__CAKE__.api.getMission())).labelCount === '올린 조각 6 / 6');
  const popped = await page.evaluate(() => ({ shown: !document.getElementById('summarySheet').hidden, count: window.__summaryShows }));
  check('NO automatic result popup while/after placing pieces (observer count = 0)', popped.count === 0 && !popped.shown, JSON.stringify(popped));
  await sleep(400);
  await shot(page, `${OUT}/cake-slice-3d-v1.3-scales.png`);

  stamp('all placed');
  // ---------------- viewpoint switching also works in the scale stage
  await setViewClick(page, '#viewSide');
  const vSide = await page.evaluate(() => window.__CAKE__.api.getView());
  check('옆에서 preset works during weighing (low side angle ≤ 28°)', vSide.view === 'side' && vSide.elevationDeg <= 28, JSON.stringify({ el: vSide.elevationDeg }));
  await shot(page, `${OUT}/cake-slice-3d-v1.3-side.png`);
  await setViewClick(page, '#viewTop');
  check('위에서 preset works during weighing (≥ 80°)', (await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg >= 80);
  await setViewClick(page, '#viewTilt');
  check('비스듬히 preset returns to the classic 3/4 angle (~36°)', Math.abs((await page.evaluate(() => window.__CAKE__.api.getView())).elevationDeg - 36) < 2);
  check('still NO auto popup after lingering on the weighing screen', await page.evaluate(() => window.__summaryShows === 0 && document.getElementById('summarySheet').hidden));

  // ---------------- explicit 「다 올렸어요」 → three-scale comparison result sheet
  await page.click('#btnFinish');
  await page.waitForFunction(() => !document.getElementById('summarySheet').hidden, null, { timeout: 5000, polling: 150 }).catch(() => {});
  await sleep(600);
  const result = await page.evaluate(() => ({
    shown: !document.getElementById('summarySheet').hidden,
    kicker: document.querySelector('.sheet-kicker').textContent,
    label: document.getElementById('resultLabel').textContent,
    pct: document.getElementById('resultPct').textContent,
    pctFont: getComputedStyle(document.getElementById('resultPct')).fontFamily,
    pctSize: parseFloat(getComputedStyle(document.getElementById('resultPct')).fontSize),
    mismatchHidden: document.getElementById('resultMismatch').hidden,
    mismatch: document.getElementById('resultMismatch').textContent,
    ideal: document.getElementById('idealLabel').textContent,
    maxdiff: document.getElementById('resultMaxDiff').textContent,
    bars: [...document.querySelectorAll('#resultBars .wt-row')].map((r) => ({
      name: r.querySelector('.wt-name').textContent, tag: r.querySelector('.wt-tag').textContent,
      scale: r.dataset.scale, grams: Number(r.dataset.grams), pieces: Number(r.dataset.pieces),
      fill: r.querySelector('.wt-fill').style.width, target: r.querySelector('.wt-target').style.left,
      empty: r.classList.contains('empty'),
    })),
    foot: document.getElementById('resultFoot').textContent,
    retry: !!document.getElementById('btnRetry'), next: !!document.getElementById('btnNext'),
    acc: window.__CAKE__.api.getScale().accuracy,
  }));
  check('tapping 다 올렸어요 opens the three-scale result sheet', result.shown && result.retry && result.next && result.kicker === '세 저울 비교');
  check('big SERIF 세 저울 일치율 / XX.X% matching the computed 3-scale accuracy', result.label === '세 저울 일치율' && /^serif|Georgia|Nanum|Noto Serif|DejaVu Serif/i.test(result.pctFont) && result.pct === result.acc.accuracyPct.toFixed(1) + '%' && result.acc.accuracyPct >= 88 && result.acc.accuracyPct <= 100 && result.pctSize >= 40, JSON.stringify({ pct: result.pct, font: result.pctFont, size: result.pctSize, acc: result.acc.accuracyPct }));
  check('3 comparison bars: 저울 1/2/3 · XXg with piece-count tags (조각)', result.bars.length === 3 && result.bars.every((b, i) => b.name === `저울 ${i + 1} · ${b.grams}g` && b.grams === Math.round(sc.totals[i]) && b.tag === `${sc.counts[i]}조각` && b.pieces === sc.counts[i] && parseFloat(b.fill) > 0 && !b.empty), JSON.stringify(result.bars));
  check('vertical ideal target line = 이상적 무게 (XXXg), same left on every bar', /^이상적 무게 \(\d+g\)$/.test(result.ideal) && result.ideal.includes(Math.round(result.acc.idealWeight) + 'g') && new Set(result.bars.map((b) => b.target)).size === 1 && parseFloat(result.bars[0].target) > 5 && parseFloat(result.bars[0].target) < 100, JSON.stringify({ ideal: result.ideal, target: result.bars.map((b) => b.target) }));
  check('max difference shown below the bars: 최대 차이 XXg', result.maxdiff === `최대 차이 ${Math.round(result.acc.maxDiff)}g`, result.maxdiff + ' vs acc ' + result.acc.maxDiff);
  check('balanced run hides the mismatch badge; footer shows 총 / 올린 조각 6 / 6 / 부서짐', result.mismatchHidden && result.mismatch === '' && /^총 \d+g · 올린 조각 6 \/ 6 · 부서짐 0개$/.test(result.foot), JSON.stringify({ m: result.mismatch, f: result.foot }));
  check('bar grams sum to the cake weight (±2g) and piece counts sum to 6', Math.abs(result.bars.reduce((s, b) => s + b.grams, 0) - result.acc.totalWeight) <= 2 && result.bars.reduce((s, b) => s + b.pieces, 0) === 6);
  const stats1 = await (await fetch(BASE + '/api/stats')).json();
  check('server recorded the finish (target_n = 3, accuracy, avgAccuracy)', stats1.cakes_finished >= 1 && typeof stats1.avgAccuracy === 'number' && stats1.avgAccuracy >= 88, JSON.stringify({ n: stats1.cakes_finished, avg: stats1.avgAccuracy }));
  await shot(page, `${OUT}/cake-slice-3d-v1.3-result.png`);

  stamp('result shown');
  // ---------------- 다시 자르기: clean reset (LCDs 0g, chip hidden, zero leftovers)
  await page.click('#btnRetry');
  await sleep(1300);
  const afterRetry = await page.evaluate(() => ({ name: document.getElementById('cakeName').textContent, mission: window.__CAKE__.api.getMission(), phase: window.__CAKE__.api.stats().phase, info: window.__CAKE__.api.stageInfo(), btnDone: document.getElementById('btnDone').disabled, btnFinishHidden: document.getElementById('btnFinish').hidden, sc: window.__CAKE__.api.getScale(), chipHidden: document.getElementById('nextScaleChip').hidden, sheetHidden: document.getElementById('summarySheet').hidden }));
  check('다시 자르기: same cake, back to slicing, 현재 1조각, sheet closed', afterRetry.name === '딸기 생크림' && afterRetry.phase === 'slicing' && afterRetry.mission.labelCount === '현재 1조각' && afterRetry.sheetHidden, JSON.stringify(afterRetry.mission));
  check('retry resets ALL 3 scales (hidden, totals [0,0,0], LCD drawn 0/null, next chip hidden)', JSON.stringify(afterRetry.sc.totals) === '[0,0,0]' && afterRetry.sc.placed === 0 && afterRetry.sc.scalesVisible.every((v) => v === false) && afterRetry.sc.lcdDrawn.every((v) => v === null || v === 0) && afterRetry.chipHidden, JSON.stringify({ t: afterRetry.sc.totals, l: afterRetry.sc.lcdDrawn, vis: afterRetry.sc.scalesVisible }));
  check('retry stage is clean: 0 leftover holders / crumbs / bodies, 1 whole piece', cleanStage(afterRetry.info) && afterRetry.btnDone && afterRetry.btnFinishHidden, JSON.stringify(afterRetry.info));

  // ---------------- imbalance: everything heaped on scale 1 → low % + '빈 저울 2개'
  await setViewClick(page, '#viewTilt');
  await cutWorldDrag(page, -1.3, 0.1, 1.3, -0.1);
  await page.click('#btnDone');
  await sleep(900);
  await waitStagingDone(page);
  await page.evaluate(() => {
    const api = window.__CAKE__.api; const bs = api.getBodies();
    api.dropOnScale(bs[0].id, 0, 0, 0, 0.4);
    api.dropOnScale(bs[1].id, 0, 0.05, -0.05, 0.55);
  });
  await waitAllResting(page);
  await page.click('#btnFinish');
  await sleep(600);
  const bad = await page.evaluate(() => ({
    pct: document.getElementById('resultPct').textContent, mismatchHidden: document.getElementById('resultMismatch').hidden, mismatch: document.getElementById('resultMismatch').textContent,
    bars: [...document.querySelectorAll('#resultBars .wt-row')].map((r) => ({ name: r.querySelector('.wt-name').textContent, empty: r.classList.contains('empty'), fill: r.querySelector('.wt-fill').style.width })),
    maxdiff: document.getElementById('resultMaxDiff').textContent, acc: window.__CAKE__.api.getScale().accuracy,
  }));
  check('all on one scale → low three-scale % (< 40) + 빈 저울 2개 badge', bad.acc.accuracyPct < 40 && !bad.mismatchHidden && bad.mismatch === '빈 저울 2개' && parseFloat(bad.pct) < 40, JSON.stringify({ pct: bad.pct, m: bad.mismatch }));
  check('empty scales render empty tracks (no fill) and max diff = full cake', bad.bars.length === 3 && bad.bars[0].fill !== '' && parseFloat(bad.bars[0].fill) > 5 && bad.bars[1].empty && bad.bars[2].empty && bad.bars[1].fill === '0%' && bad.bars[2].fill === '0%' && bad.maxdiff === `최대 차이 ${Math.round(bad.acc.maxDiff)}g`, JSON.stringify(bad.bars));

  // ---------------- 다음 케이크: fresh cake + clean stage
  await page.click('#btnNext');
  await sleep(1300);
  const afterNext = await page.evaluate(() => ({ name: document.getElementById('cakeName').textContent, mission: window.__CAKE__.api.getMission(), phase: window.__CAKE__.api.stats().phase, info: window.__CAKE__.api.stageInfo(), sc: window.__CAKE__.api.getScale() }));
  check('다음 케이크 advances to cake #02 (초코 가나슈), slicing, 목표 3개 저울 균형', afterNext.name === '초코 가나슈' && afterNext.phase === 'slicing' && afterNext.mission.labelTarget === '목표 3개 저울 균형' && afterNext.mission.labelCount === '현재 1조각', JSON.stringify(afterNext.mission));
  check('next cake stage is clean (zero overlap: baseline scene children, no crumbs/holders, scales hidden)', cleanStage(afterNext.info) && afterNext.sc.scalesVisible.every((v) => !v), JSON.stringify(afterNext.info));

  stamp('imbalance test done');
  // ---------------- 자유 회전 toggle
  await page.click('#viewFree');
  await sleep(300);
  const before = await page.evaluate(() => window.__CAKE__.api.getView().pos);
  const mid = await w2s(page, 0, topY, 0);
  await dragScreen(page, mid.x - 60, mid.y, mid.x + 60, mid.y, { steps: 8 });
  await sleep(400);
  const orbit = await page.evaluate(() => ({ v: window.__CAKE__.api.getView(), pieces: window.__CAKE__.api.getPieces().length }));
  check('자유 회전 orbits the camera without slicing; toggling off returns to cutting mode', orbit.v.rotateMode && orbit.v.pos.some((p, i) => Math.abs(p - before[i]) > 0.05) && orbit.pieces === 1);
  await page.click('#viewFree');
  await waitViewSettled(page);
  check('toggling 자유 회전 off works cleanly', !(await page.evaluate(() => window.__CAKE__.api.getView().rotateMode)));
  await browser.close();
}

}

if (PART === 'all' || PART === 'hires') {
  // Crisp @2x captures of the exact same stage (real modules + real physics) for the deliverables.
  console.log('\n[E2E] mobile 390×844 @2x — crisp deliverable captures');
  {
    const { browser, page } = await openBrowser({ width: 390, height: 844 }, { mobile: true, dsf: 2 });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 120000 });
    await sleep(1200);
    await page.evaluate(() => {
      const api = window.__CAKE__.api;
      api.sliceWorld(-1.3, 0, 1.3, 0); api.sliceWorld(-0.65, -1.13, 0.65, 1.13); api.sliceWorld(0.65, -1.13, -0.65, 1.13);
      document.getElementById('btnDone').disabled = false;
    });
    await sleep(200);
    await page.click('#btnDone');
    await sleep(800);
    await waitStagingDone(page, 120000);
    const ids = (await page.evaluate(() => window.__CAKE__.api.getBodies())).map((b) => b.id);
    // two slices per scale → a tight, balanced comparison
    await page.evaluate((ids) => {
      const api = window.__CAKE__.api;
      api.dropOnScale(ids[0], 0, -0.07, -0.05, 0.35, 0.34);
      api.dropOnScale(ids[1], 1, 0.07, -0.05, 0.35, -0.32);
      api.dropOnScale(ids[2], 2, -0.06, -0.05, 0.35, 0.3);
    }, ids);
    await sleep(1800);
    await page.evaluate((ids) => {
      const api = window.__CAKE__.api;
      api.dropOnScale(ids[3], 0, 0.07, 0.06, 0.78, -0.3);
      api.dropOnScale(ids[4], 1, -0.07, 0.06, 0.78, 0.36);
      api.dropOnScale(ids[5], 2, 0.07, 0.06, 0.78, -0.34);
    }, ids);
    await page.waitForFunction(() => { const bs = window.__CAKE__.api.getBodies(); return bs.length > 0 && bs.every((b) => b.resting && !b.held); }, null, { timeout: 120000, polling: 200 });
    await sleep(800);
    const hi = await page.evaluate(() => window.__CAKE__.api.getScale());
    check('@2x capture: 6 slices placed (2 per scale), LCDs show grams, balanced ≥ 88%', hi.placed === 6 && JSON.stringify(hi.counts) === '[2,2,2]' && hi.totals.every((t, i) => hi.lcdDrawn[i] === Math.round(t) && t > 0) && hi.liveResult.accuracyPct >= 88, JSON.stringify({ c: hi.counts, t: hi.totals.map((v) => Math.round(v)), acc: hi.liveResult.accuracyPct }));
    await sleep(400);
    check('@2x capture: cake-slice-3d-v1.3-scales.png saved', await shot(page, `${OUT}/cake-slice-3d-v1.3-scales.png`));
    await page.click('#btnFinish');
    await page.waitForFunction(() => !document.getElementById('summarySheet').hidden, null, { timeout: 8000, polling: 200 }).catch(() => {});
    await sleep(700);
    check('@2x capture: cake-slice-3d-v1.3-result.png saved', await shot(page, `${OUT}/cake-slice-3d-v1.3-result.png`));
    await browser.close();
  }
}

if (PART === 'all' || PART === 'desktop') {
console.log('\n[E2E] desktop 1440×900 — three scales fit + comparison sheet');
{
  const { browser, page } = await openBrowser({ width: 1440, height: 900 }, { dsf: 1 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2200);
  await shot(page, `${OUT}/cake-slice-3d-v1.3-desktop-hero.png`);
  await setViewClick(page, '#viewTop');
  const topD = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  await cutWorldDrag(page, -1.3, 0, 1.3, 0);
  await cutWorldDrag(page, -0.65, -1.13, 0.65, 1.13);
  await cutWorldDrag(page, 0.65, -1.13, -0.65, 1.13);
  check('desktop: three free cuts make 6 slices', (await page.evaluate(() => window.__CAKE__.api.getPieces().length)) === 6);
  await setViewClick(page, '#viewTilt');
  await page.click('#btnDone');
  await sleep(900);
  await waitStagingDone(page);
  const scD = await page.evaluate(() => window.__CAKE__.api.getScale());
  const panScreens = [];
  for (const p of scD.scalePos) panScreens.push(await w2s(page, p.x, p.floorY, p.z));
  check('desktop: all 3 scales visible, pan centres spaced across the frame and on screen',
    scD.scalesVisible.every(Boolean) && panScreens.every((s) => s.x > 60 && s.x < 1380 && s.y > 80 && s.y < 800) && (panScreens[1].x - panScreens[0].x) > 140 && (panScreens[2].x - panScreens[1].x) > 140,
    JSON.stringify(panScreens.map((s) => [Math.round(s.x), Math.round(s.y)])));
  // tap all 6 slices onto the scales (auto-lightest keeps them balanced)
  for (let iter = 0; iter < 10; iter++) {
    const cur = await page.evaluate(() => window.__CAKE__.api.getScale());
    if (cur.placed >= 6) break;
    const staged = (await stagedBodies(page)).sort((p, q) => q.z - p.z);
    if (!staged.length) break;
    const b = staged[0];
    const s = await w2s(page, b.x, b.y + 0.42, b.z);
    await page.mouse.click(s.x, s.y);
    await page.waitForFunction((p) => window.__CAKE__.api.getScale().placed > p, cur.placed, { timeout: 20000, polling: 150 }).catch(() => {});
    await sleep(350);
  }
  await waitAllResting(page);
  const scD2 = await page.evaluate(() => window.__CAKE__.api.getScale());
  check('desktop: 6 slices placed, LCDs match totals, balanced (≥ 88%)', scD2.placed === 6 && scD2.totals.every((t, i) => scD2.lcdDrawn[i] === Math.round(t)) && scD2.liveResult.accuracyPct >= 88, JSON.stringify({ c: scD2.counts, acc: scD2.liveResult.accuracyPct }));
  await sleep(300);
  await shot(page, `${OUT}/cake-slice-3d-v1.3-scales-desktop.png`);
  await page.click('#btnFinish');
  await page.waitForFunction(() => !document.getElementById('summarySheet').hidden, null, { timeout: 5000, polling: 150 }).catch(() => {});
  await sleep(600);
  const resD = await page.evaluate(() => ({ label: document.getElementById('resultLabel').textContent, pct: document.getElementById('resultPct').textContent, bars: [...document.querySelectorAll('#resultBars .wt-row')].length, maxdiff: document.getElementById('resultMaxDiff').textContent, rowsFit: (() => { const s = document.getElementById('summarySheet').getBoundingClientRect(); return s.top >= 0 && s.bottom <= window.innerHeight && s.left >= 0 && s.right <= window.innerWidth; })() }));
  check('desktop: result sheet fits the viewport with 3 bars + 최대 차이', resD.label === '세 저울 일치율' && resD.bars === 3 && /^최대 차이 \d+g$/.test(resD.maxdiff) && resD.rowsFit, JSON.stringify(resD));
  await shot(page, `${OUT}/cake-slice-3d-v1.3-result-desktop.png`);
  await browser.close();
}

}
check('no console / page errors across the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));
srv.kill('SIGTERM');
console.log(`\n==== E2E RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
process.exit(0);
