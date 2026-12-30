// Playwright E2E + visual capture for cake-slice-3d v1.1.0.
// Verifies the three real-play fixes across TWO full consecutive cakes:
//   1. slow weighted slicing stroke (no instant snap) + overlapping cut guard
//   2. no automatic "다 담았어요" popup — only the dedicated button finishes plating
//   3. zero leftover pieces / crumbs / holders when the next cake is built
//   4. zero console / page errors throughout
// Headless Chromium (SwiftShader WebGL). Mobile (390×844) and desktop (1440×900) run in
// separate browser processes because SwiftShader only keeps one heavy WebGL context per process.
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
async function dragWorld(page, ax, az, bx, bz, steps = 14) {
  const y = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  const p1 = await page.evaluate(([x, y, z]) => window.__CAKE__.api.worldToScreen(x, y, z), [ax, y, az]);
  const p2 = await page.evaluate(([x, y, z]) => window.__CAKE__.api.worldToScreen(x, y, z), [bx, y, bz]);
  await page.mouse.move(p1.x, p1.y); await sleep(70);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(p1.x + (p2.x - p1.x) * i / steps, p1.y + (p2.y - p1.y) * i / steps); await sleep(10); }
  await page.mouse.up();
}
async function waitCutDone(page) {
  await page.waitForFunction(() => window.__CAKE__.api.getCut() === null, null, { timeout: 30000 });
  await sleep(120);
}
async function cutAndWait(page, ax, az, bx, bz) {
  await dragWorld(page, ax, az, bx, bz);
  await waitCutDone(page);
}
async function waitAllRest(page, timeout = 120000) {
  await page.waitForFunction(() => {
    const bs = window.__CAKE__.api.getBodies();
    return bs.length === 0 || bs.every((b) => b.resting && !b.held);
  }, null, { timeout });
}
async function dropAllPieces(page) {
  const doneIds = new Set(); let step = 0;
  for (let iter = 0; iter < 60; iter++) {
    const cur = await page.evaluate(() => window.__CAKE__.api.getBodies());
    const target = cur.find((b) => !doneIds.has(b.id) && !b.held && b.holder);
    if (!target) break;
    doneIds.add(target.id);
    const s = await page.evaluate(([x, z]) => window.__CAKE__.api.worldToScreen(x, 0.32, z), [target.x, target.z]);
    if (step % 3 === 0) {
      const c = await page.evaluate(() => window.__CAKE__.api.worldToScreen(0, 1.35, 0));
      await page.mouse.move(s.x, s.y); await sleep(50);
      await page.mouse.down();
      for (let k = 1; k <= 10; k++) { await page.mouse.move(s.x + (c.x - s.x) * k / 10, s.y + (c.y - s.y) * k / 10); await sleep(20); }
      await sleep(110);
      await page.mouse.up();
    } else {
      await page.mouse.click(s.x, s.y);
    }
    step++;
    await sleep(520);
  }
  return step;
}
async function installSummaryObserver(page) {
  await page.evaluate(() => {
    window.__summaryShows = 0;
    const el = document.getElementById('summarySheet');
    new MutationObserver(() => { if (el.classList.contains('show')) window.__summaryShows++; })
      .observe(el, { attributes: true, attributeFilter: ['class'] });
  });
}
const cleanStage = (info) => info.holders === 0 && info.holdersInScene === 0 && info.sceneChildren === info.baselineChildren &&
  info.crumbs === 0 && info.bodies === 0 && info.simBodies === 0 && info.pieces === 1 && info.pieceGroupsOnRoot === 1;

