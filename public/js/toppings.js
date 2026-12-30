// Sculpted procedural 3D toppings & piped cream for the 50 cakes.
// Every builder returns an Object3D whose origin sits at its base center (y=0 = resting on cake top).
import * as THREE from './vendor/three.module.min.js';

const geoCache = new Map();
const matCache = new Map();

function cachedGeo(key, fn) { if (!geoCache.has(key)) geoCache.set(key, fn()); return geoCache.get(key); }
export function stdMat(color, { rough = 0.6, metal = 0, clear = 0, clearRough = 0.15, sheen = 0, emissive = '#000000', side = THREE.FrontSide, opacity = 1, roughMap = null } = {}) {
  const key = [color, rough, metal, clear, clearRough, sheen, emissive, side, opacity, !!roughMap].join('|');
  if (matCache.has(key)) return matCache.get(key);
  let m;
  if (clear > 0 || sheen > 0) {
    m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: clear, clearcoatRoughness: clearRough, sheen, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.5), side, transparent: opacity < 1, opacity });
  } else {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, side, transparent: opacity < 1, opacity });
  }
  if (roughMap) { m.roughnessMap = roughMap; }
  matCache.set(key, m);
  return m;
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------------------
// Leaves & petals
// ---------------------------------------------------------------------------
function leafShape(len = 0.24, wid = 0.11) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(wid * 0.9, len * 0.2, wid * 0.8, len * 0.72, 0, len);
  s.bezierCurveTo(-wid * 0.8, len * 0.72, -wid * 0.9, len * 0.2, 0, 0);
  return s;
}
function leafGeo(len, wid) {
  return cachedGeo(`leaf:${len}:${wid}`, () => {
    const g = new THREE.ExtrudeGeometry(leafShape(len, wid), { depth: 0.004, bevelEnabled: true, bevelSize: 0.0035, bevelThickness: 0.0035, bevelSegments: 1, curveSegments: 10 });
    g.center(); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, pos.getY(i) + (x * x * 3.4 + z * z * 0.8));
    }
    g.computeVertexNormals();
    return g;
  });
}
function buildMintSprig(r = rng(7)) {
  const g = new THREE.Group();
  const green = stdMat('#3f8a45', { rough: 0.55, side: THREE.DoubleSide });
  const greenD = stdMat('#2f6e38', { rough: 0.6, side: THREE.DoubleSide });
  const n = 5;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + 0.4;
    const leaf = mesh(leafGeo(0.21, 0.09), i % 2 ? green : greenD);
    leaf.scale.setScalar(0.9 + r() * 0.25);
    // leaves stand up & fan out from the stem
    leaf.rotation.set(-0.75 + r() * 0.18, ang, 0.25);
    leaf.position.set(Math.cos(ang) * 0.025, 0.06 + i * 0.008, Math.sin(ang) * 0.025);
    g.add(leaf);
  }
  const stem = mesh(cachedGeo('mintstem', () => new THREE.CylinderGeometry(0.006, 0.008, 0.1, 6)), stdMat('#4a7a3a', { rough: 0.7 }));
  stem.position.y = 0.04; g.add(stem);
  return g;
}
function buildRosemary() {
  const g = new THREE.Group();
  const stem = mesh(cachedGeo('rosmstem', () => new THREE.CylinderGeometry(0.007, 0.01, 0.34, 6)), stdMat('#5d6b3a', { rough: 0.8 }));
  stem.rotation.z = Math.PI / 2 - 0.15; stem.position.set(0.12, 0.04, 0); g.add(stem);
  const needleGeo = cachedGeo('rosmneedle', () => new THREE.ConeGeometry(0.012, 0.11, 4));
  const m = stdMat('#5f7d43', { rough: 0.7 });
  for (let i = 0; i < 14; i++) {
    const t = 0.05 + i * 0.022;
    for (const s of [-1, 1]) {
      const nd = mesh(needleGeo, m, t, 0.045, s * 0.035);
      nd.rotation.set(s * 0.9, 0, -0.6);
      g.add(nd);
    }
  }
  return g;
}
function buildRosePetal(color) {
  const g = new THREE.Group();
  const geo = cachedGeo('rosepetal', () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.bezierCurveTo(0.11, 0.02, 0.1, 0.13, 0, 0.17); s.bezierCurveTo(-0.1, 0.13, -0.11, 0.02, 0, 0);
    const gg = new THREE.ShapeGeometry(s, 10);
    gg.rotateX(-Math.PI / 2);
    const p = gg.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, (x * x) * 5.5 + z * 0.25); }
    gg.computeVertexNormals(); return gg;
  });
  const m = stdMat(color || '#e8607f', { rough: 0.55, side: THREE.DoubleSide, sheen: 0.5 });
  for (let i = 0; i < 2; i++) {
    const p = mesh(geo, m); p.rotation.y = i * 1.7; p.rotation.x = 0.15; p.position.y = 0.005; p.scale.setScalar(0.95 + i * 0.2); g.add(p);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Strawberry / half fruit builders
// ---------------------------------------------------------------------------
function strawberryProfile() {
  // radius, y from tip (bottom) to calyx (top) — a plump berry
  const pts = [];
  const keys = [[0.0, 0.02], [0.12, 0.07], [0.26, 0.18], [0.36, 0.34], [0.4, 0.5], [0.38, 0.65], [0.31, 0.76], [0.2, 0.83], [0.08, 0.86], [0.0, 0.87]];
  for (const [r, y] of keys) pts.push(new THREE.Vector2(r, y));
  return pts;
}
function buildStrawberryWhole(color = '#e2384f', r = rng(3)) {
  const g = new THREE.Group();
  const geo = cachedGeo('strawberry-whole', () => new THREE.LatheGeometry(strawberryProfile(), 26));
  const body = mesh(geo, stdMat(color, { rough: 0.32, clear: 0.45, clearRough: 0.25 }));
  g.add(body);
  // seeds: tiny golden droplets scattered on the skin
  const seedGeo = cachedGeo('straw-seed', () => new THREE.SphereGeometry(0.013, 5, 4).scale(1, 1.35, 0.7));
  const seedMat = stdMat('#f2d27a', { rough: 0.5 });
  const inst = new THREE.InstancedMesh(seedGeo, seedMat, 34);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 34; i++) {
    const y = 0.1 + r() * 0.68;
    // radius at y (approx)
    const rr = y < 0.5 ? 0.06 + Math.pow((y - 0.02) / 0.48, 0.62) * 0.34 : 0.4 - Math.pow((y - 0.5) / 0.36, 1.6) * 0.38;
    const th = r() * Math.PI * 2;
    dummy.position.set(Math.cos(th) * rr, y, Math.sin(th) * rr);
    dummy.lookAt(Math.cos(th) * rr * 2, y + 0.1, Math.sin(th) * rr * 2);
    dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix);
  }
  inst.castShadow = false; g.add(inst);
  // calyx (green leaves + tiny stem)
  const leafG = leafGeo(0.16, 0.075);
  const gm = stdMat('#3c8a3f', { rough: 0.55 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lf = mesh(leafG, gm, Math.cos(a) * 0.06, 0.82, Math.sin(a) * 0.06);
    lf.rotation.set(0.55, -a + Math.PI / 2, 0.25);
    lf.scale.setScalar(0.9 + r() * 0.3);
    g.add(lf);
  }
  const stem = mesh(cachedGeo('straw-stem', () => new THREE.CylinderGeometry(0.014, 0.02, 0.1, 6)), stdMat('#4a7a3a', { rough: 0.7 }));
  stem.position.y = 0.88; g.add(stem);
  return g;
}

