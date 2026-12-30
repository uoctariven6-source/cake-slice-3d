// Neon Postgres access layer (pg Pool) with lossless IF NOT EXISTS migrations.
import pg from 'pg';

const { Pool } = pg;

export function cleanDbUrl(raw) {
  try {
    const u = new URL(raw);
    u.searchParams.delete('channel_binding');
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch (_) { return raw; }
}

// Production (Render): pg Pool over TCP. Sandbox / isolated tests: DB_DRIVER=neon uses
// @neondatabase/serverless over WebSocket (port 443) with PGSCHEMA search_path isolation.
export async function makePool({ connectionString = process.env.DATABASE_URL, driver = process.env.DB_DRIVER || 'pg', schema = process.env.PGSCHEMA || '' } = {}) {
  if (!connectionString) return null;
  const clean = cleanDbUrl(connectionString);
  if (driver === 'neon') {
    const { Pool: NeonPool, neonConfig } = await import('@neondatabase/serverless');
    const ws = (await import('ws')).default;
    neonConfig.webSocketConstructor = ws.WebSocket || ws;
    const p = new NeonPool({ connectionString: clean });
    if (schema) {
      const sn = schema.replace(/[^a-zA-Z0-9_]/g, '');
      await p.query(`CREATE SCHEMA IF NOT EXISTS "${sn}"`);
      const client = await p.connect();
      await client.query(`SET search_path TO "${sn}", public`);
      const orig = p.query.bind(p);
      p.query = (...args) => client.query(...args);
      p._origQuery = orig;
      p.connect = async () => ({ query: (...a) => client.query(...a), release: () => {} });
    }
    return p;
  }
  let conn = clean;
  let options;
  if (schema) {
    const u = new URL(clean);
    u.host = u.host.replace('-pooler', '');
    conn = u.toString();
    options = `-c search_path=${schema},public`;
    const boot = new pg.Client({ connectionString: conn, options, ssl: { rejectUnauthorized: false } });
    await boot.connect();
    await boot.query(`CREATE SCHEMA IF NOT EXISTS "${schema.replace(/"/g, '')}"`);
    await boot.end();
  }
  const opts = { connectionString: conn, ssl: { rejectUnauthorized: false }, max: 4, idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000 };
  if (options) opts.options = options;
  return new Pool(opts);
}

export async function dropSchema(pool, schema) {
  const sn = String(schema || '').replace(/[^a-zA-Z0-9_]/g, '');
  if (!sn) return;
  try { await pool.query(`DROP SCHEMA IF EXISTS "${sn}" CASCADE`); } catch (_) {}
}

export async function initDb(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cake_sessions (
      id SERIAL PRIMARY KEY,
      browser_token TEXT UNIQUE NOT NULL,
      cakes_finished INTEGER NOT NULL DEFAULT 0,
      pieces_plated INTEGER NOT NULL DEFAULT 0,
      pieces_spilled INTEGER NOT NULL DEFAULT 0,
      pieces_broken INTEGER NOT NULL DEFAULT 0,
      favorite_cake_id TEXT,
      favorite_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS cake_gallery (
      id SERIAL PRIMARY KEY,
      browser_token TEXT,
      cake_id TEXT NOT NULL,
      slice_count INTEGER NOT NULL DEFAULT 0,
      spilled_count INTEGER NOT NULL DEFAULT 0,
      broken_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_cake_gallery_cake ON cake_gallery(cake_id);
    CREATE INDEX IF NOT EXISTS idx_cake_gallery_created ON cake_gallery(created_at DESC);
  `);
  // ---- v1.2.0 equal-share accuracy columns (lossless, additive only — existing rows untouched)
  await pool.query(`
    ALTER TABLE cake_gallery ADD COLUMN IF NOT EXISTS target_n INTEGER;
    ALTER TABLE cake_gallery ADD COLUMN IF NOT EXISTS actual_n INTEGER;
    ALTER TABLE cake_gallery ADD COLUMN IF NOT EXISTS accuracy_pct REAL;
    ALTER TABLE cake_sessions ADD COLUMN IF NOT EXISTS target_n INTEGER;
    ALTER TABLE cake_sessions ADD COLUMN IF NOT EXISTS actual_n INTEGER;
    ALTER TABLE cake_sessions ADD COLUMN IF NOT EXISTS accuracy_pct REAL;
    ALTER TABLE cake_sessions ADD COLUMN IF NOT EXISTS best_accuracy_pct REAL;
  `);
}

export async function recordFinish(pool, { token, cakeId, pieces, spilled, broken, targetN = null, actualN = null, accuracyPct = null }) {
  const t = String(token || '').slice(0, 64) || 'anon';
  const c = String(cakeId || '').slice(0, 64);
  if (!c) return null;
  const p = clampInt(pieces), s = clampInt(spilled), b = clampInt(broken);
  const tn = optInt(targetN, 1, 64), an = optInt(actualN, 0, 600), acc = optAccuracy(accuracyPct);
  const sess = await pool.query(
    `INSERT INTO cake_sessions (browser_token, cakes_finished, pieces_plated, pieces_spilled, pieces_broken, favorite_cake_id, favorite_count, target_n, actual_n, accuracy_pct, best_accuracy_pct)
     VALUES ($1, 1, $2, $3, $4, $5, 1, $6, $7, $8, $8)
     ON CONFLICT (browser_token) DO UPDATE SET
       cakes_finished = cake_sessions.cakes_finished + 1,
       pieces_plated = cake_sessions.pieces_plated + EXCLUDED.pieces_plated,
       pieces_spilled = cake_sessions.pieces_spilled + EXCLUDED.pieces_spilled,
       pieces_broken = cake_sessions.pieces_broken + EXCLUDED.pieces_broken,
       favorite_count = CASE WHEN cake_sessions.favorite_cake_id = EXCLUDED.favorite_cake_id THEN cake_sessions.favorite_count + 1 ELSE GREATEST(cake_sessions.favorite_count - 1, 0) END,
       favorite_cake_id = CASE WHEN cake_sessions.favorite_cake_id = EXCLUDED.favorite_cake_id THEN cake_sessions.favorite_cake_id WHEN cake_sessions.favorite_count <= 1 THEN EXCLUDED.favorite_cake_id ELSE cake_sessions.favorite_cake_id END,
       target_n = COALESCE(EXCLUDED.target_n, cake_sessions.target_n),
       actual_n = COALESCE(EXCLUDED.actual_n, cake_sessions.actual_n),
       accuracy_pct = COALESCE(EXCLUDED.accuracy_pct, cake_sessions.accuracy_pct),
       best_accuracy_pct = CASE WHEN EXCLUDED.best_accuracy_pct IS NULL THEN cake_sessions.best_accuracy_pct
                                ELSE GREATEST(COALESCE(cake_sessions.best_accuracy_pct, EXCLUDED.best_accuracy_pct), EXCLUDED.best_accuracy_pct) END,
       updated_at = NOW()
     RETURNING browser_token, cakes_finished, pieces_plated, pieces_spilled, pieces_broken, favorite_cake_id, favorite_count, target_n, actual_n, accuracy_pct, best_accuracy_pct`,
    [t, p, s, b, c, tn, an, acc]
  );
  await pool.query(
    `INSERT INTO cake_gallery (browser_token, cake_id, slice_count, spilled_count, broken_count, target_n, actual_n, accuracy_pct)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [t, c, p, s, b, tn, an, acc]
  );
  return sess.rows[0];
}

export async function getStats(pool) {
  const tot = await pool.query(
    `SELECT COALESCE(SUM(cakes_finished),0)::int AS cakes_finished,
            COALESCE(SUM(pieces_plated),0)::int AS pieces_plated,
            COALESCE(SUM(pieces_spilled),0)::int AS pieces_spilled,
            COALESCE(SUM(pieces_broken),0)::int AS pieces_broken,
            COUNT(*)::int AS sessions
     FROM cake_sessions`
  );
  const fav = await pool.query(
    `SELECT cake_id, COUNT(*)::int AS finished, COALESCE(SUM(slice_count),0)::int AS pieces,
            COALESCE(SUM(spilled_count),0)::int AS spilled, COALESCE(SUM(broken_count),0)::int AS broken
     FROM cake_gallery GROUP BY cake_id ORDER BY finished DESC, cake_id ASC LIMIT 5`
  );
  const favSessions = await pool.query(
    `SELECT favorite_cake_id AS cake_id, COUNT(*)::int AS people FROM cake_sessions
     WHERE favorite_cake_id IS NOT NULL GROUP BY favorite_cake_id ORDER BY people DESC, cake_id ASC LIMIT 5`
  );
  const acc = await pool.query(
    `SELECT ROUND(AVG(accuracy_pct)::numeric, 1)::float AS avg, MAX(accuracy_pct)::float AS best, COUNT(accuracy_pct)::int AS n
     FROM cake_gallery WHERE accuracy_pct IS NOT NULL`
  );
  return { ...tot.rows[0], topCakes: fav.rows, favoriteBySessions: favSessions.rows, avgAccuracy: acc.rows[0].avg, bestAccuracy: acc.rows[0].best };
}

function optInt(v, min, max) {
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}
function optAccuracy(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
}

function clampInt(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(600, n);
}
