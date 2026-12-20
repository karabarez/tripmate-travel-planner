// Database access. Two modes, same SQL:
//  - DATABASE_URL set   -> real Postgres via node-postgres (production / Docker).
//  - DATABASE_URL unset -> embedded Postgres (PGlite, Postgres compiled to WASM) stored in
//                          server/.data, schema created on first start. No install needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = process.env.MIGRATIONS_DIR ?? path.join(here, '../../../db');

/**
 * Applies db/NNN_*.sql files that haven't run yet, in order, each in its own transaction.
 * Databases created before migrations were tracked already have 001 (they have a users table).
 */
async function migrate({ exec, query: q }) {
  await q('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await q('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  if (!done.has(files[0]) && (await q("SELECT to_regclass('public.users') AS t")).rows[0].t) {
    await q('INSERT INTO schema_migrations (name) VALUES ($1)', [files[0]]);
    done.add(files[0]);
  }
  for (const f of files.filter((x) => !done.has(x))) {
    const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    await exec(`BEGIN;\n${sql}\nINSERT INTO schema_migrations (name) VALUES ('${f}');\nCOMMIT;`);
    console.log(`database: applied ${f}`);
  }
}

let query;
let tx;
// Waits until every write is on disk (embedded mode). Call before the process exits.
let flush = async () => {};
export let dbMode;

if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  // Keep DATE columns as 'YYYY-MM-DD' strings: converting to JS Date shifts them by the server TZ.
  pg.types.setTypeParser(1082, (v) => v);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  dbMode = 'postgres';
  await migrate({ exec: (sql) => pool.query(sql), query: (t, p) => pool.query(t, p) });
  query = (text, params) => pool.query(text, params);
  tx = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  };
} else {
  // Runs in memory and is snapshotted to ONE compressed file. PGlite's own on-disk mode writes
  // ~1000 small files, which takes about a minute to open on Windows; one file loads in seconds.
  const { PGlite } = await import('@electric-sql/pglite');
  const dataDir = process.env.PGLITE_DATA_DIR ?? path.join(here, '../../.data');
  const snapshot = path.join(dataDir, 'tripmate.tgz');
  const persist = process.env.PGLITE_PERSIST !== 'off';
  const opts = { parsers: { 1082: (v) => v } };
  if (persist && fs.existsSync(snapshot)) opts.loadDataDir = new Blob([fs.readFileSync(snapshot)]);
  const db = new PGlite(opts);

  // pgvector isn't bundled with PGlite: embeddings are stored as real[] and compared in the
  // AI service instead of with the <=> operator.
  await migrate({
    exec: (sql) => db.exec(sql
      .replace(/^CREATE EXTENSION.*$/gm, '')
      .replace(/vector\(384\)/g, 'real[]')
      .replace(/^CREATE INDEX document_chunks_embedding.*$/m, '')),
    query: (t, p) => db.query(t, p),
  });

  // Save a snapshot shortly after writes go quiet. Atomic: write temp, then rename.
  // flush() saves anything pending right away; the API calls it before it exits.
  let timer = null;
  let saving = Promise.resolve();
  const save = () => {
    saving = saving.then(async () => {
      const blob = await db.dumpDataDir('gzip');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(`${snapshot}.tmp`, Buffer.from(await blob.arrayBuffer()));
      fs.renameSync(`${snapshot}.tmp`, snapshot);
    }).catch((err) => console.error('Could not save embedded database:', err.message));
  };
  const dirty = () => {
    if (!persist) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; save(); }, 300);
  };
  flush = async () => {
    if (timer) { clearTimeout(timer); timer = null; save(); }
    await saving;
  };
  if (persist && !opts.loadDataDir) dirty();

  dbMode = persist ? 'embedded, saved to server/.data' : 'embedded, in-memory';
  query = async (text, params) => {
    const r = await db.query(text, params);
    if (!/^\s*SELECT/i.test(text)) dirty();
    return r;
  };
  tx = async (fn) => {
    const r = await db.transaction((t) => fn(t));
    dirty();
    return r;
  };
}

export { query, tx, flush };

export function logActivity(db, tripId, userId, action, detail = {}) {
  return db.query(
    'INSERT INTO activity_log (trip_id, user_id, action, detail) VALUES ($1, $2, $3, $4)',
    [tripId, userId, action, detail],
  );
}
