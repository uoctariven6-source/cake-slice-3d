// Knife-swipe knock physics for cut slices (pure functions — no THREE, no DOM).
//
// v1.2.1: DISABLED (KNOCK.enabled = false). applyKnock() refuses every impulse, stepKnock()
// clears residual slide/topple state, and neighborPush() is a no-op — cut pieces stay firmly
// planted where they were cut. The helpers below are kept so the behaviour could be re-enabled
// behind the single flag if ever wanted.
//
// When the blade is swung across an already-cut slice on the board (pieces.length >= 2, outside a
// locked cut stroke):
//   • a gentle / slow hit  → the slice SLIDES along the swipe direction with board friction
//   • a fast / strong swipe → the slice TIPS OVER onto its side (gravity-eased tilt up to ~87°,
//     pivoting on the edge in the swipe direction)
// Neighbouring slices get nudged apart (simple circle push). A slice's polygon area — and therefore
// its weight on the digital scale — is never changed by sliding or tipping.
import { pointInPoly, closestPointOnPolygon } from './geom2d.js';

export const KNOCK = Object.freeze({
  // v1.2.1: knife-swipe knock is disabled — cut slices stay firmly planted where they were cut
  // (no sliding, shifting, pushing or toppling when the blade moves near them).
  enabled: false,
  hitMinSpeed: 0.8,          // blade speed (world units/s) that starts pushing a slice
  slideFactor: 0.55,         // slide speed gained per unit of blade speed
  slideMax: 2.4,
  friction: 4.2,             // exponential board friction (1/s)
  tipBaseSpeed: 2.6,         // blade speed that topples a mid-size slice
  tipMin: 1.5,
  tipMax: 3.6,
  maxTilt: Math.PI / 2 * 0.97, // ~87.3° — lying on its side
  gravity: 7.5,              // topple angular acceleration
  tiltDamp: 1.1,
  cooldown: 0.16,            // seconds between impulses on the same slice
  bladeRadius: 0.18,         // blade contact radius around each sample point
  neighborPush: 0.35,        // fraction of closing speed transferred to a bumped neighbour
});

// Blade speed needed to topple a slice — narrower / smaller slices tip much more easily.
export function tipThreshold(area) {
  const a = Number.isFinite(area) && area > 0 ? area : 0.5;
  return Math.max(KNOCK.tipMin, Math.min(KNOCK.tipMax, KNOCK.tipBaseSpeed * (0.45 + a * 0.7)));
}

// What a blade impact of `speed` does to a slice of `area`: 'none' | 'slide' | 'tip'.
export function knockOutcome(area, speed) {
  if (!Number.isFinite(speed) || speed < KNOCK.hitMinSpeed) return 'none';
  return speed >= tipThreshold(area) ? 'tip' : 'slide';
}

// Blade disc (x, z, radius) against a slice polygon.
export function bladeTouches(poly, x, z, radius = KNOCK.bladeRadius) {
  if (!poly || poly.length < 3) return false;
  if (pointInPoly(poly, x, z)) return true;
  const c = closestPointOnPolygon(poly, x, z);
  return !!c && c.dist <= radius;
}

// Apply one blade impulse to a piece (mutates its knock state). (dx, dz) = unit swipe direction.
// `poly` is the piece-local polygon (centred on its centroid) — used to measure the topple pivot.
export function applyKnock(piece, dx, dz, speed, poly = null) {
  if (!KNOCK.enabled) return 'none'; // v1.2.1: knock disabled
  if (!piece) return 'none';
  if ((piece.knockCooldown || 0) > 0) return 'none';
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || !Number.isFinite(speed)) return 'none';
  const l = Math.hypot(dx, dz);
  if (!(l > 1e-6)) return 'none';
  dx /= l; dz /= l;
  const area = Number.isFinite(piece.area) ? piece.area : 0.5;
  let outcome = knockOutcome(area, speed);
  if (outcome === 'none') return 'none';

  if (outcome === 'tip' && piece.tipped) outcome = 'slide'; // already on its side → just slides
  if (outcome === 'tip') {
    piece.tipped = true;
    piece.tiltDirX = dx; piece.tiltDirZ = dz;
    piece.tiltAxisX = dz; piece.tiltAxisZ = -dx; // rotating about this axis tips the top toward (dx,dz)
    let e = 0;
    if (poly) for (const p of poly) e = Math.max(e, Math.abs(p[0] * dx + p[1] * dz));
    piece.tiltExtent = Math.max(0.08, Math.min(1.2, e || Math.sqrt(Math.max(0.01, area)) * 0.6));
    piece.tilt = Math.min(Math.max(Number.isFinite(piece.tilt) ? piece.tilt : 0, 0.02), KNOCK.maxTilt);
    piece.tiltVel = Math.min(6.5, 1.1 + (speed - tipThreshold(area)) * 1.3);
    const kick = Math.min(1.4, speed * 0.22);
    piece.kvx = (Number.isFinite(piece.kvx) ? piece.kvx : 0) + dx * kick;
    piece.kvz = (Number.isFinite(piece.kvz) ? piece.kvz : 0) + dz * kick;
    piece.knockCooldown = KNOCK.cooldown;
    return 'tip';
  }

  // slide / push
  const v = Math.min(KNOCK.slideMax, KNOCK.slideFactor * speed);
  piece.kvx = (Number.isFinite(piece.kvx) ? piece.kvx : 0) + dx * v;
  piece.kvz = (Number.isFinite(piece.kvz) ? piece.kvz : 0) + dz * v;
  piece.knockCooldown = KNOCK.cooldown;
  return 'slide';
}

