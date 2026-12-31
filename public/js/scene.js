// Bakery scene: procedural PMREM studio lighting, marble table, end-grain walnut board,
// 3D digital kitchen scale (brushed steel pan + matte cream body + live LCD), cutting guide,
// contact shadows and persistent 3D crumbs.
import * as THREE from './vendor/three.module.min.js';
import {
  makeBoardTextures, makeMarbleTextures, makeCeramicTextures, makeContactShadowTexture, makeDoilyTexture, shadeHex,
  makeCircularBrushedMetalRoughness, makeGuideDashTexture,
} from './textures.js';

export const BOARD_TOP = 0.2;
export const BOARD = { w: 5.2, d: 4.0, thick: 0.2 };

// ---------------------------------------------------------------------------
// v1.3.0 — THREE compact digital scales laid side by side across the board.
// Each scale has its own round brushed-steel pan; the plating physics rests pieces on
// these flat discs and the 3 totals are compared against totalWeight / 3.
export const SCALE_BODY = {
  hw: 0.62, hd: 0.70, h: 0.15,      // matte ceramic body half-width, half-depth, height
  panInnerR: 0.52, panOuterR: 0.59, // flat weighing disc radius / outer rim radius
  panFloorLift: 0.192,              // pan floor height above the board top
};
const SCALE_XS = [-1.52, 0, 1.52];
const SCALE_GROUP_Z = 0.16;   // scale body centre (board z)
const PAN_LOCAL_Z = -0.10;    // pan sits toward the back so the LCD console has a clear front deck
export const PANS = SCALE_XS.map((x, i) => ({
  index: i, label: String(i + 1), name: `저울 ${i + 1}`,
  x, z: SCALE_GROUP_Z + PAN_LOCAL_Z, groupZ: SCALE_GROUP_Z,
  innerR: SCALE_BODY.panInnerR, outerR: SCALE_BODY.panOuterR,
  rimTop: BOARD_TOP + SCALE_BODY.panFloorLift,
  floorY: BOARD_TOP + SCALE_BODY.panFloorLift,
  baseY: BOARD_TOP,
  bodyH: SCALE_BODY.h, bodyHW: SCALE_BODY.hw, bodyHD: SCALE_BODY.hd,
}));
export const PAN_COUNT = PANS.length;
// legacy single-pan alias (kept so older helpers never crash if they reach for BOWL)
export const BOWL = PANS[0];

// Procedural studio softbox environment (PMREM) — kept separate from the lights so it can be
// rebuilt if the WebGL context is ever lost and restored.
export function buildStudioEnvironment(renderer) {
  // ---- studio / warm café softbox environment for reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();
  env.background = new THREE.Color('#d9c2a6');
  const room = new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), new THREE.MeshBasicMaterial({ color: '#c9ad8e', side: THREE.BackSide }));
  room.position.y = 5; env.add(room);
  const addBox = (w, h, color, intensity, pos, rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.rotation.set(...rot); env.add(m); return m;
  };
  // key softbox (upper left front) — big warm white
  addBox(9, 6, '#fff6e8', 7.5, [-6, 6.5, 5], [Math.PI / 2.6, 0.5, 0.15]);
  // fill softbox right
  addBox(6, 5, '#ffeee0', 3.6, [7.5, 4.5, 4], [Math.PI / 2.8, -0.65, -0.1]);
  // rim strip behind
  addBox(10, 2.2, '#fff4ea', 4.2, [0, 5.2, -8.5], [Math.PI / 2.05, 0, Math.PI]);
  // overhead soft panel
  addBox(8, 8, '#ffffff', 3.2, [0.5, 10.5, 0.5], [Math.PI / 2, 0, 0]);
  // warm table bounce + bright front card (so polished steel reflects light, not darkness)
  addBox(24, 24, '#c9a883', 1.15, [0, -0.2, 0], [-Math.PI / 2, 0, 0]);
  addBox(12, 4.5, '#fff7ee', 2.6, [0, 3.4, 10.5], [0, Math.PI, 0]);
  // a couple of warm accent cards for interesting glaze reflections
  addBox(2.4, 3.0, '#ffd9a8', 3.0, [-8, 2.4, 1], [0, Math.PI / 2, 0]);
  addBox(1.8, 2.4, '#ffe9d0', 2.4, [8.2, 2.2, -1], [0, -Math.PI / 2, 0]);
  const envTex = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  return envTex;
}

