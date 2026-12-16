#!/usr/bin/env node
// Builds the results tables of docs/testing/test-plan-and-results.md from REAL tool output
// only (rule: never type test results by hand). It replaces the text between
//   <!-- BEGIN GENERATED RESULTS -->  and  <!-- END GENERATED RESULTS -->
// and leaves the hand-written sections (plan, traceability, defects, limitations) alone.
// It also checks that every test ID mentioned anywhere in the document really exists.
//
//   node scripts/test-report.js
//
// Inputs (docs/testing/hardening-local/, the full re-run of 2026-12-16): jest-results.json,
// coverage-summary.json, screenshots/e2e-results.json, resilience-results.json,
// accessibility-results.json, mutation-checks.json, load-test-results.json, and the same browser
// files from other engines in firefox/ and webkit/ (shown in the run summary when present).
// The first mutation run of Phase 7 (defect T-02) stays in docs/testing/phase7-local/.
const fs = require('node:fs');
const path = require('node:path');

const DOCS = path.join(__dirname, '..', '..', 'docs', 'testing');
const EVIDENCE_DIR = 'hardening-local';
const EVIDENCE = path.join(DOCS, EVIDENCE_DIR);
const DOC = path.join(DOCS, 'test-plan-and-results.md');
const BEGIN = '<!-- BEGIN GENERATED RESULTS -->';
const END = '<!-- END GENERATED RESULTS -->';

const read = (file, dir = EVIDENCE) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const readIf = (file) => (fs.existsSync(path.join(EVIDENCE, file)) ? read(file) : null);
const cell = (value, max = 160) => {
  let s = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (s.length > max) s = `${s.slice(0, max - 1)}…`;
  return s.replace(/\|/g, '\\|');
};
const row = (cells) => `| ${cells.join(' | ')} |`;

// ---- categories (the four groups the coursework asks for) -------------------------------
// Ordered rules: the first matching rule wins. Anything not matched is "Functional".
const CATEGORY_RULES = [
  ['Security', /^(SEC-|OWN-|CSV-0[167]$|UNIT-27$|AUTH-(09|1[1-7])$|DB-S1[01]$|PAGE-0[57]$|LOG-0[24]$|MISC-02$|USR-05$|E2E-(08|2[2478])$|RES-0[78]$)/],
  ['Validation', /^(CSV-0[58]$|E2E-37$|AUTH-0[4-8]$|ACC-(0[3489]|10)$|CAT-0[24]$|TX-(0[56]|13|15|16)$|BUD-0[34]$|DASH-03$|USR-0[23]$|UNIT-(1\d|2[0-4])$|DB-S(0\d|1[25678]|23)$)/],
  ['Functional', /^DB-S1[34]$/], // money exactness and the balance view: "dashboard maths"
  ['Integration', /^(PAGE-|DB-S|MISC-|ARCH-|LOG-|E2E-|RES-)/],
];

