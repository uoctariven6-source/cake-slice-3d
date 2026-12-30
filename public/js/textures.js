// Procedural canvas textures (sponge cross-sections, frosting, wood, marble, ceramic…)
import * as THREE from './vendor/three.module.min.js';
import { mulberry32 } from './geom2d.js';

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shadeHex(hex, amt) {
  const [r, g, b] = rgb(hex);
  const f = (v) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
  const to = (v) => v.toString(16).padStart(2, '0');
  return '#' + to(f(r)) + to(f(g)) + to(f(b));
}
export function rgba(hex, a) { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; }
function creamTone(hex) {
  const [r, g, b] = rgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.78 ? shadeHex(hex, -0.13) : hex;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function toTex(c, { repeat = null, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// ---------------------------------------------------------------------------
// Cross-section texture: one full cake height bottom→top, layered sponge/cream/jam…
// Canvas bottom edge = cake bottom (UV v=0), top edge = cake top (v=1)
// ---------------------------------------------------------------------------
export function makeCrossSectionTexture(recipe) {
  const W = 512, H = 512;
  const c = canvas(W, H), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('xsec:' + recipe.id));
  const layers = recipe.layers || [];
  const weights = layers.reduce((s, l) => s + (l.h || 1), 0) || 1;
  let yPx = H; // start at bottom
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    const bandH = Math.max(6, (L.h / weights) * H);
    const yTop = yPx - bandH;
    drawLayerBand(g, L, 0, yTop, W, bandH, rnd, recipe);
    yPx = yTop;
  }
  // soften layer seams slightly (slight cream soak)
  g.save();
  g.globalCompositeOperation = 'source-atop';
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0.05)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  grd.addColorStop(1, 'rgba(255,255,255,0.03)');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.restore();
  const t = toTex(c, { srgb: true });
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function drawLayerBand(g, L, x, y, w, h, rnd, recipe) {
  const type = L.t || 'sponge';
  const c1 = L.c || '#f0d9a6';
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  const grd = g.createLinearGradient(0, y, 0, y + h);
  grd.addColorStop(0, shadeHex(c1, 0.06));
  grd.addColorStop(0.5, c1);
  grd.addColorStop(1, shadeHex(c1, -0.07));
  g.fillStyle = grd; g.fillRect(x, y, w, h);

  if (type === 'sponge' || type === 'biscuit' || type === 'brownie' || type === 'ricecake') {
    const dark = L.c2 || shadeHex(c1, -0.16);
    const light = shadeHex(c1, 0.18);
    const density = type === 'brownie' ? 1.5 : type === 'ricecake' ? 0.5 : 1;
    const n = Math.round((w * h) / 42 * density);
    for (let i = 0; i < n; i++) {
      const px = x + rnd() * w, py = y + rnd() * h;
      const r = 0.6 + rnd() * rnd() * (type === 'brownie' ? 3.2 : 2.8);
      g.fillStyle = rnd() < 0.62 ? rgba(dark, 0.12 + rnd() * 0.28) : rgba(light, 0.1 + rnd() * 0.3);
      g.beginPath(); g.ellipse(px, py, r * (0.7 + rnd() * 0.8), r * (0.5 + rnd() * 0.7), rnd() * 3.14, 0, 6.283); g.fill();
    }
    // a few larger air pockets
    const holes = Math.max(2, Math.round(h * w / 5200 * density));
    for (let i = 0; i < holes; i++) {
      const px = x + rnd() * w, py = y + 3 + rnd() * (h - 6);
      const rx = 2 + rnd() * 5, ry = 1.5 + rnd() * 3;
      g.fillStyle = rgba(shadeHex(c1, -0.3), 0.35);
      g.beginPath(); g.ellipse(px, py, rx, ry, rnd() * 3.14, 0, 6.283); g.fill();
      g.fillStyle = rgba(shadeHex(c1, 0.25), 0.25);
      g.beginPath(); g.ellipse(px - 0.8, py - 0.8, rx * 0.6, ry * 0.6, 0, 0, 6.283); g.fill();
    }
    if (type === 'brownie') {
      // fudgy cracks
      g.strokeStyle = rgba(shadeHex(c1, 0.22), 0.25); g.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        g.beginPath(); let px = x + rnd() * w, py = y + rnd() * h;
        g.moveTo(px, py);
        for (let k = 0; k < 5; k++) { px += (rnd() - 0.5) * 40; py += (rnd() - 0.5) * 22; g.lineTo(px, py); }
        g.stroke();
      }
    }
    if (L.seeds) {
      // e.g. black sesame / poppy / herb flecks
      const ns = Math.round(w * h / 260 * (L.seedAmt || 1));
      for (let i = 0; i < ns; i++) {
        g.fillStyle = rgba(L.seeds, 0.55 + rnd() * 0.35);
        const px = x + rnd() * w, py = y + rnd() * h;
        g.beginPath(); g.ellipse(px, py, 1 + rnd() * 1.6, 0.6 + rnd() * 0.9, rnd() * 3.14, 0, 6.283); g.fill();
      }
    }
    if (L.chunks) {
      for (const ch of L.chunks) {
        const nc = Math.round(w * h / 1500);
        for (let i = 0; i < nc; i++) {
          const px = x + rnd() * w, py = y + 2 + rnd() * (h - 4);
          const r = (ch.size || 4) * (0.6 + rnd() * 0.9);
          g.fillStyle = rgba(ch.c, 0.85);
          g.beginPath();
          const sides = 5 + Math.floor(rnd() * 3);
          for (let s = 0; s < sides; s++) {
            const a = (s / sides) * 6.283 + rnd() * 0.5, rr = r * (0.6 + rnd() * 0.6);
            const xx = px + Math.cos(a) * rr, yy = py + Math.sin(a) * rr * 0.8;
            if (s === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
          }
          g.closePath(); g.fill();
          g.fillStyle = rgba(shadeHex(ch.c, 0.3), 0.5);
          g.beginPath(); g.arc(px - r * 0.2, py - r * 0.2, r * 0.25, 0, 6.283); g.fill();
        }
      }
    }
  } else if (type === 'cream' || type === 'mousse' || type === 'cheese' || type === 'ganache' || type === 'frosting') {
    // smooth band with soft horizontal strokes
    for (let i = 0; i < 26; i++) {
      const py = y + rnd() * h;
      g.strokeStyle = rnd() < 0.5 ? rgba(shadeHex(c1, 0.14), 0.16 + rnd() * 0.1) : rgba(shadeHex(c1, -0.14), 0.1 + rnd() * 0.1);
      g.lineWidth = 1 + rnd() * 3;
      g.beginPath(); g.moveTo(x - 10, py);
      g.bezierCurveTo(x + w * 0.3, py + (rnd() - 0.5) * 6, x + w * 0.6, py + (rnd() - 0.5) * 6, x + w + 10, py + (rnd() - 0.5) * 4);
      g.stroke();
    }
    // tiny bubbles / vanilla specks
    const nb = Math.round(w * h / 900);
    for (let i = 0; i < nb; i++) {
      const px = x + rnd() * w, py = y + rnd() * h, r = 0.4 + rnd() * 1.1;
      g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(c1, -0.25), 0.25) : rgba('#ffffff', 0.42);
      g.beginPath(); g.arc(px, py, r, 0, 6.283); g.fill();
    }
    if (type === 'ganache' || L.gloss) {
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, y + h * 0.15, w, h * 0.14);
    }
    // top and bottom soft edges
  } else if (type === 'jam' || type === 'curd' || type === 'fruit') {
    const grd2 = g.createLinearGradient(0, y, 0, y + h);
    grd2.addColorStop(0, shadeHex(c1, 0.22));
    grd2.addColorStop(0.35, c1);
    grd2.addColorStop(1, shadeHex(c1, -0.2));
    g.fillStyle = grd2; g.fillRect(x, y, w, h);
    // fruit pieces / seeds
    const n2 = Math.round(w * h / 520);
    for (let i = 0; i < n2; i++) {
      const px = x + rnd() * w, py = y + 1 + rnd() * (h - 2);
      const r = 1.5 + rnd() * (L.chunk || 5);
      g.fillStyle = rnd() < 0.55 ? rgba(L.c2 || shadeHex(c1, -0.28), 0.75) : rgba(shadeHex(c1, 0.35), 0.6);
      g.beginPath(); g.ellipse(px, py, r, r * (0.5 + rnd() * 0.5), rnd() * 3.14, 0, 6.283); g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x, y + 1, w, Math.max(1.5, h * 0.08));
  } else if (type === 'crust') {
    // crumbly biscuit crust with speckles
    const n = Math.round(w * h / 24);
    for (let i = 0; i < n; i++) {
      const px = x + rnd() * w, py = y + rnd() * h;
      g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(c1, -0.25), 0.35) : rgba(shadeHex(c1, 0.2), 0.3);
      g.fillRect(px, py, 1.5 + rnd() * 3, 1 + rnd() * 2.5);
    }
  } else if (type === 'vermicelli') {
    for (let i = 0; i < 240; i++) {
      const px = x + rnd() * w, py = y + rnd() * h;
      g.strokeStyle = rgba(rnd() < 0.5 ? shadeHex(c1, 0.2) : shadeHex(c1, -0.25), 0.4);
      g.lineWidth = 1 + rnd() * 1.6;
      g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rnd() - 0.5) * 16, py + 4 + rnd() * 12); g.stroke();
    }
  }
  // thin shadow line at band seam for readable layers
  g.fillStyle = 'rgba(60,30,10,0.10)'; g.fillRect(x, y, w, 1);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, y + 1, w, 1);
  g.restore();
}