const halfFaceTexCache = new Map();
function strawberryShellTex(color) {
  const key = 'shell:' + color;
  if (halfFaceTexCache.has(key)) return halfFaceTexCache.get(key);
  const W = 128, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, W, H);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,120,130,0.22)'); grad.addColorStop(0.6, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(90,0,20,0.28)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // tiny golden seeds speckled over the skin
  let sd = 13; const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 46; i++) {
    const px = rr() * W, py = rr() * H;
    g.fillStyle = 'rgba(244,212,120,0.95)';
    g.beginPath(); g.ellipse(px, py, 2.2, 1.3, rr() * 3, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(120,20,30,0.5)';
    g.beginPath(); g.ellipse(px + 0.8, py + 0.8, 1.2, 0.8, 0, 0, 6.283); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  halfFaceTexCache.set(key, t); return t;
}

function strawberryFaceTex(color) {
  const key = 'straw:' + color;
  if (halfFaceTexCache.has(key)) return halfFaceTexCache.get(key);
  const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // u: 0..1 ↔ x -0.45..0.45 (center 0.5), v: 0..1 ↔ y 0..0.9 (canvas y inverted by flipY)
  const cx = W * 0.5;
  // pale pink rim fills the whole silhouette
  g.fillStyle = '#e58e9a'; g.fillRect(0, 0, W, H);
  // red flesh inset
  const grad = g.createRadialGradient(cx, H * 0.52, 10, cx, H * 0.5, W * 0.52);
  grad.addColorStop(0, '#d6304b'); grad.addColorStop(0.45, '#c2203f'); grad.addColorStop(1, '#a8152f');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(cx, H * 0.985);
  g.bezierCurveTo(W * 0.98, H * 0.93, W * 0.97, H * 0.56, W * 0.9, H * 0.3);
  g.bezierCurveTo(W * 0.82, H * 0.06, W * 0.62, -2, cx, -2);
  g.bezierCurveTo(W * 0.38, -2, W * 0.18, H * 0.06, W * 0.1, H * 0.3);
  g.bezierCurveTo(W * 0.03, H * 0.56, W * 0.02, H * 0.93, cx, H * 0.985);
  g.closePath(); g.fill();
  // white radiating veins from the core
  g.strokeStyle = 'rgba(255,232,230,0.5)'; g.lineCap = 'round';
  for (let i = 0; i < 17; i++) {
    const a2 = -1.35 + (i / 16) * 2.7;               // fan around horizontal, opening upward
    const dx = Math.sin(a2), dy = Math.cos(a2);
    g.lineWidth = 4.2 - Math.abs(i - 8) * 0.3;
    g.beginPath(); g.moveTo(cx + dx * 14, H * 0.5 - dy * 20);
    g.quadraticCurveTo(cx + dx * 62, H * 0.5 - dy * 76, cx + dx * 108, H * 0.5 - dy * 122);
    g.stroke();
  }
  // pale heart core
  const cg = g.createRadialGradient(cx, H * 0.5, 3, cx, H * 0.5, 50);
  cg.addColorStop(0, 'rgba(255,242,238,0.96)'); cg.addColorStop(0.5, 'rgba(250,214,214,0.75)'); cg.addColorStop(1, 'rgba(240,180,186,0)');
  g.fillStyle = cg; g.beginPath(); g.ellipse(cx, H * 0.5, 32, 50, 0, 0, 6.283); g.fill();
  // glossy highlights
  g.fillStyle = 'rgba(255,255,255,0.2)';
  g.beginPath(); g.ellipse(W * 0.32, H * 0.32, 26, 9, -0.6, 0, 6.283); g.fill();
  g.beginPath(); g.ellipse(W * 0.68, H * 0.34, 22, 8, 0.6, 0, 6.283); g.fill();
  // golden seeds just inside the rim
  for (let i = 0; i < 30; i++) {
    const t = (i / 30) * Math.PI * 2;
    const px = cx + Math.cos(t) * W * 0.4, py = H * 0.52 - Math.sin(t) * H * 0.4;
    if (py < 8 || py > H - 8) continue;
    g.fillStyle = '#f0cf78'; g.strokeStyle = 'rgba(150,60,40,0.55)'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(px, py, 4.4, 2.6, t + 1.57, 0, 6.283); g.fill(); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  halfFaceTexCache.set(key, t); return t;
}

function buildStrawberryHalf(color = '#e2384f') {
  // Halved strawberry lying cut-face UP: red dome below, painted cross-section face on top.
  const wrap = new THREE.Group();
  const inner = new THREE.Group();
  const shellGeo = cachedGeo('strawberry-half-shell', () => {
    const gg = new THREE.LatheGeometry(strawberryProfile(), 22, 0, Math.PI);
    gg.scale(1.03, 1.03, 1.03);
    return gg;
  });
  inner.add(mesh(shellGeo, stdMat(color, { rough: 0.34, clear: 0.25, clearRough: 0.35, map: strawberryShellTex(color) })));
  const faceGeo = cachedGeo('straw-half-face3', () => {
    const sh = new THREE.Shape();
    // full symmetric berry silhouette (x -0.42..0.42, y 0..0.88)
    sh.moveTo(0, 0.005);
    sh.bezierCurveTo(0.22, 0.03, 0.42, 0.22, 0.42, 0.48);
    sh.bezierCurveTo(0.4, 0.68, 0.26, 0.86, 0, 0.88);
    sh.bezierCurveTo(-0.26, 0.86, -0.4, 0.68, -0.42, 0.48);
    sh.bezierCurveTo(-0.42, 0.22, -0.22, 0.03, 0, 0.005);
    const gg = new THREE.ShapeGeometry(sh, 18);
    const pos = gg.attributes.position, uv = gg.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 0.45) / 0.9, pos.getY(i) / 0.9);
    uv.needsUpdate = true;
    return gg;
  });
  const face = mesh(faceGeo, new THREE.MeshPhysicalMaterial({ map: strawberryFaceTex(color), roughness: 0.38, clearcoat: 0.16, clearcoatRoughness: 0.3, envMapIntensity: 0.45 }), -0.002, 0, 0);
  face.rotation.y = -Math.PI / 2; // face normal → -x (out of the flat cut plane)
  inner.add(face);
  inner.rotation.z = -Math.PI / 2;   // cut face up, dome below
  inner.scale.setScalar(0.46);
  inner.position.set(0, 0.16, 0);
  wrap.add(inner);
  wrap.rotation.x = 0.24;
  return wrap;
}