// ---- requirements traceability: RTM row -> the checks that verify it --------------------
const range = (prefix, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}`);
const NOT_TESTABLE = 'Document or report item — not testable by an automated test.';
const TRACE = [
  ['FR-01', 'Register an account', ['AUTH-01', 'AUTH-02', 'AUTH-03', 'E2E-02', 'E2E-03']],
  ['FR-02', 'Log in', ['AUTH-10', 'AUTH-11', 'AUTH-12', 'E2E-21', 'E2E-22']],
  ['FR-03', 'Log out', ['AUTH-15', 'E2E-20']],
  ['FR-04', 'Get current user', ['AUTH-01', 'AUTH-10', 'AUTH-17', 'E2E-23']],
  ['FR-05', 'Accounts: create / list / view / edit / delete', [...range('ACC-', 1, 10), 'E2E-04', 'E2E-05', 'E2E-06']],
  ['FR-06', 'Record income and expense transactions', [...range('TX-', 1, 6), 'TX-16', 'E2E-07', 'E2E-07b', 'E2E-08', 'E2E-09', 'E2E-34']],
  ['FR-07', 'Categories', [...range('CAT-', 1, 4), 'AUTH-03', 'E2E-17', 'E2E-18']],
  ['FR-08', 'Monthly budgets per category', ['BUD-03', 'BUD-04', 'BUD-05', 'E2E-13', 'E2E-33'], 'E2E-33: copying last month never changes a budget\'s currency (D-05).'],
  ['FR-09', 'Monitor spending against budgets', ['BUD-01', 'BUD-02', 'E2E-13', 'E2E-32']],
  ['FR-10', 'Account balances', ['ACC-01', 'ACC-02', 'DB-S14', 'E2E-05', 'E2E-16']],
  ['FR-11', 'Analyse financial activity', ['DASH-02', 'DASH-03', 'E2E-15']],
  ['FR-12', 'Dashboard summaries and charts', ['DASH-01', 'E2E-14', 'E2E-15', 'E2E-16']],
  ['FR-13', 'Search, filter, sort, paginate transactions', [...range('TX-', 7, 14), 'SEC-S02', 'UNIT-05', 'UNIT-18', 'E2E-10', 'E2E-11', 'E2E-12']],
  ['FR-14', 'Profile and settings', [...range('USR-', 1, 6), 'E2E-17', 'E2E-19']],
  ['FR-15', 'Default categories for each new user', ['AUTH-03']],
  ['FR-16', 'Transfers between own accounts', [], 'Out of scope (Could) — not implemented, so not tested.'],
  ['FR-17', 'CSV export', [...range('CSV-', 1, 8), ...range('UNIT-', 25, 28), 'E2E-36', 'E2E-37'], 'Added after Phase 8. Mutations M-12 (CSV injection), M-13 (10,000-row cap).'],
  ['DB-01', 'Normalised schema', range('DB-S', 1, 24), 'Constraint behaviour is tested; normalisation itself is argued in 06-database-design.md.'],
  ['DB-02', 'PK / FK / NOT NULL / UNIQUE / CHECK constraints', [...range('DB-S', 1, 12), ...range('DB-S', 15, 18), 'DB-S23']],
  ['DB-03', 'Money as NUMERIC(14,2), never float', ['DB-S13', 'UNIT-10', 'UNIT-11', 'ACC-02']],
  ['DB-04', 'Useful indexes', ['DB-S25'], 'Existence only — no performance claim (demo data: 178 transactions).'],
  ['DB-05', 'Migrations + seed data', ['DB-S26'], 'Seed ran on this PC (4 accounts, 178 transactions, 4 budgets): console output, not an automated test.'],
  ['DB-06', 'Defined balance calculation', ['DB-S14', 'ACC-02']],
  ['DB-07', 'Multi-currency, never summed across currencies', ['DASH-01', 'BUD-01', 'E2E-07b', 'E2E-16', 'E2E-32', 'E2E-33']],
  ['DB-08', 'Deletion behaviour', [...range('DB-S', 19, 22), 'ACC-07', 'CAT-03', 'USR-06']],
  ['DB-09', 'Data ownership / user isolation', ['DB-S10', 'DB-S11', ...range('OWN-', 1, 6)]],
  ['DB-10', 'DB transaction integrity', ['DB-S27', 'DB-S28', 'DB-S29'], 'Mutation M-01 (killed by DB-S28).'],
  ['DB-11', 'ER diagram', [], NOT_TESTABLE],
  ['DB-12', 'Parameterised queries only', [...range('SEC-S', 1, 4), 'TX-13', 'ACC-09', 'UNIT-01', 'UNIT-02', 'UNIT-14']],
  ['API-01', 'Layered architecture', ['ARCH-01', 'ARCH-02', 'ARCH-03'], 'ARCH-01 found defect D-02.'],
  ['API-02', 'Correct HTTP methods and status codes', ['ACC-01', 'TX-03', 'ACC-10', 'AUTH-04', 'AUTH-09', 'SEC-X03', 'SEC-RL01', 'MISC-02'], 'Status codes are asserted in almost every API test; these cover 201, 204, 404, 409, 413, 415, 429.'],
  ['API-03', 'Consistent JSON envelope', ['AUTH-05', 'TX-06', 'MISC-02', 'SEC-E01']],
  ['API-04', 'Input validation', ['AUTH-05', 'AUTH-06', 'AUTH-07', 'ACC-03', 'TX-05', 'TX-15', 'TX-16', 'BUD-04', ...range('UNIT-', 10, 24)], 'UNIT-20–24, TX-15/16: one clear message per wrong or missing value (O-1/O-2, D-06 fixed).'],
  ['API-05', 'Centralised error handling', ['AUTH-08', 'AUTH-09', 'MISC-02', 'SEC-E01']],
  ['API-06', 'No unhandled async errors', ['SEC-E01', 'MISC-03']],
  ['API-07', 'Pagination, filtering, sorting', range('TX-', 7, 14)],
  ['API-08', 'API documentation', [], NOT_TESTABLE],
  ['SEC-01', 'bcrypt password hashing', ['AUTH-02', 'SEC-S08']],
  ['SEC-02', 'Session management', ['AUTH-10', 'AUTH-12', 'AUTH-15', 'AUTH-16', 'AUTH-17', 'USR-04', 'USR-06', 'E2E-23'], 'AUTH-17: a session whose user no longer exists is destroyed (defect D-03, mutation M-06).'],
  ['SEC-03', 'Secure cookies', ['SEC-X04', 'SEC-P01', 'SEC-P02'], 'Mutation M-02. HTTPS proxy simulated with X-Forwarded-Proto; live Set-Cookie check (LIVE-18) pending — docs/testing/phase8-live-test-run.md.'],
  ['SEC-04', 'Authentication vs authorisation', ['AUTH-14', ...range('OWN-', 1, 6)]],
  ['SEC-05', 'Cross-user access blocked', [...range('OWN-', 1, 6), 'DB-S10', 'DB-S11']],
  ['SEC-06', 'SQL injection prevention', [...range('SEC-S', 1, 4), 'TX-13', 'ACC-09']],
  ['SEC-07', 'XSS prevention', ['SEC-S05', 'E2E-08', 'PAGE-05']],
  ['SEC-08', 'CSRF mitigation', range('SEC-X', 1, 4)],
  ['SEC-09', 'Helmet security headers', [...range('SEC-H', 1, 4), 'SEC-P03', 'PAGE-03']],
  ['SEC-10', 'CORS configuration', ['SEC-C01', 'SEC-C02']],
  ['SEC-11', 'Rate limiting', [...range('SEC-RL', 1, 8), 'RES-07', 'RES-08'], 'Counters in PostgreSQL since ADR-012 (SEC-RL04–08); mutations M-14…M-17.'],
  ['SEC-12', 'Request body size limit', ['AUTH-09']],
  ['SEC-13', 'Secrets only in environment variables', [], 'Checked by hand, not unit-testable: `.env` is git-ignored (`git check-ignore`) and the files to be committed were scanned for the real secret values (0 hits).'],
  ['SEC-14', 'Safe error messages', ['SEC-E01', 'MISC-03']],
  ['SEC-15', 'Generic login failure message', ['AUTH-11', 'E2E-21']],
  ['SEC-16', 'Audit logging of security events', ['AUTH-13']],
  ['SEC-17', 'HTTPS in production + secure DB connection', ['SEC-P01', 'SEC-P02', 'SEC-P03'], 'Live: TLS 1.3 certificate, HSTS, HTTP→HTTPS 301 (LIVE-03…05); app→Neon TLS with the certificate verified (LIVE-13) — docs/testing/phase8-live-test-run.md.'],
  ['UI-01', 'Seven pages', ['PAGE-02', 'PAGE-03', 'PAGE-04']],
  ['UI-02', 'Bootstrap 5 + vanilla JS + Fetch API', ['PAGE-05', 'PAGE-06']],
  ['UI-03', 'Responsive navigation and layout', ['E2E-25', 'E2E-26', 'E2E-35'], 'E2E-35: tables fit at 320 px (D-08).'],
  ['UI-04', 'Accessible forms', ['A11Y'], 'Automated axe rules only; screen reader and keyboard-only use are in the manual checklist.'],
  ['UI-05', 'Loading, empty and error states', ['E2E-04', 'E2E-34', 'E2E-38', 'PAGE-08', ...range('RES-', 1, 6)], 'PAGE-08: own 404 page (D-07); E2E-34: no-accounts state (D-06); E2E-38: no false "Cannot reach the server" when a page is left (D-09, found in Firefox).'],
  ['UI-06', 'Confirmation before destructive actions', ['E2E-30', 'E2E-31'], 'Added in Phase 7.'],
  ['UI-07', 'Toasts after actions', ['E2E-03', 'E2E-17', 'E2E-19']],
  ['UI-08', 'Chart.js visualisations', ['E2E-15', 'DASH-01', 'DASH-02'], 'The browser check only proves the charts render; their numbers are checked through the API (DASH-01/02).'],
  ['UI-09', 'Frontend genuinely connected to backend', ['E2E-14', 'E2E-16']],
  ['NET-01', 'Client–server architecture explained', [], NOT_TESTABLE],
  ['NET-02', 'HTTP vs HTTPS, TLS', [], 'Live evidence LIVE-03…05, LIVE-13 — docs/testing/phase8-live-test-run.md.'],
  ['NET-03', 'DNS resolution', [], 'Live nslookup (LIVE-06) — docs/testing/phase8-live-test-run.md.'],
  ['NET-04', 'IP addresses and ports', [], 'Public 443/80 vs PORT 10000 on Render (LIVE-01) — docs/testing/phase8-live-test-run.md.'],
  ['NET-05', 'Real request/response cycles', [], 'Live cycles: anonymous (LIVE-02, 07–11) and authenticated from the browser session of the project owner (LIVE-19) — docs/testing/phase8-live-test-run.md.'],
  ['NET-06', 'Statelessness + authentication across requests', ['AUTH-10', 'AUTH-15'], 'Behaviour tested; the explanation belongs in the report.'],
  ['NET-07', 'Origins and CORS', ['SEC-C01', 'SEC-C02', 'SEC-X01', 'SEC-X02']],
  ['NET-08', 'Hosting, reverse proxy, TLS termination', ['SEC-P01', 'SEC-P02'], 'Proxy simulated locally; trust proxy proven on the live site (LIVE-10) — docs/testing/phase8-live-test-run.md.'],
  ['WS-01', 'Start command, Node version pinned', [], 'Live deploy log: Node 24.22.3 from engines, migrations then server (LIVE-01) — docs/testing/phase8-live-test-run.md.'],
  ['WS-02', 'Port binding via process.env.PORT', [], 'Observed on this PC ("listening on port 3000") and on Render ("listening on port 10000", LIVE-01).'],
  ['WS-03', 'Startup checks (DB reachable, env vars)', ['MISC-05', 'MISC-06'], 'Mutations M-10/M-11.'],
  ['WS-04', 'Graceful shutdown', [], 'Observed on this PC: Ctrl+C printed "SIGINT received: closing HTTP server and database pool...". Windows cannot send SIGTERM to Node for an automated test. On Render the SIGTERM line appears in the live logs since Phase 8 (LIVE-21, docs/testing/phase8-live-test-run.md).'],
  ['WS-05', 'Production logging without secrets', ['LOG-01', 'LOG-02', 'LOG-03', 'LOG-04', 'SEC-P04'], 'Found defect D-01. Mutations M-04, M-05.'],
  ['WS-06', 'Health check endpoint', ['MISC-01', 'MISC-03', 'MISC-04'], 'Mutation M-03.'],
  ['WS-07', 'Managed vs self-managed hosting comparison', [], NOT_TESTABLE],
  ['TST-01', 'Functional tests', ['CATEGORY:Functional']],
  ['TST-02', 'Validation tests', ['CATEGORY:Validation']],
  ['TST-03', 'Security tests', ['CATEGORY:Security']],
  ['TST-04', 'Integration tests', ['CATEGORY:Integration']],
  ['TST-05', 'Test log: expected vs actual, defects, retests', [], 'This document.'],
  ['DEP-01', 'App + static frontend hosted', [], 'Live: LIVE-01, 02, 07, 11, 12 — docs/testing/phase8-live-test-run.md.'],
  ['DEP-02', 'PostgreSQL hosted', [], 'Neon (ADR-011): LIVE-13…16 — docs/testing/phase8-live-test-run.md.'],
  ['DEP-03', 'Production env vars, migrations, HTTPS, CORS, logging', [], 'Live: LIVE-01, 03–05, 09, 10, 15 — docs/testing/phase8-live-test-run.md.'],
  ['DEP-04', 'Live URL tested with real journeys', [], 'Owner registered, logged in and used the live site (LIVE-16, LIVE-19); scripted browser journey on the live URL NOT RUN yet.'],
  ['DEP-05', 'Backup restored at least once', range('BACKUP-', 1, 7), 'Live backup restored into a local scratch database, every table identical: docs/testing/hardening-live/backup-restore-check.txt.'],
  ['TST-06', 'Load test with a target set before the run', [], 'Not a pass/fail test: LOAD-01…05 in load-test-results.json (summary above).'],
  ['DOC-01', 'Project documentation set', [], NOT_TESTABLE],
  ['REP-01', 'Report', [], NOT_TESTABLE],
  ['REP-02', 'Critical evaluation', [], NOT_TESTABLE],
  ['REP-03', 'Real references only', [], NOT_TESTABLE],
  ['REP-04', 'AI-use acknowledgement', [], NOT_TESTABLE],
];
const CATEGORIES = ['Functional', 'Validation', 'Security', 'Integration'];
const categoryOf = (id) => (CATEGORY_RULES.find(([, re]) => re.test(id)) || ['Functional'])[0];

// ---- collect every executed check ------------------------------------------------------
const jest = read('jest-results.json');
const e2e = read(path.join('screenshots', 'e2e-results.json'));
const resilience = read('resilience-results.json');
const a11y = read('accessibility-results.json');
const mutation = read('mutation-checks.json');
const mutationRun1 = read('mutation-checks-run1.json', path.join(DOCS, 'phase7-local'));
const load = readIf('load-test-results.json');
const OTHER_ENGINES = ['firefox', 'webkit'].map((dir) => ({
  dir,
  journey: readIf(path.join(dir, 'screenshots', 'e2e-results.json')),
  a11y: readIf(path.join(dir, 'accessibility-results.json')),
  resilience: readIf(path.join(dir, 'resilience-results.json')),
})).filter((e) => e.journey || e.a11y || e.resilience);
const engineName = (json, fallback) => (json && json.browser) || fallback;
const screenshots = fs.readdirSync(path.join(EVIDENCE, 'screenshots')).filter((f) => f.endsWith('.png')).length;
const coverage = read('coverage-summary.json').total;

const checks = [];
for (const suite of jest.testResults) {
  const file = path.relative(path.join(__dirname, '..'), suite.name).replace(/\\/g, '/');
  for (const t of suite.assertionResults) {
    const [, id, rest] = /^(\S+)\s+([\s\S]*)$/.exec(t.title);
    checks.push({
      id, tool: 'Jest', what: t.ancestorTitles.join(' › ') || path.basename(file, '.test.js'), expected: rest,
      status: t.status === 'passed' ? 'PASS' : t.status === 'failed' ? 'FAIL' : 'NOT RUN',
      actual: t.status === 'passed'
        ? `As expected: ${t.numPassingAsserts ?? '?'} assertion(s) held (${t.duration ?? '?'} ms)`
        : cell((t.failureMessages[0] || t.status).split('\n')[0]),
      evidence: `\`${file}\``,
    });
  }
}
for (const [results, tool, script] of [
  [e2e.results, 'Playwright', 'tests/e2e/browser_journey.py'],
  [resilience.results, 'Playwright', 'tests/e2e/resilience_check.py'],
]) {
  for (const r of results) {
    checks.push({
      id: r.id, tool, what: 'Real Chrome browser against the running server', expected: r.description,
      status: r.passed ? 'PASS' : 'FAIL',
      actual: r.passed ? `As expected${r.detail ? `: ${r.detail}` : ''}` : `Not as expected: ${r.detail}`,
      evidence: `\`backend/${script}\``,
    });
  }
}

