// Unit + API tests for cake-slice-3d (pure node, no browser).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CAKES, CAKE_COUNT } from '../public/js/cakes50.js';
import {
  makeBasePolygon, splitPolygonByLine, area, centroid, triangulate, jaggedEdge, pointInPoly,
  segmentCrossesPolygon, fracturePolygon, mulberry32, ensureCCW,
} from '../public/js/geom2d.js';
import { PlatingSim, qYaw } from '../public/js/physics-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; failures.push([name, e]); console.log('  ✗ ' + name + ' — ' + (e && e.message)); }
}

console.log('\n[1] 50 cakes catalog');
await test('exactly 50 cakes, unique ids & Korean names', () => {
  assert.equal(CAKE_COUNT, 50);
  const ids = new Set(CAKES.map((c) => c.id));
  const names = new Set(CAKES.map((c) => c.name));
  assert.equal(ids.size, 50);
  assert.equal(names.size, 50);
});
await test('every cake has layers, top finish, toppings and valid shape', () => {
  const shapes = new Set(['round', 'square', 'squareSmall', 'loaf', 'oval', 'hex', 'heart']);
  for (const c of CAKES) {
    assert.ok(c.name && c.name.length >= 2, c.id + ' name');
    assert.ok(Array.isArray(c.tags) && c.tags.length >= 1, c.id + ' tags');
    assert.ok(Array.isArray(c.layers) && c.layers.length >= 1, c.id + ' layers');
    assert.ok(c.top && c.top.style, c.id + ' top.style');
    assert.ok(Array.isArray(c.toppings), c.id + ' toppings');
    assert.ok(shapes.has(c.shape), c.id + ' shape ' + c.shape);
    assert.ok(c.height > 0.5 && c.height < 1.6, c.id + ' height');
    assert.ok(c.accent && /^#[0-9a-f]{6}$/i.test(c.accent), c.id + ' accent');
    for (const L of c.layers) assert.ok(/^#[0-9a-f]{6}$/i.test(L.c), c.id + ' layer color ' + L.c);
  }
});
await test('at least 25 distinct topping kinds are used across the catalog', () => {
  const kinds = new Set();
  for (const c of CAKES) for (const t of c.toppings) kinds.add(t.kind);
  assert.ok(kinds.size >= 25, 'topping kinds: ' + kinds.size);
});
await test('all base shapes generate valid CCW polygons', () => {
  for (const shape of ['round', 'square', 'squareSmall', 'loaf', 'oval', 'hex', 'heart']) {
    const p = makeBasePolygon(shape, { radius: 1 });
    assert.ok(p.length >= 20, shape + ' vertices ' + p.length);
    assert.ok(area(p) > 0.3, shape + ' area ' + area(p));
    // winding CCW (positive signed area → triangulate returns n-2 tris)
    const tris = triangulate(p);
    assert.equal(tris.length, p.length - 2, shape + ' triangulation');
  }
});

console.log('\n[2] Irregular polygon slicing');
await test('straight vertical cut splits a round cake into two equal halves (area preserved)', () => {
  const poly = makeBasePolygon('round', { radius: 1 });
  const total = area(poly);
  const r = splitPolygonByLine(poly, 0, 0, 0, 1, 0.001);
  assert.ok(r, 'should split');
  assert.ok(Math.abs(r.areaA - r.areaB) < 0.06, 'halves near-symmetric');
  assert.ok(Math.abs(r.areaA + r.areaB - total) < 1e-3, 'area conserved');
});
await test('a crooked odd-angle line yields asymmetric, crooked pieces that keep the exact cut vertices', () => {
  const poly = makeBasePolygon('round', { radius: 1 });
  const r = splitPolygonByLine(poly, -0.2, 0.35, 1, 0.62, 0.001);
  assert.ok(r);
  const ratio = Math.min(r.areaA, r.areaB) / Math.max(r.areaA, r.areaB);
  assert.ok(ratio < 0.85, 'asymmetric pieces ratio ' + ratio.toFixed(3));
  // both pieces have vertices lying exactly on the cut line
  for (const pc of [r.a, r.b]) {
    const onLine = pc.filter((p) => Math.abs(1 * (p[1] - 0.35) - 0.62 * (p[0] + 0.2)) < 1e-6).length;
    assert.ok(onLine >= 2, 'piece keeps cut-edge vertices');
  }
  // the cut edge direction is the exact drag direction → crooked pieces come from crooked cuts
  const total = area(poly);
  assert.ok(Math.abs(r.areaA + r.areaB - total) < 1e-3);
});
await test('successive irregular cuts accumulate pieces and areas stay conserved', () => {
  let pieces = [makeBasePolygon('round', { radius: 1 })];
  const total = area(pieces[0]);
  const rng = mulberry32(42);
  const cuts = [[-1, -0.35, 1, 0.4], [-0.3, -1, 0.45, 1], [0.2, -1, -0.1, 1], [-1, 0.1, 1, -0.25]];
  for (const [ax, az, bx, bz] of cuts) {
    const dx = bx - ax, dz = bz - az;
    const next = [];
    for (const p of pieces) {
      if (!segmentCrossesPolygon(p, ax, az, bx, bz)) { next.push(p); continue; }
      const r = splitPolygonByLine(p, ax, az, dx, dz, 0.0016);
      if (r) next.push(r.a, r.b); else next.push(p);
    }
    pieces = next;
    const sum = pieces.reduce((s, p) => s + area(p), 0);
    assert.ok(Math.abs(sum - total) < 2e-3, 'area conserved after cut');
  }
  assert.ok(pieces.length >= 6, 'piece count grew to ' + pieces.length);
});
await test('a grazing sliver cut produces a thin sliver piece, not a rejected cut', () => {
  const poly = makeBasePolygon('round', { radius: 1 });
  const r = splitPolygonByLine(poly, 0.93, 0, 0, 1, 0.0015);
  assert.ok(r, 'sliver split');
  const minA = Math.min(r.areaA, r.areaB);
  assert.ok(minA < 0.06 && minA > 0.0015, 'sliver area ' + minA);
  assert.ok(pointInPoly(r.a, centroid(r.a)[0], centroid(r.a)[1]));
});
await test('a line that misses / only touches the cake is not a cut', () => {
  const poly = makeBasePolygon('round', { radius: 1 });
  assert.equal(splitPolygonByLine(poly, 1.5, 0, 0, 1, 0.001), null);
  assert.equal(splitPolygonByLine(poly, 1.0, 0, 0, 1, 0.001), null); // tangent
  assert.equal(segmentCrossesPolygon(poly, 1.3, -1, 1.3, 1), false);
});
await test('jagged cut walls are deterministic, organic (displaced) and welded at corners', () => {
  const a = jaggedEdge(0, 0, 1.2, 0.3, 1234, 1);
  const b = jaggedEdge(0, 0, 1.2, 0.3, 1234, 1);
  assert.deepEqual(a, b);
  assert.equal(a[0].d, 0); assert.equal(a[a.length - 1].d, 0);
  const maxD = Math.max(...a.map((p) => Math.abs(p.d)));
  assert.ok(maxD > 0.005 && maxD < 0.05, 'organic jag amplitude ' + maxD);
  const c = jaggedEdge(0, 0, 1.2, 0.3, 9999, 1);
  assert.notEqual(a[3].d, c[3].d);
});
await test('square / oval / loaf shapes also split cleanly', () => {
  for (const shape of ['square', 'squareSmall', 'loaf', 'oval', 'hex']) {
    const p = makeBasePolygon(shape, { radius: 1 });
    const r = splitPolygonByLine(p, -0.1, 0.05, 1, 0.31, 0.001);
    assert.ok(r, shape + ' split');
    assert.ok(Math.abs(r.areaA + r.areaB - area(p)) < 1e-3, shape + ' area');
  }
});
await test('fracturePolygon splits a chunk into smaller convex pieces (area conserved)', () => {
  const poly = makeBasePolygon('round', { radius: 0.6 });
  const rng = mulberry32(7);
  const r = fracturePolygon(poly, rng, 0.02);
  assert.ok(r);
  assert.ok(area(r.a) < area(poly) && area(r.b) < area(poly));
  assert.ok(Math.abs(area(r.a) + area(r.b) - area(poly)) < 1e-3);
});

console.log('\n[3] Plating physics');
const BOWL = { x: 0, z: 0, innerR: 1.0, outerR: 1.27, rimTop: 0.72, floorY: 0.315 };
function makeSim(seed = 1) { return new PlatingSim({ bowl: BOWL, tableY: 0.2, gravity: 12, breakSpeed: 6.2, seed }); }
function run(sim, seconds, dt = 1 / 120) { const evs = []; for (let t = 0; t < seconds; t += dt) evs.push(...sim.step(dt)); return evs; }
function circle(r, n = 16) { const p = []; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283; p.push([Math.cos(a) * r, Math.sin(a) * r]); } return ensureCCW(p); }

await test('a piece dropped into the bowl rests on the bowl floor inside (no spill)', () => {
  const sim = makeSim(3);
  const b = sim.addBody({ poly: circle(0.4), h: 1, x: 0, y: BOWL.rimTop + 0.6, z: 0 });
  run(sim, 2.5);
  assert.ok(b.resting, 'resting');
  assert.ok(Math.abs(b.y - BOWL.floorY) < 0.03, 'rests on bowl floor y=' + b.y.toFixed(3));
  assert.equal(sim.summary().spilled, 0);
  assert.equal(sim.stats.broken, 0);
});
await test('landing from height squashes the piece (plastic deformation) and impacts emit sound events', () => {
  const sim = makeSim(4);
  const b = sim.addBody({ poly: circle(0.35), h: 1, x: 0, y: BOWL.rimTop + 0.85, z: 0 });
  const evs = run(sim, 2.5);
  assert.ok(evs.some((e) => e.type === 'impact'), 'impact event');
  assert.ok(b.squashRest < 1, 'permanent squash ' + b.squashRest);
  assert.ok(b.squashRest > 0.55, 'not flattened to nothing ' + b.squashRest);
  assert.ok(b.resting);
});
await test('hard drop onto the rim fractures the piece and scatters smaller chunks', () => {
  const sim = makeSim(5);
  const p = circle(0.55);
  const b = sim.addBody({ poly: p, h: 1, x: BOWL.innerR + 0.05, y: BOWL.rimTop + 2.2, z: 0 });
  const evs = run(sim, 3.0);
  assert.ok(sim.stats.broken >= 1, 'broken count ' + sim.stats.broken);
  assert.ok(evs.some((e) => e.type === 'fracture'), 'fracture event');
  assert.ok(evs.some((e) => e.type === 'clink'), 'ceramic clink event near rim');
  assert.ok(!sim.bodies.includes(b), 'parent removed');
  assert.ok(sim.bodies.length >= 2, 'children spawned ' + sim.bodies.length);
  const totalArea = sim.bodies.reduce((s, x) => s + x.area, 0);
  assert.ok(totalArea > 0.6 * area(p), 'fracture preserves most area ' + (totalArea / area(p)).toFixed(2));
});
await test('a piece dropped outside the bowl falls onto the table/board outside and counts as spilled', () => {
  const sim = makeSim(6);
  const b = sim.addBody({ poly: circle(0.3), h: 1, x: 2.0, y: 1.4, z: 0.2 });
  run(sim, 2.5);
  assert.ok(b.resting);
  assert.ok(Math.abs(b.y - 0.2) < 0.02, 'on board top y=' + b.y.toFixed(3));
  assert.equal(sim.summary().spilled, 1);
});
await test('a full sliced cake (8 pieces) dropped in overflows the rim — spill/squash/fracture all emerge naturally', () => {
  const sim = makeSim(11);
  // slice a radius-1 cake into 8 pieces (4 straight cuts)
  const rng = mulberry32(2024);
  const lines = [[-1.2, -0.25, 1.2, 0.3], [-0.2, -1.2, 0.3, 1.2], [-1.1, 0.45, 1.1, -0.45], [0.35, -1.2, -0.3, 1.2]];
  let pieces = [makeBasePolygon('round', { radius: 1 })];
  for (const [ax, az, bx, bz] of lines) {
    const next = [];
    for (const p of pieces) {
      const r = splitPolygonByLine(p, ax, az, bx - ax, bz - az, 0.01);
      if (r) next.push(r.a, r.b); else next.push(p);
    }
    pieces = next;
  }
  assert.ok(pieces.length >= 8, 'pieces ' + pieces.length);
  pieces.forEach((p, i) => {
    const c = centroid(p);
    sim.addBody({ poly: p, h: 1, x: c[0], z: c[1], y: BOWL.rimTop + 0.8 + (i % 3) * 0.25 });
  });
  // drop all of them into the bowl one by one from above the center
  let t = 0;
  for (const b of sim.bodies.slice()) {
    sim.hold(b); b.x = (rng() - 0.5) * 0.35; b.z = (rng() - 0.5) * 0.35; b.y = BOWL.rimTop + 1.0 + rng() * 0.3; b.q = qYaw(rng() * 6.28);
    sim.moveHeld(b, b.x, b.y, b.z, 1); sim.release(b);
    run(sim, 1.6);
  }
  run(sim, 4.0);
  const sum = sim.summary();
  const squashed = sim.bodies.filter((b) => b.squashRest < 0.98).length;
  console.log(`      → bodies=${sim.bodies.length} spilled=${sum.spilled} broken=${sim.stats.broken} squashed=${squashed} inBowl=${sum.inBowl}`);
  assert.ok(sum.spilled >= 1, 'some pieces overflowed the rim');
  assert.ok(squashed >= 1, 'some pieces were visibly squashed');
  assert.ok(sim.bodies.every((b) => b.resting), 'everything settled');
  // every body rests with center inside bowl or on the board
  for (const b of sim.bodies) {
    const d = Math.hypot(b.x - BOWL.x, b.z - BOWL.z);
    assert.ok(d < BOWL.innerR || Math.abs(b.y - 0.2) < 0.06 || d < BOWL.outerR + 0.3, 'beyond rim should land on table y=' + b.y.toFixed(2) + ' d=' + d.toFixed(2));
  }
});
await test('deterministic: same seed produces identical final state', () => {
  function scenario() {
    const sim = makeSim(77);
    for (let i = 0; i < 5; i++) {
      const b = sim.addBody({ poly: circle(0.45), h: 1, x: (i - 2) * 0.08, z: (i % 2) * 0.1, y: BOWL.rimTop + 1.2 + i * 0.1 });
      run(sim, 1.4);
    }
    run(sim, 3);
    return sim.summary();
  }
  assert.deepEqual(scenario(), scenario());
});

console.log('\n[4] Server API (memory fallback + no-cache headers)');
const PORT = 4100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATABASE_URL: '', PGSCHEMA: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', () => {}); srv.stderr.on('data', (d) => process.stderr.write('[srv] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }

