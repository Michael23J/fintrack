// Startup checks (WS-03): with a broken configuration the app must refuse to start, instead of
// failing later in the middle of a request. Each case runs in its own child process, so a crash
// cannot affect Jest itself.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const BACKEND = path.join(__dirname, '..', '..');
const LOAD_ENV = "require('./src/config/env'); console.log('configuration loaded');";

function run(args, envOverrides, timeout = 15_000) {
  return spawnSync(process.execPath, args, {
    cwd: BACKEND,
    env: { ...process.env, ...envOverrides },
    encoding: 'utf8',
    timeout,
  });
}

describe('startup checks', () => {
  test('MISC-05 a missing required variable, or a short SESSION_SECRET in production, stops the app at startup', () => {
    // An empty value counts as missing (dotenv never overrides a variable that already exists).
    const missing = run(['-e', LOAD_ENV], { DATABASE_URL: '' });
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toMatch(/Missing required environment variable: DATABASE_URL/);
    expect(missing.stdout).not.toMatch(/configuration loaded/);

    const weak = run(['-e', LOAD_ENV], { NODE_ENV: 'production', SESSION_SECRET: 'too-short' });
    expect(weak.status).not.toBe(0);
    expect(weak.stderr).toMatch(/SESSION_SECRET must be at least 32 characters in production/);

    const badZone = run(['-e', LOAD_ENV], { APP_TIME_ZONE: 'Mars/Olympus' });
    expect(badZone.status).not.toBe(0);
    expect(badZone.stderr).toMatch(/APP_TIME_ZONE is not a valid IANA time zone/);
  }, 30_000);

  test('MISC-06 an unreachable database makes server.js exit with code 1 before it listens on a port', () => {
    // Port 1 on this machine is closed, so the first query fails at once (connection refused).
    const result = run(['server.js'], {
      DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:1/none',
      DATABASE_SSL: 'false',
      PORT: '0',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Cannot connect to PostgreSQL/);
    expect(result.stdout).not.toMatch(/listening on port/);
  }, 30_000);
});
