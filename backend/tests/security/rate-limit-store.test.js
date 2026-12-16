// Rate-limit counters in PostgreSQL (ADR-012): shared between app instances, kept across
// restarts, reset after the window, cleaned up, and never a reason to fail a request.
const express = require('express');
const { Pool } = require('pg');
const request = require('supertest');
const { pool } = require('../../src/config/db');
const { createApp } = require('../../src/app');
const { createRateLimiters } = require('../../src/middleware/rateLimiters');
const { PostgresRateLimitStore } = require('../../src/middleware/rateLimitStore');
const { PASSWORD, uniqueEmail, registerAgent } = require('../helpers');

afterAll(() => pool.end());

const lowLimits = {
  login: { windowMs: 60_000, limit: 3 },
  register: { windowMs: 60_000, limit: 2 },
  api: { windowMs: 60_000, limit: 1000 },
};

// Rows that belong to one test app (its keys start with its own prefix).
async function rowsFor(prefix) {
  const { rows } = await pool.query(
    'SELECT key, hits, reset_at FROM rate_limit_hits WHERE key LIKE $1 ORDER BY key',
    [`${prefix}:%`],
  );
  return rows;
}

const failedLogin = (app, email) => request(app).post('/api/auth/login').send({ email, password: 'Wrong1234' });
const register = (app) => request(app).post('/api/auth/register')
  .send({ fullName: 'Bot', email: uniqueEmail('bot'), password: PASSWORD });

describe('rate-limit counters in PostgreSQL', () => {
  test('SEC-RL04 two instances of the app share one counter (like two servers behind Render)', async () => {
    const prefix = uniqueEmail('rl');
    const serverA = createApp({ rateLimits: lowLimits, rateLimitKeyPrefix: prefix });
    const serverB = createApp({ rateLimits: lowLimits, rateLimitKeyPrefix: prefix });
    const { email } = await registerAgent();

    expect((await failedLogin(serverA, email)).status).toBe(401);
    expect((await failedLogin(serverA, email)).status).toBe(401);
    expect((await failedLogin(serverB, email)).status).toBe(401); // 3rd failed attempt in total
    expect((await failedLogin(serverB, email)).status).toBe(429); // B knows about A's attempts
    expect((await failedLogin(serverA, email)).status).toBe(429);
  });

  test('SEC-RL05 the counters survive a restart (a new app instance starts with the old counts)', async () => {
    const prefix = uniqueEmail('rl');
    const beforeRestart = createApp({ rateLimits: lowLimits, rateLimitKeyPrefix: prefix });
    expect((await register(beforeRestart)).status).toBe(201);
    expect((await register(beforeRestart)).status).toBe(201);

    // A restart builds new limiter objects; with the old in-memory store they started at 0.
    const afterRestart = createApp({ rateLimits: lowLimits, rateLimitKeyPrefix: prefix });
    expect((await register(afterRestart)).status).toBe(429);
    const registerRow = (await rowsFor(prefix)).find((row) => row.key.startsWith(`${prefix}:register:`));
    expect(registerRow.hits).toBe(3);
  });

  test('SEC-RL06 when the window has ended, counting starts again from 1', async () => {
    const prefix = uniqueEmail('rl');
    const app = createApp({ rateLimits: lowLimits, rateLimitKeyPrefix: prefix });
    await register(app);
    await register(app);
    expect((await register(app)).status).toBe(429);

    // Move the end of this app's windows into the past instead of waiting a minute.
    await pool.query("UPDATE rate_limit_hits SET reset_at = now() - interval '1 second' WHERE key LIKE $1", [`${prefix}:%`]);
    expect((await register(app)).status).toBe(201);
    const registerRow = (await rowsFor(prefix)).find((row) => row.key.startsWith(`${prefix}:register:`));
    expect(registerRow.hits).toBe(1);
    expect(registerRow.reset_at.getTime()).toBeGreaterThan(Date.now());
  });

  test('SEC-RL07 rows whose window has ended are deleted (IP addresses are not kept)', async () => {
    const prefix = uniqueEmail('rl');
    await pool.query(
      `INSERT INTO rate_limit_hits (key, hits, reset_at) VALUES
         ($1, 5, now() - interval '1 minute'), ($2, 5, now() + interval '1 minute')`,
      [`${prefix}:api:203.0.113.7`, `${prefix}:api:203.0.113.8`],
    );
    const store = new PostgresRateLimitStore({ prefix: `${prefix}:api:` });
    store.init({ windowMs: 60_000 });
    await store.increment('198.51.100.1'); // the first increment also runs the clean-up

    expect((await rowsFor(prefix)).map((row) => [row.key, row.hits])).toEqual([
      [`${prefix}:api:198.51.100.1`, 1],
      [`${prefix}:api:203.0.113.8`, 5], // window not over yet: kept
    ]);
  });

  test('SEC-RL08 if the database cannot be reached, requests still pass and the error is logged', async () => {
    // A real connection that fails: nothing listens on port 1.
    const unreachable = new Pool({
      host: '127.0.0.1', port: 1, user: 'nobody', database: 'none', connectionTimeoutMillis: 2000,
    });
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const limiters = createRateLimiters(lowLimits, { keyPrefix: uniqueEmail('rl'), db: unreachable });
      const app = express();
      app.get('/ping', limiters.api, (req, res) => res.json({ data: 'pong' }));

      const res = await request(app).get('/ping');
      expect(res.status).toBe(200);
      expect(res.body.data).toBe('pong');
      expect(errors.mock.calls.flat().join(' ')).toContain('allowing request without rate-limiting');
    } finally {
      errors.mockRestore();
      await unreachable.end();
    }
  }, 20_000);
});
