// Unit tests for scripts/db-backup.js — the parts that decide WHERE a backup goes, HOW the
// source is reached and WHEN a restore counts as identical. No database is used here: the real
// backup + restore run is recorded as evidence (docs/testing/.../backup-restore-check.txt).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const backup = require('../../scripts/db-backup');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const table = (rows, md5) => ({ rows, md5 });
const snapshot = (tables) => ({ serverVersion: '18.3', tables });

describe('db-backup script', () => {
  test('BACKUP-01 a Neon address becomes PG* variables: direct host, verify-full, decoded password', () => {
    const env = backup.connectionEnv(
      'postgresql://owner:p%40ss%2Fword@ep-test-123-pooler.eu-central-1.aws.neon.invalid/neondb?sslmode=require&channel_binding=require',
      'C:/ca.pem',
    );
    expect(env).toMatchObject({
      PGHOST: 'ep-test-123.eu-central-1.aws.neon.invalid', // "-pooler" removed: pg_dump needs the direct host
      PGPORT: '5432',
      PGUSER: 'owner',
      PGPASSWORD: 'p@ss/word',
      PGDATABASE: 'neondb',
      PGSSLMODE: 'verify-full', // "require" alone would not check the certificate
      PGSSLROOTCERT: 'C:/ca.pem',
      PGCHANNELBINDING: 'require',
      PGTZ: 'UTC',
    });
  });

  test('BACKUP-02 a local address has no TLS settings; other schemes and broken strings are refused', () => {
    const env = backup.connectionEnv('postgresql://user:pw@localhost:5432/fintrack', null);
    expect(env.PGHOST).toBe('localhost');
    expect(env.PGSSLMODE).toBeUndefined();
    expect(() => backup.connectionEnv('mysql://user:pw@localhost/db', null)).toThrow('postgresql://');
    expect(() => backup.connectionEnv('not a url', null)).toThrow('not a valid URL');
  });

  test('BACKUP-03 backups are refused inside the repository (they contain personal data)', () => {
    expect(() => backup.assertOutsideRepo(REPO_ROOT)).toThrow('outside the repository');
    expect(() => backup.assertOutsideRepo(path.join(REPO_ROOT, 'docs', 'testing'))).toThrow('outside the repository');
    expect(() => backup.assertOutsideRepo(path.join(os.tmpdir(), 'fintrack-backups'))).not.toThrow();
  });

  test('BACKUP-04 a restore passes only when every backed-up table has the same rows and fingerprint', () => {
    const source = snapshot({
      users: table(2, 'aaa'), transactions: table(5, 'bbb'), session: table(3, 'ccc'), rate_limit_hits: table(1, 'ddd'),
    });
    const good = snapshot({
      users: table(2, 'aaa'), transactions: table(5, 'bbb'), session: table(0, 'x'), rate_limit_hits: table(0, 'x'),
    });
    expect(backup.compareRestore(source, good).pass).toBe(true);

    const changedContent = snapshot({ ...good.tables, transactions: table(5, 'CHANGED') }); // same count, other data
    const result = backup.compareRestore(source, changedContent);
    expect(result.pass).toBe(false);
    expect(result.rows.find((r) => r.name === 'transactions').verdict).toBe('DIFFERENT');

    const { users, ...withoutUsers } = good.tables;
    expect(users).toBeDefined();
    expect(backup.compareRestore(source, snapshot(withoutUsers)).pass).toBe(false);

    const sessionsCopied = snapshot({ ...good.tables, session: table(3, 'ccc') }); // must NOT be in a backup
    expect(backup.compareRestore(source, sessionsCopied).pass).toBe(false);
  });

  test('BACKUP-05 psql output is parsed, and a change between two fingerprints is noticed', () => {
    const before = backup.parseFingerprint('server_version|18.7|\r\nusers|2|aaa\r\ntransactions|5|bbb\r\n');
    expect(before).toEqual({ serverVersion: '18.7', tables: { users: table(2, 'aaa'), transactions: table(5, 'bbb') } });
    const after = backup.parseFingerprint('users|2|aaa\ntransactions|6|eee\n');
    expect(backup.sameData(before, before)).toBe(true);
    expect(backup.sameData(before, after)).toBe(false);
    expect(backup.changedTables(before, after)).toEqual(['transactions']);
    // sessions and rate-limit counters change on every request of a running site; they are not backed up
    const busySite = snapshot({ ...before.tables, session: table(9, 'new'), rate_limit_hits: table(4, 'new') });
    expect(backup.sameData(before, busySite)).toBe(true);
  });

  test('BACKUP-07 Neon-only column options are removed from the restore script, stored data never', () => {
    const script = [
      'CREATE TABLE public.accounts (',
      '    id bigint NOT NULL',
      ');',
      'ALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=28906632);',
      'COPY public.transactions (id, description) FROM stdin;',
      '1\tALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=1);',
      'ALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=1);', // a stored value, not a statement
      '\\.',
      'ALTER TABLE ONLY public.users ALTER COLUMN email SET (pg_attver=7);',
      'ALTER TABLE ONLY public.users ALTER COLUMN email SET (n_distinct=100);',
    ].join('\r\n'); // pg_restore writes CRLF on Windows
    const { sql, removed } = backup.stripNeonColumnOptions(script);
    expect(removed).toBe(2);
    const lines = sql.split('\n');
    expect(lines).toContain('ALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=1);');
    expect(lines).toContain('1\tALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=1);');
    expect(lines).toContain('ALTER TABLE ONLY public.users ALTER COLUMN email SET (n_distinct=100);');
    expect(lines).not.toContain('ALTER TABLE ONLY public.accounts ALTER COLUMN id SET (pg_attver=28906632);');
  });

  test('BACKUP-06 only the oldest backup files are removed, other files are left alone', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fintrack-backup-test-'));
    try {
      const dumps = ['20261201-210000', '20261202-210000', '20261203-210000', '20261204-210000']
        .map((s) => `fintrack-${s}.dump`);
      for (const f of [...dumps, 'backup-log.txt', 'connection-string.dpapi', 'notes.dump']) {
        fs.writeFileSync(path.join(dir, f), 'x');
      }
      expect(backup.prune(dir, 2)).toBe(2);
      expect(fs.readdirSync(dir).sort()).toEqual(
        ['backup-log.txt', 'connection-string.dpapi', dumps[2], dumps[3], 'notes.dump'].sort(),
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
