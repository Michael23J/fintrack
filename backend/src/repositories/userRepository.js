// SQL for the users table. Repositories only talk to the database:
// no HTTP, no business rules. Every function accepts an optional `db`
// (the pool, or a client inside withTransaction).
const { pool } = require('../config/db');
const { buildUpdateSet } = require('../utils/sql');

// Never include password_hash in objects that leave this layer, except via findAuthByEmail/ById.
function toUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    baseCurrency: row.base_currency,
    createdAt: row.created_at,
  };
}

const PUBLIC_COLUMNS = 'id, email, full_name, base_currency, created_at';

async function findById(userId, db = pool) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [userId]);
  return toUser(rows[0]);
}

// Returns { user, passwordHash } for login/password checks.
async function findAuthByEmail(email, db = pool) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE email = $1`, [email]);
  return rows[0] ? { user: toUser(rows[0]), passwordHash: rows[0].password_hash } : null;
}

async function findPasswordHashById(userId, db = pool) {
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  return rows[0] ? rows[0].password_hash : null;
}

async function create({ email, fullName, passwordHash, baseCurrency }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO users (email, full_name, password_hash, base_currency)
     VALUES ($1, $2, $3, COALESCE($4, 'UZS'))
     RETURNING ${PUBLIC_COLUMNS}`,
    [email, fullName, passwordHash, baseCurrency ?? null],
  );
  return toUser(rows[0]);
}

async function update(userId, changes, db = pool) {
  const { setClause, values } = buildUpdateSet(changes, { fullName: 'full_name', baseCurrency: 'base_currency' }, 2);
  if (!setClause) return findById(userId, db);
  const { rows } = await db.query(
    `UPDATE users SET ${setClause} WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [userId, ...values],
  );
  return toUser(rows[0]);
}

async function updatePasswordHash(userId, passwordHash, db = pool) {
  await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
}

async function remove(userId, db = pool) {
  const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [userId]);
  return rowCount > 0;
}

module.exports = { findById, findAuthByEmail, findPasswordHashById, create, update, updatePasswordHash, remove };
