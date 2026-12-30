// Neon Postgres integration test on an ISOLATED schema (created then dropped; production tables untouched).
// Run: CAKE_NEON_DATABASE_URL=... node test/db-neon.mjs   (sandbox: DB_DRIVER=neon)
import { makePool, initDb, recordFinish, getStats, dropSchema } from '../lib/db.js';

const url = process.env.CAKE_NEON_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error('CAKE_NEON_DATABASE_URL not set'); process.exit(1); }
const schema = 'cake3d_test_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4);
let pass = 0, fail = 0;
function check(name, cond, extra = '') { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); } }

const pool = await makePool({ connectionString: url, schema });
try {
  await initDb(pool);
  const t = await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1`, [schema]);
  const names = t.rows.map((r) => r.table_name);
  check('isolated schema has cake_sessions & cake_gallery', names.includes('cake_sessions') && names.includes('cake_gallery'), names.join(','));

  await recordFinish(pool, { token: 'tok-a', cakeId: 'strawberry-fresh-cream', pieces: 8, spilled: 1, broken: 2 });
  await recordFinish(pool, { token: 'tok-a', cakeId: 'choco-ganache', pieces: 6, spilled: 0, broken: 0 });
  const r = await recordFinish(pool, { token: 'tok-b', cakeId: 'strawberry-fresh-cream', pieces: 10, spilled: 3, broken: 1 });
  check('recordFinish returns updated session counters', r.cakes_finished === 1 && r.pieces_plated === 10 && r.pieces_spilled === 3 && r.pieces_broken === 1);

  const st = await getStats(pool);
  check('stats aggregate totals across sessions', st.cakes_finished === 3 && st.pieces_plated === 24 && st.pieces_spilled === 4 && st.pieces_broken === 3 && st.sessions === 2, JSON.stringify(st));
  check('stats top cake ranking', st.topCakes[0].cake_id === 'strawberry-fresh-cream' && st.topCakes[0].finished === 2, JSON.stringify(st.topCakes));

  const s = await pool.query(`SELECT browser_token, cakes_finished, pieces_plated, favorite_cake_id FROM cake_sessions WHERE browser_token = 'tok-a'`);
  check('per-browser session accumulates (tok-a: 2 cakes, 14 pieces)', s.rows[0].cakes_finished === 2 && s.rows[0].pieces_plated === 14, JSON.stringify(s.rows[0]));
  check('tok-a favorite tracks most-finished cake', s.rows[0].favorite_cake_id === 'choco-ganache' || s.rows[0].favorite_cake_id === 'strawberry-fresh-cream');

  const g = await pool.query(`SELECT COUNT(*)::int AS n FROM cake_gallery`);
  check('gallery logged all 3 finishes', g.rows[0].n === 3);
} catch (e) {
  fail++; console.log('  ✗ DB error: ' + (e && e.message));
} finally {
  await dropSchema(pool, schema);
  try { await Promise.race([pool.end(), new Promise((r) => setTimeout(r, 1500))]); } catch (_) {}
  // verify the isolated schema is gone
  try {
    const { makePool: mp } = await import('../lib/db.js');
    const chk = await mp({ connectionString: url, driver: process.env.DB_DRIVER || 'pg' });
    const left = await chk.query(`SELECT COUNT(*)::int AS n FROM information_schema.schemata WHERE schema_name = $1`, [schema]);
    check('isolated test schema dropped afterwards', left.rows[0].n === 0);
    await Promise.race([chk.end(), new Promise((r) => setTimeout(r, 800))]);
  } catch (e) { console.log('  (cleanup check skipped: ' + (e && e.message) + ')'); }
}
console.log(`\n==== NEON DB RESULT: ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
