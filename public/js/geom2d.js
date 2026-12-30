// Pure 2D polygon geometry for irregular cake slicing (no DOM / no THREE dependency)
// Coordinates are [x, z] arrays in the cake's local XZ plane.

export function signedArea(poly) {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}
export function area(poly) { return Math.abs(signedArea(poly)); }

export function ensureCCW(poly) {
  if (signedArea(poly) < 0) return poly.slice().reverse();
  return poly.slice();
}

export function centroid(poly) {
  let cx = 0, cz = 0, a = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const cr = p[0] * q[1] - q[0] * p[1];
    a += cr; cx += (p[0] + q[0]) * cr; cz += (p[1] + q[1]) * cr;
  }
  if (Math.abs(a) < 1e-12) {
    let sx = 0, sz = 0;
    for (const p of poly) { sx += p[0]; sz += p[1]; }
    return [sx / poly.length, sz / poly.length];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function bounds(poly) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of poly) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
  }
  return { minX, maxX, minZ, maxZ, w: maxX - minX, h: maxZ - minZ };
}

// Signed side of point v relative to line (p + t*dir): cross(dir, v - p)
export function side(px, pz, dx, dz, vx, vz) {
  return dx * (vz - pz) - dz * (vx - px);
}

// Keep the half-plane where sign * side >= 0. Works for simple (convex) polygons.
export function clipHalfPlane(poly, px, pz, dx, dz, sign) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const sa = sign * side(px, pz, dx, dz, a[0], a[1]);
    const sb = sign * side(px, pz, dx, dz, b[0], b[1]);
    if (sa >= -1e-9) out.push([a[0], a[1]]);
    if ((sa > 1e-9 && sb < -1e-9) || (sa < -1e-9 && sb > 1e-9)) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  // remove near-duplicate consecutive points
  const clean = [];
  for (const p of out) {
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-5) clean.push(p);
  }
  if (clean.length > 1) {
    const f = clean[0], l = clean[clean.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) <= 1e-5) clean.pop();
  }
  return clean.length >= 3 ? clean : null;
}

// Split a convex polygon by the infinite line through (px,pz) along (dx,dz).
// Returns { a, b } | null when the line does not truly cut it into two sizable pieces.
export function splitPolygonByLine(poly, px, pz, dx, dz, minArea = 0.0015) {
  let minS = Infinity, maxS = -Infinity;
  for (const p of poly) {
    const s = side(px, pz, dx, dz, p[0], p[1]);
    if (s < minS) minS = s; if (s > maxS) maxS = s;
  }
  if (minS > -1e-4 || maxS < 1e-4) return null;
  const a = clipHalfPlane(poly, px, pz, dx, dz, 1);
  const b = clipHalfPlane(poly, px, pz, dx, dz, -1);
  if (!a || !b) return null;
  const aA = area(a), aB = area(b);
  if (aA < minArea || aB < minArea) return null;
  return { a: ensureCCW(a), b: ensureCCW(b), areaA: aA, areaB: aB };
}

// Point in simple polygon (even-odd ray casting; handles concave shapes too)
export function pointInPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}

function segIntersect(ax, az, bx, bz, cx, cz, dx, dz) {
  const r1 = bx - ax, r2 = bz - az, s1 = dx - cx, s2 = dz - cz;
  const den = r1 * s2 - r2 * s1;
  if (Math.abs(den) < 1e-12) return false;
  const t = ((cx - ax) * s2 - (cz - az) * s1) / den;
  const u = ((cx - ax) * r2 - (cz - az) * r1) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

// Does segment A-B pass through the polygon's interior?
export function segmentCrossesPolygon(poly, ax, az, bx, bz) {
  if (pointInPoly(poly, ax, az) || pointInPoly(poly, bx, bz)) {
    // A segment lying entirely outside but touching a vertex is not a cut; a real
    // crossing needs the line to split the polygon (checked by caller).
    return true;
  }
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    if (segIntersect(ax, az, bx, bz, a[0], a[1], b[0], b[1])) return true;
  }
  return false;
}

