// Bakery scene: procedural PMREM studio lighting, marble table, end-grain walnut board,
// glazed ceramic dessert dish with speckle glaze, contact shadows and persistent 3D crumbs.
import * as THREE from './vendor/three.module.min.js';
import { makeBoardTextures, makeMarbleTextures, makeCeramicTextures, makeContactShadowTexture, makeDoilyTexture, shadeHex } from './textures.js';

export const BOARD_TOP = 0.2;
export const BOARD = { w: 5.2, d: 4.0, thick: 0.2 };
export const BOWL = {
  x: 0, z: 0,
  innerR: 1.05, outerR: 1.32,
  rimTop: BOARD_TOP + 0.52,
  floorY: BOARD_TOP + 0.115,
  baseY: BOARD_TOP,
};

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

export function buildBowl(scene) {
  const tex = makeCeramicTextures();
  tex.map.repeat.set(2.2, 1.2); tex.bump.repeat.set(2.2, 1.2);
  // lathe profile relative to bowl base (y=0 at bottom, bowl sits on board top)
  const pts = [
    [0.0, 0.02], [0.48, 0.02], [0.52, 0.0], [0.58, 0.0], [0.61, 0.045],     // foot ring
    [0.76, 0.07], [0.94, 0.155], [1.11, 0.3], [1.235, 0.43], [1.27, 0.495], // outer wall flare
    [1.255, 0.522], [1.22, 0.535], [1.175, 0.528], [1.14, 0.505],            // thick rounded rim
    [1.08, 0.44], [0.99, 0.3], [0.9, 0.185], [0.76, 0.125], [0.5, 0.112], [0.25, 0.108], [0.0, 0.106],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 64);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex.map, bumpMap: tex.bump, bumpScale: 0.012, color: 0xffffff,
    roughness: 0.14, metalness: 0, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.15,
    side: THREE.DoubleSide,
    sheen: 0.15, sheenRoughness: 0.4, sheenColor: new THREE.Color('#fff3e0'),
  });
  const bowl = new THREE.Mesh(geo, mat);
  bowl.castShadow = true; bowl.receiveShadow = true;
  const group = new THREE.Group();
  group.add(bowl);
  // inner floor glaze disc slightly tinted (collects crumbs/cream nicely)
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.86, 48), new THREE.MeshPhysicalMaterial({ map: tex.map, color: 0xf3ead9, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.111; floor.receiveShadow = true;
  group.add(floor);
  group.position.set(BOWL.x, BOWL.baseY, BOWL.z);
  group.visible = false;
  scene.add(group);
  // shadow blob under bowl
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), new THREE.MeshBasicMaterial({ map: makeContactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.55, color: 0x1a0e06 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(BOWL.x + 0.04, BOARD_TOP + 0.006, BOWL.z + 0.05); shadow.visible = false;
  scene.add(shadow);
  return { group, bowl, floor, shadow };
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
    const { x: bx, z: bz, innerR, outerR, rimTop, floorY } = BOWL;
    for (let i = 0; i < items.length; i++) {
      const c = items[i];
      if (c.settled) continue;
      c.life += dt;
      c.vy -= 13 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt;
      const d = Math.hypot(c.x - bx, c.z - bz);
      let ground = 0, onBoard = Math.abs(c.x) < BOARD.w / 2 && Math.abs(c.z) < BOARD.d / 2;
      if (onBoard) ground = BOARD_TOP;
      if (d < innerR) ground = floorY; else if (d < outerR) ground = rimTop;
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
