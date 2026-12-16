// CSV export: GET /api/transactions/export (FR-17).
const { pool } = require('../../src/config/db');
const {
  app, request, registerAgent, categoryByName, createAccount, createTransaction,
} = require('../helpers');
const { todayUtc } = require('../../src/utils/dates');
const { MAX_EXPORT_ROWS } = require('../../src/services/transactionService');

afterAll(() => pool.end());

const BOM = '﻿';
const HEADER = 'Date,Type,Amount,Currency,Account,Category,Description';

// The file as data lines (header and the final empty line removed).
function dataLines(res) {
  const lines = res.text.split('\r\n');
  expect(lines[0]).toBe(`${BOM}${HEADER}`);
  expect(lines[lines.length - 1]).toBe('');
  return lines.slice(1, -1);
}

async function setup() {
  const ctx = await registerAgent();
  ctx.card = await createAccount(ctx.agent, { name: 'Card' });
  ctx.salary = await categoryByName(ctx.agent, 'Salary');
  ctx.food = await categoryByName(ctx.agent, 'Food & groceries');
  return ctx;
}

describe('CSV export', () => {
  test('CSV-01 without a session -> 401 JSON error, no file', async () => {
    const res = await request(app).get('/api/transactions/export');
    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('CSV-02 answers with a CSV attachment that browsers and caches do not keep', async () => {
    const { agent, card, food } = await setup();
    await createTransaction(agent, {
      accountId: card.id, categoryId: food.id, amount: '45000', occurredOn: '2026-11-10', description: 'Korzinka',
    });
    const res = await agent.get('/api/transactions/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="fintrack-transactions-${todayUtc()}.csv"`);
    expect(res.headers['cache-control']).toBe('no-store');
    // Money stays the exact string from PostgreSQL, never a float.
    expect(dataLines(res)).toEqual(['2026-11-10,expense,45000.00,UZS,Card,Food & groceries,Korzinka']);
  });

  test('CSV-03 contains every matching transaction, not only the first page of the list', async () => {
    const { agent, card, food } = await setup();
    for (let day = 1; day <= 25; day += 1) {
      await createTransaction(agent, {
        accountId: card.id, categoryId: food.id, amount: `${day}.50`, occurredOn: `2026-10-${String(day).padStart(2, '0')}`,
      });
    }
    const list = await agent.get('/api/transactions');
    expect(list.body.data).toHaveLength(20); // the list is paged (default limit 20)
    const lines = dataLines(await agent.get('/api/transactions/export'));
    expect(lines).toHaveLength(25);
    expect(lines[0]).toBe('2026-10-25,expense,25.50,UZS,Card,Food & groceries,'); // newest first, like the list
    expect(lines[24]).toBe('2026-10-01,expense,1.50,UZS,Card,Food & groceries,');
  });

  test('CSV-04 uses the same filters and sort order as the list', async () => {
    const { agent, card, food, salary } = await setup();
    await createTransaction(agent, { accountId: card.id, categoryId: salary.id, amount: '900', occurredOn: '2026-09-05' });
    await createTransaction(agent, { accountId: card.id, categoryId: salary.id, amount: '100', occurredOn: '2026-09-20' });
    await createTransaction(agent, { accountId: card.id, categoryId: salary.id, amount: '500', occurredOn: '2026-08-01' });
    await createTransaction(agent, { accountId: card.id, categoryId: food.id, amount: '70', occurredOn: '2026-09-10' });

    const query = { type: 'income', from: '2026-09-01', to: '2026-09-30', sort: 'amount', order: 'asc' };
    const lines = dataLines(await agent.get('/api/transactions/export').query(query));
    expect(lines).toEqual([
      '2026-09-20,income,100.00,UZS,Card,Salary,',
      '2026-09-05,income,900.00,UZS,Card,Salary,',
    ]);
    const list = await agent.get('/api/transactions').query({ ...query, limit: 100 });
    expect(list.body.data.map((tx) => `${tx.occurredOn},${tx.type},${tx.amount}`))
      .toEqual(lines.map((line) => line.split(',').slice(0, 3).join(',')));
  });

  test('CSV-05 invalid filters -> 400 JSON validation error, as for the list', async () => {
    const { agent } = await setup();
    const res = await agent.get('/api/transactions/export').query({ from: '2026-12-02', to: '2026-12-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0]).toMatchObject({ field: 'from', message: '"from" must be on or before "to".' });
    expect((await agent.get('/api/transactions/export').query({ sort: 'user_id' })).status).toBe(400);
  });

  test("CSV-06 a user's file never contains another user's transactions", async () => {
    const alice = await setup();
    await createTransaction(alice.agent, {
      accountId: alice.card.id, categoryId: alice.food.id, amount: '10', occurredOn: '2026-11-01', description: 'Alice secret',
    });
    const bob = await setup();
    await createTransaction(bob.agent, {
      accountId: bob.card.id, categoryId: bob.food.id, amount: '20', occurredOn: '2026-11-01', description: 'Bob lunch',
    });

    const bobFile = await bob.agent.get('/api/transactions/export');
    expect(dataLines(bobFile)).toEqual(['2026-11-01,expense,20.00,UZS,Card,Food & groceries,Bob lunch']);
    expect(bobFile.text).not.toContain('Alice');
    // Alice's account id as a filter gives Bob an empty file, not her data.
    expect(dataLines(await bob.agent.get('/api/transactions/export').query({ accountId: alice.card.id }))).toEqual([]);
  });

  test('CSV-07 text that a spreadsheet would run as a formula is written as plain text (CSV injection)', async () => {
    const { agent, food } = await setup();
    const account = await createAccount(agent, { name: '@Wallet' });
    await createTransaction(agent, {
      accountId: account.id, categoryId: food.id, amount: '5', occurredOn: '2026-11-02',
      description: '=HYPERLINK("http://evil.example","Click")',
    });
    await createTransaction(agent, {
      accountId: account.id, categoryId: food.id, amount: '6', occurredOn: '2026-11-01', description: 'Taxi, "fast"',
    });
    expect(dataLines(await agent.get('/api/transactions/export'))).toEqual([
      '2026-11-02,expense,5.00,UZS,"\'@Wallet",Food & groceries,"\'=HYPERLINK(""http://evil.example"",""Click"")"',
      '2026-11-01,expense,6.00,UZS,"\'@Wallet",Food & groceries,"Taxi, ""fast"""',
    ]);
  });

  test('CSV-08 more than 10,000 matching rows -> 400 EXPORT_TOO_LARGE; narrower filters work', async () => {
    const { agent, user, card, food } = await setup();
    expect(MAX_EXPORT_ROWS).toBe(10000);
    // Inserted directly with SQL: 10,001 rows through the API would make the test very slow.
    await pool.query(
      `INSERT INTO transactions (user_id, account_id, category_id, type, amount, occurred_on)
       SELECT $1, $2, $3, 'expense', 1, DATE '2026-01-01' + (g % 300) FROM generate_series(1, $4::int) AS g`,
      [user.id, card.id, food.id, MAX_EXPORT_ROWS + 1],
    );
    const tooMany = await agent.get('/api/transactions/export');
    expect(tooMany.status).toBe(400);
    expect(tooMany.headers['content-type']).toMatch(/application\/json/);
    expect(tooMany.body.error).toMatchObject({
      code: 'EXPORT_TOO_LARGE',
      message: 'More than 10,000 transactions match. Narrow the filters, for example by date, and export again.',
    });

    const january = await agent.get('/api/transactions/export').query({ from: '2026-01-01', to: '2026-01-31' });
    expect(january.status).toBe(200);
    expect(dataLines(january).length).toBeGreaterThan(0);
  });
});
