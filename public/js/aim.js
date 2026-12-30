// Pure aiming math for free-angle knife cuts (no THREE / no DOM).
//
// The cut line is always an infinite line laid on the cake-top plane:
//   • diameter mode — the drag started on the board / outside the cake: the line passes through
//     the cake centre in the direction of the drag gesture (perfect for n-equal splits).
//   • free mode     — the drag started on the cake: the line pivots around that exact start point
//     (off-centre, organic cuts).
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

// Full aim solution for one pointer position. `center` is the cake centre [0,0].
export function computeAim({ mode = 'diameter', anchor = [0, 0], dir = null, center = [0, 0], polygons = [] }) {
  if (!dir || !Number.isFinite(dir.x) || !Number.isFinite(dir.z)) {
    return { active: false, mode, ux: 0, uz: 0, px: center[0], pz: center[1], yaw: 0, chord: null, hits: false, entry: null, exit: null };
  }
  const ux = dir.x, uz = dir.z;
  const px = mode === 'diameter' ? center[0] : anchor[0];
  const pz = mode === 'diameter' ? center[1] : anchor[1];
  const chord = lineChord(polygons, px, pz, ux, uz);
  return {
    active: true, mode, ux, uz, px, pz,
    yaw: Math.atan2(-uz, ux),   // knife blade local +X follows the cut direction
    chord, hits: !!chord,
    entry: chord ? chord.entry : null,
    exit: chord ? chord.exit : null,
  };
}
