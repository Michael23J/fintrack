// Phase 8 — checks on the deployment configuration (render.yaml, package.json, and how the
// app connects to the hosted database). They cannot prove how Render or Neon behave — that is
// checked on the live site and recorded in docs/testing/phase8-live-test-run.md — but they stop
// the config from silently drifting (a secret pasted into render.yaml, migrations dropped from
// the start command, certificate checks switched off, ...).
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const pkg = require('../../package.json');
const { createPool } = require('../../src/config/database');
const { migrate } = require('../../scripts/migrate');

const ROOT = path.join(__dirname, '..', '..', '..');
const yaml = fs.readFileSync(path.join(ROOT, 'render.yaml'), 'utf8');

// Shaped like the strings Neon's console gives, with a made-up password and a host ending in
// ".invalid" — a name that can never resolve (RFC 6761), so even a broken check cannot reach
// a real server.
const NEON_DIRECT = 'postgresql://app:pw@ep-made-up-123.eu-central-1.aws.neon.tech.invalid/neondb?sslmode=require&channel_binding=require';
const NEON_POOLED = 'postgresql://app:pw@ep-made-up-123-pooler.eu-central-1.aws.neon.tech.invalid/neondb?sslmode=require&channel_binding=require';

// The TLS settings pg would really use for a connection, worked out WITHOUT connecting.
async function effectiveSsl(options) {
  const pool = createPool(options);
  const { ssl } = new Client(pool.options).connectionParameters;
  await pool.end();
  return ssl;
}

describe('render.yaml and package.json', () => {
  test('CFG-01 no secret values in render.yaml: SESSION_SECRET is generated, DATABASE_URL is set in the dashboard (sync: false)', () => {
    expect(yaml).toMatch(/key: SESSION_SECRET\s+generateValue: true/);
    expect(yaml).toMatch(/key: DATABASE_URL\s+sync: false/);
    expect(yaml).not.toMatch(/postgres(ql)?:\/\//); // never a connection string with a password in it
    expect(yaml).not.toMatch(/neon\.tech/); // not even the database host
  });

  test('CFG-02 Node.js is pinned to one major version with an upper bound (Render picks the version from engines)', () => {
    expect(pkg.engines.node).toBe('>=24 <25');
  });

  test('CFG-03 production settings: NODE_ENV=production, TLS to the database, health check on /api/health', () => {
    expect(yaml).toMatch(/key: NODE_ENV\s+value: production/);
    expect(yaml).toMatch(/key: DATABASE_SSL\s+value: "true"/);
    expect(yaml).toMatch(/healthCheckPath: \/api\/health\n/); // the endpoint itself is tested by MISC-01/03/04
  });

  test('CFG-04 migrations run before the server starts, Node replaces the shell (so it receives SIGTERM); build installs production dependencies only', () => {
    expect(yaml).toMatch(/startCommand: cd backend && npm run migrate && exec node server\.js\n/);
    expect(yaml).toMatch(/buildCommand: cd backend && npm ci --omit=dev\n/);
    expect(pkg.scripts.migrate).toBe('node scripts/migrate.js');
    expect(pkg.scripts.start).toBe('node server.js');
  });

  test('CFG-05 one free web service in Frankfurt and no Render database (free Render Postgres expires after 30 days — ADR-011)', () => {
    const plans = [...yaml.matchAll(/^\s+plan: (\S+)/gm)].map((m) => m[1]);
    const regions = [...yaml.matchAll(/^\s+region: (\S+)/gm)].map((m) => m[1]);
    expect(plans).toEqual(['free']);
    expect(regions).toEqual(['frankfurt']); // the Neon project is in AWS Frankfurt too (deployment guide §2)
    expect(yaml).not.toMatch(/^databases:/m);
  });
});

describe('connection to the hosted database', () => {
  test('CFG-06 TLS to the database verifies the server certificate (our setting, and Neon\'s sslmode=require URL)', async () => {
    // Local development: no TLS (the database is on the same PC).
    expect(await effectiveSsl({ connectionString: 'postgresql://u:p@localhost:5432/fintrack', ssl: false })).toBe(false);
    // DATABASE_SSL=true and a URL without sslmode: our own option is used — encrypt AND verify.
    expect(await effectiveSsl({ connectionString: 'postgresql://u:p@db.example.test:5432/fintrack', ssl: true }))
      .toEqual({ rejectUnauthorized: true });
    // Neon's URL carries sslmode=require, which overrides our option. pg 8 treats it as
    // verify-full; if an upgrade (pg 9) turns it into "encrypt only", this line fails and the
    // URL must be changed to sslmode=verify-full.
    const neon = await effectiveSsl({ connectionString: NEON_DIRECT, ssl: true });
    expect(neon).toBeTruthy();
    expect(neon.rejectUnauthorized).not.toBe(false);
  });

  test('CFG-07 migrations refuse Neon\'s pooled address (the migration lock needs one direct connection)', async () => {
    // Rejected before any connection is attempted (the host is made up).
    await expect(migrate({ connectionString: NEON_POOLED, ssl: true, log: () => {} }))
      .rejects.toThrow(/DIRECT connection string/);
  });
});
