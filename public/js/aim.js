// Pure aiming math for free-angle knife cuts (no THREE / no DOM).
//
// v1.3.0 — fully free aiming: EVERY drag (whether it starts on the cake OR on the board outside
// it) places the cut line strictly through the two actual dragged points
//   pStart (pointer-down on the cake-top plane) → pEnd (current pointer on the same plane),
// extended as an infinite line to the cake rim so the preview covers the whole cake.
// There is NO automatic snapping to a diameter through the cake centre (0,0) any more — the
// centre dot on the cake top stays only as a visual reference the player may aim through by eye.
// The guide line / rim dots show the full chord across every cake piece, so the cut is visible
// even while a thumb covers the start point.

export const AIM = Object.freeze({
  deadZonePx: 8,     // smaller movement than this is a tap / pull-back cancel
  minChord: 0.14,    // shortest cake chord that can become a cut
});

// Screen-space drag vector → direction on the table plane, using the camera's ground basis
// ({ right:[x,z], up:[x,z] } projected & normalised). No plane raycast amplification, so aiming
// stays 1:1 and jitter-free from every camera preset (top-down, 3/4, low side).
export function screenDirToGround(dxPx, dyPx, basis) {
  if (!basis || !basis.right || !basis.up) return null;
  const x = dxPx * basis.right[0] - dyPx * basis.up[0];
  const z = dxPx * basis.right[1] - dyPx * basis.up[1];
  const l = Math.hypot(x, z);
  if (!(l > 1e-9) || !Number.isFinite(l)) return null;
  return { x: x / l, z: z / l };
}

// Direction from an anchored start point to the pointer's plane hit (free mode).
export function anchoredDir(ax, az, bx, bz, minDist = 0.02) {
  const dx = bx - ax, dz = bz - az;
  const l = Math.hypot(dx, dz);
  if (!(l >= minDist)) return null;
  return { x: dx / l, z: dz / l };
}

// Outermost chord of the cake pieces along the infinite line p + t·u.
// Returns { entry:[x,z], exit:[x,z], len } or null when the line misses the cake.
export function lineChord(polygons, px, pz, ux, uz) {
  let tMin = Infinity, tMax = -Infinity, hits = 0;
  for (const poly of polygons || []) {
    if (!poly || poly.length < 3) continue;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const sa = ux * (a[1] - pz) - uz * (a[0] - px);
      const sb = ux * (b[1] - pz) - uz * (b[0] - px);
      if (Math.abs(sa - sb) < 1e-12) continue;
      if ((sa <= 0 && sb >= 0) || (sa >= 0 && sb <= 0)) {
        const s = sa / (sa - sb);
        const cx = a[0] + (b[0] - a[0]) * s, cz = a[1] + (b[1] - a[1]) * s;
        const t = (cx - px) * ux + (cz - pz) * uz;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
        hits++;
      }
    }
  }
  if (hits < 2 || !Number.isFinite(tMin) || !Number.isFinite(tMax)) return null;
  if (tMax - tMin < AIM.minChord) return null;
  return {
    entry: [px + ux * tMin, pz + uz * tMin],
    exit: [px + ux * tMax, pz + uz * tMax],
    tMin, tMax, len: tMax - tMin,
  };
}

// Full aim solution for one pointer position.
// The line always passes through `anchor` (the actual pointer-down point on the cake-top plane)
// in direction `dir` (anchor → current pointer). `mode` is kept only as an informational label;
// it never snaps the line to the cake centre.
export function computeAim({ mode = 'free', anchor = null, dir = null, center = [0, 0], polygons = [] }) {
  const ax = anchor && Number.isFinite(anchor[0]) ? anchor[0] : center[0];
  const az = anchor && Number.isFinite(anchor[1]) ? anchor[1] : center[1];
  if (!dir || !Number.isFinite(dir.x) || !Number.isFinite(dir.z)) {
    return { active: false, mode, ux: 0, uz: 0, px: ax, pz: az, anchor: [ax, az], yaw: 0, chord: null, hits: false, entry: null, exit: null };
  }
  const ux = dir.x, uz = dir.z;
  const chord = lineChord(polygons, ax, az, ux, uz);
  return {
    active: true, mode, ux, uz, px: ax, pz: az, anchor: [ax, az],
    yaw: Math.atan2(-uz, ux),   // knife blade local +X follows the cut direction
    chord, hits: !!chord,
    entry: chord ? chord.entry : null,
    exit: chord ? chord.exit : null,
  };
}