function figFaceTex() {
  if (halfFaceTexCache.has('fig')) return halfFaceTexCache.get('fig');
  const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const cx = W * 0.5;
  g.fillStyle = '#f2dcc4'; g.fillRect(0, 0, W, H); // pale pith rim
  const outline = (inset) => {
    g.beginPath();
    g.moveTo(cx, H * (0.985 - inset * 0.1));
    g.bezierCurveTo(W * (0.97 - inset), H * 0.9, W * (0.96 - inset), H * 0.42, W * (0.8 - inset), H * 0.14);
    g.bezierCurveTo(W * 0.66, H * 0.0, W * 0.34, H * 0.0, W * (0.2 + inset), H * 0.14);
    g.bezierCurveTo(W * (0.04 + inset), H * 0.42, W * (0.03 + inset), H * 0.9, cx, H * (0.985 - inset * 0.1));
    g.closePath();
  };
  g.fillStyle = '#a92f47'; outline(0.02); g.fill();
  g.fillStyle = '#711a2e'; outline(0.11); g.fill();
  // jam swirl
  g.strokeStyle = 'rgba(226,130,130,0.45)'; g.lineWidth = 4;
  for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(cx, H * (0.4 + k * 0.12), W * (0.34 - k * 0.05), H * 0.16, 0, 0, Math.PI * 1.3); g.stroke(); }
  // golden seeds
  let sd = 7;
  const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 110; i++) {
    const px = W * (0.14 + rr() * 0.72), py = H * (0.1 + rr() * 0.78);
    g.fillStyle = 'rgba(244,214,140,0.95)';
    g.beginPath(); g.ellipse(px, py, 2.4, 1.5, rr() * 3, 0, 6.283); g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.beginPath(); g.ellipse(W * 0.34, H * 0.32, 22, 8, -0.5, 0, 6.283); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  halfFaceTexCache.set('fig', t); return t;
}
function buildFigHalf() {
  const wrap = new THREE.Group();
  const inner = new THREE.Group();
  const outer = cachedGeo('fig-outer', () => {
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.26, 0.03), new THREE.Vector2(0.4, 0.17), new THREE.Vector2(0.45, 0.4), new THREE.Vector2(0.4, 0.6), new THREE.Vector2(0.26, 0.76), new THREE.Vector2(0.1, 0.84), new THREE.Vector2(0.0, 0.86)];
    return new THREE.LatheGeometry(pts, 22, 0, Math.PI);
  });
  inner.add(mesh(outer, stdMat('#5c2a4c', { rough: 0.4, clear: 0.3 })));
  const faceGeo = cachedGeo('fig-face3', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.008);
    sh.bezierCurveTo(0.3, 0.03, 0.45, 0.32, 0.43, 0.56);
    sh.bezierCurveTo(0.4, 0.78, 0.2, 0.9, 0, 0.88);
    sh.bezierCurveTo(-0.2, 0.9, -0.4, 0.78, -0.43, 0.56);
    sh.bezierCurveTo(-0.45, 0.32, -0.3, 0.03, 0, 0.008);
    const gg = new THREE.ShapeGeometry(sh, 18);
    const pos = gg.attributes.position, uv = gg.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 0.46) / 0.92, pos.getY(i) / 0.9);
    uv.needsUpdate = true; return gg;
  });
  const face = mesh(faceGeo, new THREE.MeshPhysicalMaterial({ map: figFaceTex(), roughness: 0.38, clearcoat: 0.16, clearcoatRoughness: 0.3, envMapIntensity: 0.45 }), -0.002, 0, 0);
  face.rotation.y = -Math.PI / 2;
  inner.add(face);
  inner.rotation.z = -Math.PI / 2;
  inner.scale.setScalar(0.48);
  inner.position.set(0, 0.2, 0);
  wrap.add(inner);
  wrap.rotation.x = 0.24;
  return wrap;
}

function buildBlueberry() {
  const g = new THREE.Group();
  const geo = cachedGeo('blueberry', () => new THREE.SphereGeometry(0.11, 16, 12).scale(1, 0.86, 1));
  const body = mesh(geo, stdMat('#39407c', { rough: 0.72, clear: 0.15, clearRough: 0.5, sheen: 0.25 }));
  body.position.y = 0.095; g.add(body);
  // crown dimple
  const crown = mesh(cachedGeo('blueberry-crown', () => new THREE.TorusGeometry(0.036, 0.012, 5, 10)), stdMat('#2b2f5c', { rough: 0.8 }));
  crown.rotation.x = Math.PI / 2; crown.position.y = 0.185; g.add(crown);
  return g;
}
function buildRaspberry() {
  const g = new THREE.Group();
  const core = mesh(cachedGeo('rasp-core', () => new THREE.ConeGeometry(0.1, 0.24, 10)), stdMat('#a81e44', { rough: 0.6 }));
  core.position.y = 0.12; g.add(core);
  const drupeGeo = cachedGeo('rasp-drupe', () => new THREE.SphereGeometry(0.036, 7, 5));
  const mat = stdMat('#c82a55', { rough: 0.42, clear: 0.25, clearRough: 0.4 });
  const inst = new THREE.InstancedMesh(drupeGeo, mat, 34);
  const d = new THREE.Object3D(); const rr = rng(31);
  for (let i = 0; i < 34; i++) {
    const t = i / 34; const y = 0.03 + t * 0.24; const rad = 0.035 + Math.sin(t * Math.PI) * 0.085;
    const a = i * 2.4 + rr() * 0.4;
    d.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    d.scale.setScalar(0.8 + rr() * 0.4);
    d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
  }
  inst.castShadow = true; g.add(inst);
  return g;
}
function buildCherry(color = '#a3132c', r = rng(5)) {
  const g = new THREE.Group();
  const geo = cachedGeo('cherry', () => {
    const s = new THREE.SphereGeometry(0.135, 20, 16);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const dimple = 1 - 0.3 * Math.exp(-(x * x + z * z) * 90) * Math.max(0, y / 0.135);
      p.setXYZ(i, x * 1.02 * dimple, y * 0.95, z * 1.02 * dimple);
    }
    s.computeVertexNormals(); return s;
  });
  const body = mesh(geo, stdMat(color, { rough: 0.12, clear: 1, clearRough: 0.05 }), 0, 0.125, 0);
  g.add(body);
  // curved stem
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.24, 0), new THREE.Vector3(0.03, 0.34, 0.01), new THREE.Vector3(0.1, 0.42, 0.02), new THREE.Vector3(0.19, 0.45, 0.01),
  ]);
  const stem = mesh(cachedGeo('cherry-stem', () => new THREE.TubeGeometry(curve, 12, 0.011, 5, false)), stdMat('#5f7d3a', { rough: 0.7 }));
  g.add(stem);
  return g;
}
function buildGrape(color = '#a8d05c') {
  const g = new THREE.Group();
  const geo = cachedGeo('grape', () => new THREE.SphereGeometry(0.12, 16, 12).scale(1, 1.1, 1));
  const body = mesh(geo, stdMat(color, { rough: 0.18, clear: 0.9, clearRough: 0.08, sheen: 0.3 }), 0, 0.125, 0);
  g.add(body);
  const stem = mesh(cachedGeo('grape-stem', () => new THREE.CylinderGeometry(0.008, 0.01, 0.05, 5)), stdMat('#7a6a3a', { rough: 0.8 }));
  stem.position.y = 0.27; g.add(stem);
  return g;
}
function buildLychee() {
  const g = new THREE.Group();
  const geo = cachedGeo('lychee', () => {
    const s = new THREE.SphereGeometry(0.115, 14, 11);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.05 * Math.sin(x * 60) * Math.sin(y * 60) * Math.sin(z * 60);
      p.setXYZ(i, x * n, y * n * 1.15, z * n);
    }
    s.computeVertexNormals(); return s;
  });
  g.add(mesh(geo, stdMat('#f2d8dc', { rough: 0.3, clear: 0.5, clearRough: 0.2 }), 0, 0.12, 0));
  return g;
}

