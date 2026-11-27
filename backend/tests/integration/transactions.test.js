const { pool } = require('../../src/config/db');
const { registerAgent, categoryByName, createAccount, createTransaction } = require('../helpers');
const { todayUtc, addDays } = require('../../src/utils/dates');

afterAll(() => pool.end());

async function setup() {
  const ctx = await registerAgent();
  ctx.card = await createAccount(ctx.agent, { name: 'Card' });
  ctx.cash = await createAccount(ctx.agent, { name: 'Cash', type: 'cash' });
  ctx.salary = await categoryByName(ctx.agent, 'Salary');
  ctx.food = await categoryByName(ctx.agent, 'Food & groceries');
  ctx.transport = await categoryByName(ctx.agent, 'Transport');
  return ctx;
}

describe('create / read / update / delete', () => {
  test('TX-01 create: type comes from the category; response includes names and currency', async () => {
    const { agent, card, food } = await setup();
    const res = await agent.post('/api/transactions').send({
      accountId: card.id, categoryId: food.id, amount: '45000', occurredOn: '2026-11-10', description: ' Korzinka ',
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      type: 'expense', amount: '45000.00', currency: 'UZS', occurredOn: '2026-11-10', description: 'Korzinka',
      account: { id: card.id, name: 'Card' }, category: { id: food.id, name: 'Food & groceries' },
    });
  });

  test('TX-02 update category from expense to income also updates the type', async () => {
    const { agent, card, food, salary } = await setup();
    const tx = await createTransaction(agent, { accountId: card.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01' });
    const res = await agent.patch(`/api/transactions/${tx.id}`).send({ categoryId: salary.id, amount: '99.99' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ type: 'income', amount: '99.99', category: { name: 'Salary' } });
  });

  test('TX-03 delete -> 204, then 404', async () => {
    const { agent, card, food } = await setup();
    const tx = await createTransaction(agent, { accountId: card.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01' });
    expect((await agent.delete(`/api/transactions/${tx.id}`)).status).toBe(204);
    expect((await agent.get(`/api/transactions/${tx.id}`)).status).toBe(404);
    expect((await agent.delete(`/api/transactions/${tx.id}`)).status).toBe(404);
  });

  test('TX-04 cannot add to an archived account', async () => {
    const { agent, card, food } = await setup();
    await agent.patch(`/api/accounts/${card.id}`).send({ archived: true });
    const res = await agent.post('/api/transactions').send({ accountId: card.id, categoryId: food.id, amount: '1', occurredOn: '2026-11-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_REFERENCE');
  });
});

describe('validation', () => {
  test.each([
    ['negative amount', { amount: '-5' }, 'amount'],
    ['zero amount', { amount: '0' }, 'amount'],
    ['three decimals', { amount: '1.005' }, 'amount'],
    ['text amount', { amount: 'ten' }, 'amount'],
    ['impossible date', { occurredOn: '2026-02-30' }, 'occurredOn'],
    ['wrong date format', { occurredOn: '30/11/2026' }, 'occurredOn'],
    ['before 2000', { occurredOn: '1999-12-31' }, 'occurredOn'],
    ['too far in future', { occurredOn: addDays(todayUtc(), 400) }, 'occurredOn'],
    ['description too long', { description: 'x'.repeat(256) }, 'description'],
    ['missing account', { accountId: undefined }, 'accountId'],
  ])('TX-05 %s -> 400 on field %s', async (_label, override, field) => {
    const { agent, card, food } = await setup();
    const body = { accountId: card.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01', ...override };
    const res = await agent.post('/api/transactions').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
  });

  test('TX-06 unknown account / category id -> 400 INVALID_REFERENCE', async () => {
    const { agent, card, food } = await setup();
    const a = await agent.post('/api/transactions').send({ accountId: 999999999, categoryId: food.id, amount: '1', occurredOn: '2026-11-01' });
    const c = await agent.post('/api/transactions').send({ accountId: card.id, categoryId: 999999999, amount: '1', occurredOn: '2026-11-01' });
    expect([a.status, c.status]).toEqual([400, 400]);
    expect(a.body.error.details[0].field).toBe('accountId');
    expect(c.body.error.details[0].field).toBe('categoryId');
  });

  // Phase 7 (O-1, O-2): what the form shows next to each field — one detail, the real reason.
  test('TX-15 negative amount and empty date -> exactly one clear message per field', async () => {
    const { agent, card, food } = await setup();
    const res = await agent.post('/api/transactions')
      .send({ accountId: card.id, categoryId: food.id, amount: '-5', occurredOn: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'amount', message: 'Must be greater than 0.' }),
      expect.objectContaining({ field: 'occurredOn', message: 'Enter a date.' }),
    ]));
    expect(res.body.error.details).toHaveLength(2);
  });

  // Re-check after Phase 7 (defect D-06): a user with no accounts submitted the form and saw
  // "Must be a number." under Account.
  test('TX-16 missing account and category -> "Choose an account." / "Choose a category."', async () => {
    const { agent } = await setup();
    const res = await agent.post('/api/transactions').send({ amount: '1000', occurredOn: '2026-11-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'accountId', message: 'Choose an account.' }),
      expect.objectContaining({ field: 'categoryId', message: 'Choose a category.' }),
    ]));
    expect(res.body.error.details).toHaveLength(2);
  });
});

describe('list: filter, search, sort, paginate', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setup();
    const { agent, card, cash, food, transport, salary } = ctx;
    const rows = [
      [card, salary, '5000000', '2026-09-01', 'September salary'],
      [card, food, '120000', '2026-09-15', 'Korzinka groceries'],
      [cash, transport, '15000', '2026-10-02', 'Taxi 50%_off'],
      [card, food, '80000', '2026-10-20', 'Makro groceries'],
      [cash, food, '30000', '2026-11-05', 'Bazaar'],
      [card, salary, '5000000', '2026-11-01', 'November salary'],
    ];
    for (const [acc, cat, amount, date, description] of rows) {
      await createTransaction(agent, { accountId: acc.id, categoryId: cat.id, amount, occurredOn: date, description });
    }
  });

  test('TX-07 default: newest first, 20 per page, meta totals', async () => {
    const res = await ctx.agent.get('/api/transactions');
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 6, totalPages: 1 });
    expect(res.body.data.map((t) => t.occurredOn)).toEqual(
      ['2026-11-05', '2026-11-01', '2026-10-20', '2026-10-02', '2026-09-15', '2026-09-01'],
    );
  });

  test('TX-08 pagination: page 2 of size 4', async () => {
    const res = await ctx.agent.get('/api/transactions?limit=4&page=2');
    expect(res.body.meta).toEqual({ page: 2, limit: 4, total: 6, totalPages: 2 });
    expect(res.body.data).toHaveLength(2);
  });

  test('TX-09 filters combine: type + account + date range', async () => {
    const res = await ctx.agent.get(`/api/transactions?type=expense&accountId=${ctx.card.id}&from=2026-10-01&to=2026-10-31`);
    expect(res.body.data.map((t) => t.description)).toEqual(['Makro groceries']);
  });

  test('TX-10 amount range and category filter', async () => {
    const res = await ctx.agent.get(`/api/transactions?categoryId=${ctx.food.id}&minAmount=50000&maxAmount=100000`);
    expect(res.body.data.map((t) => t.amount)).toEqual(['80000.00']);
  });

  test('TX-11 search is case-insensitive; % and _ are matched literally', async () => {
    const groceries = await ctx.agent.get('/api/transactions?search=GROCERIES');
    expect(groceries.body.meta.total).toBe(2);
    const literal = await ctx.agent.get(`/api/transactions?search=${encodeURIComponent('50%_')}`);
    expect(literal.body.data.map((t) => t.description)).toEqual(['Taxi 50%_off']);
    const wildcard = await ctx.agent.get(`/api/transactions?search=${encodeURIComponent('%')}`);
    expect(wildcard.body.meta.total).toBe(1); // only the row that really contains "%"
  });

  test('TX-12 sort by amount ascending', async () => {
    const res = await ctx.agent.get('/api/transactions?sort=amount&order=asc');
    const amounts = res.body.data.map((t) => Number(t.amount));
    expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
  });

  test('TX-13 invalid query params -> 400 (sort column whitelist, limit cap, from > to)', async () => {
    const bad = [
      '/api/transactions?sort=password_hash',
      '/api/transactions?sort=occurred_on;DROP TABLE users',
      '/api/transactions?limit=1000',
      '/api/transactions?page=0',
      '/api/transactions?from=2026-12-01&to=2026-01-01',
      '/api/transactions?type=transfer',
    ];
    for (const url of bad) {
      const res = await ctx.agent.get(url);
      expect([url, res.status]).toEqual([url, 400]);
    }
  });

  test('TX-14 page beyond the end -> empty list, correct total', async () => {
    const res = await ctx.agent.get('/api/transactions?page=50');
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(6);
  });
});
