const { pool } = require('../../src/config/db');
const { registerAgent, categoryByName, createAccount, createTransaction } = require('../helpers');

afterAll(() => pool.end());

describe('accounts', () => {
  test('ACC-01 create -> 201 with Location header; balance equals opening balance', async () => {
    const { agent } = await registerAgent();
    const res = await agent.post('/api/accounts')
      .send({ name: 'Uzcard', type: 'card', currency: 'uzs', openingBalance: 150000.5 });
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/accounts/${res.body.data.id}`);
    expect(res.body.data).toMatchObject({
      name: 'Uzcard', currency: 'UZS', openingBalance: '150000.50', balance: '150000.50', transactionCount: 0, archived: false,
    });
  });

  test('ACC-02 balance = opening + income - expense, exactly', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent, { openingBalance: '100.10' });
    const salary = await categoryByName(agent, 'Salary');
    const food = await categoryByName(agent, 'Food & groceries');
    await createTransaction(agent, { accountId: acc.id, categoryId: salary.id, amount: '0.20', occurredOn: '2026-11-01' });
    await createTransaction(agent, { accountId: acc.id, categoryId: food.id, amount: '50.05', occurredOn: '2026-11-02' });
    const res = await agent.get(`/api/accounts/${acc.id}`);
    expect(res.body.data.balance).toBe('50.25');
  });

  test('ACC-03 validation: bad type, unsupported currency, too many decimals', async () => {
    const { agent } = await registerAgent();
    const res = await agent.post('/api/accounts').send({ name: '', type: 'crypto', currency: 'BTC', openingBalance: '1.234' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(['currency', 'name', 'openingBalance', 'type']);
  });

  test('ACC-04 duplicate name (case-insensitive) -> 409 ACCOUNT_NAME_TAKEN', async () => {
    const { agent } = await registerAgent();
    await createAccount(agent, { name: 'Cash' });
    const res = await agent.post('/api/accounts').send({ name: 'CASH', type: 'cash', currency: 'UZS' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ACCOUNT_NAME_TAKEN');
  });

  test('ACC-05 archive hides the account from the default list; includeArchived shows it', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent);
    const patch = await agent.patch(`/api/accounts/${acc.id}`).send({ archived: true });
    expect(patch.status).toBe(200);
    expect(patch.body.data.archived).toBe(true);
    expect((await agent.get('/api/accounts')).body.data).toHaveLength(0);
    expect((await agent.get('/api/accounts?includeArchived=true')).body.data).toHaveLength(1);
  });

  test('ACC-06 cannot change currency once transactions exist -> 409 CURRENCY_LOCKED', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent);
    const food = await categoryByName(agent, 'Food & groceries');
    await createTransaction(agent, { accountId: acc.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01' });
    const res = await agent.patch(`/api/accounts/${acc.id}`).send({ currency: 'USD' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CURRENCY_LOCKED');
  });

  test('ACC-07 delete: empty account -> 204; account with transactions -> 409', async () => {
    const { agent } = await registerAgent();
    const empty = await createAccount(agent);
    expect((await agent.delete(`/api/accounts/${empty.id}`)).status).toBe(204);
    expect((await agent.get(`/api/accounts/${empty.id}`)).status).toBe(404);

    const used = await createAccount(agent);
    const food = await categoryByName(agent, 'Food & groceries');
    await createTransaction(agent, { accountId: used.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01' });
    const res = await agent.delete(`/api/accounts/${used.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ACCOUNT_HAS_TRANSACTIONS');
  });

  test('ACC-08 PATCH with empty body -> 400', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent);
    const res = await agent.patch(`/api/accounts/${acc.id}`).send({});
    expect(res.status).toBe(400);
  });

  test.each(['abc', '-1', '1.5', '0x10', "1 OR 1=1"])('ACC-09 invalid id "%s" -> 400, never reaches SQL', async (badId) => {
    const { agent } = await registerAgent();
    const res = await agent.get(`/api/accounts/${encodeURIComponent(badId)}`);
    expect(res.status).toBe(400);
  });

  test('ACC-10 non-existent id -> 404', async () => {
    const { agent } = await registerAgent();
    expect((await agent.get('/api/accounts/999999999')).status).toBe(404);
  });
});

describe('categories', () => {
  test('CAT-01 create, filter by type, rename', async () => {
    const { agent } = await registerAgent();
    const created = await agent.post('/api/categories').send({ name: 'Pets', type: 'expense' });
    expect(created.status).toBe(201);

    const incomeOnly = await agent.get('/api/categories?type=income');
    expect(incomeOnly.body.data.every((c) => c.type === 'income')).toBe(true);

    const renamed = await agent.patch(`/api/categories/${created.body.data.id}`).send({ name: 'Pet care' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.name).toBe('Pet care');
  });

  test('CAT-02 duplicate name+type -> 409; same name different type is allowed', async () => {
    const { agent } = await registerAgent();
    const dup = await agent.post('/api/categories').send({ name: 'salary', type: 'income' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CATEGORY_NAME_TAKEN');
    const otherType = await agent.post('/api/categories').send({ name: 'Salary', type: 'expense' });
    expect(otherType.status).toBe(201);
  });

  test('CAT-03 delete unused -> 204; delete used -> 409 CATEGORY_IN_USE', async () => {
    const { agent } = await registerAgent();
    const unused = (await agent.post('/api/categories').send({ name: 'Temp', type: 'expense' })).body.data;
    expect((await agent.delete(`/api/categories/${unused.id}`)).status).toBe(204);

    const acc = await createAccount(agent);
    const food = await categoryByName(agent, 'Food & groceries');
    await createTransaction(agent, { accountId: acc.id, categoryId: food.id, amount: '10', occurredOn: '2026-11-01' });
    const res = await agent.delete(`/api/categories/${food.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CATEGORY_IN_USE');
  });

  test('CAT-04 type cannot be changed via PATCH (unknown field is ignored, name required)', async () => {
    const { agent } = await registerAgent();
    const food = await categoryByName(agent, 'Food & groceries');
    const res = await agent.patch(`/api/categories/${food.id}`).send({ type: 'income' });
    expect(res.status).toBe(400);
  });
});