await test('GET /api/health returns ok, version 1.0.0', async () => {
  const r = await fetch(BASE + '/api/health'); const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.name, 'cake-slice-3d'); assert.equal(j.version, '1.0.0');
  assert.ok('connected' in j.db);
});
await test('POST /api/finish records session + gallery, GET /api/stats aggregates', async () => {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(BASE + '/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'test-tok', cakeId: i ? 'choco-ganache' : 'strawberry-fresh-cream', pieces: 6 + i, spilled: 1, broken: i }) });
    const j = await r.json(); assert.equal(j.ok, true);
  }
  const bad = await fetch(BASE + '/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'x' }) });
  assert.equal(bad.status, 400);
  const st = await (await fetch(BASE + '/api/stats')).json();
  assert.equal(st.ok, true);
  assert.ok(st.cakes_finished >= 2, 'cakes finished ' + st.cakes_finished);
  assert.ok(st.pieces_plated >= 13);
  assert.ok(st.topCakes.length >= 1);
});
await test('static assets served with Cache-Control: no-cache and ?v= query in index.html', async () => {
  for (const p of ['/', '/css/style.css', '/js/app.js', '/js/cakes50.js']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    const cc = r.headers.get('cache-control') || '';
    assert.ok(cc.includes('no-cache'), p + ' cache-control=' + cc);
    if (p === '/') { const html = await r.text(); assert.ok(html.includes('/css/style.css?v=1.0.0')); assert.ok(html.includes('/js/app.js?v=1.0.0')); }
  }
});
await test('index.html contains no unicode emoji in buttons (inline SVG only)', async () => {
  const html = await (await fetch(BASE + '/')).text();
  const body = html.replace(/<svg[\s\S]*?<\/svg>/g, '');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(body), 'no emoji characters');
});
srv.kill('SIGTERM');

console.log(`\n==== UNIT RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { for (const [n, e] of failures) console.log('\nFAILED:', n, '\n', e && e.stack); process.exit(1); }
