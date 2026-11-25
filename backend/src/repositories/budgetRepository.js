const { pool } = require('../config/db');

function toBudget(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: { id: row.category_id, name: row.category_name },
    month: row.month.slice(0, 7), // '2026-12-01' -> '2026-12'
    currency: row.currency,
    amountLimit: row.amount_limit,
    spent: row.spent,
    remaining: row.remaining,
    percentUsed: Number(row.percent_used),
    createdAt: row.created_at,
  };
}

// Spending = expenses in the budget's category, month and currency (ADR-007).
// All arithmetic is done by PostgreSQL in NUMERIC — exact, no floats.
// Half-open date range: >= first day AND < first day of next month.
const SELECT_WITH_SPENDING = `
  SELECT b.id, b.category_id, c.name AS category_name, b.month, b.currency,
         b.amount_limit, b.created_at,
         s.spent,
         b.amount_limit - s.spent AS remaining,
         ROUND(s.spent * 100 / b.amount_limit, 1) AS percent_used
  FROM budgets b
  JOIN categories c ON c.id = b.category_id
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(t.amount), 0)::numeric(20,2) AS spent
    FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    WHERE t.user_id = b.user_id
      AND t.category_id = b.category_id
      AND t.type = 'expense'
      AND a.currency = b.currency
      AND t.occurred_on >= b.month
      AND t.occurred_on < b.month + INTERVAL '1 month'
  ) s`;

async function listForMonth(userId, monthStart, db = pool) {
  const { rows } = await db.query(
    `${SELECT_WITH_SPENDING} WHERE b.user_id = $1 AND b.month = $2 ORDER BY lower(c.name)`,
    [userId, monthStart],
  );
  return rows.map(toBudget);
}

async function findById(userId, budgetId, db = pool) {
  const { rows } = await db.query(`${SELECT_WITH_SPENDING} WHERE b.id = $1 AND b.user_id = $2`, [budgetId, userId]);
  return toBudget(rows[0]);
}

async function create(userId, { categoryId, month, amountLimit, currency }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO budgets (user_id, category_id, month, amount_limit, currency)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [userId, categoryId, month, amountLimit, currency],
  );
  return findById(userId, rows[0].id, db);
}

async function updateLimit(userId, budgetId, amountLimit, db = pool) {
  const { rowCount } = await db.query(
    'UPDATE budgets SET amount_limit = $3 WHERE id = $1 AND user_id = $2',
    [budgetId, userId, amountLimit],
  );
  return rowCount === 0 ? null : findById(userId, budgetId, db);
}

async function remove(userId, budgetId, db = pool) {
  const { rowCount } = await db.query('DELETE FROM budgets WHERE id = $1 AND user_id = $2', [budgetId, userId]);
  return rowCount > 0;
}

module.exports = { listForMonth, findById, create, updateLimit, remove };