export function buildEnvironment(renderer, scene) {
  const envTex = buildStudioEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = 0.4;

  // ---- lights
  const hemi = new THREE.HemisphereLight(0xfff5e6, 0x8a6a4e, 0.42);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff0dc, 2.05);
  key.position.set(-3.4, 6.4, 3.8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -4.2; key.shadow.camera.right = 4.2;
  key.shadow.camera.top = 4.2; key.shadow.camera.bottom = -4.2;
  key.shadow.camera.near = 1; key.shadow.camera.far = 16;
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.018; key.shadow.radius = 5;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffe6cf, 0.4);
  fill.position.set(4.5, 3.2, 2.2); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xfff6ea, 0.72);
  rim.position.set(1.5, 4.0, -5.0); scene.add(rim);
  return { envTex, key, fill, rim, hemi };
}

export function buildTable(scene) {
  const marble = makeMarbleTextures();
  marble.map.repeat.set(2.5, 2.5);
  const mat = new THREE.MeshPhysicalMaterial({
    map: marble.map, color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 0.55,
  });
  const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), mat);
  table.rotation.x = -Math.PI / 2;
  table.position.y = 0;
  table.receiveShadow = true;
  scene.add(table);
  return table;
}

export function buildBoard(scene) {
  const tex = makeBoardTextures();
  // rounded rect shape → extruded slab lying in XZ with normalized UVs
  const { w, d, thick } = BOARD;
  const r = 0.34;
  const s = new THREE.Shape();
  const hw = w / 2, hd = d / 2;
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r); s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd); s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r); s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  const geo = new THREE.ExtrudeGeometry(s, { depth: thick - 0.06, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 10 });
  // extrude along +Z → rotate to lie on table: shape y → -z, depth → +y
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.03, 0); // bevel bottom sits at y=0
  {
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // top face gets planar end-grain mapping; sides get wood-edge mapping
      if (y > thick - 0.06) uv.setXY(i, (x + hw) / w, (z + hd) / d);
      else uv.setXY(i, (x + z * 0.37 + hw) / w, y / thick * 0.15 + 0.02);
    }
    uv.needsUpdate = true;
  }
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex.map, bumpMap: tex.bump, bumpScale: 0.032, roughnessMap: tex.rough, roughness: 0.72, metalness: 0,
    clearcoat: 0.16, clearcoatRoughness: 0.5, envMapIntensity: 0.5,
  });
  tex.map.wrapS = tex.map.wrapT = THREE.ClampToEdgeWrapping;
  tex.bump.wrapS = tex.bump.wrapT = THREE.ClampToEdgeWrapping;
  tex.rough.wrapS = tex.rough.wrapT = THREE.ClampToEdgeWrapping;
  const board = new THREE.Mesh(geo, mat);
  board.castShadow = true; board.receiveShadow = true;
  scene.add(board);

  // soft contact shadow under the board
  const csTex = makeContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({ map: csTex, transparent: true, depthWrite: false, opacity: 0.5, color: 0x1c1008 });
  const under = new THREE.Mesh(new THREE.PlaneGeometry(w + 1.0, d + 1.0), shadowMat);
  under.rotation.x = -Math.PI / 2; under.position.set(0.05, 0.004, 0.06);
  scene.add(under);
  return { board, tex };
}

export function buildContactShadow(scene, size = 3.0, opacity = 0.5) {
  const tex = makeContactShadowTexture();
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity, color: 0x1a0e06 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  scene.add(m);
  return m;
}

function roundedRectShape(w, d, r) {
  const s = new THREE.Shape();
  const hw = w / 2, hd = d / 2;
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r); s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd); s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r); s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return s;
}

// ---------------------------------------------------------------------------
// v1.3.0 — compact 3D digital bakery scale (one of three, side by side):
//   • rounded matte cream body (speckled ceramic glaze)
//   • circular brushed-stainless weighing platform (the physics "pan")
//   • angled dark console with a LARGE high-contrast live canvas LCD showing its own
//     label (1 / 2 / 3) and the real-time total grams
//   • warm highlight ring (hover / drag target / next-tap flash)
// ---------------------------------------------------------------------------
function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