// Distance from point to polygon boundary inside-check helpers
export function closestPointOnPolygon(poly, x, z) {
  let best = null, bd = Infinity;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const l2 = vx * vx + vz * vz || 1e-9;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / l2;
    t = Math.max(0, Math.min(1, t));
    const px = a[0] + vx * t, pz = a[1] + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = [px, pz]; }
  }
  return { point: best, dist: bd };
}

// ---------------------------------------------------------------------------
// Base shapes (all centered at origin, ordered CCW in XZ)
// ---------------------------------------------------------------------------
export function makeBasePolygon(shape = 'round', opts = {}) {
  const pts = [];
  const R = opts.radius || 1.0;
  if (shape === 'square' || shape === 'loaf' || shape === 'squareSmall') {
    const hx = opts.hx || (shape === 'loaf' ? 1.32 : shape === 'squareSmall' ? 0.78 : 0.92);
    const hz = opts.hz || (shape === 'loaf' ? 0.62 : shape === 'squareSmall' ? 0.78 : 0.92);
    const cr = opts.corner || (shape === 'loaf' ? 0.2 : 0.14);
    const corners = [
      [hx - cr, hz - cr, 0], [-(hx - cr), hz - cr, Math.PI / 2],
      [-(hx - cr), -(hz - cr), Math.PI], [hx - cr, -(hz - cr), Math.PI * 1.5],
    ];
    // Walk CCW in XZ: starting at (+x,+z) corner going toward -x (top edge going left)
    const order = [
      [hx - cr, hz - cr, 0], [-(hx - cr), hz - cr, Math.PI / 2],
      [-(hx - cr), -(hz - cr), Math.PI], [hx - cr, -(hz - cr), Math.PI * 1.5],
    ];
    // For CCW in (x,z) as math axes: angle from +x toward +z. Corner arcs from 0 to 90deg etc.
    for (let c = 0; c < 4; c++) {
      const [ox, oz, a0] = order[c];
      const segs = 5;
      for (let k = 0; k <= segs; k++) {
        const ang = a0 + (Math.PI / 2) * (k / segs);
        pts.push([ox + Math.cos(ang) * cr, oz + Math.sin(ang) * cr]);
      }
      // straight edge to next corner
      const next = order[(c + 1) % 4];
      const a1 = a0 + Math.PI / 2;
      const sx = ox + Math.cos(a1) * cr, sz = oz + Math.sin(a1) * cr;
      const nx = next[0] + Math.cos(next[2]) * cr, nz = next[1] + Math.sin(next[2]) * cr;
      const edgeLen = Math.hypot(nx - sx, nz - sz);
      const sub = Math.max(2, Math.round(edgeLen / 0.16));
      for (let k = 1; k < sub; k++) {
        const t = k / sub;
        pts.push([sx + (nx - sx) * t, sz + (nz - sz) * t]);
      }
    }
    return ensureCCW(dedupe(pts));
  }
  if (shape === 'oval') {
    const rx = opts.rx || 1.22, rz = opts.rz || 0.86, n = 44;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([Math.cos(a) * rx, Math.sin(a) * rz]);
    }
    return ensureCCW(pts);
  }
  if (shape === 'hex') {
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // rounded hexagon (superellipse-ish): blend 6-gon radius
      const sec = Math.PI / 3;
      const local = ((a % sec) + sec) % sec - sec / 2;
      const rHex = R * Math.cos(sec / 2) / Math.cos(local);
      const rF = R * 0.93 * rHex / R;
      const r = R * 0.62 + rF * 0.38;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return ensureCCW(pts);
  }
  if (shape === 'heart') {
    const n = 56;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([(x / 17) * R * 1.02, (y / 17) * R * 1.02]);
    }
    return ensureCCW(pts);
  }
  // round (default): slightly organic circle
  const n = 44;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob = 1 + 0.006 * Math.sin(a * 3 + 0.7) + 0.004 * Math.sin(a * 5 + 2.1);
    pts.push([Math.cos(a) * R * wob, Math.sin(a) * R * wob]);
  }
  return ensureCCW(pts);
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 1e-5) out.push(p);
  }
  const f = out[0], e = out[out.length - 1];
  if (f && e && Math.hypot(f[0] - e[0], f[1] - e[1]) <= 1e-5) out.pop();
  return out;
}

