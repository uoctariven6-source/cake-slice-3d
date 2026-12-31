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
import {
  TARGET_CHOICES, randomTargetN, isValidTarget, estimateCakeWeight, computePieceWeights,
  computeAccuracy, sumWeights, formatGrams, formatPct,
  computeThreeScaleResult, THREE_SCALE_COUNT, THREE_SCALE_K,
} from '../public/js/scale.js';
import { AIM, screenDirToGround, anchoredDir, computeAim, lineChord } from '../public/js/aim.js';
import { KNOCK, tipThreshold, knockOutcome, bladeTouches, applyKnock, stepKnock, neighborPush } from '../public/js/knock.js';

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
// v1.2.1: shipped plating thresholds (gravity 15, breakSpeed 10.5, rimBreakFactor 0.9 as in app.js)
function makeAppSim(seed = 1) { return new PlatingSim({ bowl: BOWL, tableY: 0.2, gravity: 15, breakSpeed: 10.5, rimBreakFactor: 0.9, seed }); }
await test('v1.2.1: normal drops (tap auto-drop & drag-release heights) onto pan, rim, pile or board do NOT fracture', () => {
  const sim = makeAppSim(21);
  // tap auto-drop height (rimTop+0.36) onto the pan floor
  sim.addBody({ poly: circle(0.42), h: 1, x: 0.05, y: BOWL.rimTop + 0.36, z: 0.05, vy: -1.2 });
  // drag-release height (rimTop+0.8) onto the pan floor
  sim.addBody({ poly: circle(0.42), h: 1, x: -0.35, y: BOWL.rimTop + 0.8, z: 0.2 });
  // drag-release onto the rim band
  sim.addBody({ poly: circle(0.3), h: 1, x: BOWL.innerR + 0.06, y: BOWL.rimTop + 0.8, z: 0 });
  // release from the highest drag hover onto the pile / board outside the pan
  sim.addBody({ poly: circle(0.4), h: 1, x: 0.22, y: BOWL.rimTop + 1.9, z: -0.1 });
  sim.addBody({ poly: circle(0.4), h: 1, x: 1.9, y: BOWL.rimTop + 1.9, z: 0.3 });
  const evs = run(sim, 4.0);
  assert.equal(sim.stats.broken, 0, 'no fracture on ordinary drops (broken=' + sim.stats.broken + ')');
  assert.ok(!evs.some((e) => e.type === 'fracture'), 'no fracture event');
  assert.ok(evs.filter((e) => e.type === 'impact').length >= 4, 'landings still register impact events');
  assert.ok(sim.bodies.some((b) => b.squashRest < 0.98), 'gentle landing squash still happens');
  assert.ok(sim.bodies.every((b) => b.resting), 'everything settles');
});
await test('v1.2.1: only an extreme-velocity drop fractures (default thresholds breakSpeed 10.5 / rim 0.9)', () => {
  const sim = makeAppSim(22);
  sim.addBody({ poly: circle(0.5), h: 1, x: 0.1, y: BOWL.rimTop + 9, z: 0 });
  const evs = run(sim, 3.0);
  assert.ok(sim.stats.broken >= 1, 'extreme drop fractures (broken=' + sim.stats.broken + ')');
  assert.ok(evs.some((e) => e.type === 'fracture'), 'fracture event');
  // and the shared DEFAULTS are raised as well
  const dsim = new PlatingSim({ bowl: BOWL, tableY: 0.2 });
  assert.ok(dsim.opt.breakSpeed >= 10, 'default breakSpeed raised: ' + dsim.opt.breakSpeed);
  assert.ok(dsim.opt.rimBreakFactor >= 0.85, 'default rimBreakFactor raised: ' + dsim.opt.rimBreakFactor);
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


console.log('\n[8] Equal-share digital scale math (v1.2.0)');
await test('randomTargetN draws integers in 2..8 and never repeats the previous target', () => {
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const n = randomTargetN(mulberry32(1000 + i), null);
    assert.ok(Number.isInteger(n) && n >= 2 && n <= 8, 'n=' + n);
    seen.add(n);
  }
  assert.equal(seen.size, 7, 'covers 2..8: ' + [...seen].sort());
  assert.deepEqual([...TARGET_CHOICES], [2, 3, 4, 5, 6, 7, 8]);
  for (let prev = 2; prev <= 8; prev++) {
    for (let i = 0; i < 60; i++) assert.notEqual(randomTargetN(mulberry32(i * 31 + prev), prev), prev);
  }
  assert.ok(isValidTarget(2) && isValidTarget(8) && !isValidTarget(1) && !isValidTarget(9) && !isValidTarget(NaN));
});
await test('every one of the 50 cakes gets a realistic bakery weight (600–1000 g) that varies by type/height', () => {
  const weights = CAKES.map((c) => estimateCakeWeight(c));
  for (let i = 0; i < CAKES.length; i++) assert.ok(weights[i] >= 600 && weights[i] <= 1000, CAKES[i].id + ' ' + weights[i]);
  assert.ok(new Set(weights).size >= 15, 'weights vary across cakes: ' + new Set(weights).size);
  const cheese = CAKES.find((c) => /치즈/.test(c.id + c.name + c.tags.join(' ')));
  const light = CAKES.find((c) => /시폰|카스테라|롤/.test(c.id + c.name + c.tags.join(' ')));
  if (cheese && light) assert.ok(estimateCakeWeight(cheese) >= estimateCakeWeight(light), 'dense cheese >= light sponge');
  assert.ok(estimateCakeWeight(null) >= 600);
});
await test('piece weights follow real polygon area (+ small topping share) and are conserved', () => {
  const recipe = CAKES[0];
  const poly = makeBasePolygon('round', { radius: 1 });
  const r = splitPolygonByLine(poly, 0, 0, 1, 0, 0.001);
  const w = computePieceWeights([{ area: r.areaA, decor: [] }, { area: r.areaB, decor: [] }], recipe);
  assert.equal(w.totalWeight, estimateCakeWeight(recipe));
  assert.ok(Math.abs(w.pieceWeights.reduce((s, v) => s + v, 0) - w.totalWeight) < 1e-6, 'sum conserved');
  assert.ok(Math.abs(w.pieceWeights[0] - w.pieceWeights[1]) / w.totalWeight < 0.02, 'halves weigh alike');
  const w2 = computePieceWeights([{ area: 0.9, decor: [] }, { area: 0.3, decor: [] }, { area: 0.6, decor: [] }], recipe);
  assert.ok(w2.pieceWeights[0] > w2.pieceWeights[2] && w2.pieceWeights[2] > w2.pieceWeights[1], 'proportional to area');
  assert.ok(Math.abs(sumWeights(w2.pieceWeights) - w2.totalWeight) < 1e-6);
  const plain = computePieceWeights([{ area: 1, decor: [] }, { area: 1, decor: [] }], recipe).pieceWeights;
  const topped = computePieceWeights([{ area: 1, decor: [] }, { area: 1, decor: [1, 1, 1] }], recipe).pieceWeights;
  assert.ok(topped[1] > plain[1] && topped[1] > topped[0], 'topped slice weighs a little more');
  assert.ok(Math.abs(topped[0] + topped[1] - plain[0] - plain[1]) < 1e-6, 'topping share conserved');
  // degenerate input stays finite and conserved
  const deg = computePieceWeights([{ area: 0, decor: [] }, { area: NaN, decor: [] }], recipe);
  assert.ok(Math.abs(deg.pieceWeights[0] - deg.totalWeight / 2) < 1e-6);
  assert.deepEqual(computePieceWeights([], recipe).pieceWeights, []);
  assert.ok(Math.abs(computePieceWeights([], recipe).totalWeight - estimateCakeWeight(recipe)) < 1e-9);
});
await test('accuracy: exact equal N pieces → 100.0%; 100% is only possible with a matching count', () => {
  const a = computeAccuracy([150, 150, 150, 150], 4);
  assert.equal(a.accuracyPct, 100); assert.equal(a.countMatch, true); assert.equal(a.idealWeight, 150);
  assert.equal(computeAccuracy([100, 100, 100], 3).accuracyPct, 100);
  assert.equal(computeAccuracy([75, 75, 75, 75, 75, 75, 75, 75], 8).accuracyPct, 100);
  assert.equal(computeAccuracy([400, 400], 2).accuracyPct, 100);
  const few = computeAccuracy([150, 150, 150], 4);       // equal, but only 3 of 4 slices
  const many = computeAccuracy([120, 120, 120, 120, 120], 4); // 5 instead of 4
  assert.equal(few.countMatch, false); assert.equal(many.countMatch, false);
  assert.ok(few.accuracyPct < 100 && few.accuracyPct > 0, 'few pct=' + few.accuracyPct);
  assert.ok(many.accuracyPct < 100 && many.accuracyPct > 0, 'many pct=' + many.accuracyPct);
  assert.ok(few.accuracyPct <= 99 && many.accuracyPct <= 99, 'count mismatch can never score 100');
  assert.ok(many.accuracyPct > few.accuracyPct, 'a near-split scores higher than a missing slice');
});
await test('accuracy: slightly uneven split lands in the mid-90s', () => {
  const a = computeAccuracy([142, 158, 148, 152], 4);
  assert.ok(a.accuracyPct >= 95 && a.accuracyPct <= 97, 'pct=' + a.accuracyPct);
  const b = computeAccuracy([160, 140, 155, 145], 4);
  assert.ok(b.accuracyPct >= 93 && b.accuracyPct <= 97, 'pct=' + b.accuracyPct);
  assert.ok(a.accuracyPct > b.accuracyPct, 'closer split scores higher');
});
await test('accuracy: wildly uneven split drops to ~50–70% and a whole uncut cake scores very low', () => {
  const a = computeAccuracy([40, 80, 180, 300], 4);
  assert.ok(a.accuracyPct >= 50 && a.accuracyPct <= 70, 'pct=' + a.accuracyPct);
  const sliver = computeAccuracy([590, 5, 3, 2], 4);
  assert.ok(sliver.accuracyPct < 30, 'sliver pct=' + sliver.accuracyPct);
  const whole = computeAccuracy([800], 4);
  assert.ok(whole.accuracyPct < 10 && whole.countMatch === false, 'whole pct=' + whole.accuracyPct);
});
await test('accuracy: NaN / empty / zero-target safety — always finite 0..100', () => {
  for (const [ws, n] of [[[], 4], [[NaN, 100, 100], 3], [null, 4], [[0, 0, 0, 0], 4], [[100, 100], NaN], [[100, 100], 0], [[Infinity, 50, 50], 3], [[-5, 100], 2], [[150], undefined]]) {
    const r = computeAccuracy(ws, n);
    assert.ok(Number.isFinite(r.accuracyPct) && r.accuracyPct >= 0 && r.accuracyPct <= 100, JSON.stringify([ws, n, r]));
    assert.ok(Number.isFinite(r.idealWeight) && Number.isFinite(r.totalWeight));
  }
  assert.equal(computeAccuracy([150, 150, 150, 150], 4).accuracyPct, 100);
  assert.equal(formatPct(96.44), '96.4%'); assert.equal(formatGrams(152.4), '152g'); assert.equal(formatPct(NaN), '0.0%');
});

console.log('\n[9] Free-angle aiming math (v1.2.0)');
const roundPoly = makeBasePolygon('round', { radius: 1 });
await test('screenDirToGround maps the drag gesture 1:1 onto the table plane', () => {
  const basis = { right: [1, 0], up: [0, -1] }; // overhead & 3/4 & side all project to this ground basis
  const right = screenDirToGround(60, 0, basis);
  assert.ok(right && Math.abs(right.x - 1) < 1e-9 && Math.abs(right.z) < 1e-9);
  const up = screenDirToGround(0, -60, basis);
  assert.ok(up && Math.abs(up.x) < 1e-9 && Math.abs(up.z + 1) < 1e-9);
  const diag = screenDirToGround(30, -30, basis);
  assert.ok(diag && Math.abs(diag.x - Math.SQRT1_2) < 1e-6 && Math.abs(diag.z + Math.SQRT1_2) < 1e-6);
  const rot = { right: [0, 1], up: [1, 0] }; // camera orbited 90°: basis follows
  const r2 = screenDirToGround(10, 0, rot);
  assert.ok(Math.abs(r2.x) < 1e-9 && Math.abs(r2.z - 1) < 1e-9);
  assert.equal(screenDirToGround(0, 0, basis), null);
  assert.equal(screenDirToGround(10, 0, null), null);
});
await test('diameter aim: the line passes through the cake centre with the exact swipe angle', () => {
  const dir = screenDirToGround(50, -50, { right: [1, 0], up: [0, -1] });
  const aim = computeAim({ mode: 'diameter', dir, center: [0, 0], polygons: [roundPoly] });
  assert.ok(aim.active && aim.hits);
  assert.ok(Math.abs(aim.px) < 1e-9 && Math.abs(aim.pz) < 1e-9, 'anchored at centre');
  assert.ok(Math.abs(aim.ux - Math.SQRT1_2) < 1e-6 && Math.abs(aim.uz + Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(aim.yaw - Math.atan2(-aim.uz, aim.ux)) < 1e-12, 'blade yaw matches the line');
  assert.ok(Math.abs(aim.chord.len - 2) < 0.06, 'chord spans the cake: ' + aim.chord.len);
  assert.ok(Math.hypot(aim.entry[0], aim.entry[1]) > 0.9 && Math.hypot(aim.exit[0], aim.exit[1]) > 0.9, 'rim entry/exit dots');
  assert.ok(Math.abs(aim.entry[0] + aim.exit[0]) < 0.06 && Math.abs(aim.entry[1] + aim.exit[1]) < 0.06, 'opposite rim points');
});
await test('free aim: the line pivots around the start point on the cake (organic off-centre cuts)', () => {
  const anchor = [0.25, -0.4];
  const dir = anchoredDir(anchor[0], anchor[1], 1.0, -0.4);
  const aim = computeAim({ mode: 'free', anchor, dir, center: [0, 0], polygons: [roundPoly] });
  assert.ok(aim.hits && Math.abs(aim.pz + 0.4) < 1e-9, 'line stays on z=-0.4 (off-centre)');
  assert.ok(aim.chord.len > 1.5 && aim.chord.len < 2.0, 'chord ' + aim.chord.len.toFixed(2));
  assert.ok(aim.entry[0] < anchor[0] && aim.exit[0] > anchor[0], 'covers both sides of the start point');
  const d2 = anchoredDir(0, 0, 1, 1);
  const a2 = computeAim({ mode: 'free', anchor: [0, 0], dir: d2, center: [0, 0], polygons: [roundPoly] });
  assert.ok(Math.abs(a2.yaw - (-Math.PI / 4)) < 1e-9, 'blade yaw follows the 45° cut immediately');
  assert.equal(anchoredDir(0, 0, 0.01, 0, 0.04), null, 'tiny movement gives no direction');
});
await test('v1.3.0 free aim: a drag started OUTSIDE the cake cuts strictly along the dragged points — no pull to (0,0)', () => {
  // start on the board above the cake (off-centre), drag horizontally: the cut is the line z=-0.45
  const anchor = [0.42, -0.45], end = [1.9, -0.45];
  const dir = anchoredDir(anchor[0], anchor[1], end[0], end[1]);
  assert.ok(dir && Math.abs(dir.x - 1) < 1e-9 && Math.abs(dir.z) < 1e-9);
  const aim = computeAim({ mode: 'free', anchor, dir, center: [0, 0], polygons: [roundPoly] });
  assert.ok(aim.active && aim.hits);
  assert.ok(Math.abs(aim.pz + 0.45) < 1e-9, 'the line passes through the start point: pz=' + aim.pz);
  assert.ok(Math.abs(aim.px - 0.42) < 1e-9, 'anchor x kept');
  assert.ok(aim.chord.len > 1.6 && aim.chord.len < 1.9, 'off-centre chord ' + aim.chord.len.toFixed(2));
  assert.ok(Math.abs(aim.entry[1] + 0.45) < 1e-9 && Math.abs(aim.exit[1] + 0.45) < 1e-9, 'chord lies on z=-0.45');
  // every point of the chord is exactly on the infinite line through anchor with direction dir
  for (const p of [aim.entry, aim.exit]) {
    const cross = dir.x * (p[1] - anchor[1]) - dir.z * (p[0] - anchor[0]);
    assert.ok(Math.abs(cross) < 1e-9, 'entry/exit lie on the dragged line');
  }
  // even if a legacy caller passes mode:"diameter", the line never snaps to the centre
  const legacy = computeAim({ mode: 'diameter', anchor, dir, center: [0, 0], polygons: [roundPoly] });
  assert.ok(Math.abs(legacy.pz + 0.45) < 1e-9 && Math.abs(legacy.px - 0.42) < 1e-9, 'no automatic centre-passing');
  // sliding that line further off-centre moves the chord with it (no magnetic pull)
  const aim2 = computeAim({ mode: 'free', anchor: [0, -0.72], dir: { x: 1, z: 0 }, center: [0, 0], polygons: [roundPoly] });
  assert.ok(aim2.chord.len > 1.2 && aim2.chord.len < 1.5, 'narrow off-centre chord ' + aim2.chord.len.toFixed(2));
  // a drag from outside that never crosses the cake yields no chord (no hidden centre cut)
  const miss = computeAim({ mode: 'free', anchor: [0.3, -1.4], dir: { x: 1, z: 0 }, center: [0, 0], polygons: [roundPoly] });
  assert.equal(miss.active, true); assert.equal(miss.hits, false); assert.equal(miss.chord, null);
});
await test('aim against several cut pieces spans every piece; a line missing the cake has no chord', () => {
  const r = splitPolygonByLine(roundPoly, 0, 0, 1, 0, 0.001);
  const aim = computeAim({ mode: 'free', anchor: [0, 0], dir: { x: 1, z: 0.2 }, center: [0, 0], polygons: [r.a, r.b] });
  assert.ok(aim.hits && aim.chord.len > 1.7, 'spans both halves: ' + aim.chord.len);
  const miss = computeAim({ mode: 'free', anchor: [0, 1.5], dir: { x: 1, z: 0 }, center: [0, 0], polygons: [roundPoly] });
  assert.equal(miss.active, true); assert.equal(miss.hits, false); assert.equal(miss.chord, null);
  const bad = computeAim({ mode: 'free', anchor: [0, 0], dir: null, center: [0, 0], polygons: [roundPoly] });
  assert.equal(bad.active, false);
  assert.equal(lineChord([], 0, 0, 1, 0), null);
  assert.ok(AIM.deadZonePx <= 10);
});

console.log('\n[10] Knife-swipe knock DISABLED — slices stay planted (v1.2.1)');
function makePiece(area, cx = 0, cz = 0) {
  return {
    cx, cz, dx: 0, dz: 0, area, poly: makeBasePolygon('round', { radius: Math.sqrt(area / Math.PI) }), decor: [],
    kx: 0, kz: 0, kvx: 0, kvz: 0, tilt: 0, tiltVel: 0, tiltExtent: 0, tiltLift: 0, tipped: false, knockCooldown: 0,
  };
}
await test('v1.2.1: KNOCK is disabled — slow touch or fast swipe NEVER slides or topples a slice', () => {
  assert.equal(KNOCK.enabled, false, 'knock disabled');
  // the pure outcome helper still classifies speeds, but applyKnock refuses to act
  assert.equal(knockOutcome(0.8, 0.4), 'none');
  assert.equal(knockOutcome(0.8, 1.2), 'slide');
  assert.equal(knockOutcome(0.8, 5.0), 'tip');
  assert.ok(tipThreshold(0.15) < tipThreshold(1.2));
  for (const sp of [0.4, 1.2, 2.0, 5.0, 12]) {
    const p = makePiece(0.8);
    assert.equal(applyKnock(p, 1, 0, sp, p.poly), 'none', 'speed ' + sp + ' ignored');
    assert.equal(p.kvx, 0); assert.equal(p.kvz, 0); assert.equal(p.tilt, 0); assert.equal(p.tipped, false);
    for (let i = 0; i < 120; i++) stepKnock(p, 1 / 60);
    assert.equal(p.kx, 0, 'no slide'); assert.equal(p.kz, 0, 'no slide');
    assert.equal(p.tilt, 0, 'no topple'); assert.equal(p.tiltLift, 0, 'stays flat on the board');
  }
});
await test('v1.2.1: residual knock state is cleared and neighbours are never pushed', () => {
  const p = makePiece(0.6);
  p.kx = 0.4; p.kz = -0.2; p.kvx = 2; p.kvz = 1; p.tilt = 1.2; p.tiltVel = 3; p.tipped = true;
  stepKnock(p, 1 / 60);
  assert.equal(p.kx, 0); assert.equal(p.kz, 0); assert.equal(p.kvx, 0); assert.equal(p.kvz, 0);
  assert.equal(p.tilt, 0); assert.equal(p.tiltLift, 0); assert.equal(p.tipped, false);
  // even with an injected velocity, neighbourPush must not nudge anyone
  const a = makePiece(0.5, 0, 0), b = makePiece(0.5, 0.55, 0);
  a.kvx = 1.5;
  neighborPush([a, b]);
  assert.equal(b.kvx, 0, 'neighbour untouched'); assert.equal(a.kvx, 1.5); assert.equal(b.kx, 0); assert.equal(a.kx, 0);
  // geometry helper still valid; weights use polygon area only
  const square = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  assert.equal(bladeTouches(square, 0, 0, 0.18), true);
  assert.equal(bladeTouches(square, 0.62, 0, 0.18), true);
  assert.equal(bladeTouches(square, 0.9, 0, 0.18), false);
  const recipe = CAKES[0];
  const before = computePieceWeights([{ area: p.area, decor: [] }], recipe).pieceWeights[0];
  for (let i = 0; i < 120; i++) stepKnock(p, 1 / 60);
  const after = computePieceWeights([{ area: p.area, decor: [] }], recipe).pieceWeights[0];
  assert.equal(after, before, 'weight unchanged');
});
await test('v1.2.1: app.js slicing stage applies no knock impulse (no applyKnock, breakSpeed 10.5)', async () => {
  const appSrc = await (await import('node:fs/promises')).readFile(path.join(ROOT, 'public/js/app.js'), 'utf8');
  assert.ok(!appSrc.includes('applyKnock'), 'app.js never calls applyKnock');
  assert.ok(!/from '\.\/knock\.js'/.test(appSrc), 'app.js does not import the knock impulse module');
  assert.ok(appSrc.includes('breakSpeed: 10.5'), 'plating sim uses the raised fracture threshold');
  assert.ok(appSrc.includes("knockAt: () => 'none'"), 'test helper knockAt is a no-op');
});

console.log('\n[11] Three-scale weight comparison math (v1.3.0)');
await test('equal three scales → exactly 100.0% (ideal = total / 3)', () => {
  const r = computeThreeScaleResult([280, 280, 280], 840);
  assert.equal(r.accuracyPct, 100);
  assert.equal(r.idealWeight, 280);
  assert.equal(r.totalWeight, 840);
  assert.equal(r.maxDiff, 0);
  assert.equal(r.emptyScales, 0);
  assert.equal(r.targetN, 3);
  assert.equal(THREE_SCALE_COUNT, 3);
  assert.ok(THREE_SCALE_K > 0.5 && THREE_SCALE_K < 3);
  const r2 = computeThreeScaleResult([847 / 3, 847 / 3, 847 / 3], 847);
  assert.equal(r2.accuracyPct, 100);
});
await test('slightly uneven three scales → high 90s, closer scores higher', () => {
  const a = computeThreeScaleResult([270, 282, 288], 840);
  assert.ok(a.accuracyPct >= 94 && a.accuracyPct <= 98.5, 'pct=' + a.accuracyPct);
  assert.equal(a.maxDiff, 18);
  const b = computeThreeScaleResult([278, 284, 280], 842);
  assert.ok(b.accuracyPct > a.accuracyPct && b.accuracyPct >= 98, 'closer split scores higher: ' + b.accuracyPct);
  assert.ok(b.maxDiff === 6);
  const c = computeThreeScaleResult([230, 300, 310], 840);
  assert.ok(c.accuracyPct >= 80 && c.accuracyPct < a.accuracyPct, 'looser split ' + c.accuracyPct);
});
await test('unbalanced / empty scales are clearly penalised (all on one scale → low %)', () => {
  const one = computeThreeScaleResult([840, 0, 0], 840);
  assert.ok(one.accuracyPct < 25, 'all on one scale pct=' + one.accuracyPct);
  assert.equal(one.emptyScales, 2);
  assert.equal(one.maxDiff, 840);
  const two = computeThreeScaleResult([420, 420, 0], 840);
  assert.ok(two.accuracyPct > one.accuracyPct && two.accuracyPct < 60, 'two scales only pct=' + two.accuracyPct);
  assert.equal(two.emptyScales, 1);
  const nothing = computeThreeScaleResult([0, 0, 0], 840);
  assert.ok(nothing.accuracyPct < 5 && nothing.emptyScales === 3, 'empty pct=' + nothing.accuracyPct);
  // leaving pieces un-placed lowers the score too (sum placed < total → all scales under ideal)
  const partial = computeThreeScaleResult([280, 280, 0], 840);
  assert.ok(partial.accuracyPct < 60 && partial.unplacedWeight > 0, 'partial pct=' + partial.accuracyPct);
});
await test('three-scale result: NaN / negative / missing input is guarded, always finite 0..100', () => {
  for (const [ws, tot] of [[null, 840], [undefined, undefined], [[NaN, 100, 100], 840], [[Infinity, -50, 300], 840], [[100, 100], 840], [[100, 'x', 100], 'oops'], [[], 0], [[0, 0, 0], NaN], [[300, 300, 300], -5]]) {
    const r = computeThreeScaleResult(ws, tot);
    assert.ok(Number.isFinite(r.accuracyPct) && r.accuracyPct >= 0 && r.accuracyPct <= 100, JSON.stringify([ws, tot, r]));
    assert.ok(Number.isFinite(r.idealWeight) && Number.isFinite(r.totalWeight) && Number.isFinite(r.maxDiff));
    assert.equal(r.scaleWeights.length, 3);
    assert.ok(r.scaleWeights.every((v) => Number.isFinite(v) && v >= 0));
    assert.ok(r.emptyScales >= 0 && r.emptyScales <= 3);
  }
  // missing total falls back to the sum of the placed weights
  const fb = computeThreeScaleResult([200, 100, 100], NaN);
  assert.equal(fb.totalWeight, 400);
  assert.ok(fb.accuracyPct < 80 && fb.accuracyPct > 0);
});
await test('weight conservation: piece weights sum to the cake total and distribute across 3 scales', () => {
  const recipe = CAKES[7];
  const pieces = [{ area: 0.7, decor: 2 }, { area: 0.45, decor: 1 }, { area: 0.5, decor: 0 }, { area: 0.32, decor: 3 }, { area: 0.4, decor: 1 }, { area: 0.28, decor: 0 }];
  const info = computePieceWeights(pieces, recipe);
  const ws = info.pieceWeights;
  assert.ok(Math.abs(ws.reduce((s, v) => s + v, 0) - info.totalWeight) < 1e-6, 'piece weights conserve the cake');
  // hand-distribute the 6 pieces: 2 onto each scale
  const pans = [ws[0] + ws[5], ws[1] + ws[4], ws[2] + ws[3]];
  const r = computeThreeScaleResult(pans, info.totalWeight);
  assert.ok(Math.abs(r.scaleWeights.reduce((s, v) => s + v, 0) - info.totalWeight) < 1e-6, 'scale totals conserve the cake');
  assert.ok(Math.abs(r.idealWeight - info.totalWeight / 3) < 1e-9);
  assert.equal(r.maxDiff, Math.max(...pans) - Math.min(...pans));
  assert.ok(r.accuracyPct > 80 && r.accuracyPct <= 100, 'area-proportional distribution scores ' + r.accuracyPct);
});

console.log('\n[12] PlatingSim on three side-by-side pans (v1.3.0)');
const PANS3 = [
  { x: -1.52, z: 0.06, innerR: 0.52, outerR: 0.59, rimTop: 0.392, floorY: 0.392 },
  { x: 0, z: 0.06, innerR: 0.52, outerR: 0.59, rimTop: 0.392, floorY: 0.392 },
  { x: 1.52, z: 0.06, innerR: 0.52, outerR: 0.59, rimTop: 0.392, floorY: 0.392 },
];
function makeThreeSim(seed = 1) { return new PlatingSim({ pans: PANS3, board: { hw: 2.6, hd: 2.0 }, tableY: 0.2, marbleY: 0.0, gravity: 15, breakSpeed: 10.5, rimBreakFactor: 0.9, seed }); }
await test('a piece dropped over each of the 3 pans rests on its own pan floor and weighs on that pan only', () => {
  const sim = makeThreeSim(31);
  const bs = PANS3.map((p, i) => { const b = sim.addBody({ poly: circle(0.3), h: 1, x: p.x, y: p.floorY + 0.4, z: p.z, tag: 't' + i }); b.weightG = 100 * (i + 1); return b; });
  run(sim, 2.5);
  bs.forEach((b, i) => {
    assert.ok(b.resting, 'resting ' + i);
    assert.ok(Math.abs(b.y - PANS3[i].floorY) < 0.03, 'on pan floor ' + i + ' y=' + b.y.toFixed(3));
    assert.equal(sim.panIndexOf(b.x, b.z), i, 'panIndexOf → ' + i);
  });
  const sum = sim.summary();
  assert.equal(sum.spilled, 0);
  assert.equal(sum.inBowl, 3);
  assert.deepEqual(sum.perPan.map((p) => p.count), [1, 1, 1]);
  assert.deepEqual(sum.perPan.map((p) => p.weight), [100, 200, 300]);
  assert.equal(sim.stats.broken, 0, 'ordinary drops onto the compact pans do not fracture');
});
await test('pieces on different pans never stack on / support each other (they stay on their own pan)', () => {
  const sim = makeThreeSim(32);
  const big = circle(0.85); // overhangs a compact pan toward its neighbour
  const a = sim.addBody({ poly: big, h: 1, x: PANS3[0].x + 0.3, y: PANS3[0].floorY + 0.3, z: PANS3[0].z, tag: 'a' });
  const b = sim.addBody({ poly: big, h: 1, x: PANS3[1].x - 0.3, y: PANS3[1].floorY + 0.3, z: PANS3[1].z, tag: 'b' });
  run(sim, 2.5);
  assert.ok(a.resting && b.resting);
  assert.ok(Math.abs(a.y - PANS3[0].floorY) < 0.05, 'a on its pan floor y=' + a.y.toFixed(3));
  assert.ok(Math.abs(b.y - PANS3[1].floorY) < 0.05, 'b on its pan floor y=' + b.y.toFixed(3));
  assert.ok(!b.noPileSupport || b.y < PANS3[1].floorY + 0.05, 'no pile-overflow creep from the neighbour');
});
await test('a piece dropped between the scales or in front lands on the board / marble and counts as spilled', () => {
  const sim = makeThreeSim(33);
  const mid = sim.addBody({ poly: circle(0.25), h: 1, x: 0.76, y: 1.2, z: 0.06 }); // gap between pan 1 & 2
  const front = sim.addBody({ poly: circle(0.3), h: 1, x: 0.4, y: 1.2, z: 2.6 }); // marble in front of board
  run(sim, 2.5);
  assert.ok(mid.resting && Math.abs(mid.y - 0.2) < 0.03, 'gap piece on board top y=' + mid.y.toFixed(3));
  assert.ok(front.resting && Math.abs(front.y - 0.0) < 0.03, 'front piece on marble y=' + front.y.toFixed(3));
  const sum = sim.summary();
  assert.equal(sum.spilled, 2);
  assert.deepEqual(sum.perPan.map((p) => p.count), [0, 0, 0]);
});
await test('legacy single-bowl PlatingSim API is unchanged (bowl only → 1 pan)', () => {
  const sim = new PlatingSim({ bowl: BOWL, tableY: 0.2, gravity: 12, breakSpeed: 6.2, seed: 2 });
  assert.equal(sim.pans.length, 1);
  assert.equal(sim.pans[0].innerR, BOWL.innerR);
  const b = sim.addBody({ poly: circle(0.3), h: 1, x: 0, y: BOWL.rimTop + 0.4, z: 0 });
  run(sim, 2.0);
  assert.ok(b.resting && Math.abs(b.y - BOWL.floorY) < 0.03);
  assert.equal(sim.summary().spilled, 0);
});

console.log('\n[4] Server API (memory fallback + no-cache headers)');
const PORT = 4100 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATABASE_URL: '', PGSCHEMA: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', () => {}); srv.stderr.on('data', (d) => process.stderr.write('[srv] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await new Promise((r) => setTimeout(r, 150)); }

await test('GET /api/health returns ok, version 1.3.0', async () => {
  const r = await fetch(BASE + '/api/health'); const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.name, 'cake-slice-3d'); assert.equal(j.version, '1.3.0');
  assert.ok('connected' in j.db);
});
await test('POST /api/finish records session + gallery (old payload still works), GET /api/stats aggregates', async () => {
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
await test('POST /api/finish accepts v1.2.0 equal-share fields (targetN, actualN, accuracyPct) and sanitises them', async () => {
  const r = await fetch(BASE + '/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'acc-tok', cakeId: 'strawberry-fresh-cream', pieces: 4, spilled: 0, broken: 0, targetN: 4, actualN: 4, accuracyPct: 96.44 }) });
  const j = await r.json(); assert.equal(j.ok, true); assert.equal(j.stored, 'memory');
  assert.equal(j.session.target_n, 4); assert.equal(j.session.actual_n, 4); assert.equal(j.session.accuracy_pct, 96.4);
  const r2 = await fetch(BASE + '/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'acc-tok', cakeId: 'choco-ganache', pieces: 5, spilled: 0, broken: 0, targetN: 4, actualN: 5, accuracyPct: 72.8 }) });
  const j2 = await r2.json(); assert.equal(j2.session.accuracy_pct, 72.8); assert.equal(j2.session.best_accuracy_pct, 96.4, 'best accuracy kept');
  const r3 = await fetch(BASE + '/api/finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'acc-tok', cakeId: 'choco-ganache', pieces: 2, targetN: 'NaN!', actualN: -3, accuracyPct: 500 }) });
  const j3 = await r3.json(); assert.equal(j3.ok, true); assert.equal(j3.session.accuracy_pct, 100, 'clamped 0..100'); assert.equal(j3.session.actual_n, 0);
  const st = await (await fetch(BASE + '/api/stats')).json();
  assert.ok(typeof st.avgAccuracy === 'number' && st.avgAccuracy <= 100 && st.bestAccuracy <= 100, JSON.stringify({ avg: st.avgAccuracy, best: st.bestAccuracy }));
});
await test('static assets served with Cache-Control: no-cache and ?v= query in index.html', async () => {
  for (const p of ['/', '/css/style.css', '/js/app.js', '/js/cakes50.js', '/js/scale.js', '/js/aim.js', '/js/knock.js']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    const cc = r.headers.get('cache-control') || '';
    assert.ok(cc.includes('no-cache'), p + ' cache-control=' + cc);
    if (p === '/') { const html = await r.text(); assert.ok(html.includes('/css/style.css?v=1.3.0')); assert.ok(html.includes('/js/app.js?v=1.3.0')); }
  }
});
await test('index.html has the dedicated 「다 올렸어요」 button (hidden until weighing) and no auto-popup trigger', async () => {
  const html = await (await fetch(BASE + '/')).text();
  assert.ok(html.includes('id="btnFinish"'), 'btnFinish exists');
  assert.ok(/<button id="btnFinish"[^>]*\bhidden\b/.test(html), 'btnFinish hidden until weighing');
  assert.ok(html.includes('다 올렸어요'), 'dedicated done button label');
  assert.ok(!html.includes('접시에 다 담았어요'), 'old automatic popup kicker removed');
  assert.ok(!html.includes('다 담았어요'), 'old plating label replaced');
});
await test('index.html has the mission bar, viewpoint bar (비스듬히/위에서/옆에서/자유 회전) and accuracy result sheet', async () => {
  const html = await (await fetch(BASE + '/')).text();
  for (const id of ['missionTarget', 'missionCount', 'viewTilt', 'viewTop', 'viewSide', 'viewFree', 'resultLabel', 'resultPct', 'resultMismatch', 'resultBars', 'btnRetry', 'btnNext', 'landChip']) {
    assert.ok(html.includes(`id="${id}"`), 'missing #' + id);
  }
  for (const label of ['비스듬히', '위에서', '옆에서', '자유 회전', '다시 자르기', '다음 케이크']) assert.ok(html.includes(label), 'missing label ' + label);
  // no manual n picker (random mission target)
  assert.ok(!/id="targetPicker"/.test(html));
});
await test('package.json version bumped to 1.3.0', async () => {
  const pkg = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.3.0');
});
await test('v1.3.0 UI: three-scale mission, next-scale chip, serif three-scale result sheet (세 저울 일치율 / 최대 차이)', async () => {
  const html = await (await fetch(BASE + '/')).text();
  for (const id of ['nextScaleChip', 'nextScaleNo', 'nextScaleDots', 'resultMaxDiff']) assert.ok(html.includes(`id="${id}"`), 'missing #' + id);
  for (const label of ['목표 3개 저울 균형', '다음: 저울', '세 저울 비교', '세 저울 일치율', '이상적 무게']) assert.ok(html.includes(label), 'missing label ' + label);
  assert.ok(!html.includes('목표 4등분'), 'old n-equal mission label removed');
  const css = await (await fetch(BASE + '/css/style.css')).text();
  assert.ok(/serif/.test(css.split('.sheet-pct')[1].split('}')[0]), 'result % uses a serif face');
  assert.ok(css.includes('.next-chip') && css.includes('.sheet-maxdiff') && css.includes('.wt-tag'));
});
await test('v1.3.0 app.js: 3 pans wired, no centre-diameter snapping, keeps v1.2.1 protections', async () => {
  const appSrc = await (await import('node:fs/promises')).readFile(path.join(ROOT, 'public/js/app.js'), 'utf8');
  assert.ok(appSrc.includes('buildScales(scene)'), 'three scales built');
  assert.ok(appSrc.includes('computeThreeScaleResult(state.scaleTotals'), 'three-scale result used');
  assert.ok(appSrc.includes('pans: PANS.map'), 'sim runs on the three pans');
  assert.ok(appSrc.includes("drag.mode = 'free'"), 'every drag is a free cut');
  assert.ok(!appSrc.includes("mode: drag.mode === 'diameter'"), 'no diameter centre snapping');
  assert.ok(appSrc.includes('breakSpeed: 10.5'), 'v1.2.1 fracture threshold preserved');
  assert.ok(appSrc.includes('다 올렸어요') || appSrc.includes('finishPlating'), 'explicit finish kept');
});
await test('index.html contains no unicode emoji in buttons (inline SVG only)', async () => {
  const html = await (await fetch(BASE + '/')).text();
  const body = html.replace(/<svg[\s\S]*?<\/svg>/g, '');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(body), 'no emoji characters');
});
srv.kill('SIGTERM');

console.log(`\n==== UNIT RESULT: ${pass} passed, ${fail} failed ====`);
if (fail) { for (const [n, e] of failures) console.log('\nFAILED:', n, '\n', e && e.stack); process.exit(1); }
