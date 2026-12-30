// Playwright E2E + visual capture for cake-slice-3d.
// Headless Chromium (SwiftShader WebGL). Mobile (390×844) and desktop (1440×900) run in
// separate browser processes because SwiftShader only keeps one heavy WebGL context per process.
// Env-specific paths can be overridden with PW_MODULE / CHROME_BIN / SYSROOT_LIB.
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
  await page.mouse.move(p1.x, p1.y); await sleep(90);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(p1.x + (p2.x - p1.x) * i / steps, p1.y + (p2.y - p1.y) * i / steps); await sleep(12); }
  await page.mouse.up(); await sleep(110);
}

console.log('\n[E2E] mobile 390×844 full loop');
{
  const { browser, page } = await openBrowser({ width: 390, height: 844 }, true);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);

  check('page loads & exposes 50 cake ids', (await page.evaluate(() => window.__CAKE__.api.cakeIds().length)) === 50);
  check('initial cake is 딸기 생크림 #01 & 완성 button disabled', (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '딸기 생크림' && await page.evaluate(() => document.getElementById('btnDone').disabled));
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

  // crooked irregular cuts (4 different angles)
  await dragWorld(page, -1.15, -0.28, 1.15, 0.32);
  await dragWorld(page, -0.35, -1.15, 0.45, 1.15);
  await dragWorld(page, -1.1, 0.5, 1.1, -0.55);
  await dragWorld(page, 0.6, -1.12, 0.15, 1.1);
  await sleep(1100);
  const pieces = await page.evaluate(() => window.__CAKE__.api.getPieces());
  check('irregular drag cuts split cake into ≥8 irregular pieces', pieces.length >= 8, 'pieces=' + pieces.length);
  const areas = pieces.map((p) => p.area);
  const asym = Math.max(...areas) / Math.min(...areas);
  check('crooked cuts produce asymmetric / varied pieces', asym > 5, 'max/min area=' + asym.toFixed(1));
  check('pieces keep attached decorations', pieces.reduce((s, p) => s + p.decor, 0) >= 10);
  check('케이크 완성 button enabled after cutting', !(await page.evaluate(() => document.getElementById('btnDone').disabled)));
  await page.screenshot({ path: `${OUT}/cake-slice-3d-sliced.png` });

  // plating
  await page.tap('#btnDone');
  await sleep(1700);
  const bodies0 = await page.evaluate(() => window.__CAKE__.api.getBodies());
  check('plating stage spawns one body per cut piece', bodies0.length === pieces.length, bodies0.length + ' vs ' + pieces.length);
  check('stage switches to plating', (await page.evaluate(() => window.__CAKE__.api.stats().phase)) === 'plating');
  await page.screenshot({ path: `${OUT}/cake-slice-3d-plating-start.png` });

  // drop every piece once: alternate tap-to-drop and drag-to-bowl
  const doneIds = new Set(); let step = 0;
  for (let iter = 0; iter < 45; iter++) {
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
    await sleep(560);
  }
  check('every piece was dropped above the dish', step >= pieces.length, 'dropped ' + step);

  // wait for the calm summary (headless SwiftShader sim runs slower than real time)
  let shown = false; const t0 = Date.now();
  while (Date.now() - t0 < 90000) { await sleep(1000); shown = await page.evaluate(() => !document.getElementById('summarySheet').hidden); if (shown) break; }
  check('summary sheet appears once every piece rests', shown);
  const summaryText = await page.evaluate(() => document.getElementById('summaryStats').textContent);
  check('summary format 잘랐어요 · 조각 N개 · 넘침 M개 · 부서짐 K개', /^잘랐어요 · 조각 \d+개 · 넘침 \d+개 · 부서짐 \d+개$/.test(summaryText), summaryText);
  const st = await page.evaluate(() => window.__CAKE__.api.stats());
  check('physics produced overflow (넘침 ≥ 1)', st.spilled >= 1, 'spilled=' + st.spilled);
  check('physics produced fracture chunks (부서짐 ≥ 1)', st.broken >= 1, 'broken=' + st.broken);
  const squashed = await page.evaluate(() => window.__CAKE__.api.getBodies().some((b) => b.squash < 0.93));
  check('physics produced squashed pieces', squashed);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-plating.png` });

  // next cake
  await page.click('#btnNext');
  await sleep(1500);
  check('다음 케이크 advances to cake #02 초코 가나슈 in slicing phase', (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '초코 가나슈' && (await page.evaluate(() => window.__CAKE__.api.stats().phase)) === 'slicing');
  check('new cake resets 완성 button to disabled', await page.evaluate(() => document.getElementById('btnDone').disabled));
  await sleep(600);
  // finish count recorded to server
  const stats = await (await fetch(BASE + '/api/stats')).json();
  check('server recorded the finished cake (cakes_finished ≥ 1)', stats.cakes_finished >= 1 && stats.topCakes.length >= 1, JSON.stringify(stats.topCakes));

  // catalog select: choose 바스크 치즈
  await page.click('#btnCatalog'); await sleep(500);
  const picked = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#catalogGrid .cat-item')];
    const el = items.find((b) => b.textContent.includes('바스크 치즈'));
    if (el) el.click(); return !!el;
  });
  await sleep(1400);
  check('catalog drawer selects another cake (바스크 치즈)', picked && (await page.evaluate(() => document.getElementById('cakeName').textContent)) === '바스크 치즈');
  await browser.close();
}

console.log('\n[E2E] desktop 1440×900 hero + catalog');
{
  const { browser, page } = await openBrowser({ width: 1440, height: 900 }, false);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__CAKE_READY__ === true, null, { timeout: 90000 });
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/cake-slice-3d-desktop-hero.png` });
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
