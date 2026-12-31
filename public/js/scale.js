// Exact N-equal-slice digital scale math (pure functions — no DOM, no THREE).
//
// Piece weights come from each piece's real 2D polygon area plus a small topping share,
// normalized so the whole cake weighs a realistic bakery weight (600–1000 g depending on
// cake type / height). `accuracyPct` measures how equally the cake was divided against the
// mission target n: 100.0% is ONLY reachable when the piece count equals the target AND every
// piece weighs exactly the ideal share.
import { makeBasePolygon, area as polyArea } from './geom2d.js';

export const TARGET_MIN = 2;
export const TARGET_MAX = 8;
export const TARGET_CHOICES = Object.freeze([2, 3, 4, 5, 6, 7, 8]);
export const TOPPING_SHARE = 0.07;          // 7% of the cake weight follows the toppings
export const WEIGHT_MIN_G = 600;
export const WEIGHT_MAX_G = 1000;
export const ACCURACY_K = 0.95;             // RMS relative deviation → score steepness
export const COUNT_PENALTY_PER = 0.12;      // multiplier lost per piece of count mismatch

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Random mission target n drawn from the playable range 2..8.
// When `prev` is given, the immediately previous target is not drawn again (fresh mission).
export function randomTargetN(rng = Math.random, prev = null) {
  const pool = TARGET_CHOICES.filter((n) => n !== prev);
  let r = Number(typeof rng === 'function' ? rng() : rng);
  if (!Number.isFinite(r)) r = 0;
  r = clamp(r, 0, 0.9999999);
  return pool[Math.floor(r * pool.length)];
}

export function isValidTarget(n) {
  const v = Number(n);
  return Number.isInteger(v) && v >= TARGET_MIN && v <= TARGET_MAX;
}

// Whole-cake bakery weight (grams) from the cake's real footprint, height and family.
export function estimateCakeWeight(recipe) {
  if (!recipe || typeof recipe !== 'object') return 800;
  let areaUnits = 3.0;
  try {
    const poly = makeBasePolygon(recipe.shape || 'round', {
      radius: recipe.radius || 1.0,
      hx: recipe.shape === 'squareSmall' ? 0.78 : undefined,
    });
    const a = polyArea(poly);
    if (Number.isFinite(a) && a > 0) areaUnits = a;
  } catch (_) { /* keep default footprint */ }
  const h = clamp(Number(recipe.height) || 1.05, 0.5, 1.6);
  const text = `${recipe.id || ''} ${(recipe.tags || []).join(' ')} ${recipe.name || ''}`;
  let density = 1.06; // classic fresh-cream sponge
  if (/치즈|바스크|뉴욕/.test(text)) density = 1.26;
  else if (/브라우니|갸또|파운드|다크초코|초코/.test(text)) density = 1.2;
  else if (/인절미|떡|찰떡|호박/.test(text)) density = 1.24;
  else if (/무스|티라미수|판나|젤리|푸딩/.test(text)) density = 0.96;
  else if (/시폰|카스테라|롤|수플레/.test(text)) density = 0.9;
  // volume score = footprint × height × family density (catalog spans ≈1.85 … 3.6)
  const score = areaUnits * h * density;
  const norm = clamp((score - 1.85) / (3.6 - 1.85), 0, 1);
  // tiny deterministic variety per recipe so two similar cakes are not identical on the LCD
  const jitter = ((hashStr(String(recipe.id || 'cake')) % 401) / 200 - 1) * 8;
  return Math.round(clamp(WEIGHT_MIN_G + norm * (WEIGHT_MAX_G - WEIGHT_MIN_G) + jitter, WEIGHT_MIN_G, WEIGHT_MAX_G));
}