// ---------------------------------------------------------------------------
// Piped cream: rosette / chantilly dollop / meringue kiss
// ---------------------------------------------------------------------------
function swirlLathe(profile, ridges, ridgeDepth, twist) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 56);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.003) continue;
    const th = Math.atan2(z, x);
    // star-tip nozzle flutes that spiral as the piping rises
    const flute = Math.pow(Math.abs(Math.cos(ridges * th * 0.5 + y * twist)), 0.75);
    const k = 1 + ridgeDepth * (flute - 0.52) * (0.35 + 0.65 * Math.min(1, r / 0.06));
    pos.setX(i, x * k); pos.setZ(i, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}
function buildRosette(color = '#fffaf0', size = 0.19) {
  const g = new THREE.Group();
  const geo = cachedGeo(`rosette:${color}`, () => swirlLathe(
    [[0.0, 0.0], [0.118, 0.0], [0.14, 0.018], [0.143, 0.05], [0.134, 0.085], [0.118, 0.118],
     [0.098, 0.15], [0.076, 0.18], [0.052, 0.208], [0.026, 0.232], [0.0, 0.246]], 7, 0.46, 56));
  const m = mesh(geo, stdMat(color, { rough: 0.46, sheen: 0.45 }), 0, 0, 0);
  m.scale.setScalar(size / 0.19);
  g.add(m);
  return g;
}
function buildCreamDollop(color = '#fffaf0', size = 0.2) {
  const g = new THREE.Group();
  const geo = cachedGeo(`dollop:${color}`, () => swirlLathe(
    [[0.0, 0.0], [0.102, 0.0], [0.122, 0.02], [0.125, 0.05], [0.116, 0.085], [0.096, 0.12],
     [0.07, 0.155], [0.045, 0.19], [0.024, 0.225], [0.0, 0.252]], 6, 0.3, 44));
  const m = mesh(geo, stdMat(color, { rough: 0.42, sheen: 0.5 }), 0, 0, 0);
  m.scale.setScalar(size / 0.2);
  g.add(m);
  return g;
}
function buildMeringue(color = '#fff4cf', size = 0.21) {
  const g = new THREE.Group();
  const geo = cachedGeo(`meringue:${color}`, () => swirlLathe(
    [[0.0, 0.0], [0.095, 0.0], [0.112, 0.03], [0.112, 0.07], [0.092, 0.115], [0.068, 0.15],
     [0.05, 0.19], [0.026, 0.235], [0.0, 0.262]], 6, 0.3, 46));
  const m = mesh(geo, stdMat(color, { rough: 0.55, sheen: 0.35 }), 0, 0, 0);
  m.scale.setScalar(size / 0.21);
  g.add(m);
  return g;
}

// ---------------------------------------------------------------------------
// Macaron, Oreo, biscoff, brownie, injeolmi, sweet potato, truffle
// ---------------------------------------------------------------------------
function buildMacaron(colors = ['#f7a8c0', '#fff3e0', '#a8d5a2']) {
  const g = new THREE.Group();
  const col = colors[0], fill = colors[1] || '#fff3e0';
  const shellGeo = cachedGeo('macaron-shell', () => {
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; const a = (t * Math.PI) / 2; pts.push(new THREE.Vector2(Math.cos(a) * 0.155, Math.sin(a) * 0.06)); }
    pts.unshift(new THREE.Vector2(0.16, 0)); pts.push(new THREE.Vector2(0, 0));
    return new THREE.LatheGeometry(pts, 22);
  });
  const footGeo = cachedGeo('macaron-foot', () => new THREE.TorusGeometry(0.145, 0.022, 6, 22));
  const shellMat = stdMat(col, { rough: 0.55, sheen: 0.3 });
  const footMat = stdMat(col, { rough: 0.75 });
  const bottom = mesh(shellGeo, shellMat, 0, 0, 0); g.add(bottom);
  const foot1 = mesh(footGeo, footMat, 0, 0.065, 0); foot1.rotation.x = Math.PI / 2; g.add(foot1);
  const cream = mesh(cachedGeo('macaron-cream', () => new THREE.CylinderGeometry(0.135, 0.135, 0.045, 20)), stdMat(fill, { rough: 0.45 }), 0, 0.09, 0); g.add(cream);
  const top = mesh(shellGeo, shellMat, 0, 0.145, 0); top.scale.y = -1; top.position.y = 0.245; g.add(top);
  const foot2 = mesh(footGeo, footMat, 0, 0.118, 0); foot2.rotation.x = Math.PI / 2; g.add(foot2);
  g.rotation.z = 0.0;
  return g;
}
function buildOreo() {
  // half Oreo: dark wafer discs with white cream, standing on edge
  const g = new THREE.Group();
  const waferGeo = cachedGeo('oreo-wafer', () => new THREE.CylinderGeometry(0.165, 0.165, 0.045, 26));
  const creamGeo = cachedGeo('oreo-cream', () => new THREE.CylinderGeometry(0.145, 0.145, 0.035, 24));
  const waferMat = stdMat('#231915', { rough: 0.82 });
  const creamMat = stdMat('#f7f1e4', { rough: 0.5 });
  const a = mesh(waferGeo, waferMat, 0, 0.083, 0); a.rotation.x = Math.PI / 2; a.position.z = 0.042; g.add(a);
  const c = mesh(creamGeo, creamMat, 0, 0.083, 0); c.rotation.x = Math.PI / 2; c.position.z = 0; g.add(c);
  const b = mesh(waferGeo, waferMat, 0, 0.083, 0); b.rotation.x = Math.PI / 2; b.position.z = -0.042; g.add(b);
  // emboss ring
  const ring = mesh(cachedGeo('oreo-ring', () => new THREE.TorusGeometry(0.12, 0.012, 5, 22)), stdMat('#1b1310', { rough: 0.8 }), 0, 0.083, 0.068);
  g.add(ring);
  g.rotation.x = 0.55; g.position.y = 0.075;
  const wrap = new THREE.Group(); wrap.add(g); return wrap;
}
function buildBiscoff() {
  const g = new THREE.Group();
  const geo = cachedGeo('biscoff', () => new THREE.BoxGeometry(0.24, 0.05, 0.16));
  const m = mesh(geo, stdMat('#c18443', { rough: 0.7 }), 0, 0.03, 0);
  g.add(m);
  const emb = mesh(cachedGeo('biscoff-emb', () => new THREE.BoxGeometry(0.17, 0.012, 0.1)), stdMat('#a86a2e', { rough: 0.75 }), 0, 0.058, 0); g.add(emb);
  g.rotation.y = 0.5; g.rotation.x = 0.1;
  g.position.y = 0.005;
  const wrap = new THREE.Group(); wrap.add(g); return wrap;
}
function buildCube(color, size = 0.15, { rough = 0.65, clear = 0, bevel = 0.015 } = {}) {
  const g = new THREE.Group();
  const geo = cachedGeo(`cube:${size}:${bevel}`, () => {
    const s = new THREE.BoxGeometry(size, size, size, 1, 1, 1);
    return s;
  });
  const m = mesh(geo, stdMat(color, { rough, clear }), 0, size / 2, 0);
  g.add(m);
  g.rotation.y = (size * 37) % 1.2;
  return g;
}
function buildBrownieCube() {
  const g = new THREE.Group();
  g.add(buildCube('#3a2218', 0.17, { rough: 0.85 }));
  return g;
}
function buildInjeolmi(color = '#efe0c2') {
  const g = new THREE.Group();
  const m1 = mesh(cachedGeo('injeolmi-cube', () => new THREE.BoxGeometry(0.18, 0.13, 0.18)), stdMat(color, { rough: 0.95 }), 0, 0.065, 0);
  g.add(m1);
  // soy powder coating (slightly bigger rough shell top)
  const coat = mesh(cachedGeo('injeolmi-coat', () => new THREE.BoxGeometry(0.19, 0.035, 0.19)), stdMat('#dcc08a', { rough: 1 }), 0, 0.14, 0);
  g.add(coat);
  g.rotation.y = 0.4;
  return g;
}

