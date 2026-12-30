// Neon Postgres integration test on ISOLATED schemas (created then dropped; production tables untouched).
// Run: CAKE_NEON_DATABASE_URL=... DB_DRIVER=neon node test/db-neon.mjs   (sandbox: DB_DRIVER=neon)
// Covers: v1.1.0 record/stats behaviour, v1.2.0 equal-share accuracy columns (target_n / actual_n /
// accuracy_pct / best_accuracy_pct) and a lossless ADD COLUMN IF NOT EXISTS migration on a
// pre-existing v1.1.0 schema (old rows preserved).
import { makePool, initDb, recordFinish, getStats, dropSchema } from '../lib/db.js';

const url = process.env.CAKE_NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error('CAKE_NEON_DATABASE_URL not set'); process.exit(1); }
const driver = process.env.DB_DRIVER || 'neon';
const schema = 'cake3d_test_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
const schemaOld = schema + '_old';
let pass = 0, fail = 0;
function check(name, cond, extra = '') { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); } }

const pool = await makePool({ connectionString: url, driver, schema });
let poolOld = null;
try {
  await initDb(pool);
  const t = await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1`, [schema]);
  const names = t.rows.map((r) => r.table_name);
  check('isolated schema has cake_sessions & cake_gallery', names.includes('cake_sessions') && names.includes('cake_gallery'), names.join(','));

  // ---- v1.1.0 payload (no accuracy fields) still works
  await recordFinish(pool, { token: 'tok-a', cakeId: 'strawberry-fresh-cream', pieces: 8, spilled: 1, broken: 2 });
  await recordFinish(pool, { token: 'tok-a', cakeId: 'choco-ganache', pieces: 6, spilled: 0, broken: 0 });
  const r = await recordFinish(pool, { token: 'tok-b', cakeId: 'strawberry-fresh-cream', pieces: 10, spilled: 3, broken: 1 });
  check('recordFinish returns updated session counters', r.cakes_finished === 1 && r.pieces_plated === 10 && r.pieces_spilled === 3 && r.pieces_broken === 1);
  check('legacy payload leaves accuracy columns NULL', r.accuracy_pct === null && r.best_accuracy_pct === null && r.target_n === null);

  const st = await getStats(pool);
  check('stats aggregate totals across sessions', st.cakes_finished === 3 && st.pieces_plated === 24 && st.pieces_spilled === 4 && st.pieces_broken === 3 && st.sessions === 2, JSON.stringify(st));
  check('stats top cake ranking', st.topCakes[0].cake_id === 'strawberry-fresh-cream' && st.topCakes[0].finished === 2, JSON.stringify(st.topCakes));
  check('stats accuracy is null when no v1.2.0 rows exist yet', st.avgAccuracy === null && st.bestAccuracy === null, JSON.stringify({ a: st.avgAccuracy, b: st.bestAccuracy }));

  // ---- v1.2.0 equal-share accuracy
  const a1 = await recordFinish(pool, { token: 'tok-c', cakeId: 'basque-cheesecake', pieces: 4, spilled: 0, broken: 0, targetN: 4, actualN: 4, accuracyPct: 96.44 });
  check('accuracy fields stored on session (rounded to 1 decimal)', a1.target_n === 4 && a1.actual_n === 4 && a1.accuracy_pct === 96.4 && a1.best_accuracy_pct === 96.4, JSON.stringify(a1));
  const a2 = await recordFinish(pool, { token: 'tok-c', cakeId: 'basque-cheesecake', pieces: 5, spilled: 0, broken: 0, targetN: 4, actualN: 5, accuracyPct: 72.8 });
  check('best_accuracy_pct keeps the max, last accuracy updates', a2.accuracy_pct === 72.8 && a2.best_accuracy_pct === 96.4, JSON.stringify(a2));
  const a3 = await recordFinish(pool, { token: 'tok-c', cakeId: 'choco-ganache', pieces: 3, spilled: 1, broken: 1, targetN: 3, actualN: 3, accuracyPct: 100 });
  check('perfect split records 100.0', a3.accuracy_pct === 100 && a3.best_accuracy_pct === 100, JSON.stringify(a3));
  const g = await pool.query(`SELECT cake_id, target_n, actual_n, accuracy_pct FROM cake_gallery WHERE browser_token = 'tok-c' ORDER BY id`);
  check('cake_gallery rows keep target_n / actual_n / accuracy_pct', g.rows.length === 3 && g.rows[0].target_n === 4 && g.rows[0].actual_n === 4 && g.rows[0].accuracy_pct === 96.4 && g.rows[1].actual_n === 5 && g.rows[2].accuracy_pct === 100, JSON.stringify(g.rows));
  const st2 = await getStats(pool);
  check('stats expose avgAccuracy & bestAccuracy', st2.bestAccuracy === 100 && Math.abs(st2.avgAccuracy - (96.4 + 72.8 + 100) / 3) < 0.11, JSON.stringify({ avg: st2.avgAccuracy, best: st2.bestAccuracy }));
  check('legacy totals unchanged by new rows', st2.cakes_finished === 6 && st2.pieces_plated === 36, JSON.stringify({ c: st2.cakes_finished, p: st2.pieces_plated }));

  const s = await pool.query(`SELECT browser_token, cakes_finished, pieces_plated, favorite_cake_id FROM cake_sessions WHERE browser_token = 'tok-a'`);
  check('per-browser session accumulates (tok-a: 2 cakes, 14 pieces)', s.rows[0].cakes_finished === 2 && s.rows[0].pieces_plated === 14, JSON.stringify(s.rows[0]));
  check('tok-a favorite tracks most-finished cake', s.rows[0].favorite_cake_id === 'choco-ganache' || s.rows[0].favorite_cake_id === 'strawberry-fresh-cream');

  const cnt = await pool.query(`SELECT COUNT(*)::int AS n FROM cake_gallery`);
  check('gallery logged all 6 finishes', cnt.rows[0].n === 6);

  // ---- lossless migration on an existing v1.1.0-shaped schema
  poolOld = await makePool({ connectionString: url, driver, schema: schemaOld });
  await poolOld.query(`
    CREATE TABLE cake_sessions (
      id SERIAL PRIMARY KEY, browser_token TEXT UNIQUE NOT NULL, cakes_finished INTEGER NOT NULL DEFAULT 0,
      pieces_plated INTEGER NOT NULL DEFAULT 0, pieces_spilled INTEGER NOT NULL DEFAULT 0, pieces_broken INTEGER NOT NULL DEFAULT 0,
      favorite_cake_id TEXT, favorite_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE cake_gallery (
      id SERIAL PRIMARY KEY, browser_token TEXT, cake_id TEXT NOT NULL,
      slice_count INTEGER NOT NULL DEFAULT 0, spilled_count INTEGER NOT NULL DEFAULT 0, broken_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO cake_sessions (browser_token, cakes_finished, pieces_plated) VALUES ('legacy', 7, 33);
    INSERT INTO cake_gallery (browser_token, cake_id, slice_count) VALUES ('legacy', 'strawberry-fresh-cream', 6);
  `);
  await initDb(poolOld);
  const colsG = (await poolOld.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'cake_gallery'`, [schemaOld])).rows.map((x) => x.column_name);
  const colsS = (await poolOld.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'cake_sessions'`, [schemaOld])).rows.map((x) => x.column_name);
  check('migration added accuracy columns to old cake_gallery', ['target_n', 'actual_n', 'accuracy_pct'].every((c) => colsG.includes(c)), colsG.join(','));
  check('migration added accuracy columns to old cake_sessions', ['target_n', 'actual_n', 'accuracy_pct', 'best_accuracy_pct'].every((c) => colsS.includes(c)), colsS.join(','));
  const legacyS = await poolOld.query(`SELECT cakes_finished, pieces_plated, accuracy_pct FROM cake_sessions WHERE browser_token = 'legacy'`);
  const legacyG = await poolOld.query(`SELECT cake_id, slice_count FROM cake_gallery WHERE browser_token = 'legacy'`);
  check('old rows preserved untouched (7 cakes, 33 pieces, NULL accuracy)', legacyS.rows[0].cakes_finished === 7 && legacyS.rows[0].pieces_plated === 33 && legacyS.rows[0].accuracy_pct === null && legacyG.rows[0].slice_count === 6, JSON.stringify([legacyS.rows[0], legacyG.rows[0]]));
  const lm = await recordFinish(poolOld, { token: 'legacy', cakeId: 'choco-ganache', pieces: 4, spilled: 0, broken: 0, targetN: 4, actualN: 4, accuracyPct: 100 });
  check('post-migration finish accumulates onto the legacy row', lm.cakes_finished === 8 && lm.pieces_plated === 37 && lm.best_accuracy_pct === 100, JSON.stringify(lm));
} catch (e) {
  fail++; console.log('  ✗ DB error: ' + (e && e.message));
} finally {
  await dropSchema(pool, schema);
  if (poolOld) { try { await dropSchema(poolOld, schemaOld); } catch (_) {} }
  try { await Promise.race([pool.end(), new Promise((r) => setTimeout(r, 1500))]); } catch (_) {}
  if (poolOld) { try { await Promise.race([poolOld.end(), new Promise((r) => setTimeout(r, 1500))]); } catch (_) {} }
  // verify the isolated schemas are gone
  try {
    const { makePool: mp } = await import('../lib/db.js');
    const chk = await mp({ connectionString: url, driver });
    const left = await chk.query(`SELECT COUNT(*)::int AS n FROM information_schema.schemata WHERE schema_name IN ($1, $2)`, [schema, schemaOld]);
    check('isolated test schemas dropped afterwards', left.rows[0].n === 0);
    await Promise.race([chk.end(), new Promise((r) => setTimeout(r, 800))]);
  } catch (e) { console.log('  (cleanup check skipped: ' + (e && e.message) + ')'); }
}
console.log(`\n==== NEON DB RESULT: ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
