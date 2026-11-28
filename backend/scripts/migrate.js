#!/usr/bin/env node
// Applies database/migrations/*.sql in filename order, once each.
//
//   npm run migrate        -> DATABASE_URL
//   npm run migrate:test   -> TEST_DATABASE_URL
//
// Each file runs inside its own transaction: if any statement fails,
// that whole file is rolled back and the run stops.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const { createPool } = require('../src/config/database');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'database', 'migrations');
// Any constant number; stops two deploys from migrating at the same time.
const ADVISORY_LOCK_ID = 727001;

// The lock above is a SESSION-level advisory lock: it belongs to one database connection.
// Neon's pooled address ("-pooler" in the host name) goes through PgBouncer in transaction
// mode, which hands each statement to whichever server connection is free and does not
// support session-level advisory locks (Neon docs, read 2026-11-28). The lock could then be
// taken on one connection and "released" on another, and the next deploy would wait forever.
// So migrations insist on the DIRECT address.
function assertDirectConnection(connectionString) {
  let host = '';
  try {
    host = new URL(connectionString).hostname;
  } catch {
    return; // not a URL we can read; createPool/pg report a clear error themselves
  }
  if (host.includes('-pooler.')) {
    throw new Error(
      'DATABASE_URL is a pooled ("-pooler") address. Migrations need the DIRECT connection string '
        + '(Neon: Connect -> turn "Connection pooling" off).',
    );
  }
}

async function migrate({ connectionString, ssl, log = console.log }) {
  assertDirectConnection(connectionString);
  const pool = createPool({ connectionString, ssl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    VARCHAR(255) PRIMARY KEY,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query('SELECT filename FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.filename));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`applied  ${file}`);
        count += 1;
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err.message}`);
      }
    }
    log(count === 0 ? 'Database is up to date.' : `${count} migration(s) applied.`);
    return count;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]).catch(() => {});
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  const useTestDb = process.argv.includes('--test');
  const connectionString = useTestDb ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
  migrate({ connectionString, ssl: process.env.DATABASE_SSL === 'true' }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { migrate, assertDirectConnection };