// Repeated IDs (one test written as a loop over cases) get "(case n/N)" so each row is unique.
const totals = {};
for (const c of checks) totals[c.id] = (totals[c.id] || 0) + 1;
const seen = {};
for (const c of checks) {
  seen[c.id] = (seen[c.id] || 0) + 1;
  c.label = totals[c.id] > 1 ? `${c.id} (case ${seen[c.id]}/${totals[c.id]})` : c.id;
  c.category = categoryOf(c.id);
}

// ---- build the generated section --------------------------------------------------------
const date = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const jestCounts = (s) => `${jest[`numPassed${s}`]} passed, ${jest[`numFailed${s}`]} failed, ${jest[`numPending${s}`]} not run`;
const a11yViolations = a11y.violations_total;
const out = [];
out.push(`_Generated by \`backend/scripts/test-report.js\` from the files in \`docs/testing/${EVIDENCE_DIR}/\`. Do not edit by hand._`, '');
out.push('### Run summary (this PC)', '');
out.push(row(['Suite', 'Tool', 'Result', 'Evidence file']), row(['---', '---', '---', '---']));
out.push(row(['Automated API, database, unit and security tests (`npm test`)', `Jest, started ${date(jest.startTime)} UTC`,
  `**${jest.numPassedTests}/${jest.numTotalTests} passed** (${jestCounts('TestSuites').replace(/passed/, 'suites passed')})`, '`jest-results.json`']));
