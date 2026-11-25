// Phase 2 — database schema tests.
// Each test tries to break a rule and checks that PostgreSQL itself refuses.
// Runs against TEST_DATABASE_URL, which is wiped and re-migrated first.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
const { createPool } = require('../../src/config/database');
const { resetTestDb } = require('../../scripts/reset-test-db');

let pool;

// Postgres error codes: https://www.postgresql.org/docs/current/errcodes-appendix.html
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';

async function expectPgError(promise, code, constraint) {
  await expect(promise).rejects.toMatchObject(constraint ? { code, constraint } : { code });
}

async function createUser(email = `u${Date.now()}${Math.random().toString(16).slice(2)}@test.dev`) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, full_name, password_hash) VALUES ($1, 'Test User', 'x') RETURNING id`,
    [email],
  );
  return u.id;
}

async function createAccount(userId, { name = 'Cash', currency = 'UZS', opening = '0' } = {}) {
  const { rows: [a] } = await pool.query(
    `INSERT INTO accounts (user_id, name, type, currency, opening_balance)
     VALUES ($1, $2, 'cash', $3, $4) RETURNING id`,
    [userId, name, currency, opening],
  );
  return a.id;
}

async function createCategory(userId, { name = 'Food', type = 'expense' } = {}) {
  const { rows: [c] } = await pool.query(
    'INSERT INTO categories (user_id, name, type) VALUES ($1, $2, $3) RETURNING id',
    [userId, name, type],
  );
  return c.id;
}

function insertTransaction({ userId, accountId, categoryId, type = 'expense', amount = '100.00', date = '2026-11-01' }) {
  return pool.query(
    `INSERT INTO transactions (user_id, account_id, category_id, type, amount, occurred_on)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, accountId, categoryId, type, amount, date],
  );
}

beforeAll(async () => {
  await resetTestDb();
  pool = createPool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
});

afterAll(async () => {
  await pool.end();
});

describe('users', () => {
  test('DB-S01 duplicate email is rejected', async () => {
    await createUser('same@test.dev');
    await expectPgError(createUser('same@test.dev'), UNIQUE_VIOLATION, 'users_email_key');
  });

  test('DB-S02 upper-case email is rejected (app must normalise first)', async () => {
    await expectPgError(createUser('Mixed@Test.dev'), CHECK_VIOLATION, 'users_email_lowercase_chk');
  });

  test('DB-S03 invalid currency code is rejected', async () => {
    await expectPgError(
      pool.query(`INSERT INTO users (email, full_name, password_hash, base_currency) VALUES ('c@test.dev','A','x','usd')`),
      CHECK_VIOLATION, 'users_base_currency_chk',
    );
  });

  test('DB-S04 missing password hash is rejected', async () => {
    await expectPgError(
      pool.query(`INSERT INTO users (email, full_name) VALUES ('n@test.dev','A')`),
      NOT_NULL_VIOLATION,
    );
  });
});

describe('accounts', () => {
  test('DB-S05 same account name twice for one user (case-insensitive) is rejected', async () => {
    const u = await createUser();
    await createAccount(u, { name: 'Cash' });
    await expectPgError(createAccount(u, { name: 'cash' }), UNIQUE_VIOLATION, 'accounts_user_name_uq');
  });

  test('DB-S06 two users may both have an account called "Cash"', async () => {
    const a = await createUser();
    const b = await createUser();
    await createAccount(a, { name: 'Cash' });
    await expect(createAccount(b, { name: 'Cash' })).resolves.toBeDefined();
  });
});