export function buildScaleUnit(scene, pan) {
  const group = new THREE.Group();
  group.name = 'digital-scale-' + pan.label;
  const bodyH = SCALE_BODY.h, bodyHW = SCALE_BODY.hw, bodyHD = SCALE_BODY.hd;
  const innerR = pan.innerR, outerR = pan.outerR;
  const panOffsetZ = pan.z - pan.groupZ; // pan sits toward the back of the body
  const consoleZ = 0.48;                 // LCD console at the front

  // ---- matte cream body (rounded slab, sitting on board top)
  const ceramic = makeCeramicTextures();
  ceramic.map.repeat.set(0.9, 0.9); ceramic.bump.repeat.set(0.9, 0.9);
  const bodyShape = roundedRectShape(bodyHW * 2, bodyHD * 2, 0.2);
  const bevel = 0.02;
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: bodyH - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 10,
  });
  bodyGeo.rotateX(-Math.PI / 2);
  bodyGeo.translate(0, bevel, 0);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: ceramic.map, bumpMap: ceramic.bump, bumpScale: 0.008, color: 0xf6efe3,
    roughness: 0.56, metalness: 0, clearcoat: 0.28, clearcoatRoughness: 0.46, envMapIntensity: 0.7,
    sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color('#fff6e8'),
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true; body.receiveShadow = true;
  group.add(body);

  // subtle dark seam ring around the pan foot for depth
  const seam = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.025, outerR + 0.04, 0.016, 64),
    new THREE.MeshStandardMaterial({ color: 0x8b7d6b, roughness: 0.6, metalness: 0.1 })
  );
  seam.position.set(0, bodyH + 0.005, panOffsetZ); seam.castShadow = false; seam.receiveShadow = true;
  group.add(seam);

  // ---- circular brushed stainless weighing platform
  const lift = SCALE_BODY.panFloorLift - (bodyH - 0.004); // pan lathe top height above pan.position.y
  const panProfile = [
    [0.0, lift], [innerR - 0.012, lift], [innerR + 0.022, lift - 0.006], [outerR - 0.004, lift - 0.02], [outerR, lift - 0.04],
    [outerR, 0.0], [0.0, 0.0],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const panGeo = new THREE.LatheGeometry(panProfile, 72);
  panGeo.computeVertexNormals();
  const brushed = makeCircularBrushedMetalRoughness();
  const panMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9dde0, metalness: 1.0, roughness: 0.26, roughnessMap: brushed,
    clearcoat: 0.22, clearcoatRoughness: 0.32, envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  });
  const panMesh = new THREE.Mesh(panGeo, panMat);
  panMesh.position.set(0, bodyH - 0.004, panOffsetZ);
  panMesh.castShadow = true; panMesh.receiveShadow = true;
  group.add(panMesh);

  // ---- angled console + large live canvas LCD
  const lcdCanvas = document.createElement('canvas');
  lcdCanvas.width = 512; lcdCanvas.height = 200;
  const lcdCtx = lcdCanvas.getContext('2d');
  const lcdTexture = new THREE.CanvasTexture(lcdCanvas);
  lcdTexture.colorSpace = THREE.SRGBColorSpace;
  lcdTexture.anisotropy = 8;
  const tilt = -0.64; // face tilts up toward the viewer (+z), rising above the pan's front rim
  const housingMat = new THREE.MeshPhysicalMaterial({ color: 0x322b25, roughness: 0.42, metalness: 0.15, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.8 });
  const normal = new THREE.Vector3(0, Math.sin(-tilt), Math.cos(tilt));
  const lcdCenter = new THREE.Vector3(0, bodyH + 0.165, consoleZ).addScaledVector(normal, 0.126);
  // dark bezel slab just behind the glass so the LCD reads as a console screen (frame around it)
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.40, 0.05), housingMat);
  housing.position.copy(lcdCenter).addScaledVector(normal, -0.028);
  housing.rotation.x = tilt;
  housing.castShadow = true; housing.receiveShadow = true;
  group.add(housing);
  // small moulded pedestal under the screen so it stands on the deck
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.13, 0.14), bodyMat);
  pedestal.position.set(0, bodyH + 0.03, consoleZ - 0.08);
  pedestal.rotation.x = tilt * 0.35;
  pedestal.castShadow = true; pedestal.receiveShadow = true;
  group.add(pedestal);
  const lcdMat = new THREE.MeshBasicMaterial({ map: lcdTexture, toneMapped: false });
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.367), lcdMat);
  lcd.rotation.x = tilt;
  lcd.position.copy(lcdCenter);
  lcd.renderOrder = 2;
  group.add(lcd);

  // two small matte buttons on the deck beside the console
  const btnMat = new THREE.MeshStandardMaterial({ color: 0xbfb19d, roughness: 0.55, metalness: 0.05 });
  for (const bx of [-0.52, 0.52]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.016, 20), btnMat);
    b.position.set(bx, bodyH + 0.008, 0.4); b.castShadow = true; b.receiveShadow = true;
    group.add(b);
  }

  // ---- highlight ring around the pan (hover / next-tap flash)
  const hlMatRing = new THREE.MeshBasicMaterial({ color: 0xffb24a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const hlMatGlow = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const ringGeo = new THREE.RingGeometry(outerR + 0.035, outerR + 0.105, 64); ringGeo.rotateX(-Math.PI / 2);
  const hlRing = new THREE.Mesh(ringGeo, hlMatRing); hlRing.position.set(0, bodyH + 0.014, panOffsetZ); hlRing.renderOrder = 4;
  const glowGeo = new THREE.CircleGeometry(innerR, 48); glowGeo.rotateX(-Math.PI / 2);
  const hlGlow = new THREE.Mesh(glowGeo, hlMatGlow); hlGlow.position.set(0, lift + bodyH - 0.004 + 0.006, panOffsetZ); hlGlow.renderOrder = 1.5;
  group.add(hlRing, hlGlow);
  function setHighlight(a) {
    const v = Math.max(0, Math.min(1, Number(a) || 0));
    hlRing.material.opacity = v * 0.95; hlGlow.material.opacity = v * 0.26;
    hlRing.visible = v > 0.01; hlGlow.visible = v > 0.01;
  }
  setHighlight(0);

  group.position.set(pan.x, pan.baseY, pan.groupZ);
  group.visible = false;
  scene.add(group);
  // shadow blob under the scale
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 1.95), new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.5, color: 0x1a0e06 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(pan.x + 0.02, BOARD_TOP + 0.005, pan.groupZ + 0.04); shadow.visible = false;
  scene.add(shadow);

  function drawLcd(totalG) {
    const c = lcdCtx, W = 512, H = 200;
    // backlit warm-cream LCD panel
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#eef1dd'); bg.addColorStop(0.55, '#dfe6cc'); bg.addColorStop(1, '#c8d2b4');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    // bezel
    c.strokeStyle = 'rgba(26,38,24,0.72)'; c.lineWidth = 12; c.strokeRect(6, 6, W - 12, H - 12);
    c.strokeStyle = 'rgba(255,255,255,0.42)'; c.lineWidth = 3; c.strokeRect(17, 17, W - 34, H - 34);
    // scale-number badge (left) — solid dark tile with a big cream numeral
    const bx = 26, by = 30, bw = 104, bh = 140;
    c.fillStyle = '#1f2a1c';
    roundRectPath(c, bx, by, bw, bh, 18); c.fill();
    c.fillStyle = '#f3efd8';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 120px "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
    c.fillText(String(pan.label), bx + bw / 2, by + bh / 2 + 6);
    // tiny caption
    c.fillStyle = 'rgba(24,36,22,0.78)';
    c.font = '700 24px "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.fillText('SCALE ' + pan.label, bx + bw + 18, 46);
    // ghost 8s (unlit segments feel)
    const val = Math.max(0, Math.round(Number(totalG) || 0));
    const str = String(Math.min(9999, val));
    const dy = 126;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.font = '800 152px "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
    c.fillStyle = 'rgba(24,38,22,0.10)';
    c.fillText('8888', W - 78, dy);
    // live digits — near-black on the light panel for maximum contrast
    c.fillStyle = '#0d160c';
    c.fillText(str, W - 78, dy);
    // unit
    c.textAlign = 'left'; c.font = '800 62px "DejaVu Sans", "Liberation Sans", Arial, sans-serif';
    c.fillStyle = '#12200f';
    c.fillText('g', W - 72, dy + 26);
    // tiny indicator dot when non-zero
    if (val > 0) { c.fillStyle = '#2f6a3a'; c.beginPath(); c.arc(W - 34, 44, 9, 0, Math.PI * 2); c.fill(); }
    lcdTexture.needsUpdate = true;
  }
  drawLcd(0);

  return {
    pan, group, body, panMesh: panMesh, lcd, lcdCanvas, lcdTexture, shadow, drawLcd, setHighlight,
    hlRing, hlGlow, hl: 0, tex: [ceramic.map, ceramic.bump, brushed],
  };
}