// ---------------------------------------------------------------------------
// Top surface texture
// ---------------------------------------------------------------------------
export function makeTopTexture(recipe) {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('top:' + recipe.id));
  const top = recipe.top || {};
  const base = creamTone(top.color || '#fff6ea');
  const style = top.style || 'frosting';
  g.fillStyle = base; g.fillRect(0, 0, S, S);

  if (style === 'frosting' || style === 'cream' || style === 'dusting') {
    // soft spatula sweep swirls
    for (let i = 0; i < 34; i++) {
      const r = 40 + rnd() * 230, a0 = rnd() * 6.283, a1 = a0 + 0.5 + rnd() * 1.6;
      g.strokeStyle = rnd() < 0.5 ? rgba(shadeHex(base, 0.22), 0.4) : rgba(shadeHex(base, -0.16), 0.3);
      g.lineWidth = 4 + rnd() * 18; g.lineCap = 'round';
      g.beginPath(); g.arc(256 + (rnd() - 0.5) * 60, 256 + (rnd() - 0.5) * 60, r, a0, a1); g.stroke();
    }
    // fine air bubbles
    for (let i = 0; i < 220; i++) {
      const px = rnd() * S, py = rnd() * S, r = 0.5 + rnd() * 1.8;
      g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(base, -0.22), 0.22) : 'rgba(255,255,255,0.5)';
      g.beginPath(); g.arc(px, py, r, 0, 6.283); g.fill();
    }
  } else if (style === 'glaze' || style === 'mirror') {
    const dk = shadeHex(base, -0.08);
    const grd = g.createRadialGradient(220, 200, 30, 256, 256, 330);
    grd.addColorStop(0, dk);
    grd.addColorStop(0.55, shadeHex(dk, -0.08));
    grd.addColorStop(1, shadeHex(dk, -0.34));
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    // soft cloudy sheen patches (no hard rays)
    for (let i = 0; i < 14; i++) {
      const x = rnd() * S, y = rnd() * S, r = 40 + rnd() * 110;
      const gg = g.createRadialGradient(x, y, 0, x, y, r);
      gg.addColorStop(0, rnd() < 0.4 ? 'rgba(255,255,255,0.035)' : rgba(shadeHex(dk, -0.35), 0.12));
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gg; g.fillRect(0, 0, S, S);
    }
    if (style === 'mirror') {
      for (let i = 0; i < 26; i++) {
        g.fillStyle = 'rgba(255,255,255,0.035)';
        g.beginPath(); g.arc(rnd() * S, rnd() * S, 6 + rnd() * 30, 0, 6.283); g.fill();
      }
    }
  } else if (style === 'cheesecake') {
    // basque burnt top: mottled caramel with dark patches
    const dk = shadeHex(base, -0.16);
    const grd = g.createRadialGradient(256, 256, 40, 256, 256, 330);
    grd.addColorStop(0, shadeHex(dk, 0.1));
    grd.addColorStop(0.55, dk);
    grd.addColorStop(1, shadeHex(dk, -0.35));
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 190; i++) {
      const px = rnd() * S, py = rnd() * S, r = 4 + rnd() * 22;
      const dark = rnd() < 0.58;
      g.fillStyle = dark ? rgba(shadeHex(base, -0.5), 0.2 + rnd() * 0.28) : rgba(shadeHex(base, 0.32), 0.08 + rnd() * 0.12);
      g.beginPath(); g.ellipse(px, py, r, r * (0.5 + rnd() * 0.7), rnd() * 3.14, 0, 6.283); g.fill();
    }
    // darker caramelised rim
    const rim = g.createRadialGradient(256, 256, 200, 256, 256, 362);
    rim.addColorStop(0, 'rgba(70,30,8,0)');
    rim.addColorStop(0.75, rgba(shadeHex(base, -0.42), 0.35));
    rim.addColorStop(1, rgba(shadeHex(base, -0.55), 0.62));
    g.fillStyle = rim; g.fillRect(0, 0, S, S);
    // cracked mottling
    for (let i = 0; i < 24; i++) {
      g.strokeStyle = rgba(shadeHex(base, -0.5), 0.22); g.lineWidth = 1 + rnd();
      let px = rnd() * S, py = rnd() * S; g.beginPath(); g.moveTo(px, py);
      for (let k = 0; k < 6; k++) { px += (rnd() - 0.5) * 50; py += (rnd() - 0.5) * 50; g.lineTo(px, py); }
      g.stroke();
    }
  } else if (style === 'tart') {
    // filling base is drawn here; crust ring is geometry/texture combined: ring near UV border
    const grd = g.createRadialGradient(256, 256, 20, 256, 256, 300);
    grd.addColorStop(0, shadeHex(base, 0.18));
    grd.addColorStop(0.75, base);
    grd.addColorStop(1, shadeHex(base, -0.15));
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 200; i++) {
      const px = rnd() * S, py = rnd() * S, r = 1 + rnd() * 4;
      g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(base, -0.2), 0.3) : rgba(shadeHex(base, 0.3), 0.3);
      g.beginPath(); g.arc(px, py, r, 0, 6.283); g.fill();
    }
  } else if (style === 'crunch') {
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(base, -0.25), 0.3) : rgba(shadeHex(base, 0.25), 0.3);
      g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3);
    }
  } else if (style === 'vermicelli') {
    // chestnut / sweet-potato vermicelli swirl
    g.fillStyle = shadeHex(base, -0.1); g.fillRect(0, 0, S, S);
    for (let i = 0; i < 4200; i++) {
      const a = rnd() * 6.283, r = 20 + rnd() * 250;
      const px = 256 + Math.cos(a) * r, py = 256 + Math.sin(a) * r;
      g.strokeStyle = rgba(rnd() < 0.5 ? shadeHex(base, 0.22) : shadeHex(base, -0.28), 0.5);
      g.lineWidth = 1 + rnd() * 1.8;
      g.beginPath(); g.moveTo(px, py);
      g.bezierCurveTo(px + Math.cos(a + 1.5) * 20, py + Math.sin(a + 1.5) * 20, px + Math.cos(a + 3) * 28, py + Math.sin(a + 3) * 28, px + Math.cos(a + 3.4) * 14, py + Math.sin(a + 3.4) * 14);
      g.stroke();
    }
  }

  // dusting (cocoa / powdered sugar / matcha / sesame powder)
  if (top.dust) {
    const amt = top.dustAmt ?? 1;
    const nd = Math.round(4200 * amt);
    for (let i = 0; i < nd; i++) {
      const px = rnd() * S, py = rnd() * S, r = 0.5 + rnd() * 1.5;
      g.fillStyle = rgba(top.dust, 0.12 + rnd() * 0.45);
      g.beginPath(); g.arc(px, py, r, 0, 6.283); g.fill();
    }
    // soft uneven drifts
    for (let i = 0; i < 40; i++) {
      const dx0 = rnd() * S, dy0 = rnd() * S, dr = 30 + rnd() * 70;
      const grd = g.createRadialGradient(dx0, dy0, 2, dx0, dy0, dr);
      grd.addColorStop(0, rgba(top.dust, 0.05 + rnd() * 0.09));
      grd.addColorStop(1, rgba(top.dust, 0));
      g.fillStyle = grd; g.fillRect(0, 0, S, S);
    }
  }
  // subtle vignette
  const vg = g.createRadialGradient(256, 256, 120, 256, 256, 360);
  vg.addColorStop(0, 'rgba(255,255,255,0.04)');
  vg.addColorStop(1, 'rgba(40,20,5,0.26)');
  g.fillStyle = vg; g.fillRect(0, 0, S, S);

  const t = toTex(c, { srgb: true });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Outer frosting side texture (vertical spatula strokes) / crumb side