// ---------------------------------------------------------------------------
// Chocolates
// ---------------------------------------------------------------------------
function buildChocoShard(color = '#3a1c0e', r = rng(41)) {
  const g = new THREE.Group();
  const geo = cachedGeo(`shard:${color}`, () => {
    const s = new THREE.Shape();
    const pts = [[-0.13, -0.02], [0.05, -0.1], [0.15, 0.02], [0.08, 0.14], [-0.08, 0.1]];
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
    s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
    gg.center(); return gg;
  });
  const m = mesh(geo, stdMat(color, { rough: 0.18, clear: 0.85, clearRough: 0.1 }));
  m.rotation.set(1.05 + (r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.6);
  m.position.y = 0.085;
  m.scale.setScalar(0.82);
  g.add(m);
  g.rotation.y = r() * 6;
  return g;
}
function buildChocoCurl(color = '#8a5a34') {
  const g = new THREE.Group();
  const geo = cachedGeo(`curl:${color}`, () => new THREE.TorusGeometry(0.075, 0.028, 7, 16, Math.PI * 1.45));
  const m = mesh(geo, stdMat(color, { rough: 0.25, clear: 0.6, clearRough: 0.15 }));
  m.rotation.set(0.4, 0.2, 0.5); m.position.y = 0.075;
  g.add(m);
  return g;
}
function buildChocoChip() {
  const g = new THREE.Group();
  const geo = cachedGeo('chocochip', () => { const s = new THREE.ConeGeometry(0.045, 0.07, 10); return s; });
  const m = mesh(geo, stdMat('#2e1a12', { rough: 0.4, clear: 0.4 }), 0, 0.04, 0);
  m.rotation.x = Math.PI; m.position.y = 0.035; m.scale.y = 0.7;
  g.add(m);
  return g;
}
function buildTruffleBall() {
  const g = new THREE.Group();
  const geo = cachedGeo('truffle', () => {
    const s = new THREE.SphereGeometry(0.105, 16, 12);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) { const n = 1 + 0.05 * Math.sin(p.getX(i) * 90) * Math.sin(p.getY(i) * 90); p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n); }
    s.computeVertexNormals(); return s;
  });
  g.add(mesh(geo, stdMat('#3a2118', { rough: 0.88 }), 0, 0.1, 0));
  const ring = mesh(cachedGeo('truffle-ring', () => new THREE.TorusGeometry(0.05, 0.01, 5, 14)), stdMat('#6a4228', { rough: 0.5 }), 0, 0.195, 0);
  ring.rotation.x = Math.PI / 2; g.add(ring);
  return g;
}

