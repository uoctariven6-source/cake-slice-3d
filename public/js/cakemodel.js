// Builds the 3D cake as a set of extruded polygon pieces with layered cross-section walls,
// sculpted toppings, glaze drips, piped cream — and performs true irregular polygon slicing.
import * as THREE from './vendor/three.module.min.js';
import {
  makeBasePolygon, area as polyArea, centroid, splitPolygonByLine, segmentCrossesPolygon,
  pointInPoly, jaggedEdge, hash1, closestPointOnPolygon, triangulate, mulberry32,
} from './geom2d.js';
import {
  makeCrossSectionTexture, makeTopTexture, makeFrostingSideTexture, shadeHex,
} from './textures.js';
import { buildTopping, buildScatterGeometry, scatterColors, SCATTER_KINDS, stdMat } from './toppings.js';
import { stepKnock, neighborPush } from './knock.js';

const _tiltAxis = new THREE.Vector3();

function edgeSeed(pid, i) { return (pid * 977 + i * 131 + 17) & 0x7fffffff; }

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// distance from origin to polygon boundary along a ray at angle a
export function rayRadius(poly, a) {
  const dx = Math.cos(a), dz = Math.sin(a);
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ex = q[0] - p[0], ez = q[1] - p[1];
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (p[0] * ez - p[1] * ex) / den;
    const u = (p[0] * dz - p[1] * dx) / den;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
  }
  return best === Infinity ? 1 : best;
}

// ---------------------------------------------------------------------------
// Ear-clipping triangulation from geom2d
// ---------------------------------------------------------------------------

class CakeModel {
  constructor(recipe, opts = {}) {
    this.recipe = recipe;
    this.opts = opts;
    this.seedBase = hashStr(recipe.id);
    this.rng = mulberry32(this.seedBase);
    this.H = recipe.height || 1.05;
    this.root = new THREE.Group();
    this.root.name = 'cake:' + recipe.id;
    this.basePoly = makeBasePolygon(recipe.shape || 'round', {
      radius: recipe.radius || 1.0,
      hx: recipe.shape === 'squareSmall' ? 0.78 : undefined,
    });
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const p of this.basePoly) { b.minX = Math.min(b.minX, p[0]); b.maxX = Math.max(b.maxX, p[0]); b.minZ = Math.min(b.minZ, p[1]); b.maxZ = Math.max(b.maxZ, p[1]); }
    this.topUV = b;
    this.crumbColors = this._crumbColors();
    this._makeMaterials();