// ---------------------------------------------------------------------------
export function makeFrostingSideTexture(recipe) {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('side:' + recipe.id));
  const top = recipe.top || {};
  const base = creamTone(recipe.sideColor || top.color || '#fff4e8');
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  // vertical spatula strokes
  for (let i = 0; i < 90; i++) {
    const x = rnd() * S;
    g.strokeStyle = rnd() < 0.5 ? rgba(shadeHex(base, 0.2), 0.3) : rgba(shadeHex(base, -0.2), 0.26);
    g.lineWidth = 2 + rnd() * 12;
    g.beginPath(); g.moveTo(x, -10);
    g.bezierCurveTo(x + (rnd() - 0.5) * 26, S * 0.35, x + (rnd() - 0.5) * 26, S * 0.7, x + (rnd() - 0.5) * 14, S + 10);
    g.stroke();
  }
  for (let i = 0; i < 240; i++) {
    g.fillStyle = rnd() < 0.5 ? rgba(shadeHex(base, -0.22), 0.2) : 'rgba(255,255,255,0.35)';
    g.beginPath(); g.arc(rnd() * S, rnd() * S, 0.5 + rnd() * 1.6, 0, 6.283); g.fill();
  }
  // slightly darker towards bottom (occlusion)
  const grd = g.createLinearGradient(0, 0, 0, S);
  grd.addColorStop(0, 'rgba(255,255,255,0.1)');
  grd.addColorStop(0.55, 'rgba(120,80,40,0.04)');
  grd.addColorStop(1, 'rgba(70,35,10,0.3)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  const t = toTex(c, { srgb: true });
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Cutting board: end-grain walnut / oak
// ---------------------------------------------------------------------------
export function makeBoardTextures() {
  const S = 1024;
  const cc = canvas(S, S), gc = cc.getContext('2d');
  const cb = canvas(S, S), gb = cb.getContext('2d');
  const cr = canvas(S, S), gr = cr.getContext('2d');
  const rnd = mulberry32(hashStr('board-endgrain-v1'));
  // base honey-walnut tone
  gc.fillStyle = '#84552d'; gc.fillRect(0, 0, S, S);
  gb.fillStyle = '#808080'; gb.fillRect(0, 0, S, S);
  gr.fillStyle = '#b0b0b0'; gr.fillRect(0, 0, S, S);
  // end-grain blocks (strips of ~110px containing ring arcs)
  const blockW = 96;
  const tones = ['#7c4e28', '#96623a', '#a26f42', '#6d4322', '#a97b4c', '#855531', '#9a663c', '#734724'];
  for (let bx = 0; bx < S; bx += blockW) {
    // each column block has its own tone
    for (let by = 0; by < S; by += 210) {
      const jitter = (rnd() - 0.5) * 30;
      const tone = tones[Math.floor(rnd() * tones.length)];
      gc.fillStyle = shadeHex(tone, (rnd() - 0.5) * 0.1);
      gc.fillRect(bx, by + jitter, blockW, 210);
      // growth rings: concentric arcs centered near outer edge of block
      const cx = bx + (rnd() < 0.5 ? -20 : blockW + 20) + (rnd() - 0.5) * 40;
      const cy = by + 105 + (rnd() - 0.5) * 120;
      const rings = 9 + Math.floor(rnd() * 5);
      for (let r = 8; r < rings * 11; r += 8 + rnd() * 3) {
        gc.strokeStyle = rgba(rnd() < 0.5 ? '#5e3b1d' : '#d8b184', 0.22 + rnd() * 0.25);
        gc.lineWidth = 1 + rnd() * 2.4;
        gc.beginPath(); gc.arc(cx, cy, r, 0, 6.283); gc.stroke();
        gb.strokeStyle = rgba(rnd() < 0.5 ? '#404040' : '#c0c0c0', 0.5);
        gb.lineWidth = 1 + rnd() * 2.2;
        gb.beginPath(); gb.arc(cx, cy, r, 0, 6.283); gb.stroke();
      }
      // roughness per block
      gr.fillStyle = `rgb(${150 + Math.floor(rnd() * 70)},${150 + Math.floor(rnd() * 70)},${150 + Math.floor(rnd() * 70)})`;
      gr.fillRect(bx, by + jitter, blockW, 210);
    }
    // seam shadow between blocks
    gc.fillStyle = 'rgba(52,30,12,0.35)'; gc.fillRect(bx, 0, 2.5, S);
    gb.fillStyle = 'rgba(30,30,30,0.8)'; gb.fillRect(bx, 0, 2.5, S);
  }
  // horizontal joints between glued strips
  for (let by = 0; by < S; by += 210) {
    gc.fillStyle = 'rgba(52,30,12,0.3)'; gc.fillRect(0, by, S, 2);
    gb.fillStyle = 'rgba(30,30,30,0.7)'; gb.fillRect(0, by, S, 2);
  }
  // fine pores & grain speckle
  for (let i = 0; i < 9000; i++) {
    const px = rnd() * S, py = rnd() * S;
    gc.fillStyle = rnd() < 0.5 ? 'rgba(50,28,10,0.16)' : 'rgba(230,195,150,0.12)';
    gc.fillRect(px, py, 1 + rnd() * 2, 1 + rnd() * 4);
    gb.fillStyle = rnd() < 0.5 ? 'rgba(90,90,90,0.5)' : 'rgba(190,190,190,0.4)';
    gb.fillRect(px, py, 1 + rnd() * 2, 1 + rnd() * 3);
  }
  // knife score marks (faint lines)
  for (let i = 0; i < 42; i++) {
    const x = 60 + rnd() * (S - 120), y = 60 + rnd() * (S - 120);
    const a = rnd() * 6.283, len = 26 + rnd() * 90;
    gc.strokeStyle = 'rgba(50,30,12,0.16)'; gc.lineWidth = 1 + rnd() * 0.8;
    gc.beginPath(); gc.moveTo(x, y); gc.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); gc.stroke();
    gb.strokeStyle = 'rgba(60,60,60,0.7)'; gb.lineWidth = 1;
    gb.beginPath(); gb.moveTo(x, y); gb.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); gb.stroke();
  }
  // oil sheen patches in roughness
  for (let i = 0; i < 30; i++) {
    const rx0 = rnd() * S, ry0 = rnd() * S;
    const grd = gr.createRadialGradient(rx0, ry0, 10, rx0, ry0, 120 + rnd() * 140);
    grd.addColorStop(0, 'rgba(120,120,120,0.35)');
    grd.addColorStop(1, 'rgba(120,120,120,0)');
    gr.fillStyle = grd; gr.fillRect(0, 0, S, S);
  }
  const map = toTex(cc, { srgb: true, aniso: 16 });
  const bump = toTex(cb, { srgb: false, aniso: 8 });
  const rough = toTex(cr, { srgb: false, aniso: 8 });
  return { map, bump, rough };
}