// ---------------------------------------------------------------------------
// Deterministic hash noise for organic cut-wall serration / crumb jitter
// ---------------------------------------------------------------------------
export function hash1(seed) {
  let x = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
function smoothNoise(seed, t) {
  const i = Math.floor(t), f = t - i;
  const a = hash1(seed + i * 7919), b = hash1(seed + (i + 1) * 7919);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

// Builds the displaced points along a freshly cut edge A->B.
// Returns array of { t, px, pz, nx, nz } for the horizontal grid (endpoints untouched so
// neighbouring walls stay welded). Displacement is along the edge normal.
export function jaggedEdge(ax, az, bx, bz, seed, amp = 1) {
  const len = Math.hypot(bx - ax, bz - az);
  const nu = Math.max(2, Math.min(16, Math.round(len * 7)));
  const nx0 = (bz - az) / (len || 1), nz0 = -(bx - ax) / (len || 1);
  const pts = [];
  for (let i = 0; i <= nu; i++) {
    const t = i / nu;
    const bx0 = ax + (bx - ax) * t, bz0 = az + (bz - az) * t;
    if (i === 0 || i === nu) { pts.push({ t, px: bx0, pz: bz0, nx: nx0, nz: nz0, d: 0 }); continue; }
    const low = smoothNoise(seed * 31 + 11, t * nu * 0.9) * 2 - 1;     // broad wavy tear
    const fine = hash1(seed * 977 + i * 131) * 2 - 1;                   // crumbly grit
    const chip = hash1(seed * 613 + i * 17) > 0.82 ? (hash1(seed * 41 + i) - 0.5) * 2.6 : 0; // occasional chunk missing
    const edgeT = Math.sin(Math.PI * t); // taper at corners
    const d = (low * 0.010 + fine * 0.0075 + chip * 0.016) * amp * (0.35 + 0.65 * edgeT);
    pts.push({ t, px: bx0 + nx0 * d, pz: bz0 + nz0 * d, nx: nx0, nz: nz0, d });
  }
  return pts;
}

// Split a polygon by a random line through its centroid (used for impact fracture)
export function fracturePolygon(poly, rng, minArea = 0.004) {
  const [cx, cz] = centroid(poly);
  for (let tries = 0; tries < 6; tries++) {
    const ang = rng() * Math.PI;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const off = (rng() - 0.5) * 0.35;
    const px = cx + (-dz) * off * 0.5, pz = cz + dx * off * 0.5;
    const r = splitPolygonByLine(poly, px, pz, dx, dz, minArea);
    if (r) return r;
  }
  return null;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ear clipping triangulation for a simple polygon; returns array of index triples.
export function triangulate(poly) {
  const n = poly.length;
  if (n < 3) return [];
  const ccw = signedArea(poly) > 0;
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(ccw ? i : n - 1 - i);
  const P = (i) => poly[i];
  const cross = (a, b, c) => (P(b)[0] - P(a)[0]) * (P(c)[1] - P(a)[1]) - (P(b)[1] - P(a)[1]) * (P(c)[0] - P(a)[0]);
  const ptInTri = (p, a, b, c) => {
    const d1 = (P(b)[0] - P(a)[0]) * (p[1] - P(a)[1]) - (P(b)[1] - P(a)[1]) * (p[0] - P(a)[0]);
    const d2 = (P(c)[0] - P(b)[0]) * (p[1] - P(b)[1]) - (P(c)[1] - P(b)[1]) * (p[0] - P(b)[0]);
    const d3 = (P(a)[0] - P(c)[0]) * (p[1] - P(c)[1]) - (P(a)[1] - P(c)[1]) * (p[0] - P(c)[0]);
    return d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9;
  };
  const tris = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n * 2) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      if (cross(ia, ib, ic) <= 1e-10) continue; // reflex
      let contains = false;
      for (let j = 0; j < idx.length; j++) {
        const ij = idx[j];
        if (ij === ia || ij === ib || ij === ic) continue;
        if (ptInTri(P(ij), ia, ib, ic)) { contains = true; break; }
      }
      if (contains) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}
