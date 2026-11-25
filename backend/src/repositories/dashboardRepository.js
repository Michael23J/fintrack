// Sums are cast to numeric(20,2) so every amount has exactly 2 decimals ("0.00", not "0").
// Read-only aggregate queries for the dashboard and analytics.
// Totals are always grouped by currency or restricted to one currency — amounts
// in different currencies are never added together (ADR-007).
const { pool } = require('../config/db');

async function balancesByCurrency(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT b.currency, SUM(b.balance)::numeric(20,2) AS total, COUNT(*) AS account_count
     FROM account_balances b
     JOIN accounts a ON a.id = b.account_id
     WHERE b.user_id = $1 AND a.archived_at IS NULL
     GROUP BY b.currency
     ORDER BY b.currency`,
    [userId],
  );
  return rows.map((r) => ({ currency: r.currency, total: r.total, accountCount: r.account_count }));
}

async function monthTotalsByCurrency(userId, monthStart, db = pool) {
  const { rows } = await db.query(
    `SELECT a.currency,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::numeric(20,2)  AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::numeric(20,2) AS expenses,
            COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0)::numeric(20,2) AS net,
            COUNT(*) AS transaction_count
     FROM transactions t
     JOIN accounts a ON a.id = t.account_id
     WHERE t.user_id = $1
       AND t.occurred_on >= $2::date
       AND t.occurred_on <  $2::date + INTERVAL '1 month'
     GROUP BY a.currency
     ORDER BY a.currency`,
    [userId, monthStart],
  );
  return rows.map((r) => ({
    currency: r.currency, income: r.income, expenses: r.expenses, net: r.net, transactionCount: r.transaction_count,
  }));
}

async function spendingByCategory(userId, monthStart, currency, db = pool) {
  const { rows } = await db.query(
    `SELECT c.id, c.name, SUM(t.amount)::numeric(20,2) AS total
     FROM transactions t
     JOIN accounts a   ON a.id = t.account_id
     JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = $1
       AND t.type = 'expense'
       AND a.currency = $3
       AND t.occurred_on >= $2::date
       AND t.occurred_on <  $2::date + INTERVAL '1 month'
     GROUP BY c.id, c.name
     ORDER BY SUM(t.amount) DESC, c.name`,
    [userId, monthStart, currency],
  );
  return rows.map((r) => ({ categoryId: r.id, name: r.name, total: r.total }));
}

// One row per month (including months with no activity, thanks to generate_series).
async function monthlyTrend(userId, firstMonth, lastMonth, currency, db = pool) {
  const { rows } = await db.query(
    `SELECT to_char(m.month_start, 'YYYY-MM') AS month,
            COALESCE(SUM(x.amount) FILTER (WHERE x.type = 'income'), 0)::numeric(20,2)  AS income,
            COALESCE(SUM(x.amount) FILTER (WHERE x.type = 'expense'), 0)::numeric(20,2) AS expenses
     FROM generate_series($2::date, $3::date, INTERVAL '1 month') AS m(month_start)
     LEFT JOIN (
       SELECT t.type, t.amount, t.occurred_on
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.user_id = $1 AND a.currency = $4
     ) x ON x.occurred_on >= m.month_start AND x.occurred_on < m.month_start + INTERVAL '1 month'
     GROUP BY m.month_start
     ORDER BY m.month_start`,
    [userId, firstMonth, lastMonth, currency],
  );
  return rows.map((r) => ({ month: r.month, income: r.income, expenses: r.expenses }));
}

module.exports = { balancesByCurrency, monthTotalsByCurrency, spendingByCategory, monthlyTrend };