// ---------------------------------------------------------------------------
// Marble tabletop
// ---------------------------------------------------------------------------
export function makeMarbleTextures() {
  const S = 1024;
  const cc = canvas(S, S), gc = cc.getContext('2d');
  const rnd = mulberry32(hashStr('marble-table-v2'));
  gc.fillStyle = '#ece3d5'; gc.fillRect(0, 0, S, S);
  // large soft warm/cool clouds
  for (let i = 0; i < 70; i++) {
    const x = rnd() * S, y = rnd() * S, r = 80 + rnd() * 280;
    const grd = gc.createRadialGradient(x, y, 0, x, y, r);
    const col = rnd() < 0.5 ? '255,250,242' : rnd() < 0.5 ? '214,203,188' : '228,214,200';
    grd.addColorStop(0, `rgba(${col},${0.08 + rnd() * 0.1})`);
    grd.addColorStop(1, `rgba(${col},0)`);
    gc.fillStyle = grd; gc.fillRect(0, 0, S, S);
  }
  // veins: branching polylines
  for (let v = 0; v < 9; v++) {
    let x = rnd() * S, y = rnd() * S;
    const ang0 = rnd() * 6.283;
    const steps = 40 + Math.floor(rnd() * 60);
    for (let pass = 0; pass < 3; pass++) {
      let px = x, py = y, ang = ang0;
      gc.strokeStyle = pass === 0 ? 'rgba(150,136,120,0.2)' : pass === 1 ? 'rgba(170,155,138,0.12)' : 'rgba(255,255,255,0.22)';
      gc.lineWidth = pass === 0 ? 2.6 + rnd() * 2.4 : 1 + rnd() * 1.4;
      gc.beginPath(); gc.moveTo(px, py);
      for (let s = 0; s < steps; s++) {
        ang += (rnd() - 0.5) * 0.75;
        px += Math.cos(ang) * 16; py += Math.sin(ang) * 16;
        gc.lineTo(px, py);
        if (rnd() < 0.06) { // branch
          let bx = px, by = py, ba = ang + (rnd() < 0.5 ? 0.7 : -0.7);
          gc.stroke();
          for (let k = 0; k < 14; k++) { ba += (rnd() - 0.5) * 0.6; bx += Math.cos(ba) * 12; by += Math.sin(ba) * 12; gc.lineTo(bx, by); }
          gc.stroke(); gc.beginPath(); gc.moveTo(px, py);
        }
      }
      gc.stroke();
    }
  }
  // fine speckle
  for (let i = 0; i < 3000; i++) {
    gc.fillStyle = rnd() < 0.5 ? 'rgba(120,105,90,0.07)' : 'rgba(255,255,255,0.15)';
    gc.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  const map = toTex(cc, { srgb: true, aniso: 16 });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { map };
}

// ---------------------------------------------------------------------------
// Ceramic glaze (speckled cream) + bump
// ---------------------------------------------------------------------------
export function makeCeramicTextures() {
  const S = 512;
  const cc = canvas(S, S), gc = cc.getContext('2d');
  const cb = canvas(S, S), gb = cb.getContext('2d');
  const rnd = mulberry32(hashStr('ceramic-glaze-v1'));
  gc.fillStyle = '#f3ece0'; gc.fillRect(0, 0, S, S);
  gb.fillStyle = '#808080'; gb.fillRect(0, 0, S, S);
  // glaze pooling color variation
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 90;
    const grd = gc.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, rnd() < 0.5 ? 'rgba(255,252,246,0.25)' : 'rgba(214,203,184,0.2)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    gc.fillStyle = grd; gc.fillRect(0, 0, S, S);
    gb.fillStyle = rnd() < 0.5 ? 'rgba(150,150,150,0.2)' : 'rgba(100,100,100,0.2)';
    gb.fillRect(0, 0, S, S);
  }
  // iron speckles
  for (let i = 0; i < 700; i++) {
    const x = rnd() * S, y = rnd() * S, r = 0.4 + rnd() * rnd() * 2.6;
    gc.fillStyle = `rgba(${90 + Math.floor(rnd() * 40)},${70 + Math.floor(rnd() * 30)},${50 + Math.floor(rnd() * 25)},${0.25 + rnd() * 0.5})`;
    gc.beginPath(); gc.arc(x, y, r, 0, 6.283); gc.fill();
    gb.fillStyle = 'rgba(70,70,70,0.55)';
    gb.beginPath(); gb.arc(x, y, r, 0, 6.283); gb.fill();
  }
  // subtle throwing rings (horizontal)
  for (let y = 0; y < S; y += 6) {
    gc.fillStyle = `rgba(120,100,80,${0.02 + rnd() * 0.03})`;
    gc.fillRect(0, y, S, 2);
  }
  const map = toTex(cc, { srgb: true, aniso: 8 });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const bump = toTex(cb, { srgb: false });
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

// ---------------------------------------------------------------------------
// Brushed steel roughness map for the knife blade
// ---------------------------------------------------------------------------
export function makeBrushedMetalRoughness() {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('brushed-steel-v1'));
  g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 320; i++) {
    const y = rnd() * H;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(180,180,180,0.22)' : 'rgba(40,40,40,0.28)';
    g.lineWidth = 0.5 + rnd() * 1.4;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + (rnd() - 0.5) * 3); g.stroke();
  }
  const t = toTex(c, { srgb: false });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Walnut handle wood (for knife)
