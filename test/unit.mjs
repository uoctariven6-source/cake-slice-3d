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
import {
  CUT_TIMING, createCut, stepCut, cutPose, cutPart, cutDurations, cutGap, easeInOutCubic,
} from '../public/js/slicing.js';
import { StageRegistry } from '../public/js/stage.js';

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

console.log('\n[5] Slow slicing stroke state machine (v1.1.0)');
await test('short drags (< 0.14) are taps → no cut stroke is created', () => {
  assert.equal(createCut({ ax: 0, az: 0, bx: 0.05, bz: 0, topY: 1.25, boardTop: 0.2 }), null);
  assert.equal(createCut({ ax: 0, az: 0, bx: NaN, bz: 0, topY: 1.25, boardTop: 0.2 }), null);
});
await test('stroke lasts 0.45–0.72s (not an instant snap) across drag speeds', () => {
  for (const speedK of [0.88, 1.0, 1.15]) {
    const cut = createCut({ ax: -1.1, az: -0.3, bx: 1.1, bz: 0.35, topY: 1.25, boardTop: 0.2, speedK });
    assert.ok(cut, 'cut created');
    assert.ok(cut.totalDur >= 0.45 && cut.totalDur <= 0.72, 'totalDur ' + cut.totalDur);
    const d = cutDurations(speedK);
    assert.equal(cut.drawDur, d.drawDur);
    assert.ok(cut.plungeDur > 0);
  }
});
await test('phases advance draw → plunge → done and never report done early', () => {
  const cut = createCut({ ax: -1.1, az: 0, bx: 1.1, bz: 0, topY: 1.25, boardTop: 0.2 });
  assert.equal(cut.phase, 'draw');
  let guard = 0;
  while (!cut.done && guard++ < 1000) stepCut(cut, 1 / 120);
  assert.ok(guard < 1000, 'terminated');
  assert.equal(cut.phase, 'done');
  assert.ok(Math.abs(cut.t - cut.totalDur) < 1e-9);
  assert.ok(cut.totalDur >= 0.45, 'took at least 0.45s');
  // reconstruct phase order
  const seen = [];
  const c2 = createCut({ ax: -1.1, az: 0, bx: 1.1, bz: 0, topY: 1.25, boardTop: 0.2 });
  for (let i = 0; i < 400 && !c2.done; i++) { stepCut(c2, 1 / 120); if (seen[seen.length - 1] !== c2.phase) seen.push(c2.phase); }
  assert.deepEqual(seen, ['draw', 'plunge', 'done']);
  assert.equal(stepCut(c2, 1), 'done'); // stepping a finished cut stays done
});
await test('blade presses into the top, sweeps the cut line and ends on the board at B', () => {
  const topY = 1.25, boardTop = 0.2;
  const cut = createCut({ ax: -1.2, az: -0.3, bx: 1.2, bz: 0.4, topY, boardTop });
  const p0 = cutPose(cut);
  assert.ok(Math.abs(p0.y - (topY + CUT_TIMING.startLift)) < 1e-9, 'starts above the top');
  assert.ok(Math.abs(p0.x - (-1.2)) < 1e-9 && Math.abs(p0.z - (-0.3)) < 1e-9);
  let prevY = p0.y, enteredBelowTop = false, maxDev = 0;
  while (!cut.done) {
    stepCut(cut, 1 / 240);
    const pose = cutPose(cut);
    assert.ok(pose.y <= prevY + 1e-6, 'edge never lifts during the stroke');
    prevY = pose.y;
    if (pose.phase === 'draw') {
      if (pose.y < topY - 0.05) enteredBelowTop = true;
      const p = cut.t / cut.drawDur;
      const linear = Math.abs(cut.ax + cut.ux * easeInOutCubic(p) * cut.len);
      maxDev = Math.max(maxDev, Math.abs(pose.x - (cut.ax + cut.ux * easeInOutCubic(p) * cut.len)));
    }
  }
  assert.ok(enteredBelowTop, 'blade sinks into the cake top');
  assert.ok(maxDev > 0.01, 'sawing motion deviates from the smooth sweep: ' + maxDev.toFixed(3));
  const end = cutPose(cut);
  assert.ok(Math.abs(end.x - 1.2) < 1e-6 && Math.abs(end.z - 0.4) < 1e-6, 'ends at B');
  assert.ok(Math.abs(end.y - (boardTop + CUT_TIMING.boardClear)) < 1e-6, 'edge on the board: ' + end.y);
  assert.ok(Math.abs(end.tilt) < 1e-6 && end.phase === 'done');
});
await test('split halves part gradually (monotonic 0 → 1) instead of teleporting', () => {
  const cut = createCut({ ax: -1, az: 0, bx: 1, bz: 0, topY: 1.25, boardTop: 0.2 });
  assert.equal(cutPart(cut), 0, 'gap closed at the start');
  let prev = 0;
  while (!cut.done) {
    stepCut(cut, 1 / 240);
    const g = cutPart(cut);
    assert.ok(g >= prev - 1e-9, 'monotonic gap');
    assert.ok(g - prev < 0.06, 'per-step gap is eased, not a jump: ' + (g - prev).toFixed(3));
    prev = g;
  }
  assert.ok(Math.abs(cutPart(cut) - 1) < 1e-6, 'fully parted at the end');
  const gap = cutGap(2.4);
  assert.ok(gap >= 0.058 && gap <= 0.1, 'separation distance ' + gap);
});

