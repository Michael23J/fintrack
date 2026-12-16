#!/usr/bin/env node
// Backs up a FinTrack database with pg_dump. With --restore-check it also proves that the file can
// be restored: the backup is loaded into a scratch database on THIS PC and every table is compared
// with the source (row count + an MD5 fingerprint of all rows).
//
//   node scripts/db-backup.js --out-dir <folder outside the repository>
//        [--keep 14] [--restore-check] [--keep-restore-db] [--report <file>]
//
// The source address comes from the environment variable BACKUP_DATABASE_URL. Normally
// scripts/db-backup.ps1 sets it (from a hidden prompt, or decrypted for the Windows user), so the
// address never appears in a file, a command line or the output. It is passed to pg_dump/psql as
// separate PG* environment variables.
//
// Not backed up on purpose (the tables are, their rows are not):
//  - "session": live login sessions; a copy would let anyone holding the file act as those users;
//  - rate_limit_hits: counters keyed by IP address that expire within an hour (ADR-012).
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const { spawn } = require('node:child_process');
const dotenv = require('dotenv');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCRATCH_DB = 'fintrack_restore_check';
const DATA_EXCLUDED = ['session', 'rate_limit_hits'];
const DUMP_FILE = /^fintrack-\d{8}-\d{6}\.dump$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

// One line per table: name | row count | MD5 of all rows (as text, in a fixed byte order).
// Run with TimeZone=UTC and DateStyle=ISO so the same data gives the same text on both servers.
const FINGERPRINT_SQL = `
SELECT 'server_version', current_setting('server_version'), '';
SELECT c.relname,
       (xpath('/row/n/text()', query_to_xml(
          format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text,
       (xpath('/row/h/text()', query_to_xml(
          format('SELECT md5(coalesce(string_agg(t::text, '','' ORDER BY t::text COLLATE "C"), '''')) AS h FROM public.%I t',
                 c.relname), false, true, '')))[1]::text
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY 1;
`;

function parseArgs(argv) {
  const opts = { keep: 14, restoreCheck: false, keepRestoreDb: false, outDir: null, report: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--out-dir') opts.outDir = path.resolve(argv[(i += 1)]);
    else if (a === '--report') opts.report = path.resolve(argv[(i += 1)]);
    else if (a === '--keep') opts.keep = Number(argv[(i += 1)]);
    else if (a === '--restore-check') opts.restoreCheck = true;
    else if (a === '--keep-restore-db') opts.keepRestoreDb = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (!opts.outDir) throw new Error('--out-dir is required');
  if (!Number.isInteger(opts.keep) || opts.keep < 1) throw new Error('--keep must be a whole number of 1 or more');
  return opts;
}

// Backups hold e-mail addresses, password hashes and money records: never inside the repository,
// where one "git add ." would publish them.
function assertOutsideRepo(dir) {
  const rel = path.relative(REPO_ROOT, dir);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error('--out-dir must be outside the repository (backups contain personal data)');
  }
}

// postgresql://user:pass@host/db?sslmode=require -> PG* variables for pg_dump/psql/pg_restore.
// A Neon "-pooler" host becomes the direct host (pg_dump needs a session, not a pooled one).
// Any TLS mode becomes verify-full: the certificate chain AND the host name are checked, using the
// CA list built into Node (the one the app itself trusts for Neon, CFG-06).
function connectionEnv(urlString, caFile) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error('the connection string is not a valid URL');
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('the connection string must start with postgresql://');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/-pooler\./, '.');
  const env = {
    PGHOST: host,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGTZ: 'UTC',
    PGDATESTYLE: 'ISO',
    PGCONNECT_TIMEOUT: '30',
    PGAPPNAME: 'fintrack-backup',
  };
  const sslmode = url.searchParams.get('sslmode');
  if (sslmode && sslmode !== 'disable') {
    env.PGSSLMODE = 'verify-full';
    env.PGSSLROOTCERT = caFile;
  }
  const channelBinding = url.searchParams.get('channel_binding');
  if (channelBinding) env.PGCHANNELBINDING = channelBinding;
  return env;
}

function sourceLabel(host) {
  if (host.endsWith('.neon.tech')) return 'Neon (the live site\'s database)';
  if (LOCAL_HOSTS.has(host)) return 'local PostgreSQL on this PC';
  return 'PostgreSQL server';
}

function parseFingerprint(text) {
  const result = { serverVersion: null, tables: {} };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [name, a, b] = line.split('|');
    if (name === 'server_version') result.serverVersion = a;
    else result.tables[name] = { rows: Number(a), md5: b };
  }
  return result;
}

// Tables whose rows differ between two fingerprints. The tables whose rows are not backed up are
// skipped: a running site changes sessions and rate-limit counters on almost every request.
function changedTables(x, y) {
  const names = [...new Set([...Object.keys(x.tables), ...Object.keys(y.tables)])].sort();
  return names.filter((n) => !DATA_EXCLUDED.includes(n)
    && (!x.tables[n] || !y.tables[n] || x.tables[n].rows !== y.tables[n].rows || x.tables[n].md5 !== y.tables[n].md5));
}