// Builds all three side-by-side scales and returns their units (index 0..2 = 저울 1..3).
export function buildScales(scene) {
  return PANS.map((pan) => buildScaleUnit(scene, pan));
}

// ---------------------------------------------------------------------------
// High-visibility cutting guide: full-width dashed line + rim entry/exit dots + cake centre dot
// (drawn on top of everything so the exact cut line stays readable under a thumb)
// ---------------------------------------------------------------------------
export function buildAimGuide(scene) {
  const group = new THREE.Group();
  group.name = 'aim-guide';
  group.visible = false;

  const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({ color: 0x2c1a0e, transparent: true, opacity: 0.42, depthWrite: false, depthTest: false, toneMapped: false });
  const dashTex = makeGuideDashTexture();
  const innerMat = new THREE.MeshBasicMaterial({ map: dashTex, color: 0xfff2d6, transparent: true, opacity: 0.98, depthWrite: false, depthTest: false, toneMapped: false });
  const outer = new THREE.Mesh(flat, outerMat); outer.renderOrder = 20;
  const inner = new THREE.Mesh(flat, innerMat); inner.renderOrder = 21;
  group.add(outer, inner);

  const dotGeo = new THREE.CircleGeometry(1, 28); dotGeo.rotateX(-Math.PI / 2);
  const dotDarkMat = new THREE.MeshBasicMaterial({ color: 0x2c1a0e, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false, toneMapped: false });
  const dotLightMat = new THREE.MeshBasicMaterial({ color: 0xfff4dc, transparent: true, opacity: 1, depthWrite: false, depthTest: false, toneMapped: false });
  function makeDot(scaleOuter, scaleInner) {
    const g = new THREE.Group();
    const o = new THREE.Mesh(dotGeo, dotDarkMat); o.scale.setScalar(scaleOuter); o.renderOrder = 22;
    const i = new THREE.Mesh(dotGeo, dotLightMat); i.scale.setScalar(scaleInner); i.renderOrder = 23;
    g.add(o, i); return g;
  }
  const entryDot = makeDot(0.12, 0.08);
  const exitDot = makeDot(0.12, 0.08);
  entryDot.visible = exitDot.visible = false;
  group.add(entryDot, exitDot);
  scene.add(group);

  // cake centre dot (subtle, always visible while slicing — essential for n-equal cuts)
  const centerGroup = new THREE.Group();
  const cRing = new THREE.Mesh(new THREE.RingGeometry(0.058, 0.086, 36), dotDarkMat.clone()); cRing.material.opacity = 0.5; cRing.renderOrder = 18;
  const cCore = new THREE.Mesh(new THREE.CircleGeometry(0.024, 20), dotLightMat.clone()); cCore.material.opacity = 0.85; cCore.renderOrder = 19;
  cRing.rotation.x = -Math.PI / 2; cCore.rotation.x = -Math.PI / 2;
  centerGroup.add(cRing, cCore);
  centerGroup.visible = false;
  scene.add(centerGroup);

  const EXT = 0.42; // line extends past the cake rim so it reads as a full cutting line
  function setAim(aim, topY) {
    if (!aim || !aim.active || !aim.chord) { group.visible = false; return; }
    const { entry, exit, ux, uz } = aim;
    const dx = exit[0] - entry[0], dz = exit[1] - entry[1];
    const len = Math.hypot(dx, dz);
    if (!(len > 0.02)) { group.visible = false; return; }
    const dirx = dx / len, dirz = dz / len;
    const total = len + EXT * 2;
    const mx = (entry[0] + exit[0]) / 2, mz = (entry[1] + exit[1]) / 2;
    const rotY = -Math.atan2(dirz, dirx);
    for (const m of [outer, inner]) {
      m.position.set(mx, topY + 0.016, mz);
      m.rotation.y = rotY;
    }
    outer.scale.set(total, 1, 0.092);
    inner.scale.set(total, 1, 0.048);
    dashTex.repeat.set(Math.max(1, total * 2.1), 1);
    dashTex.offset.x = (performance.now() * 0.00006) % 1;
    entryDot.position.set(entry[0], topY + 0.02, entry[1]);
    exitDot.position.set(exit[0], topY + 0.02, exit[1]);
    entryDot.visible = exitDot.visible = true;
    group.visible = true;
  }
  function hideAim() { group.visible = false; entryDot.visible = exitDot.visible = false; }
  function setCenter(visible, y) { centerGroup.visible = !!visible; if (visible) centerGroup.position.set(0, y + 0.012, 0); }
  return { group, centerGroup, setAim, hideAim, setCenter, outer, inner, entryDot, exitDot };
}