// ---------------------------------------------------------------------------
// Citrus / kiwi / fruit slices (textured wheels)
// ---------------------------------------------------------------------------
const wheelTexCache = new Map();
function wheelTexture(kind) {
  if (wheelTexCache.has(kind)) return wheelTexCache.get(kind);
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const cfg = {
    orange: { flesh: '#ffa63a', flesh2: '#ffcc70', rind: '#f08a1e', pith: '#fff1d8', seeds: false },
    lemon: { flesh: '#ffe25a', flesh2: '#fff3a8', rind: '#f2c81e', pith: '#fffbe0', seeds: true },
    grapefruit: { flesh: '#f4605a', flesh2: '#ff9a8c', rind: '#e84a4a', pith: '#ffe6dc', seeds: false },
    lime: { flesh: '#b8dc6a', flesh2: '#dff0a8', rind: '#6a9a2c', pith: '#f2f8e0', seeds: false },
    kiwi: { flesh: '#8fc23c', flesh2: '#c4e07a', rind: '#8a6a3a', pith: '#f2f6dc', seeds: 'kiwi' },
  }[kind];
  g.fillStyle = cfg.rind; g.beginPath(); g.arc(128, 128, 126, 0, 6.283); g.fill();
  g.fillStyle = cfg.pith; g.beginPath(); g.arc(128, 128, 112, 0, 6.283); g.fill();
  g.fillStyle = cfg.flesh; g.beginPath(); g.arc(128, 128, 100, 0, 6.283); g.fill();
  const segs = kind === 'kiwi' ? 1 : 9;
  if (kind === 'kiwi') {
    // radial pale streaks
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283;
      g.strokeStyle = 'rgba(245,250,220,0.55)'; g.lineWidth = 3 + (i % 3);
      g.beginPath(); g.moveTo(128 + Math.cos(a) * 14, 128 + Math.sin(a) * 14); g.lineTo(128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); g.stroke();
    }
    g.fillStyle = cfg.pith; g.beginPath(); g.arc(128, 128, 22, 0, 6.283); g.fill();
    // black seeds ring
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * 6.283, rr = 36 + (i % 3) * 5;
      g.fillStyle = '#221a12'; g.beginPath(); g.ellipse(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr, 3, 2, a, 0, 6.283); g.fill();
    }
  } else {
    g.save(); g.translate(128, 128);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * 6.283 + 0.05, a1 = ((i + 1) / segs) * 6.283 - 0.05;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 98, a0, a1); g.closePath();
      const grd = g.createRadialGradient(0, 0, 10, 0, 0, 100);
      grd.addColorStop(0, cfg.flesh2); grd.addColorStop(1, cfg.flesh);
      g.fillStyle = grd; g.fill();
      // pulp vesicles
      for (let k = 0; k < 9; k++) {
        const rr = 24 + k * 8, aa = a0 + (a1 - a0) * (0.3 + (k % 3) * 0.2);
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.beginPath(); g.ellipse(Math.cos(aa) * rr, Math.sin(aa) * rr, 5, 2.4, aa, 0, 6.283); g.fill();
      }
      if (cfg.seeds && i % 2 === 0) { g.fillStyle = 'rgba(250,245,215,0.9)'; g.beginPath(); g.ellipse(Math.cos((a0 + a1) / 2) * 50, Math.sin((a0 + a1) / 2) * 50, 5, 3, (a0 + a1) / 2, 0, 6.283); g.fill(); }
    }
    g.restore();
    g.fillStyle = cfg.pith; g.beginPath(); g.arc(128, 128, 12, 0, 6.283); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  wheelTexCache.set(kind, t); return t;
}
function wheelKindFor(color) {
  if (/f4c534|f5d23a|f3e|f6d2|ffe/i.test(color)) return 'lemon';
  if (/f39a2c|ffa|f6c|ff9/i.test(color)) return 'orange';
  if (/f0605a|e85a|f24|f46/i.test(color)) return 'grapefruit';
  return 'lemon';
}
function buildCitrusSlice(color = '#f4c534', half = false) {
  const kind = wheelKindFor(color || '');
  const g = new THREE.Group();
  const tex = wheelTexture(kind);
  const rindColor = { orange: '#ef8a20', lemon: '#efc61a', grapefruit: '#e64848', lime: '#6a9a2c', kiwi: '#8a6a3a' }[kind];
  const faceGeo = cachedGeo(`wheel-face:${kind}:${half}`, () => {
    const gg = new THREE.CircleGeometry(0.21, 30, 0, half ? Math.PI : Math.PI * 2);
    gg.rotateX(-Math.PI / 2);
    return gg;
  });
  const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, side: THREE.DoubleSide, transparent: true });
  faceMat.color.set('#ffffff');
  const face = mesh(faceGeo, faceMat, 0, 0.045, 0);
  g.add(face);
  // rind rim
  const rim = mesh(cachedGeo(`wheel-rim:${kind}`, () => new THREE.CylinderGeometry(0.212, 0.212, 0.045, 28, 1, false)), stdMat(rindColor, { rough: 0.55 }), 0, 0.023, 0);
  rim.scale.set(1, 1, 1);
  // actually use side-only ring so the face texture shows on top
  rim.material = stdMat(rindColor, { rough: 0.55 });
  g.add(rim);
  // face needs to be slightly above the rim top
  face.position.y = 0.048;
  g.rotation.x = -0.18;
  return g;
}
function buildKiwiSlice() {
  const g = new THREE.Group();
  const tex = wheelTexture('kiwi');
  const faceGeo = cachedGeo('kiwi-face', () => { const gg = new THREE.CircleGeometry(0.21, 30); gg.rotateX(-Math.PI / 2); return gg; });
  const face = mesh(faceGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, side: THREE.DoubleSide }), 0, 0.05, 0);
  const rim = mesh(cachedGeo('kiwi-rim', () => new THREE.CylinderGeometry(0.215, 0.215, 0.05, 26)), stdMat('#8a6a3a', { rough: 0.8 }), 0, 0.025, 0);
  g.add(rim); g.add(face);
  g.rotation.x = -0.2;
  return g;
}
function buildPeachSlice(color = '#f6a07a') {
  const g = new THREE.Group();
  const geo = cachedGeo('peach-slice', () => {
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.24, 0, Math.PI, false);
    s.absarc(0, 0.02, 0.11, Math.PI, 0, true);
    s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 12 });
    gg.rotateX(-Math.PI / 2); return gg;
  });
  const m = mesh(geo, stdMat(color, { rough: 0.35, clear: 0.35, clearRough: 0.3, sheen: 0.4 }), 0, 0.02, 0);
  g.add(m);
  // skin edge
  const skin = mesh(cachedGeo('peach-skin', () => { const t = new THREE.TorusGeometry(0.235, 0.014, 5, 18, Math.PI); t.rotateX(Math.PI / 2); return t; }), stdMat('#e8503c', { rough: 0.45 }), 0, 0.05, 0);
  g.add(skin);
  g.rotation.set(-0.2 + 0.1, 0, 0.1);
  return g;
}
function buildAppleSlice() {
  const g = new THREE.Group();
  const geo = cachedGeo('apple-slice', () => {
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.2, 0, Math.PI, false);
    s.absarc(0, 0.03, 0.09, Math.PI, 0, true);
    s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.007, bevelSegments: 1, curveSegments: 12 });
    gg.rotateX(-Math.PI / 2); return gg;
  });
  g.add(mesh(geo, stdMat('#f6e6b8', { rough: 0.4, clear: 0.2 }), 0, 0.02, 0));
  const skin = mesh(cachedGeo('apple-skin', () => { const t = new THREE.TorusGeometry(0.195, 0.013, 5, 16, Math.PI); t.rotateX(Math.PI / 2); return t; }), stdMat('#c43a2c', { rough: 0.4 }), 0, 0.048, 0);
  g.add(skin);
  g.rotation.set(-0.14, 0, 0.12);
  return g;
}
function buildPearSlice() {
  const g = new THREE.Group();
  const geo = cachedGeo('pear-slice', () => {
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.21, 0, Math.PI, false);
    s.absarc(0, 0.03, 0.1, Math.PI, 0, true);
    s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.007, bevelSegments: 1, curveSegments: 12 });
    gg.rotateX(-Math.PI / 2); return gg;
  });
  g.add(mesh(geo, stdMat('#f4ead0', { rough: 0.35, clear: 0.35 }), 0, 0.02, 0));
  const skin = mesh(cachedGeo('pear-skin', () => { const t = new THREE.TorusGeometry(0.205, 0.012, 5, 16, Math.PI); t.rotateX(Math.PI / 2); return t; }), stdMat('#b89a3c', { rough: 0.5 }), 0, 0.048, 0);
  g.add(skin);
  g.rotation.set(-0.15, 0, 0.1);
  return g;
}
function buildPineapple() {
  const g = new THREE.Group();
  const geo = cachedGeo('pineapple-wedge', () => {
    const s = new THREE.Shape(); s.moveTo(-0.16, 0); s.lineTo(0.16, 0); s.lineTo(0.05, 0.3); s.lineTo(-0.05, 0.3); s.closePath();
    const gg = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
    gg.rotateX(-Math.PI / 2); gg.rotateY(0.4); return gg;
  });
  g.add(mesh(geo, stdMat('#f6cf3c', { rough: 0.35, clear: 0.4, clearRough: 0.3 }), 0, 0.05, 0));
  g.position.y = 0.0;
  return g;
}
function buildCoconutFlake() {
  const g = new THREE.Group();
  const geo = cachedGeo('coco-flake', () => new THREE.BoxGeometry(0.11, 0.012, 0.035));
  const m = mesh(geo, stdMat('#fffdf8', { rough: 0.8, sheen: 0.3 }), 0, 0.01, 0);
  m.rotation.set((Math.random() - 0.5) * 0.6, Math.random() * 3, 0.1);
  g.add(m); return g;
}

