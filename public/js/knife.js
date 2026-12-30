// Artisanal chef knife — tapered mirror-polished steel blade (beveled spine, razor edge),
// brass bolster, contoured riveted walnut handle. Origin = mid cutting-edge point.
import * as THREE from './vendor/three.module.min.js';
import { makeBrushedMetalRoughness, makeHandleWoodTexture } from './textures.js';

export function createKnife() {
  const group = new THREE.Group();
  group.name = 'knife';

  // ------------------------------------------------------------------ blade
  const bladeShape = new THREE.Shape();
  // drawn in XY: x along length (0 = bolster/heel, 1.78 = tip), y height; edge along bottom
  bladeShape.moveTo(0.0, 0.34);         // heel spine
  bladeShape.lineTo(1.18, 0.335);       // spine straight
  bladeShape.quadraticCurveTo(1.5, 0.31, 1.66, 0.22); // spine drop toward tip
  bladeShape.quadraticCurveTo(1.75, 0.16, 1.78, 0.07); // tip
  bladeShape.quadraticCurveTo(1.62, -0.02, 1.35, -0.045); // belly curve
  bladeShape.quadraticCurveTo(0.7, -0.075, 0.12, -0.06);  // long edge
  bladeShape.lineTo(0.0, -0.05);        // heel edge corner
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.016, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 18,
  });
  bladeGeo.translate(0, 0, -0.008);
  // taper the blade thickness toward the cutting edge for a real distal taper look
  {
    const pos = bladeGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(0.25, Math.min(1, (y + 0.07) / 0.42)); // 1 at spine, thin at edge
      pos.setZ(i, pos.getZ(i) * t);
    }
    bladeGeo.computeVertexNormals();
  }
  const brushed = makeBrushedMetalRoughness();
  brushed.repeat.set(0.6, 2.4);
  const bladeMat = new THREE.MeshPhysicalMaterial({
    color: 0xd7dce2, metalness: 1.0, roughness: 0.17, roughnessMap: brushed,
    clearcoat: 0.35, clearcoatRoughness: 0.12, envMapIntensity: 5.2,
    anisotropy: 0.55, anisotropyRotation: 0,
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.castShadow = true; blade.receiveShadow = true;
  group.add(blade);

  // bright honed edge strip (the razor bevel catches light)
  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(0.04, -0.055);
  edgeShape.lineTo(0.12, -0.06);
  edgeShape.quadraticCurveTo(0.7, -0.075, 1.35, -0.045);
  edgeShape.quadraticCurveTo(1.62, -0.02, 1.78, 0.07);
  edgeShape.lineTo(1.76, 0.085);
  edgeShape.quadraticCurveTo(1.6, 0.005, 1.34, -0.022);
  edgeShape.quadraticCurveTo(0.7, -0.05, 0.14, -0.035);
  edgeShape.lineTo(0.04, -0.03);
  edgeShape.closePath();
  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, { depth: 0.006, bevelEnabled: false, curveSegments: 16 });
  edgeGeo.translate(0, 0, -0.003);
  const edgeMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f5f8, metalness: 1, roughness: 0.06, envMapIntensity: 6.5, clearcoat: 0.6, clearcoatRoughness: 0.03 });
  const edge = new THREE.Mesh(edgeGeo, edgeMat);
  edge.castShadow = false;
  group.add(edge);

  // ------------------------------------------------------------------ bolster (brass)
  const bolsterShape = roundedRectShape(0.16, 0.46, 0.045);
  const bolsterGeo = new THREE.ExtrudeGeometry(bolsterShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 6 });
  bolsterGeo.translate(-0.08, 0.145, -0.06);
  const brassMat = new THREE.MeshPhysicalMaterial({ color: 0xc09a58, metalness: 1.0, roughness: 0.26, envMapIntensity: 3.4, clearcoat: 0.2, clearcoatRoughness: 0.2 });
  const bolster = new THREE.Mesh(bolsterGeo, brassMat);
  bolster.castShadow = true;
  group.add(bolster);

  // ------------------------------------------------------------------ handle (walnut)
  const hs = new THREE.Shape();
  const x0 = -1.32, x1 = -0.06;
  hs.moveTo(x1, 0.2);        // front top
  hs.quadraticCurveTo(-0.75, 0.27, x0, 0.2);   // top curve up
  hs.quadraticCurveTo(x0 - 0.06, 0.16, x0 - 0.06, 0.06); // butt
  hs.quadraticCurveTo(x0 - 0.06, -0.04, x0, -0.06);
  hs.quadraticCurveTo(-0.75, -0.14, x1, -0.1);  // bottom belly
  hs.lineTo(x1, 0.2);
  const handleGeo = new THREE.ExtrudeGeometry(hs, { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 5, curveSegments: 14 });
  handleGeo.translate(0, 0, -0.08);
  const woodTex = makeHandleWoodTexture();
  woodTex.repeat.set(1.5, 1);
  const handleMat = new THREE.MeshPhysicalMaterial({ map: woodTex, color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 0.32, clearcoatRoughness: 0.28, envMapIntensity: 0.9 });
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.castShadow = true; handle.receiveShadow = true;
  group.add(handle);

  // brass rivets on both faces
  const rivetGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.03, 14);
  for (const rx of [-0.36, -0.66, -0.96]) {
    for (const z of [0.092, -0.092]) {
      const r = new THREE.Mesh(rivetGeo, brassMat);
      r.rotation.x = Math.PI / 2;
      r.position.set(rx, 0.065, z);
      r.castShadow = false;
      group.add(r);
    }
  }

  // place the object so the origin sits on the middle of the cutting edge
  const inner = new THREE.Group();
  inner.add(...group.children);
  inner.position.set(-0.95, 0.04, 0);
  group.add(inner);

  return { group, inner, bladeMat, edgeMat };
}

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
