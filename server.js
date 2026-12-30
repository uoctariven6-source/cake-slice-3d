// cake-slice-3d — Express + Neon Postgres (무료) · 3D 케이크 자르기
import path from 'node:path';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { makePool, initDb, recordFinish, getStats } from './lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = '1.2.1';
export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR, {
  etag: false,
  lastModified: false,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

let pool = null;
let dbReady = false;
let dbError = null;
let connectPromise = null;
// in-memory fallback when DATABASE_URL is absent (local preview / unit tests)
const mem = { sessions: new Map(), gallery: [] };

export function connectDb() {
  if (dbReady && pool) return Promise.resolve(true);
  if (connectPromise) return connectPromise;
  connectPromise = (async () => {
    try {
      pool = await makePool();
      if (!pool) { dbError = 'DATABASE_URL not set'; return false; }
      await initDb(pool);
      dbReady = true; dbError = null;
      return true;
    } catch (e) {
      dbError = String((e && e.message) || e).slice(0, 300);
      dbReady = false;
      console.error('[db] init failed:', dbError);
      return false;
    } finally { connectPromise = null; }
  })();
  return connectPromise;
}

export async function ensureDb() { if (dbReady && pool) return true; return connectDb(); }
export function setPoolForTest(p) { pool = p; dbReady = !!p; }

app.get('/api/health', async (req, res) => {
  let connected = false, latencyMs = null;
  try {
    if (!pool) await connectDb();
    if (pool) {
      const t0 = Date.now();
      await pool.query('SELECT 1');
      latencyMs = Date.now() - t0; connected = true;
    }
  } catch (e) {
    connected = false; dbError = String((e && e.message) || e).slice(0, 300);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true, name: 'cake-slice-3d', version: VERSION,
    db: { connected, latencyMs, error: connected ? null : dbError },
    time: new Date().toISOString(),
  });
});

app.get('/api/cakes', (req, res) => {
  res.json({ ok: true, count: 50, note: 'catalog lives in public/js/cakes50.js' });
});

app.post('/api/finish', async (req, res, next) => {
  try {
    const body = req.body || {};
    const token = String(body.token || '').slice(0, 64) || 'anon';
    const cakeId = String(body.cakeId || '').slice(0, 64);
    if (!cakeId) return res.status(400).json({ ok: false, error: 'cakeId required' });
    const pieces = clampInt(body.pieces), spilled = clampInt(body.spilled), broken = clampInt(body.broken);
    const targetN = clampOptInt(body.targetN, 1, 64), actualN = clampOptInt(body.actualN, 0, 600), accuracyPct = clampAccuracy(body.accuracyPct);
    if (await ensureDb()) {
      const row = await recordFinish(pool, { token, cakeId, pieces, spilled, broken, targetN, actualN, accuracyPct });
      return res.json({ ok: true, stored: 'db', session: row });
    }
    // memory fallback
    let s = mem.sessions.get(token);
    if (!s) { s = { browser_token: token, cakes_finished: 0, pieces_plated: 0, pieces_spilled: 0, pieces_broken: 0, favorite_cake_id: cakeId, favorite_count: 0, target_n: null, actual_n: null, accuracy_pct: null, best_accuracy_pct: null }; mem.sessions.set(token, s); }
    s.cakes_finished++; s.pieces_plated += pieces; s.pieces_spilled += spilled; s.pieces_broken += broken;
    if (targetN !== null) s.target_n = targetN;
    if (actualN !== null) s.actual_n = actualN;
    if (accuracyPct !== null) {
      s.accuracy_pct = accuracyPct;
      s.best_accuracy_pct = s.best_accuracy_pct === null || s.best_accuracy_pct === undefined ? accuracyPct : Math.max(s.best_accuracy_pct, accuracyPct);
    }
    if (s.favorite_cake_id === cakeId) s.favorite_count++; else if (s.favorite_count <= 1) { s.favorite_cake_id = cakeId; s.favorite_count = 1; } else s.favorite_count--;
    mem.gallery.push({ browser_token: token, cake_id: cakeId, slice_count: pieces, spilled_count: spilled, broken_count: broken, target_n: targetN, actual_n: actualN, accuracy_pct: accuracyPct });
    res.json({ ok: true, stored: 'memory', session: s });
  } catch (e) { next(e); }
});

app.get('/api/stats', async (req, res, next) => {
  try {
    if (await ensureDb()) {
      const stats = await getStats(pool);
      return res.json({ ok: true, stored: 'db', ...stats });
    }
    const sessions = [...mem.sessions.values()];
    const totals = sessions.reduce((a, s) => ({
      cakes_finished: a.cakes_finished + s.cakes_finished, pieces_plated: a.pieces_plated + s.pieces_plated,
      pieces_spilled: a.pieces_spilled + s.pieces_spilled, pieces_broken: a.pieces_broken + s.pieces_broken, sessions: a.sessions + 1,
    }), { cakes_finished: 0, pieces_plated: 0, pieces_spilled: 0, pieces_broken: 0, sessions: 0 });
    const byCake = new Map();
    for (const g of mem.gallery) byCake.set(g.cake_id, (byCake.get(g.cake_id) || 0) + 1);
    const topCakes = [...byCake.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([cake_id, finished]) => ({ cake_id, finished }));
    const accs = mem.gallery.map((g) => g.accuracy_pct).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const avgAccuracy = accs.length ? Math.round((accs.reduce((a, v) => a + v, 0) / accs.length) * 10) / 10 : null;
    const bestAccuracy = accs.length ? Math.max(...accs) : null;
    res.json({ ok: true, stored: 'memory', ...totals, topCakes, favoriteBySessions: [], avgAccuracy, bestAccuracy });
  } catch (e) { next(e); }
});

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('[err]', err && err.message);
  res.status(500).json({ ok: false, error: 'server error' });
});

function clampInt(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(600, n);
}
function clampOptInt(v, min, max) {
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}
function clampAccuracy(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
}

const PORT = Number(process.env.PORT) || 3000;
if (process.env.NODE_ENV !== 'test') {
  const server = app.listen(PORT, () => {
    console.log(`cake-slice-3d v${VERSION} listening on :${PORT}`);
    connectDb().then((ok) => console.log('[db] connected:', ok, dbError || ''));
  });
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
