const { pool } = require('../../src/config/db');
const { registerAgent, categoryByName, createAccount, createTransaction } = require('../helpers');

afterAll(() => pool.end());

async function setup() {
  const ctx = await registerAgent(); // base currency UZS
  ctx.uzs = await createAccount(ctx.agent, { name: 'Card UZS', openingBalance: '1000000' });
  ctx.usd = await createAccount(ctx.agent, { name: 'Wallet USD', currency: 'USD', openingBalance: '100' });
  ctx.food = await categoryByName(ctx.agent, 'Food & groceries');
  ctx.fun = await categoryByName(ctx.agent, 'Entertainment');
  ctx.salary = await categoryByName(ctx.agent, 'Salary');
  return ctx;
}

describe('budgets', () => {
  test('BUD-01 spent counts only same category, month and currency; remaining and % exact', async () => {
    const { agent, uzs, usd, food, fun } = await setup();
    const add = (acc, cat, amount, date) => createTransaction(agent, { accountId: acc.id, categoryId: cat.id, amount, occurredOn: date });
    await add(uzs, food, '300000.50', '2026-12-01'); // counts (first day)
    await add(uzs, food, '200000.00', '2026-12-31'); // counts (last day)
    await add(uzs, food, '999.00', '2026-11-30'); // previous month: ignored
    await add(uzs, food, '999.00', '2027-01-01'); // next month: ignored
    await add(usd, food, '50.00', '2026-12-10'); // other currency: ignored (ADR-007)
    await add(uzs, fun, '999.00', '2026-12-10'); // other category: ignored

    const res = await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '600000' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      month: '2026-12', currency: 'UZS', amountLimit: '600000.00',
      spent: '500000.50', remaining: '99999.50', percentUsed: 83.3, status: 'warning',
    });
  });

  test('BUD-02 status: ok below 80 %, exceeded at 100 %+, negative remaining shown', async () => {
    const { agent, uzs, food, fun } = await setup();
    await createTransaction(agent, { accountId: uzs.id, categoryId: fun.id, amount: '150', occurredOn: '2026-12-05' });
    const ok = await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '100' });
    const over = await agent.post('/api/budgets').send({ categoryId: fun.id, month: '2026-12', amountLimit: '100' });
    expect(ok.body.data).toMatchObject({ spent: '0.00', percentUsed: 0, status: 'ok' });
    expect(over.body.data).toMatchObject({ spent: '150.00', remaining: '-50.00', percentUsed: 150, status: 'exceeded' });
  });

  test('BUD-03 duplicate category+month -> 409 BUDGET_EXISTS', async () => {
    const { agent, food } = await setup();
    await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '100' });
    const res = await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '200' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BUDGET_EXISTS');
  });

  test('BUD-04 income category -> 400; bad month format -> 400; zero limit -> 400', async () => {
    const { agent, salary, food } = await setup();
    const income = await agent.post('/api/budgets').send({ categoryId: salary.id, month: '2026-12', amountLimit: '100' });
    const month = await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-13', amountLimit: '100' });
    const zero = await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '0' });
    expect([income.status, month.status, zero.status]).toEqual([400, 400, 400]);
    expect(income.body.error.code).toBe('INVALID_REFERENCE');
  });

  test('BUD-05 list by month, update limit, delete', async () => {
    const { agent, food } = await setup();
    const created = (await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '100' })).body.data;

    const list = await agent.get('/api/budgets?month=2026-12');
    expect(list.body.meta.month).toBe('2026-12');
    expect(list.body.data.map((b) => b.id)).toEqual([created.id]);
    expect((await agent.get('/api/budgets?month=2026-11')).body.data).toEqual([]);

    const updated = await agent.patch(`/api/budgets/${created.id}`).send({ amountLimit: '250.75' });
    expect(updated.body.data.amountLimit).toBe('250.75');

    expect((await agent.delete(`/api/budgets/${created.id}`)).status).toBe(204);
    expect((await agent.get(`/api/budgets/${created.id}`)).status).toBe(404);
  });
});

describe('dashboard', () => {
  test('DASH-01 summary: balances per currency, month totals, top categories, budget counts', async () => {
    const { agent, uzs, usd, food, fun, salary } = await setup();
    const add = (acc, cat, amount, date) => createTransaction(agent, { accountId: acc.id, categoryId: cat.id, amount, occurredOn: date });
    await add(uzs, salary, '5000000', '2026-12-01');
    await add(uzs, food, '400000', '2026-12-03');
    await add(uzs, fun, '100000', '2026-12-04');
    await add(usd, food, '20', '2026-12-05');
    await add(uzs, food, '777', '2026-11-15'); // previous month
    await agent.post('/api/budgets').send({ categoryId: food.id, month: '2026-12', amountLimit: '300000' });

    const res = await agent.get('/api/dashboard/summary?month=2026-12');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.month).toBe('2026-12');
    expect(d.balances).toEqual([
      { currency: 'USD', total: '80.00', accountCount: 1 },
      { currency: 'UZS', total: '5499223.00', accountCount: 1 },
    ]);
    expect(d.monthTotals).toEqual([
      { currency: 'USD', income: '0.00', expenses: '20.00', net: '-20.00', transactionCount: 1 },
      { currency: 'UZS', income: '5000000.00', expenses: '500000.00', net: '4500000.00', transactionCount: 3 },
    ]);
    expect(d.topExpenseCategories.map((c) => [c.name, c.total])).toEqual([
      ['Food & groceries', '400000.00'], ['Entertainment', '100000.00'],
    ]);
    expect(d.budgets).toMatchObject({ total: 1, ok: 0, warning: 0, exceeded: 1 });
    expect(d.recentTransactions).toHaveLength(5);
  });

  test('DASH-02 analytics: one row per month including empty months', async () => {
    const { agent, uzs, food, salary } = await setup();
    await createTransaction(agent, { accountId: uzs.id, categoryId: salary.id, amount: '1000', occurredOn: '2026-10-01' });
    await createTransaction(agent, { accountId: uzs.id, categoryId: food.id, amount: '250.50', occurredOn: '2026-12-02' });

    const res = await agent.get('/api/dashboard/analytics?month=2026-12&months=4');
    expect(res.status).toBe(200);
    expect(res.body.data.range).toEqual({ from: '2026-09', to: '2026-12' });
    expect(res.body.data.monthlyTrend).toEqual([
      { month: '2026-09', income: '0.00', expenses: '0.00' },
      { month: '2026-10', income: '1000.00', expenses: '0.00' },
      { month: '2026-11', income: '0.00', expenses: '0.00' },
      { month: '2026-12', income: '0.00', expenses: '250.50' },
    ]);
    expect(res.body.data.spendingByCategory.items).toEqual([
      { categoryId: food.id, name: 'Food & groceries', total: '250.50' },
    ]);
  });

  test('DASH-03 analytics months must be 1..24', async () => {
    const { agent } = await setup();
    expect((await agent.get('/api/dashboard/analytics?months=0')).status).toBe(400);
    expect((await agent.get('/api/dashboard/analytics?months=25')).status).toBe(400);
  });
});

// Same situation as AUTH-17: the session outlives its user (deleted outside the app's own
// delete flow). The dashboard reads the user's base currency and used to crash with a 500.
describe('stale session', () => {
  test('DASH-04 session of a deleted user: dashboard summary and analytics answer 401, not 500', async () => {
    const { agent, user } = await setup();
    await pool.query('DELETE FROM users WHERE id = $1', [user.id]);

    expect((await agent.get('/api/dashboard/summary')).status).toBe(401);
    expect((await agent.get('/api/dashboard/analytics')).status).toBe(401);
  });
});