// ---------------------------------------------------------------------------
export function makeHandleWoodTexture() {
  const W = 256, H = 256, c = canvas(W, H), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('handle-walnut-v1'));
  g.fillStyle = '#5a3620'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 80; i++) {
    const y = rnd() * H;
    g.strokeStyle = rnd() < 0.5 ? 'rgba(35,18,8,0.45)' : 'rgba(150,100,60,0.28)';
    g.lineWidth = 1 + rnd() * 5;
    g.beginPath(); g.moveTo(0, y);
    g.bezierCurveTo(W * 0.3, y + (rnd() - 0.5) * 20, W * 0.6, y + (rnd() - 0.5) * 20, W, y + (rnd() - 0.5) * 10);
    g.stroke();
  }
  const t = toTex(c, { srgb: true });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// soft radial contact shadow texture
export function makeContactShadowTexture() {
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(30,16,6,0.55)');
  grd.addColorStop(0.45, 'rgba(30,16,6,0.32)');
  grd.addColorStop(0.8, 'rgba(30,16,6,0.08)');
  grd.addColorStop(1, 'rgba(30,16,6,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return toTex(c, { srgb: true });
}

// crumb sprite texture (tiny irregular particles via canvas) for Points fallback
export function makeDustTexture(color = '#fff') {
  const S = 64, c = canvas(S, S), g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  return toTex(c, { srgb: true });
}

// Background gradient (warm café back wall) — used as CSS in style.css, but also for subtle scene fog color
export function disposeTextureCache(cache) {
  for (const t of Object.values(cache || {})) { try { t && t.dispose && t.dispose(); } catch (_) {} }
}

// lace paper doily under the cake (transparent PNG-like canvas)
export function makeDoilyTexture() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const cx = 256, cy = 256;
  g.fillStyle = 'rgba(255,252,246,0.96)';
  // scalloped edge
  g.beginPath();
  const lobes = 22;
  for (let i = 0; i <= lobes * 12; i++) {
    const a = (i / (lobes * 12)) * Math.PI * 2;
    const r = 238 + Math.sin(a * lobes) * 12;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.fill();
  // holes: ring of punch dots and petal cut-outs
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    g.beginPath(); g.arc(cx + Math.cos(a) * 214, cy + Math.sin(a) * 214, 9, 0, 6.283); g.fill();
    const a2 = a + Math.PI / lobes;
    g.beginPath(); g.arc(cx + Math.cos(a2) * 190, cy + Math.sin(a2) * 190, 5, 0, 6.283); g.fill();
  }
  // concentric cut ring
  g.strokeStyle = 'rgba(0,0,0,1)'; g.lineWidth = 3; g.setLineDash([10, 12]);
  g.beginPath(); g.arc(cx, cy, 172, 0, 6.283); g.stroke();
  g.setLineDash([]);
  g.globalCompositeOperation = 'source-over';
  // soft emboss rings
  g.strokeStyle = 'rgba(190,170,140,0.35)'; g.lineWidth = 2;
  g.beginPath(); g.arc(cx, cy, 150, 0, 6.283); g.stroke();
  g.beginPath(); g.arc(cx, cy, 230, 0, 6.283); g.stroke();
  const t = toTex(c, { srgb: true });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Circular brushed stainless steel roughness map (for the digital scale pan)
// ---------------------------------------------------------------------------
export function makeCircularBrushedMetalRoughness() {
  const S = 512, c = canvas(S, S), g = c.getContext('2d');
  const rnd = mulberry32(hashStr('scale-pan-circular-v1'));
  g.fillStyle = '#585858'; g.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  for (let i = 0; i < 2600; i++) {
    const r = 4 + rnd() * (S * 0.7);
    const a0 = rnd() * Math.PI * 2;
    const a1 = a0 + 0.08 + rnd() * 0.5;
    const light = rnd() < 0.5;
    g.strokeStyle = light
      ? `rgba(215,215,215,${0.05 + rnd() * 0.16})`
      : `rgba(28,28,28,${0.05 + rnd() * 0.15})`;
    g.lineWidth = 0.4 + rnd() * 1.2;
    g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
  }
  // gentle radial highlight bands
  const grd = g.createRadialGradient(cx, cy, S * 0.06, cx, cy, S * 0.7);
  grd.addColorStop(0, 'rgba(255,255,255,0.16)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.0)');
  grd.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  const t = toTex(c, { srgb: false, aniso: 8 });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// Crisp dashed cutting-guide texture (white dashes on transparent, tiled along the line)
// ---------------------------------------------------------------------------
export function makeGuideDashTexture() {
  const W = 128, H = 16, c = canvas(W, H), g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,1)';
  const r = H * 0.42;
  // one rounded dash per tile
  g.beginPath();
  g.moveTo(10 + r, 3); g.lineTo(86 - r, 3);
  g.quadraticCurveTo(86, 3, 86, 3 + r); g.lineTo(86, H - 3 - r);
  g.quadraticCurveTo(86, H - 3, 86 - r, H - 3); g.lineTo(10 + r, H - 3);
  g.quadraticCurveTo(10, H - 3, 10, H - 3 - r); g.lineTo(10, 3 + r);
  g.quadraticCurveTo(10, 3, 10 + r, 3);
  g.closePath(); g.fill();
  const t = toTex(c, { srgb: true, aniso: 4 });
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
