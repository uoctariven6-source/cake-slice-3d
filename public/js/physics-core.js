// Pure plating physics simulation (no THREE / no DOM) — gravity, stacking, rim overflow,
// squash, impact fracture. Deterministic with a seeded RNG.
import { pointInPoly, centroid, fracturePolygon, area as polyArea, mulberry32 } from './geom2d.js';

// ---- minimal quaternion helpers (array [x,y,z,w]) ----
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qNorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export function qFromAxisAngle(ax, ay, az, ang) {
  const s = Math.sin(ang / 2);
  return [ax * s, ay * s, az * s, Math.cos(ang / 2)];
}
export function qYaw(yaw) { return qFromAxisAngle(0, 1, 0, yaw); }
export function qRotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}
export function qSlerp(a, b, t) {
  let [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  let d = ax * bx + ay * by + az * bz + aw * bw;
  if (d < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; d = -d; }
  if (d > 0.9995) return qNorm([ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, aw + (bw - aw) * t]);
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [ax * wa + bx * wb, ay * wa + by * wb, az * wa + bz * wb, aw * wa + bw * wb];
}

const DEFAULTS = {
  gravity: 12,
  bowl: { x: 0, z: 0, innerR: 1.02, outerR: 1.34, rimTop: 0.62, floorY: 0.14 },
  tableY: 0.0,
  board: { hw: 2.6, hd: 2.0 },
  marbleY: 0.0,
  restitution: 0.16,
  // v1.2.1: fracture thresholds raised dramatically — ordinary drops from the tap / drag-release
  // height onto the pan, a pile or the board land softly (squash + crumbs) and NEVER fracture.
  // Only an extreme-velocity drop (flung hard from high up) or a very hard hit on the rim edge breaks.
  breakSpeed: 10.5,      // impact speed that fractures a piece (was 6.5)
  rimBreakFactor: 0.9,   // rim/pile-edge landings fracture above breakSpeed * this (was 0.76)
  breakArea: 0.075,      // minimum piece area to fracture
  maxBodies: 80,
  seed: 1337,
};

export class PlatingSim {
  constructor(opts = {}) {
    // v1.3.0: `pans` is an array of weighing discs (three side-by-side scales).
    // The legacy single `bowl` option still works and becomes the only pan.
    const pansIn = Array.isArray(opts.pans) && opts.pans.length ? opts.pans : [opts.bowl || {}];
    this.pans = pansIn.map((p) => ({ ...DEFAULTS.bowl, ...p }));
    this.opt = {
      ...DEFAULTS, ...opts,
      bowl: this.pans[0],
      pans: this.pans,
      marbleY: Number.isFinite(opts.marbleY) ? opts.marbleY : 0,
    };
    this.rng = mulberry32(this.opt.seed);
    this.bodies = [];
    this.nextId = 1;
    this.events = [];
    this.stats = { broken: 0, spills: 0 };
    this.time = 0;
  }

  // Index of the pan whose footprint contains (x, z), or -1 (board / marble).
  panIndexOf(x, z) {
    for (let i = 0; i < this.pans.length; i++) {
      const p = this.pans[i];
      if (Math.hypot(x - p.x, z - p.z) < p.outerR) return i;
    }
    return -1;
  }

  // Support group: pieces only stack with pieces on the SAME pan (or both off-pan).
  _groupOf(x, z) {
    for (let i = 0; i < this.pans.length; i++) {
      const p = this.pans[i];
      if (Math.hypot(x - p.x, z - p.z) < p.outerR + 0.12) return i;
    }
    return -1;
  }

  addBody(init) {
    const poly = init.poly;
    const [cx, cz] = centroid(poly);
    const local = poly.map((p) => [p[0] - cx, p[1] - cz]);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of local) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
    const b = {
      id: this.nextId++,
      tag: init.tag ?? null,
      poly: local,
      worldCenter: [init.x ?? 0, init.z ?? 0],
      h: init.h ?? 1,
      area: polyArea(local),
      rMax: Math.max(...local.map((p) => Math.hypot(p[0], p[1]))),
      rEq: Math.sqrt(polyArea(local) / Math.PI),
      x: init.x ?? 0, y: init.y ?? 1, z: init.z ?? 0,
      vx: init.vx ?? 0, vy: init.vy ?? 0, vz: init.vz ?? 0,
      q: init.q ? qNorm(init.q) : qYaw(init.yaw ?? 0),
      w: init.w ? init.w.slice() : [0, 0, 0],
      squash: 1, squashVel: 0, squashRest: 1,
      held: false, resting: false, removed: false,
      broken: false, spawnT: this.time,
      countAsSpill: false,
      children: 0,
      extra: init.extra || null,
    };
    this.bodies.push(b);
    return b;
  }

  hold(b) { b.held = true; b.resting = false; b.vx = b.vy = b.vz = 0; }

  moveHeld(b, x, y, z, dt = 1 / 60) {
    if (dt > 0) { b.vx = (x - b.x) / dt; b.vy = (y - b.y) / dt; b.vz = (z - b.z) / dt; }
    b.x = x; b.y = y; b.z = z;
  }

  release(b) {
    b.held = false; b.resting = false;
    // cap throw speed
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    if (sp > 6) { const k = 6 / sp; b.vx *= k; b.vy *= k; b.vz *= k; }
  }

  // World-space footprint (yaw only) for overlap tests
  worldPoly(b) {
    // extract yaw from quaternion: rotate [1,0,0] and [0,0,1]
    const rx = qRotate(b.q, [1, 0, 0]), rz = qRotate(b.q, [0, 0, 1]);
    const yaw = Math.atan2(rz[0], rx[0]); // rotation about Y
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const out = [];
    for (const p of b.poly) {
      out.push([b.x + p[0] * cs + p[1] * sn, b.z - p[0] * sn + p[1] * cs]);
    }
    return out;
  }

  // How much of A's footprint sits over B (0..1)
  overlapRatio(a, b) {
    const wa = this.worldPoly(a), wb = this.worldPoly(b);
    let inside = 0;
    for (const p of wa) if (pointInPoly(wb, p[0], p[1])) inside++;
    if (inside === 0) {
      // also check b's center inside a
      const wc = this.worldPoly(a);
      if (pointInPoly(wc, b.x, b.z)) inside = wa.length * 0.35;
    }
    return inside / wa.length;
  }

  fracture(b, speed) {
    const poly = b.poly;
    this.stats.broken++;
    b.broken = true;
    const out = [];
    const pieces = [];
    // local poly centered at centroid already; fracture around another random line
    let r = fracturePolygon(poly, this.rng, Math.max(0.012, b.area * 0.22));
    if (r) {
      // sometimes split one half again for 3 chunks
      if (this.rng() < 0.45 && b.area > this.opt.breakArea * 2.2) {
        const pick = this.rng() < 0.5 ? r.a : r.b;
        if (polyArea(pick) > 0.05) {
          const r2 = fracturePolygon(pick, this.rng, 0.02);
          if (r2) { pieces.push(r2.a, r2.b, pick === r.a ? r.b : r.a); }
          else pieces.push(r.a, r.b);
        } else pieces.push(r.a, r.b);
      } else pieces.push(r.a, r.b);
    }
    if (pieces.length === 0) { b.broken = false; this.stats.broken--; return out; }
    for (const sub of pieces) {
      if (areaOf(sub) < 0.012) continue;
      const [cx, cz] = centroid(sub);
      // world offset of this sub centroid relative to parent center (rotate by yaw of parent)
      const rx = qRotate(b.q, [1, 0, 0]), rz = qRotate(b.q, [0, 0, 1]);
      const yaw = Math.atan2(rz[0], rx[0]);
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      const wx = b.x + cx * cs + cz * sn;
      const wz = b.z - cx * sn + cz * cs;
      const dirx = cx / (Math.hypot(cx, cz) || 1), dirz = cz / (Math.hypot(cx, cz) || 1);
      const push = 0.8 + this.rng() * 1.4 + speed * 0.06;
      const child = this.addBody({
        tag: b.tag, poly: sub, h: b.h * 0.96,
        x: wx, y: Math.max(b.y, b.y) + 0.002, z: wz,
        vx: b.vx + (dirx * cs + dirz * sn) * push,
        vy: (b.vy || 0) * 0.25 + 0.3 + this.rng() * 0.5,
        vz: b.vz + (-dirx * sn + dirz * cs) * push,
        q: b.q, w: [(this.rng() - 0.5) * 5, (this.rng() - 0.5) * 3, (this.rng() - 0.5) * 5],
        extra: b.extra,
      });
      child.squash = b.squash;
      child.squashRest = b.squash;
      child.countAsSpill = b.countAsSpill;
      child.spawnT = this.time;
      child.fromFracture = true;
      out.push(child);
    }
    b.removed = true;
    this.events.push({ type: 'fracture', body: b, children: out, speed });
    return out;
  }

  step(dt) {
    dt = Math.min(dt, 1 / 45);
    this.time += dt;
    const { gravity, bowl, tableY, restitution, breakSpeed } = this.opt;
    const rimBreakFactor = Number.isFinite(this.opt.rimBreakFactor) ? this.opt.rimBreakFactor : 0.9;
    const ev = [];

    const boardOpt = this.opt.board || { hw: 2.6, hd: 2.0 };
    const marbleY = Number.isFinite(this.opt.marbleY) ? this.opt.marbleY : tableY;
    for (const b of this.bodies) {
      if (b.removed || b.held) continue;
      // a body still gliding to its staging slot (app-driven tween) is frozen for the sim
      if (b.staging) continue;

      // NaN / crash guard: a body that somehow blew up is laid back down calmly instead of
      // poisoning the whole pile or the renderer.
      if (!Number.isFinite(b.x + b.y + b.z + b.vx + b.vy + b.vz + b.squash) ||
          !b.q.every(Number.isFinite)) {
        const p0 = this.pans[0];
        b.x = p0.x; b.z = p0.z; b.y = p0.floorY;
        b.vx = 0; b.vy = 0; b.vz = 0; b.w = [0, 0, 0];
        b.q = qYaw(0); b.squash = Number.isFinite(b.squashRest) ? b.squashRest : 1; b.squashVel = 0;
        b.resting = true; b.held = false; b.noPileSupport = true;
        continue;
      }

      // integrate gravity + motion
      if (b.resting) { b.restStreak = (b.restStreak || 0) + dt; } else { b.restStreak = 0; }
      if ((b.restStreak || 0) > 0.5) { b.bounces = 0; }
      if ((b.restStreak || 0) > 1.2) { b.airT = 0; } else b.airT = (b.airT || 0) + dt;
      if (!b.resting) {
        b.vy -= gravity * dt;
        if (b.vy < -16) b.vy = -16; // v1.2.1: higher terminal speed so extreme-velocity breaks stay possible
        if (b.vx > 3) b.vx = 3; if (b.vx < -3) b.vx = -3;
        if (b.vz > 3) b.vz = 3; if (b.vz < -3) b.vz = -3;
        for (let k = 0; k < 3; k++) { if (b.w[k] > 12) b.w[k] = 12; if (b.w[k] < -12) b.w[k] = -12; }
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        // angular integration: dq = 0.5 * (w quat) * q
        const wq = [b.w[0], b.w[1], b.w[2], 0];
        const dq = qMul(wq, b.q);
        b.q = qNorm([b.q[0] + dq[0] * 0.5 * dt, b.q[1] + dq[1] * 0.5 * dt, b.q[2] + dq[2] * 0.5 * dt, b.q[3] + dq[3] * 0.5 * dt]);
        b.w[0] *= (1 - 0.6 * dt); b.w[1] *= (1 - 0.9 * dt); b.w[2] *= (1 - 0.6 * dt);
      }

      // squash spring (return towards squashRest with damped overshoot)
      {
        const target = b.squashRest;
        const k = 190, c = 17;
        b.squashVel += (k * (target - b.squash) - c * b.squashVel) * dt;
        b.squash += b.squashVel * dt;
        if (Math.abs(b.squash - target) < 0.0005 && Math.abs(b.squashVel) < 0.005) { b.squash = target; b.squashVel = 0; }
      }

      // container / world support at the body center — nearest of the pans (v1.3.0: three)
      let bowl = this.pans[0], db = Infinity;
      for (let pi = 0; pi < this.pans.length; pi++) {
        const p = this.pans[pi];
        const dp = Math.hypot(b.x - p.x, b.z - p.z);
        if (dp < db) { db = dp; bowl = p; }
      }
      const dxb = b.x - bowl.x, dzb = b.z - bowl.z;
      const onBoard = Math.abs(b.x) <= boardOpt.hw && Math.abs(b.z) <= boardOpt.hd;
      let ground = onBoard ? tableY : marbleY, surface = 'table';
      if (db < bowl.innerR) { ground = bowl.floorY; surface = 'bowl'; }
      else if (db < bowl.outerR) { ground = bowl.rimTop; surface = 'rim'; }
      const gB = db < bowl.outerR + 0.12 ? this.pans.indexOf(bowl) : -1;

      // bowl wall containment while the piece is below the rim
      if (b.y < bowl.rimTop - 0.015 && db > 0.0001 && db < bowl.innerR) {
        const maxR = b.rMax * (1 + (1 - b.squash) * 0.25) * 0.94;
        if (db + maxR * 0.55 > bowl.innerR && db < bowl.innerR + 0.5) {
          const allowed = bowl.innerR - maxR * 0.55;
          if (db > allowed && allowed > 0.05) {
            const k = (db - allowed) * 0.55;
            b.x -= (dxb / db) * k; b.z -= (dzb / db) * k;
            const vn = (b.vx * dxb + b.vz * dzb) / db;
            if (vn > 0) { b.vx -= (dxb / db) * vn * 1.25; b.vz -= (dzb / db) * vn * 1.25; }
            // lean against the wall
            b.w[0] += (-dzb / db) * -0.6 * dt * 8; b.w[2] += (dxb / db) * -0.6 * dt * 8;
          }
        }
      }

      // support from other bodies below (only pieces on the same pan / both off-pan stack)
      let support = ground, supportBody = null, partial = 0;
      if (!b.noPileSupport) for (const o of this.bodies) {
        if (o === b || o.removed || o.held) continue;
        if (this._groupOf(o.x, o.z) !== gB) continue;
        if (o.y + o.h * o.squash > b.y + 0.03) continue; // must be below
        if (Math.abs(o.x - b.x) > 2.2 || Math.abs(o.z - b.z) > 2.2) continue;
        const ov = this.overlapRatio(b, o);
        if (ov < 0.1) continue;
        const top = o.y + o.h * o.squash;
        // only support from bodies whose top is not above our center too far (can't rest on own inside)
        if (top > support) {
          support = top; supportBody = o; partial = ov < 0.62 ? ov : 0;
        }
      }
      b.supportSurface = supportBody ? 'cake' : surface;

      // resting on pile
      if (!b.resting) {
        if (b.y <= support + 1e-4) {
          const speed = Math.max(0, -b.vy);
          const yBefore = b.y;
          b.y = support;
          const rimEdge = (surface === 'rim') || (supportBody && (Math.hypot(supportBody.x - bowl.x, supportBody.z - bowl.z) > bowl.innerR - 0.28));
          // fracture only on extreme-velocity impact (rim/pile-edge slightly softer, but still extreme)
          if ((speed > breakSpeed || (rimEdge && speed > breakSpeed * rimBreakFactor)) && b.area > this.opt.breakArea && !b.fromFracture) {
            const kids = this.fracture(b, speed);
            if (kids && kids.length) continue;
            b.y = support; b.vy = 0; b.resting = true; b.vx = 0; b.vz = 0;
            continue;
          }
          if (speed > 0.65) {
            // bounce + squash + friction
            const imp = speed;
            const canBounce = imp > 2.5 && (b.bounces || 0) < 2;
            b.vy = canBounce ? imp * restitution * (rimEdge ? 0.35 : 1) : 0;
            if (supportBody) {
              // wake/wobble the piece below a little
              supportBody.squashVel -= Math.min(1.5, imp * 0.12);
              if (imp > 4) supportBody.locked = false;
            }
            b.vx *= (surface === 'bowl' ? 0.62 : 0.34); b.vz *= (surface === 'bowl' ? 0.62 : 0.34);
            // squash: impact flattens; permanent plastic deformation grows with impact
            b.squash = Math.max(0.52, 1 - imp * 0.058 * (supportBody ? 1.0 : 0.75));
            b.squashVel = 0;
            b.squashRest = Math.max(0.7, 1 - imp * 0.03);
            // tip: convert vertical hit into tilt + outward slide on rim / pile edge / partial support
            const outwardX = db > 1e-3 ? dxb / db : Math.cos(b.id), outwardZ = db > 1e-3 ? dzb / db : Math.sin(b.id);
            if (supportBody) {
              // if the supporting piece is tilted or off-centre, tip
              const off = 1 - ovOf(this, b, supportBody);
              b.w[0] += outwardZ * imp * 0.32 * (0.4 + off);
              b.w[2] += -outwardX * imp * 0.32 * (0.4 + off);
              // pieces landing on a pile above the rim slide outward as the stack settles
              const pTop = supportBody.y + supportBody.h * supportBody.squash;
              if (pTop > bowl.rimTop - 0.05) {
                const slide = (0.1 + imp * 0.035) * (0.5 + Math.min(1, (pTop - bowl.rimTop) / 0.7 + 0.3));
                b.vx += outwardX * slide; b.vz += outwardZ * slide;
              }
            } else if (surface === 'rim') {
              b.w[0] += outwardZ * imp * 0.7; b.w[2] += -outwardX * imp * 0.7;
              b.vx += outwardX * imp * 0.12; b.vz += outwardZ * imp * 0.12;
            } else if (surface === 'bowl' && db > bowl.innerR * 0.55) {
              // landing near the bowl's curved edge slides a little outward
              b.vx += outwardX * imp * 0.14 * (db / bowl.innerR);
              b.vz += outwardZ * imp * 0.14 * (db / bowl.innerR);
            }
            this.events.push({ type: 'impact', body: b, speed: imp, surface: b.supportSurface, rim: rimEdge });
            if (rimEdge && surface === 'rim') this.events.push({ type: 'clink', body: b, speed: imp });
            b.resting = (b.vy < 0.28 && Math.hypot(b.vx, b.vz) < 0.25);
            if (b.resting) { b.vy = 0; b.vx = 0; b.vz = 0; }
            if (b.resting && !supportBody) b.noPileSupport = false;
            if (canBounce) b.bounces = (b.bounces || 0) + 1;
          } else {
            b.vy = 0; b.resting = true;
            b.vx *= 0.5; b.vz *= 0.5;
            b.noPileSupport = false;
          }
        }
      }

      // resting: friction & settle; check whether support vanished (e.g. supporting piece fell away)
      // watchdog: a piece that keeps tumbling/cycling without settling is laid to rest & locked
      if (!b.resting && b.airT > 1.7) {
        b.y = support; b.vx = 0; b.vy = 0; b.vz = 0; b.w = [0, 0, 0]; b.resting = true; b.noPileSupport = false;
        b.airT = 0; b.locked = true;
      }
      if (b.resting) {
        // re-verify support still holds; if what held the piece slid away, it falls
        if (!b.locked && support < b.y - 0.06) { b.resting = false; b.vx = 0; b.vy = 0; b.vz = 0; continue; }
        if (supportBody) {
          // pile overflow: resting high on a pile above the rim → slide outward & tip over the rim
          const pTop = supportBody.y + supportBody.h * supportBody.squash;
          const pileHigh = pTop > bowl.rimTop - 0.03;
          if (pileHigh) {
            const dNow = Math.hypot(b.x - bowl.x, b.z - bowl.z);
            const rOut = b.rMax * 0.62;
            const over = dNow + rOut - bowl.innerR;
            const ox = dNow > 1e-3 ? (b.x - bowl.x) / dNow : Math.cos(b.id * 1.7), oz = dNow > 1e-3 ? (b.z - bowl.z) / dNow : Math.sin(b.id * 1.7);
            const pileTopExcess = pTop - bowl.rimTop;
            // only pieces perched above the rim and leaning past it slide outward (stable centre pieces stay)
            const supportOff = 1 - ovOf(this, b, supportBody);
            const perched = b.y > bowl.rimTop - 0.15; // only pieces sitting above the rim can slip off it
            if (perched && !b.locked && !(b.noCreepUntil && this.time < b.noCreepUntil) && (over > -0.14 || (pileTopExcess > 0.3 && supportOff > 0.5))) {
              const heightK = Math.min(1.3, pileTopExcess / 0.55 + 0.3);
              const creep = (0.24 + 0.34 * Math.max(0, over + 0.1)) * heightK;
              b.x += ox * creep * dt; b.z += oz * creep * dt;
              b.w[0] += oz * 1.2 * dt * heightK; b.w[2] += -ox * 1.2 * dt * heightK;
              // once the centre passes the rim the piece loses its pile support and topples off
              if (Math.hypot(b.x - bowl.x, b.z - bowl.z) > bowl.innerR - 0.01 && !b.noPileSupport) {
                b.noPileSupport = true; b.resting = false; b.vy = -0.05; b.noCreepUntil = this.time + 30;
                // topple over the rim with a small outward flop
                const flop = 0.55 + 0.25 * Math.min(1, heightK);
                b.vx = ox * flop; b.vz = oz * flop;
              }
            } else if (partial > 0) {
              b.w[0] += oz * 0.5 * dt; b.w[2] += -ox * 0.5 * dt;
            }
          }
        }
        // resting on the ceramic rim: the rounded edge makes it slip outward & fall off
        if (b.resting && !supportBody && b.supportSurface === 'rim') {
          const dN = Math.hypot(b.x - bowl.x, b.z - bowl.z);
          if (dN > 1e-3) {
            const ox = (b.x - bowl.x) / dN, oz = (b.z - bowl.z) / dN;
            b.x += ox * 0.42 * dt; b.z += oz * 0.42 * dt;
            b.w[0] += oz * 1.6 * dt; b.w[2] += -ox * 1.6 * dt;
          }
        }
        // tilt damp/settle: level the quaternion toward upright (keeping yaw) when resting on flat support
        if (b.resting) {
          // keep velocities zero
          b.vx = 0; b.vz = 0; b.vy = 0;
          // settle tilt small angular velocities
          if (Math.hypot(b.w[0], b.w[2]) < 0.6) { b.w[0] *= (1 - 6 * dt); b.w[2] *= (1 - 6 * dt); }
        }
      }
    }

    // remove deleted bodies
    if (this.bodies.some((b) => b.removed)) this.bodies = this.bodies.filter((b) => !b.removed);
    const outEv = this.events;
    this.events = [];
    return outEv;
  }

  // final tallies (per pan for the three-scale comparison)
  summary() {
    let spilled = 0, inBowl = 0;
    const perPan = this.pans.map((p) => ({ weight: 0, count: 0, top: p.floorY }));
    for (const b of this.bodies) {
      let onPan = false;
      for (let i = 0; i < this.pans.length; i++) {
        const p = this.pans[i];
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d <= p.innerR + 0.02 && b.y >= p.floorY - 0.04 && b.y <= p.floorY + 0.9) {
          onPan = true;
          perPan[i].count++;
          perPan[i].weight += Number.isFinite(b.weightG) ? b.weightG : 0;
          perPan[i].top = Math.max(perPan[i].top, b.y + b.h * b.squash);
          break;
        }
      }
      if (onPan) inBowl++; else spilled++;
    }
    return { spilled, inBowl, broken: this.stats.broken, bodies: this.bodies.length, perPan };
  }
}

function ovOf(sim, a, b) { return sim.overlapRatio(a, b); }
function areaOf(poly) { return polyArea(poly); }
