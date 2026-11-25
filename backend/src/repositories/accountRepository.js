const { pool } = require('../config/db');
const { buildUpdateSet } = require('../utils/sql');

function toAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    currency: row.currency,
    openingBalance: row.opening_balance,
    balance: row.balance,
    transactionCount: row.transaction_count,
    archived: row.archived_at !== null,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Accounts joined with the account_balances view (balance is calculated, ADR-006).
const SELECT_WITH_BALANCE = `
  SELECT a.id, a.name, a.type, a.currency, a.opening_balance, a.archived_at,
         a.created_at, a.updated_at, b.balance, b.transaction_count
  FROM accounts a
  JOIN account_balances b ON b.account_id = a.id`;

async function list(userId, { includeArchived = false } = {}, db = pool) {
  const { rows } = await db.query(
    `${SELECT_WITH_BALANCE}
     WHERE a.user_id = $1 AND ($2::boolean OR a.archived_at IS NULL)
     ORDER BY a.archived_at NULLS FIRST, lower(a.name)`,
    [userId, includeArchived],
  );
  return rows.map(toAccount);
}

async function findById(userId, accountId, db = pool) {
  const { rows } = await db.query(
    `${SELECT_WITH_BALANCE} WHERE a.id = $1 AND a.user_id = $2`,
    [accountId, userId],
  );
  return toAccount(rows[0]);
}

async function create(userId, { name, type, currency, openingBalance }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO accounts (user_id, name, type, currency, opening_balance)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, name, type, currency, openingBalance],
  );
  return findById(userId, rows[0].id, db);
}

const UPDATABLE = {
  name: 'name', type: 'type', currency: 'currency', openingBalance: 'opening_balance', archivedAt: 'archived_at',
};

async function update(userId, accountId, changes, db = pool) {
  const { setClause, values } = buildUpdateSet(changes, UPDATABLE, 3);
  if (setClause) {
    const { rowCount } = await db.query(
      `UPDATE accounts SET ${setClause} WHERE id = $1 AND user_id = $2`,
      [accountId, userId, ...values],
    );
    if (rowCount === 0) return null;
  }
  return findById(userId, accountId, db);
}

async function remove(userId, accountId, db = pool) {
  const { rowCount } = await db.query('DELETE FROM accounts WHERE id = $1 AND user_id = $2', [accountId, userId]);
  return rowCount > 0;
}

module.exports = { list, findById, create, update, remove };
