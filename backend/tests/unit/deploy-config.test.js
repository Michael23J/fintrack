// Phase 8 — checks on the deployment configuration (render.yaml + package.json).
// They cannot prove how Render behaves — that is checked on the live site and recorded in
// docs/testing/phase8-live-test-run.md — but they stop the config from silently drifting
// (a secret pasted into render.yaml, migrations dropped from the start command, ...).
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../../package.json');

const ROOT = path.join(__dirname, '..', '..', '..');
const yaml = fs.readFileSync(path.join(ROOT, 'render.yaml'), 'utf8');

describe('render.yaml and package.json', () => {
  test('CFG-01 no secret values in render.yaml: SESSION_SECRET is generated, DATABASE_URL comes from the database', () => {
    expect(yaml).toMatch(/key: SESSION_SECRET\s+generateValue: true/);
    expect(yaml).toMatch(/key: DATABASE_URL\s+fromDatabase:\s+name: fintrack-db\s+property: connectionString/);
    expect(yaml).not.toMatch(/postgres(ql)?:\/\//); // never a connection string with a password in it
  });

  test('CFG-02 Node.js is pinned to one major version with an upper bound (Render picks the version from engines)', () => {
    expect(pkg.engines.node).toBe('>=24 <25');
  });

  test('CFG-03 production settings: NODE_ENV=production, TLS to the database, health check on /api/health', () => {
    expect(yaml).toMatch(/key: NODE_ENV\s+value: production/);
    expect(yaml).toMatch(/key: DATABASE_SSL\s+value: "true"/);
    expect(yaml).toMatch(/healthCheckPath: \/api\/health\n/); // the endpoint itself is tested by MISC-01/03/04
  });

  test('CFG-04 migrations run before the server starts; build installs production dependencies only', () => {
    expect(yaml).toMatch(/startCommand: cd backend && npm run migrate && npm start\n/);
    expect(yaml).toMatch(/buildCommand: cd backend && npm ci --omit=dev\n/);
    expect(pkg.scripts.migrate).toBe('node scripts/migrate.js');
    expect(pkg.scripts.start).toBe('node server.js');
  });

  test('CFG-05 web service and database are free plans in the same region (internal network address)', () => {
    const plans = [...yaml.matchAll(/^\s+plan: (\S+)/gm)].map((m) => m[1]);
    const regions = [...yaml.matchAll(/^\s+region: (\S+)/gm)].map((m) => m[1]);
    expect(plans).toEqual(['free', 'free']);
    expect(regions).toHaveLength(2);
    expect(new Set(regions).size).toBe(1);
  });
});