// Integrate slide (board friction) + topple (gravity-eased tilt to ~87°) with a NaN guard.
export function stepKnock(piece, dt) {
  if (!piece) return;
  if (!KNOCK.enabled) {
    // v1.2.1: no knock motion — clear any residual slide/topple state so pieces sit still.
    piece.kx = 0; piece.kz = 0; piece.kvx = 0; piece.kvz = 0;
    piece.tilt = 0; piece.tiltVel = 0; piece.tiltLift = 0; piece.tipped = false;
    piece.knockCooldown = 0;
    return;
  }
  dt = Number.isFinite(dt) ? Math.max(0, Math.min(0.05, dt)) : 0;
  if ((piece.knockCooldown || 0) > 0) piece.knockCooldown = Math.max(0, piece.knockCooldown - dt);

  let kvx = Number.isFinite(piece.kvx) ? piece.kvx : 0;
  let kvz = Number.isFinite(piece.kvz) ? piece.kvz : 0;
  if (kvx !== 0 || kvz !== 0) {
    piece.kx = (Number.isFinite(piece.kx) ? piece.kx : 0) + kvx * dt;
    piece.kz = (Number.isFinite(piece.kz) ? piece.kz : 0) + kvz * dt;
    const decay = Math.exp(-KNOCK.friction * dt);
    kvx *= decay; kvz *= decay;
    if (Math.hypot(kvx, kvz) < 0.03) { kvx = 0; kvz = 0; }
  }
  piece.kvx = kvx; piece.kvz = kvz;

  let tilt = Number.isFinite(piece.tilt) ? piece.tilt : 0;
  let tiltVel = Number.isFinite(piece.tiltVel) ? piece.tiltVel : 0;
  if (tilt > 0 || tiltVel > 0) {
    if (tilt < KNOCK.maxTilt) {
      tiltVel += KNOCK.gravity * Math.sin(Math.max(0.06, tilt)) * dt;
      tiltVel *= Math.exp(-KNOCK.tiltDamp * dt);
      tilt += tiltVel * dt;
      if (tilt >= KNOCK.maxTilt) { tilt = KNOCK.maxTilt; tiltVel = 0; }
    } else tiltVel = 0;
  }
  piece.tilt = tilt; piece.tiltVel = tiltVel;
  piece.tiltLift = tilt > 0 ? (piece.tiltExtent || 0) * Math.sin(tilt) : 0;

  if (!Number.isFinite(piece.kx + piece.kz + piece.kvx + piece.kvz + piece.tilt + piece.tiltLift + (piece.tiltExtent || 0))) {
    piece.kx = 0; piece.kz = 0; piece.kvx = 0; piece.kvz = 0; piece.tilt = 0; piece.tiltVel = 0; piece.tiltLift = 0;
  }
}

// Simple circle push: a sliding slice transfers part of its closing speed to neighbours it bumps.
export function neighborPush(pieces) {
  if (!KNOCK.enabled) return; // v1.2.1: no neighbour nudging from blade knock
  const n = pieces.length;
  if (n < 2) return;
  const px = pieces.map((p) => (p.cx || 0) + (p.dx || 0) + (p.kx || 0));
  const pz = pieces.map((p) => (p.cz || 0) + (p.dz || 0) + (p.kz || 0));
  const rad = pieces.map((p) => Math.sqrt(Math.max(0.01, p.area || 0.1) / Math.PI) * 0.78);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = pieces[i], b = pieces[j];
      const dx = px[j] - px[i], dz = pz[j] - pz[i];
      const d = Math.hypot(dx, dz), minD = rad[i] + rad[j];
      if (d < 1e-4 || d >= minD) continue;
      const nx = dx / d, nz = dz / d;
      const avx = Number.isFinite(a.kvx) ? a.kvx : 0, avz = Number.isFinite(a.kvz) ? a.kvz : 0;
      const bvx = Number.isFinite(b.kvx) ? b.kvx : 0, bvz = Number.isFinite(b.kvz) ? b.kvz : 0;
      const closing = (avx - bvx) * nx + (avz - bvz) * nz;
      if (closing <= 0.05) continue;
      const push = closing * KNOCK.neighborPush;
      b.kvx = bvx + nx * push; b.kvz = bvz + nz * push;
      a.kvx = avx - nx * push * 0.6; a.kvz = avz - nz * push * 0.6;
      // tiny positional separation so neighbours visibly nudge apart
      const corr = Math.min(0.03, (minD - d) * 0.25);
      a.kx = (a.kx || 0) - nx * corr; a.kz = (a.kz || 0) - nz * corr;
      b.kx = (b.kx || 0) + nx * corr; b.kz = (b.kz || 0) + nz * corr;
      px[i] = (a.cx || 0) + (a.dx || 0) + a.kx; pz[i] = (a.cz || 0) + (a.dz || 0) + a.kz;
      px[j] = (b.cx || 0) + (b.dx || 0) + b.kx; pz[j] = (b.cz || 0) + (b.dz || 0) + b.kz;
      if (!Number.isFinite(a.kx + a.kz + a.kvx + a.kvz)) { a.kx = 0; a.kz = 0; a.kvx = 0; a.kvz = 0; }
      if (!Number.isFinite(b.kx + b.kz + b.kvx + b.kvz)) { b.kx = 0; b.kz = 0; b.kvx = 0; b.kvz = 0; }
    }
  }
}
