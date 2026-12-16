// Phase 4 security tests. Each test attacks the API the way a real attacker would
// and checks the configured protection actually works — not just that a library
// is installed.
const request = require('supertest');
const { pool } = require('../../src/config/db');
const { createApp } = require('../../src/app');
const accountRepository = require('../../src/repositories/accountRepository');
const {
  app, PASSWORD, uniqueEmail, registerAgent, categoryByName, createAccount, createTransaction,
} = require('../helpers');

afterAll(() => pool.end());

describe('security headers (Helmet)', () => {
  test('SEC-H01 API responses carry the security headers and no-store caching', async () => {
    const res = await request(app).get('/api/health');
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('same-origin');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('SEC-H02 non-API responses also get a CSP (Express 404 page: even stricter default-src none)', async () => {
    const res = await request(app).get('/some-page-that-does-not-exist');
    expect(res.headers['content-security-policy']).toMatch(/default-src '(self|none)'/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('SEC-H03 HSTS is NOT sent outside production (only meaningful over HTTPS)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });

  test('SEC-H04 no session cookie is issued to anonymous visitors', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('rate limiting', () => {
  const lowLimits = {
    login: { windowMs: 60_000, limit: 3 },
    register: { windowMs: 60_000, limit: 2 },
    api: { windowMs: 60_000, limit: 1000 },
  };
  // The counters are in the database (ADR-012): every test app gets fresh counters of its own.
  const limitedOptions = () => ({ rateLimits: lowLimits, rateLimitKeyPrefix: uniqueEmail('rl') });

  test('SEC-RL01 4th FAILED login within the window -> 429; successful logins do not count', async () => {
    const limitedApp = createApp(limitedOptions());
    const { email } = await registerAgent();

    // Successful logins are skipped by the limiter.
    for (let i = 0; i < 4; i += 1) {
      expect((await request(limitedApp).post('/api/auth/login').send({ email, password: PASSWORD })).status).toBe(200);
    }
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
      statuses.push((await request(limitedApp).post('/api/auth/login').send({ email, password: 'Wrong1234' })).status);
    }
    expect(statuses).toEqual([401, 401, 401, 429]);

    const blocked = await request(limitedApp).post('/api/auth/login').send({ email, password: PASSWORD });
    expect(blocked.status).toBe(429); // even the right password waits until the window resets
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  test('SEC-RL02 registration is limited per IP', async () => {
    const limitedApp = createApp(limitedOptions());
    const statuses = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await request(limitedApp).post('/api/auth/register')
        .send({ fullName: 'Bot', email: uniqueEmail('bot'), password: PASSWORD });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([201, 201, 429]);
  });

  test('SEC-RL03 responses include standard RateLimit headers', async () => {
    const limitedApp = createApp(limitedOptions());
    const res = await request(limitedApp).post('/api/auth/login').send({ email: uniqueEmail(), password: 'x' });
    // IETF draft-8 format: "<limit>-in-<window>"; r=<remaining>; t=<seconds until reset>
    expect(res.headers.ratelimit).toMatch(/"3-in-1min"; r=2; t=\d+/);
    expect(res.headers['ratelimit-policy']).toBeDefined();
  });
});

describe('CORS', () => {
  test('SEC-C01 a foreign origin gets NO Access-Control-Allow-Origin (browser blocks reading)', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await request(app).options('/api/accounts')
      .set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('SEC-C02 an explicitly allowed origin is accepted, with credentials, never "*"', async () => {
    const corsApp = createApp({ allowedOrigins: ['https://partner.example'] });
    const res = await request(corsApp).options('/api/accounts')
      .set('Origin', 'https://partner.example').set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBe('https://partner.example');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('CSRF', () => {
  test('SEC-X01 logged-in victim + request from evil origin -> 403, nothing changes', async () => {
    const { agent } = await registerAgent();
    const res = await agent.post('/api/accounts')
      .set('Origin', 'https://evil.example')
      .send({ name: 'Created by attacker', type: 'cash', currency: 'UZS' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect((await agent.get('/api/accounts')).body.data).toHaveLength(0);
  });

  test('SEC-X02 same-origin browser request (Origin matches Host) is allowed', async () => {
    const { agent } = await registerAgent();
    const res = await agent.post('/api/accounts')
      .set('Host', 'fintrack.test').set('Origin', 'http://fintrack.test')
      .send({ name: 'Mine', type: 'cash', currency: 'UZS' });
    expect(res.status).toBe(201);
  });

  test.each([
    ['application/x-www-form-urlencoded', 'name=Hacked&type=cash&currency=UZS'],
    ['text/plain', '{"name":"Hacked","type":"cash","currency":"UZS"}'],
    ['multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="name"\r\n\r\nHacked\r\n--x--'],
  ])('SEC-X03 body sent as %s (what an HTML form can send) -> 415', async (contentType, body) => {
    const { agent } = await registerAgent();
    const res = await agent.post('/api/accounts').set('Content-Type', contentType).send(body);
    expect(res.status).toBe(415);
    expect((await agent.get('/api/accounts')).body.data).toHaveLength(0);
  });

  test('SEC-X04 the session cookie is SameSite=Lax and HttpOnly', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'Cookie Check', email: uniqueEmail(), password: PASSWORD });
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });
});

describe('injection and unsafe input', () => {
  const SQL_PAYLOADS = [
    "' OR '1'='1",
    "'; DROP TABLE users; --",
    "1; DELETE FROM transactions",
    "\\' UNION SELECT password_hash FROM users --",
  ];

  test.each(SQL_PAYLOADS)('SEC-S01 SQL payload %p as login email/password -> 400/401, never 500', async (payload) => {
    const asEmail = await request(app).post('/api/auth/login').send({ email: payload, password: payload });
    const asPassword = await request(app).post('/api/auth/login').send({ email: uniqueEmail(), password: payload });
    expect(asEmail.status).toBe(400); // not a valid email -> validation
    expect(asPassword.status).toBe(401);
  });

  test('SEC-S02 SQL payloads in search are treated as plain text', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent);
    const food = await categoryByName(agent, 'Food & groceries');
    await createTransaction(agent, { accountId: acc.id, categoryId: food.id, amount: '1', occurredOn: '2026-11-01', description: 'normal' });

    for (const payload of SQL_PAYLOADS) {
      const res = await agent.get(`/api/transactions?search=${encodeURIComponent(payload)}`);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(0); // "' OR '1'='1" must NOT match every row
    }
  });

  test('SEC-S03 SQL payload stored as a description comes back verbatim; tables intact', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent);
    const food = await categoryByName(agent, 'Food & groceries');
    const tx = await createTransaction(agent, {
      accountId: acc.id, categoryId: food.id, amount: '1', occurredOn: '2026-11-01', description: "'; DROP TABLE users; --",
    });
    expect(tx.description).toBe("'; DROP TABLE users; --");
    const { rows } = await pool.query("SELECT to_regclass('public.users') AS t");
    expect(rows[0].t).toBe('users');
  });

  test('SEC-S04 SQL payloads in ids, sort and numeric filters -> 400', async () => {
    const { agent } = await registerAgent();
    const urls = [
      `/api/accounts/${encodeURIComponent('1 OR 1=1')}`,
      `/api/transactions?sort=${encodeURIComponent('amount; DROP TABLE users')}`,
      `/api/transactions?minAmount=${encodeURIComponent("0' OR '1'='1")}`,
      `/api/transactions?accountId=${encodeURIComponent('1 OR 1=1')}`,
      `/api/transactions?from=${encodeURIComponent("2026-01-01' --")}`,
    ];
    for (const url of urls) {
      expect([url, (await agent.get(url)).status]).toEqual([url, 400]);
    }
  });

  test('SEC-S05 XSS payload is stored as text and returned as JSON, never as HTML', async () => {
    const { agent } = await registerAgent();
    const acc = await createAccount(agent, { name: '<img src=x onerror=alert(1)>' });
    const food = await categoryByName(agent, 'Food & groceries');
    const tx = await createTransaction(agent, {
      accountId: acc.id, categoryId: food.id, amount: '1', occurredOn: '2026-11-01', description: '<script>alert("xss")</script>',
    });
    const res = await agent.get(`/api/transactions/${tx.id}`);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body.data.description).toBe('<script>alert("xss")</script>');
    expect(res.body.data.account.name).toBe('<img src=x onerror=alert(1)>');
    // Rendering safely (textContent, never innerHTML) is the frontend's job — tested in Phase 5/7.
  });

  test('SEC-S06 repeated query parameters (?type=a&type=b) are rejected, not merged', async () => {
    const { agent } = await registerAgent();
    const res = await agent.get('/api/transactions?type=income&type=expense');
    expect(res.status).toBe(400);
  });

  test('SEC-S07 JSON array or __proto__ keys as body cannot change behaviour', async () => {
    const { agent } = await registerAgent();
    const arrayBody = await agent.post('/api/accounts').send([{ name: 'x' }]);
    expect(arrayBody.status).toBe(400);
    const proto = await agent.post('/api/accounts')
      .set('Content-Type', 'application/json')
      .send('{"name":"Proto","type":"cash","currency":"UZS","__proto__":{"isAdmin":true},"user_id":1}');
    expect(proto.status).toBe(201);
    expect(proto.body.data).not.toHaveProperty('isAdmin');
    expect({}.isAdmin).toBeUndefined(); // global Object prototype not polluted
  });

  test('SEC-S08 password longer than 72 bytes is rejected at registration (bcrypt would silently truncate it)', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ fullName: 'Long', email: uniqueEmail(), password: `a1${'x'.repeat(80)}` });
    expect(res.status).toBe(400);
  });
});

describe('safe error messages', () => {
  test('SEC-E01 unexpected server error -> generic 500; no message, stack or SQL leaks', async () => {
    const { agent } = await registerAgent();
    const spy = jest.spyOn(accountRepository, 'list')
      .mockRejectedValueOnce(new Error('relation "secret_internal_table" does not exist at /srv/app/db.js:42'));
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await agent.get('/api/accounts');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again later.' } });
    expect(JSON.stringify(res.body)).not.toMatch(/secret_internal_table|db\.js|stack/);
    expect(errorLog).toHaveBeenCalled(); // the details ARE logged on the server for debugging
    spy.mockRestore();
    errorLog.mockRestore();
  });
});
