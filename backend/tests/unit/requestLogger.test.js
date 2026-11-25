// Phase 7 — access log (src/middleware/requestLogger.js).
// Defect D-01 was found by reading the dev-server log: requests answered INSIDE a mounted
// router were logged with a shortened path ("/api/auth/me" appeared as "/me", several
// different API calls appeared as "GET /"). LOG-01 reproduces it; see
// docs/testing/test-plan-and-results.md, section "Defects".
const express = require('express');
const request = require('supertest');
const { createRequestLogger } = require('../../src/middleware/requestLogger');

// A small app with the same shape as the real one: app -> /api router -> /auth router.
function buildApp() {
  const lines = [];
  const app = express();
  app.use(express.json());
  app.use(createRequestLogger({ enabled: true, json: true, write: (line) => lines.push(JSON.parse(line)) }));

  const auth = express.Router();
  auth.get('/me', (req, res) => res.json({ ok: true }));
  auth.post('/login', (req, res, next) => next(Object.assign(new Error('nope'), { status: 401 })));
  const api = express.Router();
  api.use('/auth', auth);
  app.use('/api', api);
  app.get('/vendor/lib.css', (req, res) => res.type('css').send('body{}'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: 'x' })); // eslint-disable-line no-unused-vars
  return { app, lines };
}

// 'finish' fires when Node hands the response to the OS; wait one tick to be sure it ran.
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('access log', () => {
  test('LOG-01 a request answered inside nested routers is logged with its FULL path', async () => {
    const { app, lines } = buildApp();
    await request(app).get('/api/auth/me').expect(200);
    await flush();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ method: 'GET', path: '/api/auth/me', status: 200 });
  });

  test('LOG-02 the query string is never logged (it may contain search text)', async () => {
    const { app, lines } = buildApp();
    await request(app).get('/api/auth/me?search=my%20salary&token=abc').expect(200);
    await flush();
    expect(lines[0].path).toBe('/api/auth/me');
    expect(JSON.stringify(lines)).not.toMatch(/salary|token|abc/);
  });

  test('LOG-03 a request that ends in the error handler is logged with its full path and status', async () => {
    const { app, lines } = buildApp();
    await request(app).post('/api/auth/login').send({ email: 'a@b.c', password: 'Secret123' }).expect(401);
    await flush();
    expect(lines[0]).toMatchObject({ method: 'POST', path: '/api/auth/login', status: 401 });
  });

  test('LOG-04 only time/method/path/status/ms are logged: no body, cookie or header values; static files skipped', async () => {
    const { app, lines } = buildApp();
    await request(app).post('/api/auth/login').set('Cookie', 'fintrack.sid=s%3Asecret-session-id')
      .send({ email: 'victim@test.dev', password: 'TopSecret99' });
    await request(app).get('/vendor/lib.css').expect(200);
    await flush();
    expect(lines).toHaveLength(1); // the static file produced no line
    expect(Object.keys(lines[0]).sort()).toEqual(['method', 'ms', 'path', 'status', 'time']);
    expect(JSON.stringify(lines)).not.toMatch(/TopSecret99|victim@test\.dev|secret-session-id/);
  });
});
