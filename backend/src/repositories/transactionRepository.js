const { pool } = require('../config/db');
const { buildUpdateSet, escapeLike } = require('../utils/sql');

function toTransaction(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    currency: row.currency,
    occurredOn: row.occurred_on,
    description: row.description,
    account: { id: row.account_id, name: row.account_name },
    category: { id: row.category_id, name: row.category_name },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_DETAILED = `
  SELECT t.id, t.type, t.amount, t.occurred_on, t.description, t.created_at, t.updated_at,
         t.account_id, a.name AS account_name, a.currency,
         t.category_id, c.name AS category_name
  FROM transactions t
  JOIN accounts a   ON a.id = t.account_id
  JOIN categories c ON c.id = t.category_id`;

// Client sort keys -> SQL. Column names cannot be bound as $1 parameters, so only
// these fixed strings can ever appear in ORDER BY (prevents SQL injection via ?sort=).
const SORT_COLUMNS = { date: 't.occurred_on', amount: 't.amount', createdAt: 't.created_at' };

// Builds the WHERE clause for list filters. Every user-supplied value becomes a $n parameter.
function buildFilters(userId, filters) {
  const conditions = ['t.user_id = $1'];
  const params = [userId];
  const add = (sqlWithPlaceholder, value) => {
    params.push(value);
    conditions.push(sqlWithPlaceholder.replace('?', `$${params.length}`));
  };

  if (filters.type) add('t.type = ?', filters.type);
  if (filters.accountId) add('t.account_id = ?', filters.accountId);
  if (filters.categoryId) add('t.category_id = ?', filters.categoryId);
  if (filters.from) add('t.occurred_on >= ?', filters.from);
  if (filters.to) add('t.occurred_on <= ?', filters.to);
  if (filters.minAmount) add('t.amount >= ?', filters.minAmount);
  if (filters.maxAmount) add('t.amount <= ?', filters.maxAmount);
  if (filters.search) add('t.description ILIKE ?', `%${escapeLike(filters.search)}%`);

  return { where: conditions.join(' AND '), params };
}

function buildOrderBy(filters) {
  const direction = filters.order === 'asc' ? 'ASC' : 'DESC';
  return `${SORT_COLUMNS[filters.sort] || SORT_COLUMNS.date} ${direction}, t.id ${direction}`;
}

async function list(userId, filters, db = pool) {
  const { where, params } = buildFilters(userId, filters);
  const orderBy = buildOrderBy(filters);
  const offset = (filters.page - 1) * filters.limit;

  const [dataResult, countResult] = await Promise.all([
    db.query(
      `${SELECT_DETAILED} WHERE ${where} ORDER BY ${orderBy}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filters.limit, offset],
    ),
    db.query(`SELECT COUNT(*) AS total FROM transactions t WHERE ${where}`, params),
  ]);

  return { items: dataResult.rows.map(toTransaction), total: countResult.rows[0].total };
}

// All matching rows (no paging) for the CSV export, with the same filters and order as list().
// At most maxRows + 1 rows are read, so the caller can tell "too many" without loading them all.
async function listForExport(userId, filters, maxRows, db = pool) {
  const { where, params } = buildFilters(userId, filters);
  const { rows } = await db.query(
    `${SELECT_DETAILED} WHERE ${where} ORDER BY ${buildOrderBy(filters)} LIMIT $${params.length + 1}`,
    [...params, maxRows + 1],
  );
  return rows.map(toTransaction);
}

async function findById(userId, transactionId, db = pool) {
  const { rows } = await db.query(`${SELECT_DETAILED} WHERE t.id = $1 AND t.user_id = $2`, [transactionId, userId]);
  return toTransaction(rows[0]);
}

async function create(userId, { accountId, categoryId, type, amount, occurredOn, description }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO transactions (user_id, account_id, category_id, type, amount, occurred_on, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [userId, accountId, categoryId, type, amount, occurredOn, description ?? null],
  );
  return findById(userId, rows[0].id, db);
}

const UPDATABLE = {
  accountId: 'account_id', categoryId: 'category_id', type: 'type', amount: 'amount', occurredOn: 'occurred_on', description: 'description',
};

async function update(userId, transactionId, changes, db = pool) {
  const { setClause, values } = buildUpdateSet(changes, UPDATABLE, 3);
  if (setClause) {
    const { rowCount } = await db.query(
      `UPDATE transactions SET ${setClause} WHERE id = $1 AND user_id = $2`,
      [transactionId, userId, ...values],
    );
    if (rowCount === 0) return null;
  }
  return findById(userId, transactionId, db);
}

async function remove(userId, transactionId, db = pool) {
  const { rowCount } = await db.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2', [transactionId, userId]);
  return rowCount > 0;
}

module.exports = { list, listForExport, findById, create, update, remove };