describe('transactions', () => {
  test('DB-S07 zero and negative amounts are rejected', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await expectPgError(insertTransaction({ userId: u, accountId: acc, categoryId: cat, amount: '0' }), CHECK_VIOLATION, 'transactions_amount_chk');
    await expectPgError(insertTransaction({ userId: u, accountId: acc, categoryId: cat, amount: '-5' }), CHECK_VIOLATION, 'transactions_amount_chk');
  });

  test('DB-S08 date before 2000-01-01 is rejected', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await expectPgError(insertTransaction({ userId: u, accountId: acc, categoryId: cat, date: '1999-12-31' }), CHECK_VIOLATION, 'transactions_date_min_chk');
  });

  test('DB-S09 impossible date (Feb 30) is rejected', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await expectPgError(insertTransaction({ userId: u, accountId: acc, categoryId: cat, date: '2026-02-30' }), '22008');
  });

  test("DB-S10 cannot attach a transaction to ANOTHER user's account", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const aliceAccount = await createAccount(alice);
    const bobCategory = await createCategory(bob);
    await expectPgError(
      insertTransaction({ userId: bob, accountId: aliceAccount, categoryId: bobCategory }),
      FOREIGN_KEY_VIOLATION, 'transactions_account_fk',
    );
  });

  test("DB-S11 cannot use ANOTHER user's category", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const bobAccount = await createAccount(bob);
    const aliceCategory = await createCategory(alice);
    await expectPgError(
      insertTransaction({ userId: bob, accountId: bobAccount, categoryId: aliceCategory }),
      FOREIGN_KEY_VIOLATION, 'transactions_category_fk',
    );
  });

  test('DB-S12 transaction type must match category type (no "Salary" expense)', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const salary = await createCategory(u, { name: 'Salary', type: 'income' });
    await expectPgError(
      insertTransaction({ userId: u, accountId: acc, categoryId: salary, type: 'expense' }),
      FOREIGN_KEY_VIOLATION, 'transactions_category_fk',
    );
  });

  test('DB-S13 amounts are stored exactly (0.10 + 0.20 = 0.30)', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u, { name: 'Gift', type: 'income' });
    await insertTransaction({ userId: u, accountId: acc, categoryId: cat, type: 'income', amount: '0.10' });
    await insertTransaction({ userId: u, accountId: acc, categoryId: cat, type: 'income', amount: '0.20' });
    const { rows: [r] } = await pool.query('SELECT SUM(amount) AS total FROM transactions WHERE account_id = $1', [acc]);
    expect(r.total).toBe('0.30'); // pg returns NUMERIC as a string — no float rounding
  });
});

describe('balances (account_balances view)', () => {
  test('DB-S14 balance = opening + income - expense; empty account shows opening balance', async () => {
    const u = await createUser();
    const acc = await createAccount(u, { name: 'Card', opening: '1000.00' });
    const empty = await createAccount(u, { name: 'Empty', opening: '250.50' });
    const inc = await createCategory(u, { name: 'Salary', type: 'income' });
    const exp = await createCategory(u, { name: 'Food', type: 'expense' });
    await insertTransaction({ userId: u, accountId: acc, categoryId: inc, type: 'income', amount: '500.25' });
    await insertTransaction({ userId: u, accountId: acc, categoryId: exp, type: 'expense', amount: '200.10' });
    await insertTransaction({ userId: u, accountId: acc, categoryId: exp, type: 'expense', amount: '0.15' });

    const { rows } = await pool.query(
      'SELECT account_id, balance, transaction_count FROM account_balances WHERE user_id = $1 ORDER BY account_id', [u],
    );
    expect(rows).toEqual([
      { account_id: String(acc), balance: '1300.00', transaction_count: '3' },
      { account_id: String(empty), balance: '250.50', transaction_count: '0' },
    ]);
  });
});

describe('budgets', () => {
  test('DB-S15 month must be the first day of the month', async () => {
    const u = await createUser();
    const cat = await createCategory(u);
    await expectPgError(
      pool.query(`INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-15','100','UZS')`, [u, cat]),
      CHECK_VIOLATION, 'budgets_month_first_day',
    );
  });

  test('DB-S16 only one budget per category per month', async () => {
    const u = await createUser();
    const cat = await createCategory(u);
    const sql = `INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-01','100','UZS')`;
    await pool.query(sql, [u, cat]);
    await expectPgError(pool.query(sql, [u, cat]), UNIQUE_VIOLATION, 'budgets_user_category_month_key');
  });

  test('DB-S17 budget on an INCOME category is rejected', async () => {
    const u = await createUser();
    const income = await createCategory(u, { name: 'Salary', type: 'income' });
    await expectPgError(
      pool.query(`INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-01','100','UZS')`, [u, income]),
      FOREIGN_KEY_VIOLATION, 'budgets_category_fk',
    );
  });

  test('DB-S18 zero budget limit is rejected', async () => {
    const u = await createUser();
    const cat = await createCategory(u);
    await expectPgError(
      pool.query(`INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-01','0','UZS')`, [u, cat]),
      CHECK_VIOLATION, 'budgets_limit_positive',
    );
  });
});