function pieceArea(p) {
  const a = Number(p && p.area);
  return Number.isFinite(a) && a > 0 ? a : 0;
}
function pieceDecor(p) {
  const d = p && p.decor;
  if (Array.isArray(d)) return d.length;
  const n = Number(d);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Splits the cake's total weight across pieces by real polygon area (+ a small topping share).
// Weights always sum to totalWeight (conservation), even with degenerate input.
export function computePieceWeights(pieces, recipe) {
  const list = Array.isArray(pieces) ? pieces : [];
  const totalWeight = estimateCakeWeight(recipe);
  const n = list.length;
  if (n === 0) return { totalWeight, pieceWeights: [], idealWeight: totalWeight, areaSum: 0 };
  const areas = list.map(pieceArea);
  const decor = list.map(pieceDecor);
  const areaSum = areas.reduce((s, v) => s + v, 0);
  const decorSum = decor.reduce((s, v) => s + v, 0);
  let pieceWeights;
  if (areaSum > 0) {
    if (decorSum > 0) {
      pieceWeights = areas.map((a, i) =>
        totalWeight * (1 - TOPPING_SHARE) * (a / areaSum) + totalWeight * TOPPING_SHARE * (decor[i] / decorSum));
    } else {
      pieceWeights = areas.map((a) => totalWeight * (a / areaSum));
    }
  } else {
    pieceWeights = list.map(() => totalWeight / n);
  }
  return { totalWeight, pieceWeights, idealWeight: totalWeight / n, areaSum };
}

export function sumWeights(pieceWeights) {
  return (Array.isArray(pieceWeights) ? pieceWeights : []).reduce((s, v) => {
    const n = Number(v);
    return s + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

// Equal-share accuracy: 0..100 (rounded to 1 decimal).
//   rms = sqrt(mean(((w_i - ideal) / ideal)^2)) over every piece
//   pct = 100 * exp(-K * rms) * countPenalty
// Exact equal split at the target count → 100.0; slightly uneven → ~95–97;
// wildly uneven → ~50–70; a count mismatch applies an extra multiplier and can never reach 100.
export function computeAccuracy(pieceWeights, targetN) {
  const rawTarget = Number(targetN);
  const target = Number.isFinite(rawTarget) && rawTarget >= 1 ? Math.round(rawTarget) : TARGET_MIN;
  const ws = (Array.isArray(pieceWeights) ? pieceWeights : []).map((v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const actualN = ws.length;
  const totalWeight = ws.reduce((s, v) => s + v, 0);
  const countMatch = actualN === target;
  const empty = !(totalWeight > 0) || actualN === 0;
  const idealWeight = empty ? 0 : totalWeight / target;
  if (empty) {
    return {
      accuracyPct: 0, idealWeight: 0, totalWeight: 0, actualN, targetN: target,
      countMatch, rms: 1, countPenalty: countMatch ? 1 : countPenaltyFor(actualN, target),
    };
  }
  let sq = 0;
  for (const w of ws) { const d = (w - idealWeight) / idealWeight; sq += d * d; }
  const rms = Math.sqrt(sq / actualN);
  const countPenalty = countMatch ? 1 : countPenaltyFor(actualN, target);
  let pct;
  if (rms < 1e-9) pct = countMatch ? 100 : 100 * countPenalty;
  else pct = 100 * Math.exp(-ACCURACY_K * rms) * countPenalty;
  if (!countMatch) pct = Math.min(pct, 99);
  pct = clamp(pct, 0, 100);
  return {
    accuracyPct: Math.round(pct * 10) / 10,
    idealWeight, totalWeight, actualN, targetN: target,
    countMatch, rms, countPenalty,
  };
}

function countPenaltyFor(actualN, target) {
  return Math.max(0.4, 1 - COUNT_PENALTY_PER * Math.abs(actualN - target));
}

// ---------------------------------------------------------------------------
// v1.3.0 — three side-by-side digital scales: weight-comparison accuracy.
// Compares the three scale totals [w1, w2, w3] against the ideal share totalWeight / 3.
//   rms = sqrt(mean(((w_i - ideal) / ideal)^2)) over the 3 scales
//   pct = 100 * exp(-K * rms)
// Equal three scales → 100.0; slightly off → high 90s; everything on one scale → low %.
export const THREE_SCALE_COUNT = 3;
export const THREE_SCALE_K = 1.25;

export function computeThreeScaleResult(scaleWeights, totalWeight) {
  const raw = Array.isArray(scaleWeights) ? scaleWeights.slice(0, THREE_SCALE_COUNT) : [];
  while (raw.length < THREE_SCALE_COUNT) raw.push(0);
  const weights = raw.map((v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const placedSum = weights.reduce((s, v) => s + v, 0);
  let total = Number(totalWeight);
  if (!Number.isFinite(total) || total <= 0) total = placedSum;
  const maxWeight = Math.max(...weights);
  const minWeight = Math.min(...weights);
  const maxDiff = maxWeight - minWeight;
  const emptyScales = weights.filter((w) => w < 0.5).length;
  if (!(total > 0)) {
    return {
      accuracyPct: 0, idealWeight: 0, totalWeight: 0, scaleWeights: weights,
      maxDiff: 0, minWeight: 0, maxWeight: 0, emptyScales: THREE_SCALE_COUNT,
      targetN: THREE_SCALE_COUNT, rms: 1, placedWeight: 0, unplacedWeight: 0,
    };
  }
  const ideal = total / THREE_SCALE_COUNT;
  if (!(placedSum > 0)) {
    // nothing on any scale yet → 0%
    return {
      accuracyPct: 0, idealWeight: ideal, totalWeight: total, scaleWeights: weights,
      maxDiff, minWeight, maxWeight, emptyScales, targetN: THREE_SCALE_COUNT, rms: 1,
      placedWeight: 0, unplacedWeight: total,
    };
  }
  let sq = 0;
  for (const w of weights) { const d = (w - ideal) / ideal; sq += d * d; }
  const rms = Math.sqrt(sq / THREE_SCALE_COUNT);
  let pct;
  if (rms < 1e-9) pct = 100;
  else pct = 100 * Math.exp(-THREE_SCALE_K * rms);
  pct = clamp(pct, 0, 100);
  return {
    accuracyPct: Math.round(pct * 10) / 10,
    idealWeight: ideal,
    totalWeight: total,
    scaleWeights: weights,
    maxDiff,
    minWeight,
    maxWeight,
    emptyScales,
    targetN: THREE_SCALE_COUNT,
    rms,
    placedWeight: placedSum,
    unplacedWeight: Math.max(0, total - placedSum),
  };
}

export function formatGrams(w) {
  const n = Number(w);
  return `${Math.round(Number.isFinite(n) && n > 0 ? n : 0)}g`;
}

export function formatPct(pct) {
  const n = Number(pct);
  return `${(Number.isFinite(n) ? clamp(n, 0, 100) : 0).toFixed(1)}%`;
}
