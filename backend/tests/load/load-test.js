#!/usr/bin/env node
// Local load test: how FinTrack's main endpoints behave when many requests arrive at once.
//
//   node tests/load/load-test.js [--port 3100] [--duration 15] [--out <folder>]
//
// What it does:
//  1. starts tests/load/load-server.js (the normal app, rate limits raised) in a child process;
//  2. creates a throw-away user through the API with 200 transactions over the last 60 days;
//  3. measures one rate-limit counter update against a plain "SELECT 1" (cost of ADR-012);
//  4. runs each scenario below with autocannon for --duration seconds;
//  5. deletes the user again (the database cascade removes its data) and stops the server;
//  6. writes load-test-results.json with the raw numbers and checks them against TARGET.
//
// Only this PC is measured: server, database and load generator share one machine and talk
// over localhost. Nothing here says how fast the live site on Render's free plan is.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const autocannon = require('autocannon');
const { pool } = require('../../src/config/db');
const rateLimitRepository = require('../../src/repositories/rateLimitRepository');
const { todayUtc, addDays } = require('../../src/utils/dates');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const PORT = Number(arg('port', 3100));
const DURATION = Number(arg('duration', 15));
const OUT = path.resolve(arg('out', '.'));
const BASE = `http://localhost:${PORT}`;

// Decided BEFORE the first run (2026-12-16). FinTrack is a personal tracker for a few users, so
// the target is modest: 10 requests in flight at the same time, no failures, and 95% of the
// answers within half a second. The 50-connection run is reported without a latency target.
const TARGET = {
  description: 'At 10 concurrent connections every scenario answers only 2xx, with no errors or timeouts, and p95 latency < 500 ms. At 50 connections: only 2xx, no errors or timeouts.',
  p95MsAt10: 500,
};

const MONTH = todayUtc().slice(0, 7);
const SCENARIOS = [
  { id: 'LOAD-01', name: 'GET /api/health (anonymous; one DB query + rate-limit counter)', path: '/api/health', connections: 10 },
  { id: 'LOAD-02', name: 'GET /api/transactions (logged in, page of 20, 200 rows in total)', path: '/api/transactions', auth: true, connections: 10 },
  { id: 'LOAD-03', name: `GET /api/dashboard/summary?month=${MONTH} (logged in)`, path: `/api/dashboard/summary?month=${MONTH}`, auth: true, connections: 10 },
  { id: 'LOAD-04', name: 'GET /api/transactions with 50 connections (logged in)', path: '/api/transactions', auth: true, connections: 50 },
  { id: 'LOAD-05', name: 'POST /api/transactions (logged in, writes a row per request)', path: '/api/transactions', auth: true, connections: 10, write: true },
];

function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

const round = (n) => (n === null ? null : Math.round(n * 100) / 100);

