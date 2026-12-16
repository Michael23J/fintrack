// Shared test helpers. Each test creates its own users with unique emails,
// so tests never depend on each other's data.
const request = require('supertest');
const { createApp } = require('../src/app');

// Functional tests create many users from one IP, so rate limits are raised here.
// Rate limiting itself is tested with low limits in tests/security/.
const NO_PRACTICAL_LIMIT = { windowMs: 60_000, limit: 100_000 };
// The counters live in the test database (ADR-012), so this app uses its own key prefix
// and never shares counters with the low-limit apps in tests/security/.
const app = createApp({
  rateLimits: { api: NO_PRACTICAL_LIMIT, login: NO_PRACTICAL_LIMIT, register: NO_PRACTICAL_LIMIT },
  rateLimitKeyPrefix: 'test-helpers',
});
const PASSWORD = 'Secret123';
let counter = 0;

function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}.${Date.now()}.${counter}.${Math.random().toString(36).slice(2, 7)}@test.dev`;
}

// Returns a Supertest "agent": like a browser, it keeps cookies between requests.
async function registerAgent({ fullName = 'Test User', baseCurrency } = {}) {
  const agent = request.agent(app);
  const email = uniqueEmail();
  const res = await agent.post('/api/auth/register').send({ fullName, email, password: PASSWORD, baseCurrency });
  if (res.status !== 201) throw new Error(`Register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.data, email, password: PASSWORD };
}

async function categoryByName(agent, name) {
  const res = await agent.get('/api/categories');
  const category = res.body.data.find((c) => c.name === name);
  if (!category) throw new Error(`Category ${name} not found`);
  return category;
}

async function createAccount(agent, overrides = {}) {
  const res = await agent.post('/api/accounts').send({
    name: `Account ${Math.random().toString(36).slice(2, 8)}`, type: 'card', currency: 'UZS', openingBalance: '0', ...overrides,
  });
  if (res.status !== 201) throw new Error(`Create account failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function createTransaction(agent, data) {
  const res = await agent.post('/api/transactions').send(data);
  if (res.status !== 201) throw new Error(`Create transaction failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

module.exports = { app, request, PASSWORD, uniqueEmail, registerAgent, categoryByName, createAccount, createTransaction };