// ---------------------------------------------------------------------------
// Persistent 3D crumbs (fall, bounce and stay on the board / bowl / table)
// ---------------------------------------------------------------------------
export class CrumbField {
  constructor(scene, capacity = 900) {
    this.cap = capacity;
    const geo = new THREE.IcosahedronGeometry(0.032, 0);
    // slightly irregular crumb shape
    {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const n = 0.78 + 0.35 * Math.abs(Math.sin(x * 91 + y * 57 + z * 73));
        p.setXYZ(i, x * n, y * n * 0.85, z * n);
      }
      geo.computeVertexNormals();
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, vertexColors: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.items = [];
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.next = 0;
  }

  spawn(x, y, z, vx, vy, vz, color, size = 1) {
    if (this.items.length >= this.cap) {
      // recycle oldest settled crumb
      this.items.shift();
    }
    this.items.push({
      x, y, z, vx, vy, vz,
      rx: Math.random() * 6.28, ry: Math.random() * 6.28, rz: Math.random() * 6.28,
      wx: (Math.random() - 0.5) * 14, wy: (Math.random() - 0.5) * 14, wz: (Math.random() - 0.5) * 14,
      s: 0.55 + Math.random() * 0.9 * size, color, settled: false, life: 0,
    });
  }

  update(dt) {
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      if (c.settled) continue;
      c.life += dt;
      c.vy -= 13 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
      let ground = 0, onBoard = Math.abs(c.x) < BOARD.w / 2 && Math.abs(c.z) < BOARD.d / 2;
      if (onBoard) ground = BOARD_TOP;
      // crumbs that land on one of the three scales rest on its deck / pan
      for (let k = 0; k < PANS.length; k++) {
        const p = PANS[k];
        if (Math.abs(c.x - p.x) < SCALE_BODY.hw && Math.abs(c.z - p.groupZ) < SCALE_BODY.hd) ground = BOARD_TOP + SCALE_BODY.h;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < p.innerR) ground = p.floorY; else if (d < p.outerR) ground = p.rimTop;
      }
      if (c.y <= ground + 0.012) {
        c.y = ground + 0.012;
        if (c.vy < -1.1) { c.vy = -c.vy * 0.28; c.vx *= 0.55; c.vz *= 0.55; }
        else {
          c.vy = 0; c.vx = 0; c.vz = 0; c.wx = c.wy = c.wz = 0; c.settled = true;
          // tiny random yaw settle
          c.rx = Math.round(c.rx / 1.57) * 1.57; c.rz = Math.round(c.rz / 1.57) * 1.57;
        }
      }
    }
    // write instances
    const n = items.length;
    this.mesh.count = n;
    for (let i = 0; i < n; i++) {
      const c = items[i];
      const d = this.dummy;
      d.position.set(c.x, c.y, c.z);
      d.rotation.set(c.rx, c.ry, c.rz);
      d.scale.setScalar(c.s);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      this.color.set(c.color);
      // slight per-crumb value variation
      const v = 0.86 + ((i * 37) % 23) / 80;
      this.color.multiplyScalar(v);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.items.length = 0; this.mesh.count = 0; this.mesh.instanceMatrix.needsUpdate = true; }
}

export function buildDoily(scene) {
  const tex = makeDoilyTexture();
  const geo = new THREE.CircleGeometry(1.24, 64);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.25, roughness: 0.85, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.renderOrder = 0.5;
  m.position.set(0, BOARD_TOP + 0.0025, 0);
  scene.add(m);
  return m;
}