async function api(method, urlPath, { body, cookie } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${urlPath} -> ${res.status} ${text.slice(0, 200)}`);
  return { res, json: text ? JSON.parse(text) : null };
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'load-server.js'), String(PORT)], {
      cwd: path.join(__dirname, '..', '..'),
      env: { ...process.env, NODE_ENV: 'development' },
      stdio: ['ignore', 'ignore', 'pipe'], // access log lines are discarded (but still written)
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stderr.includes('LOAD_SERVER_READY')) resolve(child);
    });
    child.on('exit', (code) => reject(new Error(`load server exited (${code}): ${stderr.slice(0, 500)}`)));
  });
}

// One rate-limit counter update (ADR-012) compared with the smallest possible query.
async function measureRateLimitCost(samples = 1000) {
  const time = async (fn) => {
    const ms = [];
    for (let i = 0; i < samples; i += 1) {
      const start = process.hrtime.bigint();
      await fn(i);
      ms.push(Number(process.hrtime.bigint() - start) / 1e6);
    }
    ms.sort((a, b) => a - b);
    return { samples, medianMs: round(percentile(ms, 0.5)), p95Ms: round(percentile(ms, 0.95)) };
  };
  const selectOne = await time(() => pool.query('SELECT 1'));
  const increment = await time((i) => rateLimitRepository.increment(`load-bench:${i % 10}`, 60_000));
  await pool.query("DELETE FROM rate_limit_hits WHERE key LIKE 'load-bench:%'");
  return { selectOne, rateLimitIncrement: increment };
}

function runScenario(scenario, cookie, accountId, categoryId) {
  const headers = { ...(scenario.auth ? { Cookie: cookie } : {}) };
  const opts = { url: `${BASE}${scenario.path}`, connections: scenario.connections, duration: DURATION, headers };
  if (scenario.write) {
    opts.method = 'POST';
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify({ accountId, categoryId, amount: '12500.00', occurredOn: todayUtc(), description: 'load test' });
  }
  return new Promise((resolve, reject) => {
    const times = [];
    const instance = autocannon(opts, (err, result) => {
      if (err) return reject(err);
      times.sort((a, b) => a - b);
      return resolve({
        id: scenario.id,
        name: scenario.name,
        connections: scenario.connections,
        durationSeconds: DURATION,
        requests: result.requests.total,
        requestsPerSecond: round(result.requests.average),
        latencyMs: {
          p50: round(percentile(times, 0.5)),
          p95: round(percentile(times, 0.95)),
          p99: round(percentile(times, 0.99)),
          max: round(times[times.length - 1] ?? null),
        },
        status: { '2xx': result['2xx'], non2xx: result.non2xx, '4xx': result['4xx'], '5xx': result['5xx'] },
        errors: result.errors,
        timeouts: result.timeouts,
      });
    });
    instance.on('response', (client, statusCode, resBytes, responseTime) => times.push(responseTime));
  });
}

function judge(s) {
  const clean = s.status.non2xx === 0 && s.errors === 0 && s.timeouts === 0;
  if (s.connections === 10) return clean && s.latencyMs.p95 < TARGET.p95MsAt10;
  return clean;
}

// Something else already answering on the port would receive the whole test (and use up its
// rate limits), so the test refuses to start instead.
async function assertPortFree() {
  try {
    await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
  } catch {
    return; // nothing answered: the port is free
  }
  throw new Error(`port ${PORT} is already in use by another server; choose one with --port`);
}

(async () => {
  await assertPortFree();
  const server = await startServer();
  const password = crypto.randomBytes(18).toString('base64url'); // throw-away, never printed
  let cookie;
  try {
    // --- test data -----------------------------------------------------------------------
    const email = `load.${Date.now()}@example.test`;
    const reg = await api('POST', '/api/auth/register', { body: { fullName: 'Load Test', email, password } });
    cookie = reg.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const account = (await api('POST', '/api/accounts', {
      cookie, body: { name: 'Load card', type: 'card', currency: 'UZS', openingBalance: '1000000' },
    })).json.data;
    const categories = (await api('GET', '/api/categories', { cookie })).json.data;
    const food = categories.find((c) => c.name === 'Food & groceries');
    const salary = categories.find((c) => c.name === 'Salary');
    for (let i = 0; i < 200; i += 1) {
      await api('POST', '/api/transactions', {
        cookie,
        body: {
          accountId: account.id,
          categoryId: i % 10 === 0 ? salary.id : food.id,
          amount: `${1000 + i * 250}.00`,
          occurredOn: addDays(todayUtc(), -(i % 60)),
          description: `Load row ${i}`,
        },
      });
    }

    // --- measurements --------------------------------------------------------------------
    const rateLimitCost = await measureRateLimitCost();
    const results = [];
    for (const scenario of SCENARIOS) {
      const r = await runScenario(scenario, cookie, account.id, food.id);
      r.meetsTarget = judge(r);
      results.push(r);
      console.log(`${r.id}  ${r.meetsTarget ? 'MEETS TARGET' : 'MISSES TARGET'}  ${r.requests} req, ${r.requestsPerSecond} req/s, `
        + `p50 ${r.latencyMs.p50} ms, p95 ${r.latencyMs.p95} ms, p99 ${r.latencyMs.p99} ms, `
        + `non-2xx ${r.status.non2xx}, errors ${r.errors}, timeouts ${r.timeouts}  — ${r.name}`);
    }

    const pgVersion = (await pool.query('SHOW server_version')).rows[0].server_version;
    const report = {
      date: new Date().toISOString(),
      tool: `autocannon ${require('autocannon/package.json').version}`,
      machine: {
        os: `${os.type()} ${os.release()}`,
        cpu: os.cpus()[0].model,
        logicalCpus: os.cpus().length,
        memoryGB: Math.round(os.totalmem() / 1024 ** 3),
        node: process.version,
        postgres: pgVersion,
        note: 'Server, PostgreSQL and the load generator run on the same PC over localhost.',
      },
      serverMode: 'NODE_ENV=development, access log on, rate limits raised (tests/load/load-server.js)',
      target: TARGET,
      rateLimitCost,
      scenarios: results,
      allMeetTarget: results.every((r) => r.meetsTarget),
    };
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'load-test-results.json'), `${JSON.stringify(report, null, 2)}\n`);
    console.log(`rate-limit counter update: median ${rateLimitCost.rateLimitIncrement.medianMs} ms `
      + `(SELECT 1: ${rateLimitCost.selectOne.medianMs} ms)`);
    console.log(`${report.allMeetTarget ? 'ALL SCENARIOS MEET THE TARGET' : 'SOME SCENARIOS MISS THE TARGET'} -> ${path.join(OUT, 'load-test-results.json')}`);
  } finally {
    // --- clean-up: the user (and by cascade its accounts and transactions) is deleted ----
    if (cookie) await api('DELETE', '/api/users/me', { cookie, body: { password } }).catch((e) => console.error('clean-up:', e.message));
    await pool.query("DELETE FROM rate_limit_hits WHERE key LIKE 'load-test:%'");
    await pool.end();
    server.kill();
  }
})().catch((err) => {
  console.error('LOAD TEST FAILED:', err.message);
  process.exit(1);
});
