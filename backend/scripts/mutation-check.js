#!/usr/bin/env node
// Mutation check (Phase 7): proves that important tests really protect the code.
// For each mutation it (1) breaks one protection in the source on purpose, (2) runs the test
// that should notice, (3) records whether that test FAILED (= good, the mutant was "killed"),
// and (4) always restores the original file and checks it is byte-for-byte identical.
//
//   node scripts/mutation-check.js [outputFile.json]
//
// Needs the test database (like npm test). Do not run it while editing the same files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const JEST = path.join(ROOT, 'node_modules', 'jest', 'bin', 'jest.js');

const MUTATIONS = [
  {
    id: 'M-01', protects: 'DB-10 transaction integrity',
    file: 'src/config/db.js',
    find: "await client.query('ROLLBACK');", replace: "await client.query('COMMIT');",
    test: 'tests/integration/withTransaction.test.js', name: 'DB-S2[789]',
  },
  {
    id: 'M-02', protects: 'SEC-03 Secure cookie in production',
    file: 'src/config/session.js',
    find: 'secure: env.isProduction,', replace: 'secure: false,',
    test: 'tests/security/production-mode.test.js', name: 'SEC-P0[12]',
  },
  {
    id: 'M-03', protects: 'WS-06 health check reports a database outage',
    file: 'src/services/healthService.js',
    find: 'return false;', replace: 'return true;',
    test: 'tests/integration/health.test.js', name: 'MISC-03',
  },
  {
    id: 'M-04', protects: 'WS-05 no request bodies (passwords) in the access log',
    file: 'src/middleware/requestLogger.js',
    find: 'method: req.method,', replace: 'method: req.method, body: req.body,',
    test: 'tests/unit/requestLogger.test.js', name: 'LOG-04',
  },
  {
    id: 'M-05', protects: 'D-01 regression: full request path in the access log',
    file: 'src/middleware/requestLogger.js',
    find: '        path,\n', replace: '        path: req.path,\n',
    test: 'tests/unit/requestLogger.test.js', name: 'LOG-01',
  },
  {
    id: 'M-06', protects: 'D-03 regression: stale session is destroyed (no redirect loop)',
    file: 'src/controllers/authController.js',
    find: "if (err.code === 'UNAUTHENTICATED') {", replace: 'if (false) {',
    test: 'tests/integration/auth.test.js', name: 'AUTH-17',
  },
  {
    id: 'M-07', protects: 'Phase 8: no secret written into render.yaml',
    file: '../render.yaml',
    find: 'generateValue: true', replace: 'value: my-hard-coded-session-secret',
    test: 'tests/unit/deploy-config.test.js', name: 'CFG-01',
  },
  {
    id: 'M-08', protects: 'Phase 8 (ADR-011): the database certificate is verified, not "encrypt only"',
    file: 'src/config/database.js',
    find: 'return { rejectUnauthorized: true };', replace: 'return { rejectUnauthorized: false };',
    test: 'tests/unit/deploy-config.test.js', name: 'CFG-06',
  },
  {
    id: 'M-09', protects: 'Phase 8 (ADR-011): migrations refuse a pooled address (session advisory lock)',
    file: 'scripts/migrate.js',
    find: "if (host.includes('-pooler.')) {", replace: 'if (false) {',
    test: 'tests/unit/deploy-config.test.js', name: 'CFG-07',
  },
  {
    id: 'M-10', protects: 'WS-03: the server stops when the database is unreachable',
    file: 'server.js',
    find: "console.error('Cannot connect to PostgreSQL:', err.message);\n    process.exit(1);",
    replace: "console.error('Cannot connect to PostgreSQL:', err.message);",
    test: 'tests/unit/startup.test.js', name: 'MISC-06',
  },
  {
    id: 'M-11', protects: 'WS-03: a missing required environment variable stops the app',
    file: 'src/config/env.js',
    find: 'if (!value) {', replace: 'if (false) {',
    test: 'tests/unit/startup.test.js', name: 'MISC-05',
  },
  {
    id: 'M-12', protects: 'FR-17: exported text cannot run as a spreadsheet formula (CSV injection)',
    file: 'src/utils/csv.js',
    find: "if (formula) text = `'${text}`;", replace: '',
    test: 'tests/integration/transactions-export.test.js', name: 'CSV-07',
  },
  {
    id: 'M-13', protects: 'FR-17: one export is capped at 10,000 rows (no unbounded file in memory)',
    file: 'src/services/transactionService.js',
    find: 'if (items.length > MAX_EXPORT_ROWS) {', replace: 'if (false) {',
    test: 'tests/integration/transactions-export.test.js', name: 'CSV-08',
  },
  {
    id: 'M-14', protects: 'ADR-012: rate-limit counters are shared by all instances (not kept in memory)',
    file: 'src/middleware/rateLimiters.js',
    find: '    store: new PostgresRateLimitStore({ prefix: `${keyPrefix}:${name}:`, db }),\n', replace: '',
    test: 'tests/security/rate-limit-store.test.js', name: 'SEC-RL04',
  },
  {
    id: 'M-15', protects: 'ADR-012: a counter starts again at 1 when its window has ended',
    file: 'src/repositories/rateLimitRepository.js',
    find: 'hits     = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END,',
    replace: 'hits     = rate_limit_hits.hits + 1,',
    test: 'tests/security/rate-limit-store.test.js', name: 'SEC-RL06',
  },
  {
    id: 'M-16', protects: 'ADR-012: expired counters (with IP addresses) are deleted',
    file: 'src/middleware/rateLimitStore.js',
    find: '      await rateLimitRepository.deleteExpired(this.db);', replace: '',
    test: 'tests/security/rate-limit-store.test.js', name: 'SEC-RL07',
  },
  {
    id: 'M-17', protects: 'ADR-012: a database error in the limiter does not block requests',
    file: 'src/middleware/rateLimiters.js',
    find: 'passOnStoreError: true,', replace: 'passOnStoreError: false,',
    test: 'tests/security/rate-limit-store.test.js', name: 'SEC-RL08',
  },
];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function runOne(m) {
  const file = path.join(ROOT, m.file);
  const original = fs.readFileSync(file);
  const text = original.toString('utf8').replace(/\r\n/g, '\n');
  const occurrences = text.split(m.find).length - 1;
  if (occurrences !== 1) throw new Error(`${m.id}: expected exactly 1 occurrence of the mutation target in ${m.file}, found ${occurrences}`);

  const outFile = path.join(ROOT, `.mutation-${m.id}.json`);
  try {
    fs.writeFileSync(file, text.replace(m.find, m.replace));
    spawnSync(process.execPath, [JEST, '--runInBand', m.test, '-t', m.name, '--json', `--outputFile=${outFile}`], {
      cwd: ROOT, encoding: 'utf8', timeout: 180_000,
    });
    const report = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    const targeted = report.testResults.flatMap((s) => s.assertionResults).filter((a) => a.status !== 'pending');
    const failed = targeted.filter((a) => a.status === 'failed').map((a) => a.title);
    return {
      id: m.id, protects: m.protects, file: m.file, mutation: `${m.find.trim()}  ->  ${m.replace.trim()}`,
      test: `${m.test} (-t "${m.name}")`, testsRun: targeted.length, testsFailed: failed,
      result: failed.length > 0 ? 'KILLED (test failed as it should)' : 'SURVIVED (test did not notice!)',
    };
  } finally {
    fs.writeFileSync(file, original); // always restore, even if Jest crashed
    fs.rmSync(outFile, { force: true });
    if (sha256(fs.readFileSync(file)) !== sha256(original)) throw new Error(`${m.id}: ${m.file} was NOT restored correctly`);
  }
}

const results = MUTATIONS.map((m) => {
  const r = runOne(m);
  console.log(`${r.id}  ${r.result}  — ${r.protects}`);
  return r;
});
const summary = {
  ranAt: new Date().toISOString(), node: process.version,
  killed: results.filter((r) => r.result.startsWith('KILLED')).length, total: results.length, results,
};
if (process.argv[2]) fs.writeFileSync(process.argv[2], `${JSON.stringify(summary, null, 2)}\n`);
console.log(`${summary.killed}/${summary.total} mutants killed; all files restored.`);
process.exit(summary.killed === summary.total ? 0 : 1);
