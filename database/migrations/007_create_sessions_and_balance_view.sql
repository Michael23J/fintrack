-- 007: login sessions table (format required by connect-pg-simple) + balance view

-- Each row = one logged-in browser. The cookie holds only "sid"; the data stays here.
CREATE TABLE "session" (
  sid     VARCHAR      NOT NULL PRIMARY KEY,
  sess    JSON         NOT NULL,
  expire  TIMESTAMP(6) NOT NULL
);
-- Lets the store delete expired sessions efficiently.
CREATE INDEX session_expire_idx ON "session" (expire);

-- Balance is calculated, never stored (ADR-006):
--   balance = opening_balance + SUM(income) - SUM(expense)
-- LEFT JOIN keeps accounts that have no transactions yet (balance = opening balance).
CREATE VIEW account_balances AS
SELECT
  a.id   AS account_id,
  a.user_id,
  a.currency,
  a.opening_balance
    + COALESCE(SUM(CASE WHEN t.type = 'income'  THEN t.amount END), 0)
    - COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount END), 0) AS balance,
  COUNT(t.id) AS transaction_count
FROM accounts a
LEFT JOIN transactions t ON t.account_id = a.id
GROUP BY a.id;
