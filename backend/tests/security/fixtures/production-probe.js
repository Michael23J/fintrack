// Helper for production-mode.test.js. It runs in a SEPARATE Node process started with
// NODE_ENV=production, because env.js reads NODE_ENV once at start-up: production settings
// (trust proxy, Secure cookie, HSTS, JSON access log) cannot be switched on inside the Jest
// process. It sends three requests in memory (no port is opened) and prints one line:
//   PROBE_RESULT {...json...}
// The production access log lines (one JSON object per request) are printed before it.
const request = require('supertest');
const { createApp } = require('../../../src/app');
const { pool } = require('../../../src/config/db');

function pick(res) {
  return {
    status: res.status,
    setCookie: res.headers['set-cookie'] || [],
    hsts: res.headers['strict-transport-security'] || null,
    csp: res.headers['content-security-policy'] || '',
  };
}

(async () => {
  const app = createApp();
  const email = `prod.probe.${Date.now()}@test.dev`;
  const password = 'Secret123';

  // 1. Through Render's proxy: the proxy terminates HTTPS and adds X-Forwarded-Proto: https.
  const viaProxy = await request(app).post('/api/auth/register')
    .set('X-Forwarded-Proto', 'https').send({ fullName: 'Prod Probe', email, password });
  // 2. Plain HTTP, no proxy header.
  const plainHttp = await request(app).post('/api/auth/login').send({ email, password });
  // 3. A query string that must never reach the log.
  const health = await request(app).get('/api/health?probe=secret-query-value').set('X-Forwarded-Proto', 'https');

  console.log(`PROBE_RESULT ${JSON.stringify({ viaProxy: pick(viaProxy), plainHttp: pick(plainHttp), health: pick(health) })}`);
  await pool.end();
  process.exit(0); // the session store keeps a prune timer in production; exit explicitly
})().catch((err) => {
  console.error('PROBE_ERROR', err);
  process.exit(1);
});
