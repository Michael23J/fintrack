#!/usr/bin/env node
// Development seed: one demo user with accounts, ~6 months of transactions and budgets.
// Re-running it replaces the demo user's data. Refuses to run in production
// unless ALLOW_PRODUCTION_SEED=true (e.g. to prepare a live demo account deliberately).
//
//   npm run seed
//   Login: demo@fintrack.test / value of SEED_DEMO_PASSWORD (default DemoPass123)
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const bcrypt = require('bcrypt');
const { createPool } = require('../src/config/database');
const { DEFAULT_CATEGORIES } = require('../src/config/defaultCategories');

const DEMO_EMAIL = 'demo@fintrack.test';
const BCRYPT_COST = 12;

// Deterministic pseudo-random numbers, so every seed run produces the same data.
function makeRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

async function seed({ connectionString, ssl, password, today = new Date(), log = console.log }) {
  const pool = createPool({ connectionString, ssl, max: 1 });
  const client = await pool.connect();
  const random = makeRandom(42);
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM users WHERE email = $1', [DEMO_EMAIL]);

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const { rows: [user] } = await client.query(
      `INSERT INTO users (email, full_name, password_hash, base_currency)
       VALUES ($1, $2, $3, 'UZS') RETURNING id`,
      [DEMO_EMAIL, 'Demo User', passwordHash],
    );

    const categoryIds = {};
    for (const c of DEFAULT_CATEGORIES) {
      const { rows: [row] } = await client.query(
        'INSERT INTO categories (user_id, name, type) VALUES ($1, $2, $3) RETURNING id',
        [user.id, c.name, c.type],
      );
      categoryIds[c.name] = row.id;
    }

    const accounts = [
      { name: 'Cash', type: 'cash', currency: 'UZS', opening: '1000000.00' },
      { name: 'Uzcard', type: 'card', currency: 'UZS', opening: '2000000.00' },
      { name: 'Savings', type: 'savings', currency: 'UZS', opening: '10000000.00' },
      { name: 'USD wallet', type: 'cash', currency: 'USD', opening: '300.00' },
    ];
    const accountIds = {};
    for (const a of accounts) {
      const { rows: [row] } = await client.query(
        `INSERT INTO accounts (user_id, name, type, currency, opening_balance)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [user.id, a.name, a.type, a.currency, a.opening],
      );
      accountIds[a.name] = row.id;
    }

    // Spending pattern per month (UZS): [category, account, min, max, timesPerMonth]
    const expensePattern = [
      ['Food & groceries', 'Uzcard', 40000, 180000, 8],
      ['Food & groceries', 'Cash', 15000, 60000, 4],
      ['Transport', 'Cash', 5000, 40000, 6],
      ['Rent & housing', 'Uzcard', 2500000, 2500000, 1],
      ['Utilities', 'Uzcard', 150000, 350000, 1],
      ['Education', 'Uzcard', 100000, 400000, 1],
      ['Entertainment', 'Cash', 30000, 150000, 2],
      ['Shopping', 'Uzcard', 80000, 600000, 2],
      ['Health', 'Uzcard', 50000, 250000, 1],
    ];

    const tx = [];
    for (let m = 5; m >= 0; m -= 1) {
      const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - m, 1));
      const lastDay = m === 0
        ? today.getUTCDate()
        : new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
      const dayIn = () => {
        const d = new Date(monthStart);
        d.setUTCDate(1 + Math.floor(random() * lastDay));
        return isoDate(d);
      };

      tx.push(['Uzcard', 'Salary', 'income', '6500000.00', isoDate(monthStart), 'Monthly salary']);
      tx.push(['Cash', 'Other income', 'income', '500000.00', dayIn(), 'Tutoring (paid in cash)']);
      if (random() < 0.5) tx.push(['Uzcard', 'Freelance', 'income', (Math.round(random() * 20) * 50000 + 300000).toFixed(2), dayIn(), 'Freelance project']);
      if (random() < 0.4) tx.push(['USD wallet', 'Freelance', 'income', (Math.round(random() * 10) * 10 + 50).toFixed(2), dayIn(), 'Online gig (USD)']);

      for (const [cat, acc, min, max, times] of expensePattern) {
        for (let i = 0; i < times; i += 1) {
          const amount = Math.round((min + random() * (max - min)) / 1000) * 1000;
          tx.push([acc, cat, 'expense', amount.toFixed(2), dayIn(), null]);
        }
      }
      tx.push(['USD wallet', 'Shopping', 'expense', (Math.round(random() * 40) + 10).toFixed(2), dayIn(), 'Online subscription']);
    }

    for (const [acc, cat, type, amount, date, description] of tx) {
      await client.query(
        `INSERT INTO transactions (user_id, account_id, category_id, type, amount, occurred_on, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [user.id, accountIds[acc], categoryIds[cat], type, amount, date, description],
      );
    }

    const thisMonth = isoDate(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)));
    const budgets = [
      ['Food & groceries', '1500000.00'],
      ['Transport', '200000.00'],
      ['Entertainment', '250000.00'],
      ['Shopping', '700000.00'],
    ];
    for (const [cat, limit] of budgets) {
      await client.query(
        `INSERT INTO budgets (user_id, category_id, month, amount_limit, currency)
         VALUES ($1, $2, $3, $4, 'UZS')`,
        [user.id, categoryIds[cat], thisMonth, limit],
      );
    }

    await client.query('COMMIT');
    log(`Seeded ${DEMO_EMAIL}: ${accounts.length} accounts, ${tx.length} transactions, ${budgets.length} budgets.`);
    return { userId: user.id, transactionCount: tx.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    console.error('Refusing to seed in production. Set ALLOW_PRODUCTION_SEED=true to override deliberately.');
    process.exit(1);
  }
  seed({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true',
    password: process.env.SEED_DEMO_PASSWORD || 'DemoPass123',
  }).catch((err) => {
    console.error(`Seed failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { seed, DEMO_EMAIL };