out.push(row(['Code coverage (`npm run test:coverage`)', 'Jest + Istanbul',
  `statements ${coverage.statements.pct}% · branches ${coverage.branches.pct}% · functions ${coverage.functions.pct}% · lines ${coverage.lines.pct}%`, '`coverage-summary.json`']));
out.push(row(['End-to-end browser journey', `Playwright + ${engineName(e2e, 'Chrome')}`, `**${e2e.passed}/${e2e.total} passed**`, `\`screenshots/e2e-results.json\` + ${screenshots} screenshots`]));
out.push(row(['Resilience (offline, 500, slow API, rate limit)', `Playwright + ${engineName(resilience, 'Chrome')}`, `**${resilience.passed}/${resilience.passed + resilience.failed} passed**`, '`resilience-results.json`']));
out.push(row(['Accessibility (axe-core, WCAG 2.0/2.1 A + AA)', `Playwright + ${engineName(a11y, 'Chrome')}`, `**${a11yViolations} violations** on ${a11y.pages.length} views`, '`accessibility-results.json`']));
for (const e of OTHER_ENGINES) {
  if (e.journey) out.push(row(['End-to-end browser journey (same script)', `Playwright + ${engineName(e.journey, e.dir)}`, `**${e.journey.passed}/${e.journey.total} passed**`, `\`${e.dir}/screenshots/e2e-results.json\``]));
  if (e.resilience) out.push(row(['Resilience (same script)', `Playwright + ${engineName(e.resilience, e.dir)}`, `**${e.resilience.passed}/${e.resilience.passed + e.resilience.failed} passed**`, `\`${e.dir}/resilience-results.json\``]));
  if (e.a11y) out.push(row(['Accessibility (same script)', `Playwright + ${engineName(e.a11y, e.dir)}`, `**${e.a11y.violations_total} violations** on ${e.a11y.pages.length} views`, `\`${e.dir}/accessibility-results.json\``]));
}
if (load) {
  const worst = Math.max(...load.scenarios.filter((x) => x.connections === 10).map((x) => x.latencyMs.p95));
  out.push(row(['Load test (LOAD-01…05, target set before the run)', `${load.tool}, ${load.date.slice(0, 16).replace('T', ' ')} UTC`,
    `**${load.scenarios.filter((x) => x.meetsTarget).length}/${load.scenarios.length} scenarios met the target**; worst p95 at 10 connections ${worst} ms`, '`load-test-results.json`']));
}
out.push(row(['Mutation check', '`backend/scripts/mutation-check.js`',
  `**${mutation.killed}/${mutation.total} mutants killed** (first run: ${mutationRun1.killed}/${mutationRun1.total} — see Defects T-02)`, '`mutation-checks.json`, `mutation-checks-run1.json`']));
