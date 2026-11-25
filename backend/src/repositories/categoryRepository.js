const { pool } = require('../config/db');

function toCategory(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    ...(row.transaction_count !== undefined && { transactionCount: row.transaction_count }),
    createdAt: row.created_at,
  };
}

async function list(userId, { type } = {}, db = pool) {
  const { rows } = await db.query(
    `SELECT c.id, c.name, c.type, c.created_at,
            (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS transaction_count
     FROM categories c
     WHERE c.user_id = $1 AND ($2::text IS NULL OR c.type = $2)
     ORDER BY c.type, lower(c.name)`,
    [userId, type ?? null],
  );
  return rows.map(toCategory);
}

// Every lookup includes user_id: a category that exists but belongs to someone
// else is simply "not found" for this user.
async function findById(userId, categoryId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, name, type, created_at FROM categories WHERE id = $1 AND user_id = $2',
    [categoryId, userId],
  );
  return toCategory(rows[0]);
}

async function create(userId, { name, type }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO categories (user_id, name, type) VALUES ($1, $2, $3)
     RETURNING id, name, type, created_at`,
    [userId, name, type],
  );
  return toCategory(rows[0]);
}

// One INSERT for all default categories (used at registration).
async function createMany(userId, categories, db = pool) {
  const values = [];
  const placeholders = categories.map((c, i) => {
    values.push(c.name, c.type);
    return `($1, $${i * 2 + 2}, $${i * 2 + 3})`;
  });
  await db.query(
    `INSERT INTO categories (user_id, name, type) VALUES ${placeholders.join(', ')}`,
    [userId, ...values],
  );
}

async function rename(userId, categoryId, name, db = pool) {
  const { rows } = await db.query(
    `UPDATE categories SET name = $3 WHERE id = $1 AND user_id = $2
     RETURNING id, name, type, created_at`,
    [categoryId, userId, name],
  );
  return toCategory(rows[0]);
}

async function remove(userId, categoryId, db = pool) {
  const { rowCount } = await db.query('DELETE FROM categories WHERE id = $1 AND user_id = $2', [categoryId, userId]);
  return rowCount > 0;
}

module.exports = { list, findById, create, createMany, rename, remove };