describe('deletion behaviour', () => {
  test('DB-S19 account with transactions cannot be deleted', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await insertTransaction({ userId: u, accountId: acc, categoryId: cat });
    await expectPgError(pool.query('DELETE FROM accounts WHERE id = $1', [acc]), FOREIGN_KEY_VIOLATION, 'transactions_account_fk');
  });

  test('DB-S20 category used by transactions cannot be deleted', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await insertTransaction({ userId: u, accountId: acc, categoryId: cat });
    await expectPgError(pool.query('DELETE FROM categories WHERE id = $1', [cat]), FOREIGN_KEY_VIOLATION, 'transactions_category_fk');
  });

  test('DB-S21 deleting an unused category also deletes its budgets', async () => {
    const u = await createUser();
    const cat = await createCategory(u);
    await pool.query(`INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-01','100','UZS')`, [u, cat]);
    await pool.query('DELETE FROM categories WHERE id = $1', [cat]);
    const { rows } = await pool.query('SELECT 1 FROM budgets WHERE category_id = $1', [cat]);
    expect(rows).toHaveLength(0);
  });

  test('DB-S22 deleting a user removes all their data but keeps audit rows (user_id set NULL)', async () => {
    const u = await createUser();
    const acc = await createAccount(u);
    const cat = await createCategory(u);
    await insertTransaction({ userId: u, accountId: acc, categoryId: cat });
    await pool.query(`INSERT INTO budgets (user_id, category_id, month, amount_limit, currency) VALUES ($1,$2,'2026-12-01','100','UZS')`, [u, cat]);
    const { rows: [log] } = await pool.query(`INSERT INTO audit_logs (user_id, action) VALUES ($1, 'auth.login_success') RETURNING id`, [u]);

    await pool.query('DELETE FROM users WHERE id = $1', [u]);

    for (const table of ['accounts', 'categories', 'transactions', 'budgets']) {
      const { rows } = await pool.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [u]);
      expect(rows).toHaveLength(0);
    }
    const { rows: [kept] } = await pool.query('SELECT user_id FROM audit_logs WHERE id = $1', [log.id]);
    expect(kept.user_id).toBeNull();
  });
});

describe('misc', () => {
  test('DB-S23 unknown audit action is rejected', async () => {
    await expectPgError(pool.query(`INSERT INTO audit_logs (action) VALUES ('hacked')`), CHECK_VIOLATION, 'audit_logs_action_chk');
  });

  test('DB-S24 updated_at changes automatically on UPDATE', async () => {
    const u = await createUser();
    const { rows: [before] } = await pool.query('SELECT updated_at FROM users WHERE id = $1', [u]);
    await new Promise((r) => setTimeout(r, 20));
    await pool.query(`UPDATE users SET full_name = 'Renamed' WHERE id = $1`, [u]);
    const { rows: [after] } = await pool.query('SELECT updated_at FROM users WHERE id = $1', [u]);
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());
  });
});

// Phase 7 additions: requirements that had no automated test yet (DB-04, DB-05).
// DB-S27 (withTransaction, DB-10) lives in withTransaction.test.js: it needs src/config/db.js,
// which installs GLOBAL pg type parsers (BIGINT -> number) that would change the results
// of the other tests in this file (DB-S14 expects the raw driver strings).
describe('indexes and migrations', () => {
  test('DB-S25 the indexes behind the main queries exist', async () => {
    const { rows } = await pool.query(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`);
    const names = rows.map((r) => r.indexname);
    expect(names).toEqual(expect.arrayContaining([
      'accounts_user_name_uq', 'categories_user_name_type_uq',
      'transactions_user_date_idx', 'transactions_account_idx', 'transactions_category_idx',
      'budgets_category_idx', 'audit_logs_user_created_idx', 'session_expire_idx',
    ]));
  });

  test('DB-S26 running the migrations again applies nothing (safe on every deploy)', async () => {
    const { migrate } = require('../../scripts/migrate');
    const applied = await migrate({ connectionString: process.env.TEST_DATABASE_URL, ssl: false, log: () => {} });
    expect(applied).toBe(0);
    const files = require('node:fs').readdirSync(path.join(__dirname, '..', '..', '..', 'database', 'migrations'))
      .filter((f) => f.endsWith('.sql'));
    const { rows: [{ count }] } = await pool.query('SELECT COUNT(*)::int AS count FROM schema_migrations');
    expect(count).toBe(files.length);
  });
});
