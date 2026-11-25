// Phase 7 — production-only protections (SEC-03, SEC-17 locally, WS-05).
// In Phase 4 these were checked by hand (docs/testing/phase4-test-run.md, "simulated proxy");
// now they are an automated test. The app runs with NODE_ENV=production in a child process
// (see fixtures/production-probe.js) against the TEST database. Render itself is checked
// in Phase 8 — this only simulates its HTTPS proxy with the X-Forwarded-Proto header.
const { execFile } = require('node:child_process');
const path = require('node:path');

let result;
let accessLog;

beforeAll(async () => {
  const stdout = await new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(__dirname, 'fixtures', 'production-probe.js')], {
      env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: process.env.TEST_DATABASE_URL },
      timeout: 30_000,
    }, (err, out, errOut) => (err ? reject(new Error(`${err.message}\n${errOut}`)) : resolve(out)));
  });
  const lines = stdout.split(/\r?\n/).filter(Boolean);
  result = JSON.parse(lines.find((l) => l.startsWith('PROBE_RESULT ')).slice('PROBE_RESULT '.length));
  accessLog = lines.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
}, 40_000);

describe('production mode (behind an HTTPS proxy)', () => {
  test('SEC-P01 via the HTTPS proxy the session cookie is Secure, HttpOnly and SameSite=Lax', () => {
    expect(result.viaProxy.status).toBe(201);
    const cookie = result.viaProxy.setCookie.find((c) => c.startsWith('fintrack.sid='));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
  });

  test('SEC-P02 over plain HTTP the session cookie is withheld (a Secure cookie is never sent unencrypted)', () => {
    expect(result.plainHttp.status).toBe(200);
    expect(result.plainHttp.setCookie.some((c) => c.startsWith('fintrack.sid='))).toBe(false);
  });

  test('SEC-P03 production responses carry HSTS and CSP upgrade-insecure-requests', () => {
    expect(result.health.status).toBe(200);
    expect(result.health.hsts).toMatch(/max-age=\d+/);
    expect(result.health.csp).toContain('upgrade-insecure-requests');
  });

  test('SEC-P04 production access log: one JSON line per request, full path, no query string', () => {
    expect(accessLog.map((e) => `${e.method} ${e.path} ${e.status}`)).toEqual([
      'POST /api/auth/register 201',
      'POST /api/auth/login 200',
      'GET /api/health 200',
    ]);
    expect(JSON.stringify(accessLog)).not.toContain('secret-query-value');
  });
});