    // initial single piece
    const c = centroid(this.basePoly);
    const local = this.basePoly.map((p) => [p[0] - c[0], p[1] - c[1]]);
    this.nextPieceId = 1;
    this.pieces = [];
    const piece = this._makePiece(local, c[0], c[1], local.map(() => ({ cut: false, seed: 0 })));
    this.pieces.push(piece);
    this._buildDecor();
    this.totalCuts = 0;
    this.cakePos = new THREE.Vector3(0, 0, 0);
  }

  _crumbColors() {
    const out = [];
    for (const L of this.recipe.layers || []) {
      out.push(L.c || '#e8c88a');
      if (L.c2) out.push(L.c2);
      if (L.chunks) for (const ch of L.chunks) out.push(ch.c);
      if (L.seeds) out.push(L.seeds);
    }
    if (this.recipe.sideColor) out.push(this.recipe.sideColor);
    return out;
  }

  _makeMaterials() {
    const r = this.recipe;
    const crossTex = makeCrossSectionTexture(r);
    const topTex = makeTopTexture(r);
    const sideTex = makeFrostingSideTexture(r);
    crossTex.wrapS = THREE.RepeatWrapping; crossTex.wrapT = THREE.ClampToEdgeWrapping;
    sideTex.wrapS = THREE.RepeatWrapping; sideTex.wrapT = THREE.ClampToEdgeWrapping;
    this.textures = [crossTex, topTex, sideTex];
    const top = r.top || {};
    const style = top.style || 'frosting';
    const glossy = style === 'glaze' || style === 'mirror';
    const semi = style === 'cheesecake' || style === 'tart' || style === 'cream';
    this.mats = {
      cross: new THREE.MeshStandardMaterial({ map: crossTex, roughness: 0.78, metalness: 0 }),
      top: new THREE.MeshPhysicalMaterial({
        map: topTex, roughness: glossy ? 0.2 : semi ? 0.42 : style === 'vermicelli' || style === 'crunch' ? 0.72 : 0.55,
        metalness: 0, clearcoat: glossy ? 0.5 : style === 'frosting' ? 0.1 : 0.05, clearcoatRoughness: glossy ? 0.08 : 0.4,
        sheen: glossy ? 0 : 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(top.color || '#fff6ea').lerp(new THREE.Color('#ffffff'), 0.4),
        envMapIntensity: glossy ? 0.4 : 0.8,
      }),
      bottom: new THREE.MeshStandardMaterial({ map: crossTex, roughness: 0.85, color: new THREE.Color('#e8dcc8') }),
      outer: (() => {
        if (r.side === 'glaze') {
          return new THREE.MeshPhysicalMaterial({ color: r.sideColor || '#5a3420', roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 });
        }
        if (r.side === 'naked' || r.side === 'crumb') {
          return new THREE.MeshStandardMaterial({ map: crossTex, roughness: 0.82 });
        }
        return new THREE.MeshPhysicalMaterial({
          map: sideTex, roughness: 0.5, metalness: 0, clearcoat: 0.06, clearcoatRoughness: 0.6, sheen: 0.35, sheenRoughness: 0.55,
          sheenColor: new THREE.Color(r.sideColor || '#fff6ec').lerp(new THREE.Color('#ffffff'), 0.4),
        });
      })(),
      // materials array per group order: 0 top, 1 bottom, 2 outer, 3 cut
      get list() { return [this.top, this.bottom, this.outer, this.cross]; },
    };
  }

  _makePiece(polyLocal, cx, cz, edges) {
    const piece = {
      id: this.nextPieceId++,
      poly: polyLocal, // centered at centroid
      cx, cz,          // cake-local centroid
      edges,
      dx: 0, dz: 0, vx: 0, vz: 0, restX: 0, restZ: 0,
      rotY: 0, rotV: 0, restRot: 0,
      decor: [],
      group: null,
      area: polyArea(polyLocal),
      parent: null,
      // knife-knock state (slide offset/velocity + topple tilt); weights only ever use `area`
      kx: 0, kz: 0, kvx: 0, kvz: 0,
      tilt: 0, tiltVel: 0, tiltAxisX: 0, tiltAxisZ: 0, tiltExtent: 0, tiltLift: 0,
      tipped: false, knockCooldown: 0,
    };
    piece.group = new THREE.Group();
    piece.group.userData.pieceId = piece.id;
    this._buildPieceMesh(piece);
    this.root.add(piece.group);
    return piece;
  }

  _buildPieceMesh(piece) {
    // dispose old body mesh only (decor stays!)
    if (piece.body) { piece.body.geometry.dispose(); piece.group.remove(piece.body); }
    const body = new THREE.Mesh(this._buildPieceGeometry(piece), this.mats.list);
    body.castShadow = true; body.receiveShadow = true;
    body.userData.pieceId = piece.id;
    body.userData.cakeGeo = true; // per-cake geometry: safe (and necessary) to dispose on reset
    piece.body = body;
    piece.group.add(body);
    this._syncPieceTransform(piece);
  }

  _syncPieceTransform(piece) {
    const kx = piece.kx || 0, kz = piece.kz || 0;
    piece.group.position.set(piece.cx + piece.dx + kx, piece.tiltLift || 0, piece.cz + piece.dz + kz);
    piece.group.rotation.set(0, piece.rotY, 0);
    if (piece.tilt > 1e-4) {
      _tiltAxis.set(piece.tiltAxisX || 0, 0, piece.tiltAxisZ || 0);
      if (_tiltAxis.lengthSq() > 1e-9) piece.group.rotateOnWorldAxis(_tiltAxis.normalize(), piece.tilt);
    }
  }

  _buildPieceGeometry(piece) {
    const H = this.H;
    const poly = piece.poly;
    const n = poly.length;
    const uvBox = this.topUV;
    // separate buffers per material so groups stay contiguous: 0 top, 1 bottom, 2 outer, 3 cut
    const buf = [[], [], [], []];
    const push = (mi, x, y, z, u, v) => { buf[mi].push(x, y, z, u, v); };

    // ---- top cap (material 0)
    const tris = triangulate(poly);
    for (const [ia, ib, ic] of tris) {
      const A = poly[ia], B = poly[ib], C = poly[ic];
      const uvOf = (p) => [(p[0] + piece.cx - uvBox.minX) / (uvBox.maxX - uvBox.minX), (p[1] + piece.cz - uvBox.minZ) / (uvBox.maxZ - uvBox.minZ)];
      const uA = uvOf(A), uC = uvOf(C), uB = uvOf(B);
      push(0, A[0], H, A[1], uA[0], uA[1]); push(0, C[0], H, C[1], uC[0], uC[1]); push(0, B[0], H, B[1], uB[0], uB[1]);
    }
    // ---- bottom cap (material 1)
    for (const [ia, ib, ic] of tris) {
      const A = poly[ia], B = poly[ib], C = poly[ic];
      push(1, A[0], 0, A[1], 0.5, 0.5); push(1, B[0], 0, B[1], 0.5, 0.5); push(1, C[0], 0, C[1], 0.5, 0.5);
    }

    // ---- walls
    let cum = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const edge = piece.edges[i] || { cut: false, seed: 0 };
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (edge.cut) {
        const seed = (edge.seed || 1) * 131 + piece.id * 17;
        const jag = jaggedEdge(a[0], a[1], b[0], b[1], seed, edge.amp || 1);
        const nu = jag.length - 1;
        const rows = [0, 0.28, 0.6, 0.85, 1.0];
        const rowFactor = [0.35, 1.0, 0.9, 0.55, 0.08];
        const grid = [];
        for (let j = 0; j < rows.length; j++) {
          const row = [];
          for (let i2 = 0; i2 <= nu; i2++) {
            const pt = jag[i2];
            let extra = 0;
            if (i2 > 0 && i2 < nu) {
              const h = hash1(seed * 7 + i2 * 53 + j * 991) * 2 - 1;
              extra = h * 0.007 * rowFactor[j] * (edge.amp || 1);
            }
            row.push({
              x: pt.px + pt.nx * extra, y: rows[j] * H, z: pt.pz + pt.nz * extra,
              u: (cum + pt.t * len) * 1.1, v: rows[j],
            });
          }
          grid.push(row);
        }
        for (let j = 0; j < rows.length - 1; j++) {
          for (let i2 = 0; i2 < nu; i2++) {
            const p00 = grid[j][i2], p10 = grid[j][i2 + 1], p01 = grid[j + 1][i2], p11 = grid[j + 1][i2 + 1];
            for (const [A, B, C] of [[p00, p11, p10], [p00, p01, p11]]) {
              push(3, A.x, A.y, A.z, A.u, A.v); push(3, B.x, B.y, B.z, B.u, B.v); push(3, C.x, C.y, C.z, C.u, C.v);
            }
          }
        }
      } else {
        // outer frosted wall: rounded shoulder at the top + subtle organic waviness
        const nx0 = (b[1] - a[1]) / (len || 1), nz0 = -(b[0] - a[0]) / (len || 1); // outward normal (CCW)
        const aAng = Math.atan2(a[1] + piece.cz, a[0] + piece.cx);
        const bAng = Math.atan2(b[1] + piece.cz, b[0] + piece.cx);
        let dAng = bAng - aAng; if (dAng > Math.PI) dAng -= Math.PI * 2; if (dAng < -Math.PI) dAng += Math.PI * 2;
        const u0 = (aAng / (Math.PI * 2)) * 2.2, u1 = u0 + (dAng / (Math.PI * 2)) * 2.2;
        const e = 0.002;
        const soft = this.recipe.side === 'frosting';
        const rows = soft ? [[0, 0.003], [H * 0.45, 0.007], [H * 0.86, 0.006], [H * 0.97, 0.003], [H, 0.0]] : [[0, 0], [H, 0]];
        const esc = edgeSeed(piece.id, i);
        for (let j = 0; j < rows.length - 1; j++) {
          const [ya, oa] = rows[j], [yb, ob] = rows[j + 1];
          const va = ya / H, vb = yb / H;
          // organic wobble (zero at the very bottom so it sits flat)
          const wa = j === 0 ? 0 : (hash1(esc + j * 71) - 0.5) * 0.012;
          const wb = j + 1 === rows.length - 1 ? 0 : (hash1(esc + (j + 1) * 71) - 0.5) * 0.012;
          const ax = a[0] + nx0 * (oa + wa), az = a[1] + nz0 * (oa + wa);
          const bx = b[0] + nx0 * (ob + wb), bz = b[1] + nz0 * (ob + wb);
          push(2, ax, ya, az, u0, Math.max(e, va)); push(2, bx, yb, bz, u1, vb); push(2, bx, ya, bz, u1, Math.max(e, va));
          push(2, ax, ya, az, u0, Math.max(e, va)); push(2, ax, yb, az, u0, vb); push(2, bx, yb, bz, u1, vb);
        }
      }
      cum += len;
    }

    const positions = [], uvs = [];
    const groups = [];
    let vCount = 0;
    for (let mi = 0; mi < 4; mi++) {
      const arr = buf[mi];
      if (!arr.length) continue;
      for (let k = 0; k < arr.length; k += 5) {
        positions.push(arr[k], arr[k + 1], arr[k + 2]);
        uvs.push(arr[k + 3], arr[k + 4]);
      }
      groups.push({ start: vCount, count: arr.length / 5, mat: mi });
      vCount += arr.length / 5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals(); // flat per-face normals (non-indexed)
    const nrm = geo.attributes.normal;
    for (const g of groups) {
      if (g.mat === 0) for (let i = g.start; i < g.start + g.count; i++) nrm.setXYZ(i, 0, 1, 0);
      if (g.mat === 1) for (let i = g.start; i < g.start + g.count; i++) nrm.setXYZ(i, 0, -1, 0);
      geo.addGroup(g.start, g.count, g.mat);
    }
    geo.computeBoundingSphere();
    return geo;
  }

  // -------------------------------------------------------------------------
  // Decorations: piping ring, drips, toppings
  // -------------------------------------------------------------------------
  _addDecor(obj, x, z, yBase = this.H, opts = {}) {
    obj.position.set(x, yBase + (opts.lift || 0), z);
    if (opts.rotY !== undefined) obj.rotation.y = opts.rotY;
    const decor = { obj, x, z };
    // assign to piece containing (x,z)
    const piece = this.pieces.find((p) => pointInPoly(p.poly.map((q) => [q[0] + p.cx, q[1] + p.cz]), x, z)) || this.pieces[0];
    this._attachDecor(piece, decor);
    return decor;
  }
  _attachDecor(piece, decor) {
    piece.decor.push(decor);
    decor.obj.position.set(decor.x - piece.cx, decor.obj.position.y, decor.z - piece.cz);
    piece.group.add(decor.obj);
  }
  _placeOnTop(obj, x, z) { obj.position.set(x, this.H + 0.004, z); }
  _insetPoint(margin = 0.14) {
    const b = this.topUV;
    for (let tries = 0; tries < 40; tries++) {
      const x = b.minX + margin + this.rng() * (b.maxX - b.minX - margin * 2);
      const z = b.minZ + margin + this.rng() * (b.maxZ - b.minZ - margin * 2);
      if (!pointInPoly(this.basePoly, x, z)) continue;
      if (closestPointOnPolygon(this.basePoly, x, z).dist < margin) continue;
      return [x, z];
    }
    return [0, 0];
  }

  _buildDecor() {
    const r = this.recipe;
    const rng = this.rng;
    const H = this.H;
    const topY = H;

    // ---- glaze drips around the outside wall
    if (r.drips) {
      const d = r.drips;
      const mat = stdMat(d.color, { rough: 0.14, clear: 1, clearRough: 0.05, sheen: 0.3 });
      const matte = stdMat(d.color, { rough: 0.45, sheen: 0.3 });
      for (let i = 0; i < d.n; i++) {
        const a = (i / d.n) * Math.PI * 2 + (rng() - 0.5) * 0.25;
        const rad = rayRadius(this.basePoly, a);
        const L = d.len[0] + rng() * (d.len[1] - d.len[0]);
        const thick = (d.thick || 0.07) * (0.8 + rng() * 0.5);
        const geo = dripGeometry(L, thick, rng() * 1000);
        const obj = new THREE.Mesh(geo, d.gloss === false ? matte : mat);
        obj.castShadow = true; obj.receiveShadow = true;
        const px = Math.cos(a) * (rad - 0.008), pz = Math.sin(a) * (rad - 0.008);
        // orient: local +x → tangent, local -y → down, local +z → outward radial
        const holder = new THREE.Group();
        holder.add(obj);
        holder.position.set(px, topY + 0.012, pz);
        holder.rotation.y = -a + Math.PI / 2; // local +z faces radial outward
        holder.position.y = topY + 0.012;
        const decor = { obj: holder, x: px, z: pz };
        const piece = this.pieces.find((p) => pointInPoly(p.poly.map((q) => [q[0] + p.cx, q[1] + p.cz]), px * 0.985, pz * 0.985)) || this.pieces[0];
        this._attachDecor(piece, decor);
      }
    }

    // ---- piped cream ring
    if (r.piping && r.piping.kind !== 'none') {
      const p = r.piping;
      const n = p.n;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.2;
        const rad = rayRadius(this.basePoly, a);
        const inset = p.kind === 'shells' ? 0.1 : 0.14;
        const px = Math.cos(a) * (rad - inset), pz = Math.sin(a) * (rad - inset);
        let obj;
        if (p.kind === 'rosettes') obj = buildTopping('rosette', { color: p.color, size: p.size || 0.19 }, rng);
        else if (p.kind === 'shells') { obj = buildTopping('creamDollop', { color: p.color, size: (p.size || 0.11) * 1.05 }, rng); obj.scale.set(1.15, 0.85, 1.15); }
        else if (p.kind === 'dots') { obj = buildTopping('creamDollop', { color: p.color, size: p.size || 0.1 }, rng); }
        else obj = buildTopping('rosette', { color: p.color, size: p.size || 0.17 }, rng);
        obj.rotation.y = rng() * 6.28;
        obj.scale.multiplyScalar(0.95 + rng() * 0.15);
        this._addDecor(obj, px, pz, topY + 0.002);
      }
    }

    // ---- toppings
    for (const t of r.toppings || []) {
      if (t.kind === 'matchaDust' || t.kind === 'soyDust') {
        if (t.kind === 'soyDust') this._scatterInstanced('soyDust', t.n && t.n > 1 ? t.n : 150, '#d9bf8a');
        continue;
      }
      if (t.kind === 'cocoaPile') {
        // soft heap of cocoa powder (slightly irregular dome) + fine dusting
        const geo = new THREE.SphereGeometry(0.24, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2);
        {
          const p = geo.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const n = 1 + 0.12 * Math.sin(x * 22 + z * 9) + 0.08 * Math.cos(z * 26);
            p.setXYZ(i, x * n, y * n, z * n);
          }
          geo.computeVertexNormals();
        }
        const mat = stdMat('#4f2e1a', { rough: 1 });
        const mound = new THREE.Mesh(geo, mat);
        mound.scale.set(1.25, 0.34, 1.15); mound.castShadow = true; mound.receiveShadow = true;
        this._addDecor(mound, 0, 0, topY - 0.03);
        this._scatterInstanced('soyDust', 170, '#4a2c18');
        continue;
      }
      if (SCATTER_KINDS.has(t.kind)) {
        const counts = { sesame: 120, saltFlake: 30, coconutFlake: 90, chocoChip: 30, goldFleck: 18, almond: 24, pistachio: 22, oreoCrumb: 60, biscoffCrumb: 60, redCrumb: 60, chocoCurl: 5 };
        const n = t.n && t.n > 1 ? t.n : (counts[t.kind] || 20);
        this._scatterInstanced(t.kind, n, t.color);
        continue;
      }
      const n = t.n || 1;
      const kind = t.kind;
      // placement patterns
      const ringKinds = new Set(['strawberryHalf', 'macaron', 'meringue', 'peachSlice', 'appleSlice', 'pearSlice', 'figHalf', 'raspberry', 'grape', 'melonBall', 'cherry', 'lychee', 'biscoff', 'mangoCube', 'sweetPotatoCube', 'injeolmi', 'brownieCube', 'chestnut', 'hazelnut', 'walnut', 'pineapple', 'coconutFlake']);
      for (let i = 0; i < n; i++) {
        let px, pz;
        if (ringKinds.has(kind) && n >= 3) {
          const a = (i / n) * Math.PI * 2 + rng() * 0.2 + this.seedBase * 0.01;
          const rr = Math.max(0.12, (rayRadius(this.basePoly, a) - 0.26) * 0.6 + (rng() - 0.5) * 0.03);
          px = Math.cos(a) * rr; pz = Math.sin(a) * rr;
        } else if (n === 1) {
          px = (rng() - 0.5) * 0.3; pz = (rng() - 0.5) * 0.3;
          if (kind === 'caramelPopcorn' || kind === 'redBean' || kind === 'mintLeaf' || kind === 'rosemary' || kind === 'cinnamonStick' || kind === 'vanillaPod' || kind === 'carrot') { px = (rng() - 0.5) * 0.5; pz = (rng() - 0.5) * 0.3; }
        } else {
          [px, pz] = this._insetPoint(0.24);
        }
        const inst = buildTopping(kind, t, rng);
        if (!inst) continue;
        if (kind === 'mintLeaf' || kind === 'rosePetal' || kind === 'carrot' || kind === 'cinnamonStick' || kind === 'vanillaPod' || kind === 'rosemary' || kind === 'chocoShard' || kind === 'chocoCurl' || kind === 'oreo' || kind === 'biscoff') {
          // these carry their own orientation/height offsets
          if (kind === 'chocoShard' || kind === 'chocoCurl') inst.rotation.y = rng() * 6.28;
          this._addDecor(inst, px, pz, topY + 0.002, { stick: true });
        } else {
          inst.rotation.y = rng() * Math.PI * 2;
          inst.scale.multiplyScalar(0.88 + rng() * 0.26);
          // lean slightly outward/naturally
          inst.rotation.x = (rng() - 0.5) * 0.25; inst.rotation.z = (rng() - 0.5) * 0.25;
          this._addDecor(inst, px, pz, topY + 0.002);
        }
      }
    }
  }

  _scatterInstanced(kind, n, color) {
    const col = scatterColors(kind, color);
    const geo = buildScatterGeometry(kind);
    const isGold = kind === 'goldFleck';
    const mat = stdMat(col, {
      rough: kind === 'saltFlake' ? 0.25 : kind === 'goldFleck' ? 0.22 : kind === 'chocoChip' ? 0.4 : 0.75,
      metal: isGold ? 1 : 0, clear: kind === 'chocoChip' ? 0.4 : 0, side: isGold ? THREE.DoubleSide : THREE.FrontSide, sheen: kind === 'coconutFlake' ? 0.4 : 0,
    });
    const dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const [x, z] = this._insetPoint(0.07);
      // skip if overlapping an existing tall decor? keep simple
      dummy.position.set(x, this.H + 0.006, z);
      dummy.rotation.set(
        kind === 'goldFleck' ? -Math.PI / 2 + (this.rng() - 0.5) * 0.2 : (this.rng() - 0.5) * (kind === 'chocoCurl' ? 2.2 : 0.5),
        this.rng() * Math.PI * 2,
        kind === 'chocoCurl' ? this.rng() * 3 : (this.rng() - 0.5) * 0.3
      );
      dummy.scale.setScalar(0.75 + this.rng() * 0.6);
      dummy.updateMatrix();
      const m = new THREE.Mesh(geo, mat);
      m.applyMatrix4(dummy.matrix);
      m.castShadow = kind !== 'goldFleck';
      this._addDecor(m, x, z, this.H + 0.006);
    }
  }

  // -------------------------------------------------------------------------
  // Slice by line from A to B in cake-local coords
  // opts.quiet: split the shapes but keep both halves in place (gap 0, no kick) so the
  // caller can ease the separation open over the slow cutting stroke.
  // -------------------------------------------------------------------------
  slice(ax, az, bx, bz, opts = {}) {
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return { cuts: 0, crumbSpawns: [], pieces: [] };
    const quiet = !!opts.quiet;
    const piecesCopy = this.pieces.slice();
    let cuts = 0;
    const crumbSpawns = [];
    const outPieces = [];
    for (const piece of piecesCopy) {
      // absorb any knife-knock slide into the piece position so the cut line stays accurate
      if (piece.kx || piece.kz) {
        piece.cx += piece.kx || 0; piece.cz += piece.kz || 0;
        piece.kx = 0; piece.kz = 0; piece.kvx = 0; piece.kvz = 0;
      }
      const lx0 = ax - piece.cx, lz0 = az - piece.cz, lx1 = bx - piece.cx, lz1 = bz - piece.cz;
      if (!segmentCrossesPolygon(piece.poly, lx0, lz0, lx1, lz1)) continue;
      const res = splitPolygonByLine(piece.poly, lx0, lz0, dx, dz, 0.005);
      if (!res) continue;
      // build two child pieces
      const seed = (this.totalCuts + 1) * 1009 + cuts * 37 + piece.id;
      const children = [];
      for (const sub of [res.a, res.b]) {
        const c = centroid(sub);
        const local = sub.map((p) => [p[0] - c[0], p[1] - c[1]]);
        const edges = this._inheritEdges(sub, piece, lx0, lz0, dx, dz, seed);
        const child = this._makePiece(local, piece.cx + c[0], piece.cz + c[1], edges);
        child.restX = piece.restX; child.restZ = piece.restZ;
        child.dx = piece.dx; child.dz = piece.dz;
        child.rotY = piece.rotY; child.restRot = piece.restRot;
        child.parent = piece;
        children.push(child);
      }
      // separation push along cut normal (two sides opposite)
      const nx = -dz / len, nz = dx / len; // normal
      const push = 0.058 + Math.min(0.04, len * 0.012);
      for (let k = 0; k < 2; k++) {
        const ch = children[k];
        // determine which side of line the centroid lies
        const s = dx * (ch.cz - az) - dz * (ch.cx - ax);
        const sign = s >= 0 ? 1 : -1;
        ch.sepX = nx * sign * push; ch.sepZ = nz * sign * push;
        ch.sepRot = (hash1(seed + k * 7) - 0.5) * 0.06;
        ch.baseRestX = ch.restX; ch.baseRestZ = ch.restZ; ch.baseRestRot = ch.restRot;
        ch.restX += ch.sepX * (quiet ? 0 : 1); ch.restZ += ch.sepZ * (quiet ? 0 : 1);
        if (!quiet) { ch.vx += nx * sign * 0.55; ch.vz += nz * sign * 0.55; }
        ch.restRot += ch.sepRot * (quiet ? 0 : 1);
        if (!quiet) ch.rotV += (hash1(seed + k * 13) - 0.5) * 0.5;
        outPieces.push(ch);
      }
      // move decorations
      for (const d of piece.decor) {
        const wx = d.x, wz = d.z;
        const target = children.find((ch) => pointInPoly(ch.poly.map((q) => [q[0] + ch.cx, q[1] + ch.cz]), wx, wz)) || children[0];
        target.decor.push(d);
        d.obj.position.x = wx - target.cx;
        d.obj.position.z = wz - target.cz;
        target.group.add(d.obj);
      }
      piece.decor = [];
      this.root.remove(piece.group);
      if (piece.body) piece.body.geometry.dispose();
      this.pieces.splice(this.pieces.indexOf(piece), 1, children[0], children[1]);
      // crumb spawn points along the cut segment inside the piece's old bounding
      const nSp = Math.max(6, Math.round(len * 14));
      for (let i = 0; i < nSp; i++) {
        const t = hash1(seed * 3 + i * 71);
        crumbSpawns.push({ x: ax + dx * t + (hash1(seed + i) - 0.5) * 0.03, z: az + dz * t + (hash1(seed + i * 3) - 0.5) * 0.03, y: this.H - hash1(seed + i * 9) * 0.5 });
      }
      cuts++;
    }
    if (cuts > 0) this.totalCuts += cuts;
    return { cuts, crumbSpawns, pieces: outPieces };
  }

  _inheritEdges(subPoly, oldPiece, ax, az, dx, dz, seed) {
    const edges = [];
    const old = oldPiece.poly;
    const n = subPoly.length;
    for (let i = 0; i < n; i++) {
      const a = subPoly[i], b = subPoly[(i + 1) % n];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const s = Math.abs(dx * (mz - az) - dz * (mx - ax));
      if (s < 2e-4) {
        // newly cut edge
        edges.push({ cut: true, seed: seed * 13 + i * 7 + Math.round((a[0] * 1000 + a[1] * 997 + b[0] * 31) | 0) % 9973, amp: 1 });
      } else {
        // inherit from old edge containing the midpoint
        let found = { cut: false, seed: 0 };
        for (let j = 0; j < old.length; j++) {
          const p = old[j], q = old[(j + 1) % old.length];
          const vx = q[0] - p[0], vz = q[1] - p[1];
          const l2 = vx * vx + vz * vz || 1e-9;
          const t = ((mx - p[0]) * vx + (mz - p[1]) * vz) / l2;
          if (t < -1e-3 || t > 1 + 1e-3) continue;
          const px = p[0] + vx * t, pz = p[1] + vz * t;
          if (Math.hypot(mx - px, mz - pz) < 1.5e-3) { found = oldPiece.edges[j] || found; break; }
        }
        edges.push({ ...found });
      }
    }
    return edges;
  }

  // spring animation of piece drift / wobble — soft, slightly under-damped so cut halves
  // glide apart and settle instead of snapping
  update(dt) {
    const k = 55, c = 12;
    for (const p of this.pieces) {
      if (!Number.isFinite(p.dx + p.dz + p.vx + p.vz + p.rotY + p.rotV)) {
        p.dx = p.restX; p.dz = p.restZ; p.vx = 0; p.vz = 0; p.rotY = p.restRot; p.rotV = 0;
      }
      p.vx += (k * (p.restX - p.dx) - c * p.vx) * dt;
      p.vz += (k * (p.restZ - p.dz) - c * p.vz) * dt;
      p.dx += p.vx * dt; p.dz += p.vz * dt;
      p.rotV += (k * (p.restRot - p.rotY) - c * p.rotV) * dt;
      p.rotY += p.rotV * dt;
      // knife-knock slide / topple integration (pure, NaN-guarded)
      stepKnock(p, dt);
    }
    if (this.pieces.length >= 2) neighborPush(this.pieces);
    for (const p of this.pieces) this._syncPieceTransform(p);
  }

  // absolute polygon in cake-local coords
  pieceAbsPoly(piece) {
    return piece.poly.map((p) => [p[0] + piece.cx, p[1] + piece.cz]);
  }

  pickPiece(x, z) {
    // in cake-local coords
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      if (pointInPoly(this.pieceAbsPoly(p), x - p.dx, z - p.dz)) return p;
    }
    return null;
  }

  dispose() {
    // Only dispose per-cake piece geometries; topping geometries/materials are cached and shared.
    this.root.traverse((o) => { if (o.isMesh && o.geometry && o.userData && o.userData.cakeGeo) o.geometry.dispose(); });
    for (const t of this.textures) t.dispose();
    for (const m of (this.mats.list || [])) m.dispose();
  }
}