console.log('\n[6] Stage registry: clean reset with zero leftovers');
function fakeHolder(meshes) {
  const h = {
    parent: { children: [1] }, removed: false,
    userData: { platingHolder: true },
    removeFromParent() { this.removed = true; },
    traverse(fn) { for (const m of meshes) fn(m); },
    meshes,
  };
  return h;
}
function fakeMesh(cakeGeo) {
  const m = { isMesh: true, userData: { cakeGeo }, disposed: 0, geometry: { dispose() { m.disposed++; } } };
  return m;
}
await test('StageRegistry.clear() removes AND disposes every registered holder exactly once', () => {
  const reg = new StageRegistry();
  const a1 = fakeMesh(true), a2 = fakeMesh(true), shared = fakeMesh(false);
  const b1 = fakeMesh(true);
  const ha = fakeHolder([a1, a2, shared]);
  const hb = fakeHolder([b1]);
  reg.add(ha); reg.add(hb);
  assert.equal(reg.size, 2);
  const n = reg.clear();
  assert.equal(n, 2);
  assert.equal(reg.size, 0);
  assert.ok(ha.removed && hb.removed, 'both detached from the scene');
  assert.equal(a1.disposed, 1); assert.equal(a2.disposed, 1); assert.equal(b1.disposed, 1);
  assert.equal(shared.disposed, 0, 'shared (cached) topping geometry is never disposed');
  assert.equal(reg.clear(), 0, 'second clear is a no-op');
  assert.equal(a1.disposed, 1, 'never double-disposed');
});
await test('StageRegistry.remove() cleans a single fractured parent while others remain', () => {
  const reg = new StageRegistry();
  const m1 = fakeMesh(true), m2 = fakeMesh(true);
  const h1 = fakeHolder([m1]), h2 = fakeHolder([m2]);
  reg.add(h1); reg.add(h2);
  assert.equal(reg.remove(h1), true);
  assert.equal(h1.removed, true); assert.equal(m1.disposed, 1);
  assert.equal(reg.size, 1); assert.ok(reg.has(h2)); assert.equal(m2.disposed, 0);
  assert.equal(reg.remove(h1), false, 'already removed');
  reg.clear();
  assert.equal(h2.removed, true); assert.equal(m2.disposed, 1);
});
await test('StageRegistry accepts plain disposable objects', () => {
  const reg = new StageRegistry();
  let n = 0;
  reg.add({ dispose() { n++; } });
  assert.equal(reg.clear(), 1);
  assert.equal(n, 1);
  assert.equal(reg.size, 0);
});

console.log('\n[7] Plating NaN / crash guard');
await test('a corrupted body (NaN position/velocity) is laid back down and stays finite', () => {
  const sim = makeSim(21);
  const b = sim.addBody({ poly: circle(0.3), h: 1, x: 0, y: BOWL.floorY, z: 0 });
  b.x = NaN; b.vy = Infinity; b.q = [NaN, 0, 0, 1];
  run(sim, 0.2);
  assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z), 'finite position');
  assert.ok(Number.isFinite(b.vx + b.vy + b.vz), 'finite velocity');
  assert.ok(b.q.every(Number.isFinite), 'finite quaternion');
  assert.ok(b.resting, 'settled calmly');
  assert.ok(Number.isFinite(sim.summary().spilled));
});

console.log('\n[4] Server API (memory fallback + no-cache headers)');
const PORT = 4100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATABASE_URL: '', PGSCHEMA: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', () => {}); srv.stderr.on('data', (d) => process.stderr.write('[srv] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }

await test('GET /api/health returns ok, version 1.1.0', async () => {
  const r = await fetch(BASE + '/api/health'); const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.name, 'cake-slice-3d'); assert.equal(j.version, '1.1.0');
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
    if (p === '/') { const html = await r.text(); assert.ok(html.includes('/css/style.css?v=1.1.0')); assert.ok(html.includes('/js/app.js?v=1.1.0')); }
  }
});
await test('index.html has the dedicated 「다 담았어요」 button (hidden until plating) and no auto-popup trigger', async () => {
  const html = await (await fetch(BASE + '/')).text();
  assert.ok(html.includes('id="btnFinish"'), 'btnFinish exists');
  assert.ok(/<button id="btnFinish"[^>]*\bhidden\b/.test(html), 'btnFinish hidden until plating');
  assert.ok(html.includes('다 담았어요'), 'dedicated done button label');
  assert.ok(!html.includes('접시에 다 담았어요'), 'old automatic popup kicker removed');
});
await test('package.json version bumped to 1.1.0', async () => {
  const pkg = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.1.0');
});
await test('index.html contains no unicode emoji in buttons (inline SVG only)', async () => {
  const html = await (await fetch(BASE + '/')).text();
  const body = html.replace(/<svg[\s\S]*?<\/svg>/g, '');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(body), 'no emoji characters');
});
srv.kill('SIGTERM');

console.log(`\n==== UNIT RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { for (const [n, e] of failures) console.log('\nFAILED:', n, '\n', e && e.stack); process.exit(1); }