// ---------------------------------------------------------------------------
// Nuts
// ---------------------------------------------------------------------------
function buildWalnut() {
  const g = new THREE.Group();
  const geo = cachedGeo('walnut', () => {
    const s = new THREE.SphereGeometry(0.11, 18, 14);
    s.scale(1.15, 0.72, 0.95);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const w = 1 + 0.13 * Math.sin(x * 48 + Math.sin(z * 30)) * Math.cos(z * 42);
      p.setXYZ(i, x * w, y * (1 + 0.1 * Math.sin(z * 40)), z * w);
    }
    s.computeVertexNormals(); return s;
  });
  g.add(mesh(geo, stdMat('#a87748', { rough: 0.82 }), 0, 0.075, 0));
  return g;
}
function buildHazelnut() {
  const g = new THREE.Group();
  const geo = cachedGeo('hazelnut', () => new THREE.SphereGeometry(0.085, 14, 11).scale(1, 0.92, 1));
  g.add(mesh(geo, stdMat('#a86a3c', { rough: 0.5, clear: 0.4 }), 0, 0.08, 0));
  const tip = mesh(cachedGeo('hazel-tip', () => new THREE.ConeGeometry(0.03, 0.05, 8)), stdMat('#d9b078', { rough: 0.6 }), 0, 0.165, 0); g.add(tip);
  return g;
}
function buildPistachio() {
  const g = new THREE.Group();
  const geo = cachedGeo('pistachio', () => new THREE.SphereGeometry(0.085, 12, 10).scale(0.72, 0.55, 1.25));
  g.add(mesh(geo, stdMat('#9ab84a', { rough: 0.6 }), 0, 0.048, 0));
  g.rotation.y = 0.6;
  return g;
}
function buildAlmond() {
  const g = new THREE.Group();
  const geo = cachedGeo('almond', () => new THREE.SphereGeometry(0.085, 12, 10).scale(0.62, 0.42, 1.35));
  g.add(mesh(geo, stdMat('#c9925c', { rough: 0.75 }), 0, 0.04, 0));
  g.rotation.y = 0.6;
  return g;
}
function buildChestnut() {
  const g = new THREE.Group();
  const geo = cachedGeo('chestnut', () => {
    const s = new THREE.SphereGeometry(0.105, 14, 11);
    s.scale(1.15, 0.85, 1.0);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < -0.05) p.setY(i, -0.05 + (y + 0.05) * 0.35); }
    s.computeVertexNormals(); return s;
  });
  g.add(mesh(geo, stdMat('#c58f4a', { rough: 0.52, clear: 0.3, clearRough: 0.3 }), 0, 0.075, 0));
  return g;
}

// ---------------------------------------------------------------------------
// Small pieces: carrot, coffee bean, cinnamon, honeycomb, peppermint, popcorn
// ---------------------------------------------------------------------------
function buildCarrot() {
  const g = new THREE.Group();
  const body = mesh(cachedGeo('carrot', () => new THREE.ConeGeometry(0.055, 0.19, 10)), stdMat('#e87a2a', { rough: 0.5 }), 0, 0.07, 0.0);
  body.rotation.z = Math.PI / 2 - 0.15; body.position.set(-0.05, 0.06, 0);
  g.add(body);
  const gm = stdMat('#3f8a45', { rough: 0.6 });
  for (let i = 0; i < 3; i++) {
    const lf = mesh(cachedGeo('carrot-leaf', () => new THREE.ConeGeometry(0.02, 0.11, 5)), gm, 0.08, 0.06 + i * 0.01, (i - 1) * 0.035);
    lf.rotation.z = -Math.PI / 2 + (i - 1) * 0.35; g.add(lf);
  }
  return g;
}
function buildCoffeeBean() {
  const g = new THREE.Group();
  const geo = cachedGeo('coffee-bean', () => new THREE.SphereGeometry(0.085, 12, 10).scale(1.15, 0.62, 0.8));
  g.add(mesh(geo, stdMat('#5a3a24', { rough: 0.3, clear: 0.5, clearRough: 0.2 }), 0, 0.05, 0));
  // crease
  const crease = mesh(cachedGeo('coffee-crease', () => new THREE.BoxGeometry(0.15, 0.012, 0.012)), stdMat('#2e1c10', { rough: 0.7 }), 0, 0.1, 0);
  g.add(crease);
  g.rotation.y = 0.7;
  return g;
}
function buildCinnamonStick() {
  const g = new THREE.Group();
  const geo = cachedGeo('cinnamon', () => new THREE.CylinderGeometry(0.032, 0.032, 0.36, 9, 1, true));
  const m = mesh(geo, stdMat('#96481f', { rough: 0.85 }), 0, 0, 0);
  m.rotation.z = Math.PI / 2; m.rotation.y = 0.3; m.position.y = 0.035;
  g.add(m);
  return g;
}
function buildVanillaPod() {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.2, 0.025, 0), new THREE.Vector3(-0.05, 0.02, 0.035), new THREE.Vector3(0.1, 0.025, 0.0), new THREE.Vector3(0.21, 0.03, 0.04)]);
  g.add(mesh(cachedGeo('vanilla-pod', () => new THREE.TubeGeometry(curve, 16, 0.014, 6, false)), stdMat('#2c1c12', { rough: 0.45, clear: 0.3 }), 0, 0, 0));
  return g;
}
function buildHoneycomb() {
  const g = new THREE.Group();
  const geo = cachedGeo('honeycomb', () => new THREE.CylinderGeometry(0.085, 0.085, 0.055, 6));
  g.add(mesh(geo, stdMat('#e8a81e', { rough: 0.2, clear: 0.7, clearRough: 0.1 }), 0, 0.035, 0));
  g.rotation.y = 0.3;
  return g;
}
const pepperTex = (() => { let t = null; return () => { if (t) return t; const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = '#fbf7f1'; g.fillRect(0, 0, S, S); g.translate(64, 64); g.fillStyle = '#d43a3a'; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 62, (i / 6) * 6.283, ((i + 0.5) / 6) * 6.283); g.closePath(); g.fill(); } t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }; })();
function buildPeppermint() {
  const g = new THREE.Group();
  const geo = cachedGeo('peppermint', () => new THREE.CylinderGeometry(0.07, 0.07, 0.028, 18));
  const mM = new THREE.MeshStandardMaterial({ map: pepperTex(), roughness: 0.3, clearcoat: 0.5 });
  g.add(mesh(geo, [stdMat('#fbf7f1', { rough: 0.2, clear: 0.8 }), mM, mM], 0, 0.018, 0));
  return g;
}
function buildPopcorn() {
  const g = new THREE.Group();
  const geo = cachedGeo('popcorn', () => {
    const s = new THREE.SphereGeometry(0.08, 10, 8);
    const p = s.attributes.position;
    for (let i = 0; i < p.count; i++) { const n = 1 + 0.25 * Math.sin(p.getX(i) * 70) * Math.cos(p.getZ(i) * 70 + p.getY(i) * 30); p.setXYZ(i, p.getX(i) * n, p.getY(i) * n, p.getZ(i) * n); }
    s.computeVertexNormals(); return s;
  });
  const m = stdMat('#d99a3c', { rough: 0.35, clear: 0.5, clearRough: 0.3 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283;
    g.add(mesh(geo, m, Math.cos(a) * 0.07 * (i ? 1 : 0), 0.065 + (i ? 0.02 : 0.05), Math.sin(a) * 0.07 * (i ? 1 : 0)));
  }
  return g;
}
function buildRedBeanDollop() {
  const g = new THREE.Group();
  const geo = cachedGeo('redbean-dollop', () => swirlLathe([[0.0, 0.0], [0.12, 0.0], [0.13, 0.035], [0.115, 0.08], [0.085, 0.12], [0.05, 0.155], [0.02, 0.18], [0.0, 0.19]], 5, 0.1, 38));
  g.add(mesh(geo, stdMat('#5f2430', { rough: 0.75 }), 0, 0, 0));
  // whole beans
  const beanGeo = cachedGeo('redbean-bean', () => new THREE.SphereGeometry(0.03, 8, 6).scale(1.4, 0.7, 1));
  const bm = stdMat('#3f121b', { rough: 0.5 });
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3;
    g.add(mesh(beanGeo, bm, Math.cos(a) * 0.06, 0.07 + i * 0.012, Math.sin(a) * 0.06));
  }
  return g;
}
function buildSaltFlake() {
  const g = new THREE.Group();
  const geo = cachedGeo('salt-flake', () => new THREE.BoxGeometry(0.028, 0.012, 0.028));
  g.add(mesh(geo, stdMat('#ffffff', { rough: 0.25, clear: 0.3 }), 0, 0.008, 0));
  g.rotation.y = 0.5; return g;
}

