// Pure slicing stroke state machine (no THREE / no DOM).
// A cut is no longer an instant snap: after the finger lifts, the knife performs a weighted,
// multi-beat stroke — press (edge touches the top) → draw (edge sweeps along the cut line while
// sinking into the cake with sawing resistance and a rocking tilt) → plunge (edge presses all the
// way down to the board) → done. The freshly split pieces are eased apart along the cut normal as
// the blade passes, so nothing teleports.

export const CUT_TIMING = Object.freeze({
  drawDur: 0.44,       // sweep along the cut line (seconds at speedK = 1)
  plungeDur: 0.15,     // final press from the top down to the board
  pressFrac: 0.34,     // portion of the draw spent sinking the edge into the top
  partStartFrac: 0.28, // draw fraction when the gap starts opening
  partEndFrac: 0.92,   // total fraction when the gap is fully open
  sawFreq: 5.0,        // sawing oscillations across the draw
  sawAmp: 0.055,       // sawing travel along the cut line (world units)
  startLift: 0.11,     // edge height above the cake top when the stroke starts
  pressDepth: 0.14,    // edge depth below the top while the blade draws through
  boardClear: 0.015,   // edge height above the board when the plunge finishes
  rockFreq: 2.6,       // rocking (tilt) oscillations across the draw
  rockAmp: 0.055,      // rocking tilt amplitude (radians)
  rollAmp: 0.06,       // slight roll of the blade face (radians)
  minLen: 0.14,        // shorter drags are taps, not cuts
  minTotal: 0.45,      // promised timing window (used by tests / tuning)
  maxTotal: 0.72,
});

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeInOutCubic = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
export const easeOutCubic = (p) => 1 - Math.pow(1 - p, 3);
export const easeInQuad = (p) => p * p;

// Total stroke length scales gently with how fast the user dragged (slow drag = heavier, longer).
export function cutDurations(speedK = 1) {
  const k = Math.max(0.88, Math.min(1.15, Number.isFinite(speedK) ? speedK : 1));
  return {
    drawDur: CUT_TIMING.drawDur * k,
    plungeDur: CUT_TIMING.plungeDur * Math.max(0.92, Math.min(1.08, k)),
  };
}

export function createCut({ ax, az, bx, bz, topY, boardTop, speedK = 1, minLen = CUT_TIMING.minLen }) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (!Number.isFinite(len) || len < minLen) return null;
  if (![ax, az, bx, bz, topY, boardTop].every(Number.isFinite)) return null;
  const ux = dx / len, uz = dz / len;
  const { drawDur, plungeDur } = cutDurations(speedK);
  return {
    ax, az, bx, bz, len, ux, uz, nx: -uz, nz: ux,
    topY, boardTop, drawDur, plungeDur, totalDur: drawDur + plungeDur,
    t: 0, phase: 'draw', done: false, crumbAcc: 0,
    pieces: [], crumbSpawns: [],
  };
}

// Advances the stroke clock. Returns the phase after this step: 'draw' | 'plunge' | 'done'.
export function stepCut(cut, dt) {
  if (!cut || cut.done) return cut ? cut.phase : null;
  cut.t = Math.min(cut.totalDur, cut.t + Math.max(0, dt));
  if (cut.t >= cut.totalDur) { cut.phase = 'done'; cut.done = true; }
  else if (cut.t >= cut.drawDur) cut.phase = 'plunge';
  else cut.phase = 'draw';
  return cut.phase;
}

// How far the two halves have parted (0 → 1, cubic ease-out) along the cut normal.
export function cutPart(cut) {
  const a = cut.drawDur * CUT_TIMING.partStartFrac;
  const b = cut.totalDur * CUT_TIMING.partEndFrac;
  const g = clamp01((cut.t - a) / Math.max(1e-4, b - a));
  return easeOutCubic(g);
}

// Blade pose for the current stroke time. The knife origin sits on the middle of the cutting edge,
// local +X points along the cut direction (yaw = atan2(-uz, ux)); tilt (rotateZ) rocks the edge.
export function cutPose(cut) {
  const yaw = Math.atan2(-cut.uz, cut.ux);
  if (cut.t < cut.drawDur) {
    const p = cut.t / cut.drawDur;
    const e = easeInOutCubic(p);
    const env = Math.sin(Math.min(1, p * 6) * Math.PI / 2);
    const saw = Math.sin(p * Math.PI * CUT_TIMING.sawFreq) * CUT_TIMING.sawAmp * (1 - 0.35 * p) * env;
    const along = Math.max(0, Math.min(cut.len, e * cut.len + saw));
    const press = easeOutCubic(clamp01(p / CUT_TIMING.pressFrac));
    const yAbove = CUT_TIMING.startLift * (1 - press);
    const depth = press * (CUT_TIMING.pressDepth + 0.02 * e);
    const rock = Math.sin(p * Math.PI * CUT_TIMING.rockFreq) * CUT_TIMING.rockAmp * press;
    const roll = Math.sin(p * Math.PI * (CUT_TIMING.rockFreq + 1.4)) * CUT_TIMING.rollAmp * press;
    return {
      x: cut.ax + cut.ux * along, y: cut.topY + yAbove - depth, z: cut.az + cut.uz * along,
      yaw, tilt: rock, roll, depth: cut.topY - (cut.topY + yAbove - depth),
      progress: p, phase: 'draw',
    };
  }
  const pp = clamp01((cut.t - cut.drawDur) / cut.plungeDur);
  const dip = cut.topY - CUT_TIMING.pressDepth - 0.02;
  const endY = cut.boardTop + CUT_TIMING.boardClear;
  const y = dip + (endY - dip) * easeInQuad(pp);
  return {
    x: cut.bx, y, z: cut.bz, yaw,
    tilt: (1 - pp) * Math.sin(CUT_TIMING.rockFreq * Math.PI) * CUT_TIMING.rockAmp * 0.5,
    roll: (1 - pp) * 0.02,
    depth: cut.topY - y,
    progress: 1, phase: cut.done ? 'done' : 'plunge',
  };
}

// Separation distance (world units) between the two halves for a cut line of length `len`.
export function cutGap(len) {
  return 0.058 + Math.min(0.04, len * 0.012);
}
