// Starts FinTrack for the load test (tests/load/load-test.js) — never used in production.
// It is the normal app with two differences:
//  - the rate limits are raised: with the real API limit (600 requests per 15 minutes per IP)
//    every request after the first 600 would get 429, and the test would measure the limiter;
//  - its own rate-limit key prefix, so its counters never mix with the dev server's.
//
//   node tests/load/load-server.js <port>
const { pool } = require('../../src/config/db');
const { createApp } = require('../../src/app');

const port = Number(process.argv[2] || 3100);
const NO_PRACTICAL_LIMIT = { windowMs: 60_000, limit: 10_000_000 };

const app = createApp({
  rateLimits: { api: NO_PRACTICAL_LIMIT, login: NO_PRACTICAL_LIMIT, register: NO_PRACTICAL_LIMIT },
  rateLimitKeyPrefix: 'load-test',
});

const server = app.listen(port, () => console.error(`LOAD_SERVER_READY ${port}`));
server.on('error', (err) => {
  console.error(`LOAD_SERVER_ERROR ${err.code || err.message}`);
  process.exit(1);
});

process.on('SIGTERM', () => server.close(() => pool.end().then(() => process.exit(0))));