out.push('');

out.push('### Results by category', '');
out.push(row(['Category', 'Checks', 'PASS', 'FAIL', 'NOT RUN']), row(['---', '---:', '---:', '---:', '---:']));
for (const cat of CATEGORIES) {
  const list = checks.filter((c) => c.category === cat);
  out.push(row([cat, list.length, ...['PASS', 'FAIL', 'NOT RUN'].map((s) => list.filter((c) => c.status === s).length)]));
}
out.push(row(['**Total**', checks.length, ...['PASS', 'FAIL', 'NOT RUN'].map((s) => checks.filter((c) => c.status === s).length)]), '');

out.push('### Requirements traceability (RTM → tests)', '');
out.push('Status is computed from the results above: ✅ every listed check passed on this PC; ❌ at least one failed; ➖ no automated test (see note).', '');
out.push(row(['Req', 'Requirement', 'Verified by', 'Result on this PC', 'Note']), row(['---', '---', '---', '---', '---']));
const missing = [];
const traceGaps = [];
for (const [req, text, ids, note = ''] of TRACE) {
  let matched = [];
  let shown = ids;
  if (ids.length === 1 && ids[0] === 'A11Y') {
    matched = a11y.pages.map((p) => ({ status: p.violations.length === 0 ? 'PASS' : 'FAIL' }));
    shown = [`axe audit (${a11y.pages.length} views)`];
  } else if (ids.length === 1 && ids[0].startsWith('CATEGORY:')) {
    const cat = ids[0].slice('CATEGORY:'.length);
    matched = checks.filter((c) => c.category === cat);
    shown = [`all ${matched.length} ${cat.toLowerCase()} checks`];
  } else {
    for (const id of ids) {
      const found = checks.filter((c) => c.id === id);
      if (found.length === 0) missing.push(`${req} -> ${id}`);
      matched.push(...found);
    }
  }
  const failed = matched.filter((c) => c.status !== 'PASS').length;
  let result;
  if (ids.length === 0) {
    result = '➖ No automated test';
    traceGaps.push(req);
  } else {
    result = failed === 0 ? `✅ PASS (${matched.length})` : `❌ ${failed} of ${matched.length} not passing`;
  }
  out.push(row([req, cell(text), cell(shown.join(', '), 400), result, cell(note, 300)]));
}
out.push('', `Requirements without an automated test: ${traceGaps.length} of ${TRACE.length} (${traceGaps.join(', ')}). Each has a note saying why and how it is covered instead.`, '');
if (missing.length) throw new Error(`Traceability refers to checks that do not exist: ${missing.join('; ')}`);