const sameData = (x, y) => changedTables(x, y).length === 0;

// Table-by-table comparison of the source with the restored copy.
function compareRestore(source, restored) {
  const rows = Object.keys(source.tables).sort().map((name) => {
    const s = source.tables[name];
    const r = restored.tables[name];
    let verdict;
    if (!r) verdict = 'MISSING after restore';
    else if (DATA_EXCLUDED.includes(name)) verdict = r.rows === 0 ? 'data excluded on purpose' : 'UNEXPECTED rows';
    else verdict = r.rows === s.rows && r.md5 === s.md5 ? 'identical' : 'DIFFERENT';
    return { name, sourceRows: s.rows, restoredRows: r ? r.rows : null, verdict };
  });
  const pass = rows.every((row) => row.verdict === 'identical' || row.verdict === 'data excluded on purpose');
  return { rows, pass };
}

const bin = (name) => (process.env.PG_BIN ? path.join(process.env.PG_BIN, name) : name);

// Runs a PostgreSQL client program. Its environment carries the connection (never the command line).
function run(program, args, connEnv, stdinText) {
  const env = { ...process.env, ...connEnv };
  delete env.BACKUP_DATABASE_URL;
  return new Promise((resolve, reject) => {
    const child = spawn(bin(program), args, { env, windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => reject(new Error(`${program} could not be started: ${e.message}`)));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${program} failed (exit ${code}): ${err.trim()}`))));
    child.stdin.end(stdinText || '');
  });
}

const PSQL = ['-X', '-q', '-A', '-t', '-F', '|', '-v', 'ON_ERROR_STOP=1'];
const fingerprint = async (connEnv) => parseFingerprint(await run('psql', [...PSQL, '-f', '-'], connEnv, FINGERPRINT_SQL));
const seconds = (start) => ((Date.now() - start) / 1000).toFixed(1);
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

// The restore target is the local database from .env — and only ever a local one.
function localTargetEnv() {
  const parsed = dotenv.parse(fs.readFileSync(path.join(REPO_ROOT, '.env')));
  if (!parsed.DATABASE_URL) throw new Error('.env has no DATABASE_URL for the local restore');
  const env = connectionEnv(parsed.DATABASE_URL, null);
  if (!LOCAL_HOSTS.has(env.PGHOST)) throw new Error('the restore check only restores into a database on this PC');
  return env;
}

// Neon stores an extra option on every column ("ALTER TABLE ONLY t ALTER COLUMN c SET (pg_attver=…)")
// and pg_dump copies it into the backup. Standard PostgreSQL rejects it ("unrecognized parameter"),
// so those lines are left out when restoring anywhere else. Only whole statement lines outside the
// COPY data blocks are removed, so stored values can never be touched; the number removed is reported.
const NEON_COLUMN_OPTION = /^ALTER TABLE ONLY \S+ ALTER COLUMN \S+ SET \(pg_attver=\d+\);$/;

function stripNeonColumnOptions(sql) {
  let inCopyData = false;
  let removed = 0;
  const kept = [];
  for (const line of sql.split(/\r?\n/)) { // pg_restore writes CRLF on Windows
    if (inCopyData) {
      if (line === '\\.') inCopyData = false;
      kept.push(line);
    } else if (NEON_COLUMN_OPTION.test(line)) {
      removed += 1;
    } else {
      if (/^COPY \S+ \(.*\) FROM stdin;$/.test(line)) inCopyData = true;
      kept.push(line);
    }
  }
  return { sql: kept.join('\n'), removed };
}

async function restoreCheck(dumpFile, source, lines, keepRestoreDb) {
  const admin = localTargetEnv();
  const scratch = { ...admin, PGDATABASE: SCRATCH_DB };
  await run('psql', [...PSQL, '-c', `DROP DATABASE IF EXISTS ${SCRATCH_DB}`], admin);
  await run('psql', [...PSQL, '-c', `CREATE DATABASE ${SCRATCH_DB} TEMPLATE template0 ENCODING 'UTF8'`], admin);
  try {
    const start = Date.now();
    // The backup file -> SQL script (pg_restore), Neon-only column options out, then run in one transaction.
    const script = await run('pg_restore', ['--no-owner', '--no-acl', '--file=-', dumpFile], {});
    const { sql, removed } = stripNeonColumnOptions(script);
    await run('psql', [...PSQL, '--single-transaction', '-f', '-'], scratch, sql);
    const restoreSeconds = seconds(start);
    const restored = await fingerprint(scratch);
    const { rows, pass } = compareRestore(source, restored);
    lines.push(`Restored into:          scratch database "${SCRATCH_DB}" on this PC (PostgreSQL ${restored.serverVersion}) in ${restoreSeconds} s`);
    lines.push(`Neon-only column options left out: ${removed} (pg_attver; standard PostgreSQL rejects them)`);
    lines.push('');
    lines.push(`${'Table'.padEnd(18)}${'Source rows'.padStart(12)}${'Restored rows'.padStart(15)}  Result`);
    for (const r of rows) {
      lines.push(`${r.name.padEnd(18)}${String(r.sourceRows).padStart(12)}${String(r.restoredRows ?? '-').padStart(15)}  ${r.verdict}`);
    }
    lines.push('');
    lines.push('"identical" = same number of rows and the same MD5 of all rows (rows as text, UTC, sorted bytewise).');
    return pass;
  } finally {
    if (!keepRestoreDb) await run('psql', [...PSQL, '-c', `DROP DATABASE IF EXISTS ${SCRATCH_DB}`], admin);
  }
}

function prune(outDir, keep) {
  const dumps = fs.readdirSync(outDir).filter((f) => DUMP_FILE.test(f)).sort();
  const old = dumps.slice(0, Math.max(0, dumps.length - keep));
  for (const f of old) fs.unlinkSync(path.join(outDir, f));
  return old.length;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assertOutsideRepo(opts.outDir);
  if (!process.env.BACKUP_DATABASE_URL) throw new Error('BACKUP_DATABASE_URL is not set (use scripts/db-backup.ps1)');
  fs.mkdirSync(opts.outDir, { recursive: true });

  const caFile = path.join(opts.outDir, 'node-ca-bundle.pem'); // public CA certificates, not a secret
  fs.writeFileSync(caFile, `${tls.rootCertificates.join('\n')}\n`);
  const source = connectionEnv(process.env.BACKUP_DATABASE_URL, caFile);

  const started = new Date();
  const dumpName = `fintrack-${stamp(started)}.dump`;
  const dumpFile = path.join(opts.outDir, dumpName);
  const lines = ['FinTrack database backup check', ''];

  const before = await fingerprint(source);
  const dumpStart = Date.now();
  try {
    await run('pg_dump', ['--format=custom', '--file', `${dumpFile}.partial`,
      ...DATA_EXCLUDED.map((t) => `--exclude-table-data=public.${t}`)], source);
  } catch (err) {
    fs.rmSync(`${dumpFile}.partial`, { force: true }); // never leave a half-written backup behind
    throw err;
  }
  fs.renameSync(`${dumpFile}.partial`, dumpFile);
  const dumpSeconds = seconds(dumpStart);
  const after = await fingerprint(source);
  const changed = changedTables(before, after);
  const unchanged = changed.length === 0;
  const pgDumpVersion = (await run('pg_dump', ['--version'], {})).trim();

  lines.push(`Date (UTC):             ${started.toISOString().slice(0, 19)}Z`);
  lines.push(`Source:                 ${sourceLabel(source.PGHOST)}, PostgreSQL ${after.serverVersion}`);
  lines.push(`Connection:             ${source.PGSSLMODE ? 'TLS, sslmode=verify-full (certificate chain and host name checked)' : 'local, no TLS'}`);
  lines.push(`Tool:                   ${pgDumpVersion} on this PC`);
  lines.push(`Backup file:            ${dumpName}, ${fs.statSync(dumpFile).size.toLocaleString('en-US')} bytes, pg_dump custom format, ${dumpSeconds} s`);
  lines.push(`Rows not backed up:     ${DATA_EXCLUDED.join(', ')} (tables are restored empty, on purpose)`);
  lines.push(`Source unchanged during backup: ${unchanged
    ? 'yes (same fingerprint before and after, backed-up tables)'
    : `NO - changed while the backup ran: ${changed.join(', ')} (run it again)`}`);

  let pass = unchanged;
  if (opts.restoreCheck) pass = (await restoreCheck(dumpFile, after, lines, opts.keepRestoreDb)) && pass;
  const removed = prune(opts.outDir, opts.keep);

  lines.push('');
  if (removed) lines.push(`Older backups removed: ${removed} (keeping the newest ${opts.keep})`);
  const summary = opts.restoreCheck ? 'backup written and restored with identical data' : 'backup written';
  lines.push(pass ? `RESULT: PASS - ${summary}` : 'RESULT: FAIL - see the lines above');
  const text = `${lines.join('\n')}\n`;
  process.stdout.write(text);
  if (opts.report) {
    fs.mkdirSync(path.dirname(opts.report), { recursive: true });
    fs.writeFileSync(opts.report, text);
  }
  fs.appendFileSync(path.join(opts.outDir, 'backup-log.txt'),
    `${started.toISOString()} ${pass ? 'OK' : 'FAIL'} ${dumpName}${opts.restoreCheck ? ' restore-check' : ''}\n`);
  if (!pass) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`BACKUP FAILED: ${err.message}`);
    const outDir = process.argv[process.argv.indexOf('--out-dir') + 1];
    if (outDir && fs.existsSync(outDir)) {
      fs.appendFileSync(path.join(outDir, 'backup-log.txt'), `${new Date().toISOString()} FAILED ${err.message.split('\n')[0]}\n`);
    }
    process.exit(1);
  });
}

module.exports = {
  connectionEnv, assertOutsideRepo, parseFingerprint, sameData, changedTables, compareRestore, sourceLabel, prune, fingerprint, localTargetEnv,
  stripNeonColumnOptions,
};
