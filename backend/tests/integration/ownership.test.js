// Authorisation: a logged-in user must never read, change or use another user's data.
// Bob tries every endpoint with Alice's ids. Expected: 404 (or 400 for ids inside a
// body) and Alice's data unchanged. More attack-style tests follow in Phase 4.
const { pool } = require('../../src/config/db');
const { registerAgent, categoryByName, createAccount, createTransaction } = require('../helpers');

afterAll(() => pool.end());

let alice;
let bob;

beforeAll(async () => {
  alice = await registerAgent({ fullName: 'Alice' });
  bob = await registerAgent({ fullName: 'Bob' });
  alice.account = await createAccount(alice.agent, { name: 'Alice card', openingBalance: '1000' });
  alice.food = await categoryByName(alice.agent, 'Food & groceries');
  alice.tx = await createTransaction(alice.agent, {
    accountId: alice.account.id, categoryId: alice.food.id, amount: '100', occurredOn: '2026-11-01', description: 'Alice secret',
  });
  alice.budget = (await alice.agent.post('/api/budgets')
    .send({ categoryId: alice.food.id, month: '2026-11', amountLimit: '500' })).body.data;

  bob.account = await createAccount(bob.agent, { name: 'Bob card' });
  bob.food = await categoryByName(bob.agent, 'Food & groceries');
});

test.each([
  ['GET', () => `/api/accounts/${alice.account.id}`, null],
  ['PATCH', () => `/api/accounts/${alice.account.id}`, { name: 'Hacked' }],
  ['DELETE', () => `/api/accounts/${alice.account.id}`, null],
  ['GET', () => `/api/transactions/${alice.tx.id}`, null],
  ['PATCH', () => `/api/transactions/${alice.tx.id}`, { amount: '1' }],
  ['DELETE', () => `/api/transactions/${alice.tx.id}`, null],
  ['PATCH', () => `/api/categories/${alice.food.id}`, { name: 'Hacked' }],
  ['DELETE', () => `/api/categories/${alice.food.id}`, null],
  ['GET', () => `/api/budgets/${alice.budget.id}`, null],
  ['PATCH', () => `/api/budgets/${alice.budget.id}`, { amountLimit: '1' }],
  ['DELETE', () => `/api/budgets/${alice.budget.id}`, null],
])('OWN-01 Bob sends %s request #%# to Alice\'s resource -> 404', async (method, url, body) => {
  const req = bob.agent[method.toLowerCase()](url());
  const res = body ? await req.send(body) : await req;
  expect(res.status).toBe(404);
  expect(JSON.stringify(res.body)).not.toContain('Alice');
});

test("OWN-02 Bob cannot record a transaction on Alice's account or with Alice's category", async () => {
  const onAliceAccount = await bob.agent.post('/api/transactions')
    .send({ accountId: alice.account.id, categoryId: bob.food.id, amount: '1', occurredOn: '2026-11-01' });
  const withAliceCategory = await bob.agent.post('/api/transactions')
    .send({ accountId: bob.account.id, categoryId: alice.food.id, amount: '1', occurredOn: '2026-11-01' });
  expect([onAliceAccount.status, withAliceCategory.status]).toEqual([400, 400]);
});

test("OWN-03 Bob cannot move his own transaction onto Alice's account", async () => {
  const bobTx = await createTransaction(bob.agent, {
    accountId: bob.account.id, categoryId: bob.food.id, amount: '5', occurredOn: '2026-11-01',
  });
  const res = await bob.agent.patch(`/api/transactions/${bobTx.id}`).send({ accountId: alice.account.id });
  expect(res.status).toBe(400);
});

test("OWN-04 Bob cannot create a budget on Alice's category", async () => {
  const res = await bob.agent.post('/api/budgets').send({ categoryId: alice.food.id, month: '2026-12', amountLimit: '10' });
  expect(res.status).toBe(400);
});

test("OWN-05 lists and dashboard never include Alice's data; filtering by her account id returns nothing", async () => {
  const lists = await Promise.all([
    bob.agent.get('/api/accounts'),
    bob.agent.get('/api/transactions'),
    bob.agent.get(`/api/transactions?accountId=${alice.account.id}`),
    bob.agent.get('/api/budgets?month=2026-11'),
    bob.agent.get('/api/dashboard/summary?month=2026-11'),
  ]);
  for (const res of lists) {
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/Alice/);
  }
});

test("OWN-06 after all of Bob's attempts, Alice's data is unchanged", async () => {
  const account = (await alice.agent.get(`/api/accounts/${alice.account.id}`)).body.data;
  const tx = (await alice.agent.get(`/api/transactions/${alice.tx.id}`)).body.data;
  const budget = (await alice.agent.get(`/api/budgets/${alice.budget.id}`)).body.data;
  expect(account).toMatchObject({ name: 'Alice card', balance: '900.00' });
  expect(tx).toMatchObject({ amount: '100.00', description: 'Alice secret' });
  expect(budget).toMatchObject({ amountLimit: '500.00' });
});