out.push('### Mutation check details', '');
out.push(row(['ID', 'Protects', 'Deliberate break', 'Test run', 'Result']), row(['---', '---', '---', '---', '---']));
for (const m of mutation.results) {
  out.push(row([m.id, cell(m.protects), `\`${cell(m.mutation)}\` in \`${m.file}\``, cell(m.test), `${m.result.startsWith('KILLED') ? '✅' : '❌'} ${cell(m.result)} — failed: ${cell(m.testsFailed.join('; '), 200)}`]));
}
out.push('');

out.push('### Accessibility audit details', '');
out.push(row(['View', 'Rules passed', 'Violations', 'Needs manual review (axe "incomplete")']), row(['---', '---:', '---:', '---']));
for (const p of a11y.pages) out.push(row([p.page, p.passes, p.violations.length, p.incomplete.join(', ') || '—']));
out.push('');

for (const cat of CATEGORIES) {
  const list = checks.filter((c) => c.category === cat);
  out.push(`### ${cat} tests (${list.length})`, '');
  out.push(row(['ID', 'What is tested', 'Expected result', 'Actual result', 'Status', 'Evidence']), row(['---', '---', '---', '---', '---', '---']));
  for (const c of list) out.push(row([c.label, cell(c.what, 80), cell(c.expected), cell(c.actual, 120), c.status === 'PASS' ? '✅ PASS' : c.status, c.evidence]));
  out.push('');
}

