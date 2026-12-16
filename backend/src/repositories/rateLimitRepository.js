// SQL for the rate-limit counters (table rate_limit_hits, migration 008).
const { pool } = require('../config/db');

function toInfo(row) {
  return row ? { totalHits: row.hits, resetTime: row.reset_at } : undefined;
}

// Adds one hit in ONE statement, so two requests at the same moment (even on two app
// instances) can never both read the old count: PostgreSQL locks the row for the update.
// A window that has already ended starts again at 1 with a new end time.
async function increment(key, windowMs, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO rate_limit_hits (key, hits, reset_at)
     VALUES ($1, 1, now() + $2::int * interval '1 millisecond')
     ON CONFLICT (key) DO UPDATE SET
       hits     = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END,
       reset_at = CASE WHEN rate_limit_hits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limit_hits.reset_at END
     RETURNING hits, reset_at`,
    [key, windowMs],
  );
  return toInfo(rows[0]);
}

// Takes one hit back (express-rate-limit does this for a successful login, so only failed
// logins count). Never below 0, and never in a window that has already ended.
async function decrement(key, db = pool) {
  await db.query(
    'UPDATE rate_limit_hits SET hits = hits - 1 WHERE key = $1 AND hits > 0 AND reset_at > now()',
    [key],
  );
}

async function find(key, db = pool) {
  const { rows } = await db.query('SELECT hits, reset_at FROM rate_limit_hits WHERE key = $1 AND reset_at > now()', [key]);
  return toInfo(rows[0]);
}

async function remove(key, db = pool) {
  await db.query('DELETE FROM rate_limit_hits WHERE key = $1', [key]);
}

async function deleteExpired(db = pool) {
  const { rowCount } = await db.query('DELETE FROM rate_limit_hits WHERE reset_at <= now()');
  return rowCount;
}

module.exports = {
  increment, decrement, find, remove, deleteExpired,
};