// ---------------------------------------------------------------------------
// Tiny scatter particle builders (instanced across cake top in cakemodel)
// ---------------------------------------------------------------------------
export function buildScatterGeometry(kind) {
  return cachedGeo('scatter:' + kind, () => {
    switch (kind) {
      case 'sesame': return new THREE.SphereGeometry(0.013, 5, 4).scale(1.6, 0.75, 0.9);
      case 'saltFlake': return new THREE.BoxGeometry(0.02, 0.008, 0.02);
      case 'coconutFlake': return new THREE.BoxGeometry(0.075, 0.01, 0.022);
      case 'chocoChip': return new THREE.ConeGeometry(0.032, 0.05, 7);
      case 'goldFleck': return new THREE.CircleGeometry(0.02, 3);
      case 'almond': return new THREE.SphereGeometry(0.058, 8, 6).scale(0.6, 0.4, 1.3);
      case 'pistachio': return new THREE.SphereGeometry(0.05, 8, 6).scale(0.72, 0.5, 1.2);
      case 'oreoCrumb': return new THREE.DodecahedronGeometry(0.022, 0);
      case 'biscoffCrumb': return new THREE.DodecahedronGeometry(0.024, 0);
      case 'redCrumb': return new THREE.DodecahedronGeometry(0.02, 0);
      case 'soyDust': return new THREE.CircleGeometry(0.016, 5).rotateX(-Math.PI / 2);
      case 'chocoCurl': return new THREE.TorusGeometry(0.05, 0.018, 6, 10, Math.PI * 1.3);
      default: return new THREE.SphereGeometry(0.02, 5, 4);
    }
  });
}

// ---------------------------------------------------------------------------
// Main topping factory
// ---------------------------------------------------------------------------
export function buildTopping(kind, opts = {}, r = rng(1)) {
  const color = opts.color;
  switch (kind) {
    case 'strawberryHalf': { const o = buildStrawberryHalf(color || '#e2384f'); const s = (opts.size || 1.0) * 1.0; o.scale.setScalar(s); return o; }
    case 'strawberryWhole': { const o = buildStrawberryWhole(color || '#e2384f'); o.scale.setScalar(1.15); return o; }
    case 'figHalf': return buildFigHalf();
    case 'blueberry': { const o = buildBlueberry(); o.scale.setScalar(0.92); return o; }
    case 'raspberry': { const o = buildRaspberry(); o.scale.setScalar(1.05); return o; }
    case 'cherry': return buildCherry(color || '#a3132c', r);
    case 'grape': case 'melonBall': { const o = buildGrape(color || (kind === 'melonBall' ? '#f4a0a8' : '#a8d05c')); return o; }
    case 'lychee': return buildLychee();
    case 'rosette': return buildRosette(color || '#fffaf0', opts.size || 0.19);
    case 'creamDollop': return buildCreamDollop(color || '#fffaf0', opts.size || 0.2);
    case 'meringue': return buildMeringue(color || '#fff4cf', opts.size || 0.24);
    case 'macaron': return buildMacaron(opts.colors || [color || '#f7a8c0', opts.fill || '#fff3e0']);
    case 'oreo': return buildOreo();
    case 'biscoff': return buildBiscoff();
    case 'brownieCube': return buildBrownieCube();
    case 'injeolmi': return buildInjeolmi(color || '#efe0c2');
    case 'sweetPotatoCube': return buildCube(color || '#e2a84e', 0.15, { rough: 0.7 });
    case 'mangoCube': return buildCube(color || '#ffb52e', 0.14, { rough: 0.3, clear: 0.6, clearRough: 0.25 });
    case 'chocoShard': return buildChocoShard(color || '#3a1c0e', r);
    case 'chocoCurl': return buildChocoCurl(color || '#8a5a34');
    case 'chocoChip': return buildChocoChip();
    case 'truffleBall': return buildTruffleBall();
    case 'citrusSlice': case 'lemonTartSlice': return buildCitrusSlice(color || '#f4c534');
    case 'kiwiSlice': return buildKiwiSlice();
    case 'peachSlice': return buildPeachSlice(color || '#f6a07a');
    case 'appleSlice': return buildAppleSlice();
    case 'pearSlice': return buildPearSlice();
    case 'pineapple': return buildPineapple();
    case 'coconutFlake': return buildCoconutFlake();
    case 'walnut': return buildWalnut();
    case 'hazelnut': return buildHazelnut();
    case 'pistachio': return buildPistachio();
    case 'almond': return buildAlmond();
    case 'chestnut': { const o = buildChestnut(); o.scale.setScalar(0.8); return o; }
    case 'carrot': return buildCarrot();
    case 'coffeeBean': return buildCoffeeBean();
    case 'cinnamonStick': return buildCinnamonStick();
    case 'vanillaPod': return buildVanillaPod();
    case 'honeycomb': return buildHoneycomb();
    case 'peppermint': return buildPeppermint();
    case 'caramelPopcorn': return buildPopcorn();
    case 'redBean': return buildRedBeanDollop();
    case 'saltFlake': return buildSaltFlake();
    case 'mintLeaf': return buildMintSprig(r);
    case 'rosemary': return buildRosemary();
    case 'rosePetal': return buildRosePetal(color || '#e8607f');
    case 'goldFleck': { const g = new THREE.Group(); g.add(mesh(buildScatterGeometry('goldFleck'), stdMat('#e8c060', { metal: 1, rough: 0.22, side: THREE.DoubleSide }), 0, 0.006, 0)); g.rotation.x = -Math.PI / 2; return g; }
    default: return null;
  }
}

// kinds scattered as instanced particles (fast, many per cake)
export const SCATTER_KINDS = new Set(['sesame', 'saltFlake', 'coconutFlake', 'chocoChip', 'goldFleck', 'almond', 'pistachio', 'oreoCrumb', 'biscoffCrumb', 'redCrumb', 'soyDust', 'chocoCurl']);

export function scatterColors(kind, color) {
  switch (kind) {
    case 'sesame': return color || '#231f1c';
    case 'saltFlake': return '#ffffff';
    case 'coconutFlake': return '#fffdf8';
    case 'chocoChip': return '#2e1a12';
    case 'goldFleck': return '#e8c060';
    case 'almond': return '#c9925c';
    case 'pistachio': return '#9ab84a';
    case 'oreoCrumb': return '#231915';
    case 'biscoffCrumb': return '#b47836';
    case 'redCrumb': return color || '#a51e30';
    case 'soyDust': return color || '#d9bf8a';
    case 'chocoCurl': return color || '#6a4228';
    default: return color || '#ffffff';
  }
}

export function disposeToppingCaches() {
  // caches are intentionally shared across cakes (geometries/materials reusable)
}