// ---- write it into the document, then validate the IDs used anywhere in it ---------------
const doc = fs.readFileSync(DOC, 'utf8');
const start = doc.indexOf(BEGIN);
const stop = doc.indexOf(END);
if (start < 0 || stop < start) throw new Error(`Markers ${BEGIN} / ${END} not found in ${DOC}`);
const updated = `${doc.slice(0, start + BEGIN.length)}\n${out.join('\n')}\n${doc.slice(stop)}`;
fs.writeFileSync(DOC, updated);

const known = new Set(checks.map((c) => c.id));
const TEST_ID = /\b(?:(?:AUTH|ACC|CAT|TX|BUD|DASH|USR|OWN|PAGE|UNIT|LOG|ARCH|MISC|E2E|RES|CSV|BACKUP)-\d+[a-z]?|DB-S\d+|SEC-(?:H|RL|C|X|S|E|P)\d+)\b/g;
const handWritten = updated.slice(0, updated.indexOf(BEGIN)) + updated.slice(updated.indexOf(END));
const unknown = [...new Set(handWritten.match(TEST_ID) || [])].filter((id) => !known.has(id));
console.log(`Wrote ${checks.length} checks into ${path.relative(process.cwd(), DOC)}`);
if (unknown.length) {
  console.error(`Unknown test IDs referenced in the hand-written sections: ${unknown.join(', ')}`);
  process.exit(1);
}
console.log('All test IDs referenced in the document exist.');