// ---------------------------------------------------------------------------
// Glaze drip geometry: teardrop strip hanging down from y=0 (shape drawn in XY, extruded thin)
// ---------------------------------------------------------------------------
function dripGeometry(L, thick, seed) {
  const w = thick * 0.56; // half-width at top
  const s = new THREE.Shape();
  // rounded crown above the rim (blends into the glaze top), body runs down, droplet tip
  s.moveTo(-w * 0.55, 0.075);
  s.quadraticCurveTo(-w * 0.3, 0.085, 0, 0.065);
  s.quadraticCurveTo(w * 0.3, 0.085, w * 0.55, 0.075);
  s.quadraticCurveTo(w * 1.05, 0.05, w, 0.0);
  s.quadraticCurveTo(w * 1.1, -L * 0.35, w * 0.72, -L * 0.72);
  s.quadraticCurveTo(w * 0.66, -L * 0.94, 0, -L);
  s.quadraticCurveTo(-w * 0.66, -L * 0.94, -w * 0.72, -L * 0.72);
  s.quadraticCurveTo(-w * 1.1, -L * 0.35, -w, 0.0);
  s.quadraticCurveTo(-w * 1.05, 0.05, -w * 0.55, 0.075);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.011, bevelThickness: 0.011, bevelSegments: 3, curveSegments: 8 });
  g.translate(0, 0, -0.009);
  return g;
}

export function createCake(recipe, opts) { return new CakeModel(recipe, opts); }