console.log('\n[E2E] mobile 390×844 — two full consecutive cakes');
{
  const { browser, page } = await openBrowser({ width: 390, height: 844 }, true);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);
  await installSummaryObserver(page);

  check('page loads & exposes 50 cake ids', (await page.evaluate(() => window.__CAKE__.api.cakeIds().length)) === 50);
  check('initial cake is 딸기 생크림 #01 & 완성 button disabled', (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '딸기 생크림' && await page.evaluate(() => document.getElementById('btnDone').disabled));
  check('dedicated 다 담았어요 button is hidden during slicing', await page.evaluate(() => document.getElementById('btnFinish').hidden));
  check('top bar has inline SVG icon buttons (rotate, mute)', await page.evaluate(() => document.querySelectorAll('#btnRotate svg, #btnMute svg').length === 3));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-hero.png` });

  // mute toggle
  await page.click('#btnMute');
  check('mute toggle swaps the icon', await page.evaluate(() => document.getElementById('icoSoundOff').style.display !== 'none'));
  await page.click('#btnMute');
  // rotate toggle on/off
  await page.click('#btnRotate');
  check('rotate mode toggles active class', await page.evaluate(() => document.getElementById('btnRotate').classList.contains('active')));
  await page.click('#btnRotate');
  await sleep(200);

  // catalog drawer on mobile: 50 items
  await page.click('#btnCatalog'); await sleep(500);
  check('catalog drawer lists all 50 cakes', (await page.evaluate(() => document.querySelectorAll('#catalogGrid .cat-item').length)) === 50);
  await page.click('#btnCloseCatalog'); await sleep(400);

  // ---------------- Cake #1: first cut — slow weighted stroke
  const topY = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  await page.evaluate(() => window.__CAKE__.api.setCutTimeScale(0.25)); // stretch the stroke so we can inspect & shoot mid-cut
  const tCutStart = Date.now();
  await dragWorld(page, -1.15, -0.28, 1.15, 0.32);
  const cutStarted = await page.waitForFunction(() => { const c = window.__CAKE__.api.getCut(); return c && c.phase === 'draw' && c.progress >= 0.30; }, null, { timeout: 8000 }).then(() => true).catch(() => false);
  check('lifting the finger starts a cut stroke instead of splitting instantly', cutStarted);
  const mid = await page.evaluate(() => { const c = window.__CAKE__.api.getCut(); const p = window.__CAKE__.api.getPieces(); return { cut: c, pieces: p.length, top: window.__CAKE__.api.cakeTop() }; });
  check('mid-stroke: blade is pressing into the cake top (below top, above board)', mid.cut && mid.cut.pose.y < mid.top - 0.02 && mid.cut.pose.y > 0.2, mid.cut ? `poseY=${mid.cut.pose.y.toFixed(3)} top=${mid.top.toFixed(3)}` : 'no cut');
  check('mid-stroke: knife mesh follows the stroke pose', Math.abs(mid.cut.knifeY - mid.cut.pose.y) < 0.02, mid.cut ? `knifeY=${mid.cut.knifeY.toFixed(3)}` : '');
  check('mid-stroke: halves are parting gradually (0 < gap < 1)', mid.cut && mid.cut.gap > 0 && mid.cut.gap < 0.999, mid.cut ? 'gap=' + mid.cut.gap.toFixed(3) : '');
  check('mid-stroke: 완성 button stays disabled until the stroke finishes', await page.evaluate(() => document.getElementById('btnDone').disabled));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.1-cutting.png` });

  // overlapping cut during the stroke is ignored (no geometry glitch)
  await dragWorld(page, -0.4, -1.0, 0.4, 1.0, 6);
  await sleep(150);
  const during = await page.evaluate(() => ({ cut: window.__CAKE__.api.getCut(), pieces: window.__CAKE__.api.getPieces().length }));
  check('overlapping drag mid-stroke is ignored (still one stroke, still 2 halves)', during.cut !== null && during.pieces === 2, `pieces=${during.pieces}`);

  // let the stroke finish in real time
  await page.evaluate(() => window.__CAKE__.api.setCutTimeScale(1));
  await waitCutDone(page);
  const strokeReal = Date.now() - tCutStart;
  check('stroke completes and unlocks 완성 button', !(await page.evaluate(() => document.getElementById('btnDone').disabled)));
  const afterFirst = await page.evaluate(() => window.__CAKE__.api.getPieces());
  check('first cut yields exactly 2 pieces', afterFirst.length === 2, 'pieces=' + afterFirst.length);
  const durs = await page.evaluate(() => window.__CAKE__.api.getCut());
  check('cut stroke is not active after completion', durs === null);

  // remaining crooked irregular cuts
  await cutAndWait(page, -0.35, -1.15, 0.45, 1.15);
  await cutAndWait(page, -1.1, 0.5, 1.1, -0.55);
  await cutAndWait(page, 0.6, -1.12, 0.15, 1.1);
  await sleep(900);
  const pieces = await page.evaluate(() => window.__CAKE__.api.getPieces());
  check('irregular drag cuts split cake into ≥8 irregular pieces', pieces.length >= 8, 'pieces=' + pieces.length);
  const areas = pieces.map((p) => p.area);
  const asym = Math.max(...areas) / Math.min(...areas);
  check('crooked cuts produce asymmetric / varied pieces', asym > 5, 'max/min area=' + asym.toFixed(1));
  check('pieces keep attached decorations', pieces.reduce((s, p) => s + p.decor, 0) >= 10);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-sliced.png` });

  // ---------------- plating Cake #1
  await page.click('#btnDone');
  await sleep(1700);
  const bodies0 = await page.evaluate(() => window.__CAKE__.api.getBodies());
  check('plating stage spawns one body per cut piece', bodies0.length === pieces.length, bodies0.length + ' vs ' + pieces.length);
  check('stage switches to plating', (await page.evaluate(() => window.__CAKE__.api.stats().phase)) === 'plating');
  check('plating shows the dedicated 다 담았어요 button and hides 케이크 완성', await page.evaluate(() => {
    const f = document.getElementById('btnFinish'), d = document.getElementById('btnDone');
    return !f.hidden && !f.disabled && d.hidden;
  }));

  const step = await dropAllPieces(page);
  check('every piece was dropped above the dish', step >= pieces.length, 'dropped ' + step);

  // let everything settle, then shoot the calm plating screen: NO popup, dedicated button visible
  await waitAllRest(page);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.1-plating-btn.png` });
  await page.screenshot({ path: `${OUT}/cake-slice-3d-plating.png` });
  const popped = await page.evaluate(() => ({ shown: !document.getElementById('summarySheet').hidden, count: window.__summaryShows }));
  check('NO automatic summary popup while/after plating (observer count = 0)', popped.count === 0 && !popped.shown, JSON.stringify(popped));
  check('다 담았어요 button is still visible & enabled after settling', await page.evaluate(() => { const f = document.getElementById('btnFinish'); return !f.hidden && !f.disabled; }));

  const st = await page.evaluate(() => window.__CAKE__.api.stats());
  check('physics produced overflow (넘침 ≥ 1)', st.spilled >= 1, 'spilled=' + st.spilled);
  check('physics produced fracture chunks (부서짐 ≥ 1)', st.broken >= 1, 'broken=' + st.broken);
  const squashed = await page.evaluate(() => window.__CAKE__.api.getBodies().some((b) => b.squash < 0.985 || b.squashRest < 0.995));
  check('physics produced squashed pieces', squashed);
  // linger a few seconds: still nothing may pop up on its own
  await sleep(3000);
  const poppedLater = await page.evaluate(() => ({ shown: !document.getElementById('summarySheet').hidden, count: window.__summaryShows }));
  check('still NO auto popup after lingering on the plating screen', poppedLater.count === 0 && !poppedLater.shown, JSON.stringify(poppedLater));

  // explicit finish → summary sheet
  await page.click('#btnFinish');
  await page.waitForFunction(() => !document.getElementById('summarySheet').hidden, null, { timeout: 5000 }).catch(() => {});
  await sleep(400);
  const sheetShown = await page.evaluate(() => !document.getElementById('summarySheet').hidden);
  check('tapping 다 담았어요 opens the summary sheet', sheetShown);
  const summaryText = await page.evaluate(() => document.getElementById('summaryStats').textContent);
  check('summary format 잘랐어요 · 조각 N개 · 넘침 M개 · 부서짐 K개', /^잘랐어요 · 조각 \d+개 · 넘침 \d+개 · 부서짐 \d+개$/.test(summaryText), summaryText);
  check('summary kicker is 담기 완료 (not the old auto-popup wording)', (await page.evaluate(() => document.querySelector('.sheet-kicker').textContent)) === '담기 완료');
  await sleep(700);
  const stats1 = await (await fetch(BASE + '/api/stats')).json();
  check('server recorded the finished cake (cakes_finished ≥ 1)', stats1.cakes_finished >= 1 && stats1.topCakes.length >= 1, JSON.stringify(stats1.topCakes));

  // ---------------- Cake #2: next cake must start completely clean
  await page.click('#btnNext');
  await sleep(1400);
  check('다음 케이크 advances to cake #02 초코 가나슈 in slicing phase', (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '초코 가나슈' && (await page.evaluate(() => window.__CAKE__.api.stats().phase)) === 'slicing');
  check('new cake resets 완성 button to disabled and hides 다 담았어요', await page.evaluate(() => { const d = document.getElementById('btnDone'), f = document.getElementById('btnFinish'); return !d.hidden && d.disabled && f.hidden; }));
  const info2 = await page.evaluate(() => window.__CAKE__.api.stageInfo());
  check('Cake #2 stage is clean: 0 leftover holders / crumbs / bodies, baseline scene children', cleanStage(info2), JSON.stringify(info2));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-v1.1-next-cake-clean.png` });

  // Cake #2: slice → plate → finish → next
  await cutAndWait(page, -1.1, 0.25, 1.1, -0.3);
  await cutAndWait(page, -0.3, -1.12, 0.35, 1.12);
  await sleep(600);
  const pieces2 = await page.evaluate(() => window.__CAKE__.api.getPieces());
  check('Cake #2 slices again into ≥4 pieces (blade works after reset)', pieces2.length >= 4, 'pieces=' + pieces2.length);
  await page.click('#btnDone');
  await sleep(1500);
  const b2 = await page.evaluate(() => window.__CAKE__.api.getBodies());
  check('Cake #2 plating has exactly its own pieces (no old bodies)', b2.length === pieces2.length, b2.length + ' vs ' + pieces2.length);
  const step2 = await dropAllPieces(page);
  check('Cake #2 pieces dropped', step2 >= pieces2.length, 'dropped ' + step2);
  await waitAllRest(page);
  await sleep(2000);
  const popped2 = await page.evaluate(() => ({ shown: !document.getElementById('summarySheet').hidden, count: window.__summaryShows }));
  check('Cake #2: still NO automatic popup during plating', popped2.count === 1 && !popped2.shown, JSON.stringify(popped2)); // exactly 1 = the manual tap on Cake #1
  await page.click('#btnFinish');
  await sleep(500);
  check('Cake #2: 다 담았어요 opens summary sheet', await page.evaluate(() => !document.getElementById('summarySheet').hidden));
  await page.click('#btnNext');
  await sleep(1400);
  check('Cake #3 is loaded (말차 크림) with a clean stage', (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '말차 크림' && cleanStage(await page.evaluate(() => window.__CAKE__.api.stageInfo())));
  const info3 = await page.evaluate(() => window.__CAKE__.api.stageInfo());
  check('Cake #3 stage audit: 0 holders in scene & at baseline', info3.holders === 0 && info3.holdersInScene === 0 && info3.sceneChildren === info3.baselineChildren && info3.crumbs === 0, JSON.stringify(info3));

  // catalog select while slicing: switch to 바스크 치즈 → clean stage
  await page.click('#btnCatalog'); await sleep(500);
  const picked = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#catalogGrid .cat-item')];
    const el = items.find((b) => b.textContent.includes('바스크 치즈'));
    if (el) el.click(); return !!el;
  });
  await sleep(1400);
  check('catalog drawer selects another cake (바스크 치즈) cleanly', picked && (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '바스크 치즈' && cleanStage(await page.evaluate(() => window.__CAKE__.api.stageInfo())));

  // catalog switch mid-plating: cut, plate, then pick another cake from the catalog → clean
  await cutAndWait(page, -1.0, 0.2, 1.0, -0.2);
  await page.click('#btnDone');
  await sleep(1500);
  await page.evaluate(() => window.__CAKE__.api.loadCakeById('strawberry-fresh-cream'));
  await sleep(1200);
  const info4 = await page.evaluate(() => window.__CAKE__.api.stageInfo());
  check('switching cake mid-plating resets cleanly (0 holders, baseline scene, 1 piece)', cleanStage(info4), JSON.stringify(info4));
  await browser.close();
}

console.log('\n[E2E] desktop 1440×900 hero + slow cut + catalog');
{
  const { browser, page } = await openBrowser({ width: 1440, height: 900 }, false);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-desktop-hero.png` });
  const topD = await page.evaluate(() => window.__CAKE__.api.cakeTop());
  // watch from inside the page so the stroke is caught even at low SwiftShader frame rates
  await page.evaluate(() => {
    window.__sawCut = { started: false, phase: null, pose: null, knifeY: null };
    const iv = setInterval(() => {
      const c = window.__CAKE__.api.getCut();
      if (c) { window.__sawCut.started = true; window.__sawCut.phase = c.phase; window.__sawCut.pose = c.pose; window.__sawCut.knifeY = c.knifeY; }
      else if (window.__sawCut.started) clearInterval(iv);
    }, 25);
  });
  await dragWorld(page, -1.2, -0.2, 1.2, 0.25, 16);
  await page.waitForFunction(() => window.__sawCut.started, null, { timeout: 6000 }).catch(() => {});
  await waitCutDone(page);
  const saw = await page.evaluate(() => window.__sawCut);
  check('desktop: slow cut stroke plays out on drag release (blade descends into the top)', saw.started && saw.pose && saw.pose.y < topD - 0.01 && saw.pose.y > 0.2, JSON.stringify(saw));
  check('desktop: cut finishes into 2 pieces & unlocks 완성', (await page.evaluate(() => window.__CAKE__.api.getPieces().length)) === 2 && !(await page.evaluate(() => document.getElementById('btnDone').disabled)));
  await page.click('#btnCatalog'); await sleep(800);
  check('desktop catalog shows 50 cakes', (await page.evaluate(() => document.querySelectorAll('#catalogGrid .cat-item').length)) === 50);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-catalog.png` });
  await browser.close();
}

check('no console / page errors across the whole run', errors.length === 0, errors.slice(0, 3).join(' | '));
srv.kill('SIGTERM');
console.log(`\n==== E2E RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
process.exit(0);
