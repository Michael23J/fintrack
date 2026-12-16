# FinTrack — Advanced Personal Finance Management System

Coventry University coursework project. A full-stack web app for recording personal accounts, income and expenses, monthly budgets and analytics.

> FinTrack is a **personal finance tracker**. It does not move real money or connect to any bank.

**Stack:** Node.js · Express · PostgreSQL (`pg`) · HTML/CSS/JS · Bootstrap 5 · Fetch API · Chart.js · Render

## Status

| Phase | Status |
|---|---|
| 1. Specification & architecture | Done |
| 2. Database design | Done — 24/24 schema tests passing |
| 3. Backend implementation (REST API) | Done |
| 4. Authentication & security hardening | Done |
| 5. Frontend (7 pages) | Done |
| 6. Full-stack integration | Done — 212 tests, 30 browser + 8 resilience checks, 0 accessibility violations |
| 7. Testing & debugging | Done (2026-11-25, on Windows 11 / PostgreSQL 18.3 / Node 24.14.1) — re-checked 2026-11-27: 249/249 Jest tests, 36/36 browser + 8/8 resilience checks in Chrome, 0 accessibility violations, 6/6 mutation checks; 8 defects found and fixed (D-01…D-08). Checklist walkthrough: 27/29 as expected, usability notes O-1…O-8 (2 fixed), screen-reader step not run |
| 8. Deployment | Live at **https://fintrack-pp4j.onrender.com** — Render web service (Frankfurt) + Neon PostgreSQL 18 (AWS Frankfurt), see ADR-010/ADR-011. 287/287 Jest tests + 17/17 mutation checks (re-run 2026-12-16); live checks in the Phase 8 test run (Secure cookie attribute pending) |
| Additions after Phase 8 (2026-12-16) | CSV export (30 API endpoints), rate-limit counters in PostgreSQL (ADR-012), browser scripts in Firefox and WebKit, local load test, backup with a restore check (ADR-013), defects D-09/D-10 fixed. Full re-run: see the [test plan §9](docs/testing/test-plan-and-results.md) |
## Documentation

- [Requirements traceability matrix](docs/architecture/01-requirements-traceability-matrix.md)
- [Product specification](docs/architecture/02-product-specification.md)
- [System architecture](docs/architecture/03-system-architecture.md)
- [Decision log](docs/architecture/04-decision-log.md)
- [Database design & ER diagram](docs/architecture/06-database-design.md)
- [Phase 2 schema test run](docs/testing/phase2-schema-test-run.md)
- [API reference](docs/api/api-reference.md)
- [Ready-made API requests (VS Code REST Client)](docs/api/fintrack.http)
- [Phase 3 API test run](docs/testing/phase3-api-test-run.md)
- [Phase 4 full test run](docs/testing/phase4-test-run.md)
- [Phase 5 test run + screenshots](docs/testing/phase5-frontend-test-run.md)
- [User guide](docs/user-guide.md)
- [How the frontend calls the API](docs/api/frontend-endpoint-map.md)
- [Phase 6 test run (unit, coverage, accessibility, resilience)](docs/testing/phase6-test-run.md)
- [Deployment guide (Render + Neon)](docs/deployment/deployment-guide.md)
- [Networking and hosting on the live site](docs/deployment/networking-evidence.md)
- [Phase 8 test run (live site)](docs/testing/phase8-live-test-run.md)
- [Known limitations](docs/known-limitations.md)
- [**Test plan and results** (Phase 7 — the single test document)](docs/testing/test-plan-and-results.md)

## Local setup

Requirements: Node.js 24 (`engines` in `backend/package.json`) and PostgreSQL 18 (tested on 18.3 locally and 18.7 on Neon).

```bash
# 1. Create a database user and two databases (in psql as the postgres superuser)
CREATE ROLE fintrack_user LOGIN PASSWORD 'choose_a_password' CREATEDB;
CREATE DATABASE fintrack OWNER fintrack_user;
CREATE DATABASE fintrack_test OWNER fintrack_user;

# 2. Configure environment
cp .env.example .env          # then edit the passwords in DATABASE_URL / TEST_DATABASE_URL

# 3. Install, migrate, seed, test
cd backend
npm install
npm run migrate               # creates tables in fintrack
npm run seed                  # demo@fintrack.test / DemoPass123 (development only)
npm test                      # resets fintrack_test and runs all tests
npm run test:coverage         # same, with a coverage report

# 4. Run the server
npm run dev                   # restarts on file changes; or: npm start
# -> http://localhost:3000/api/health
```

Open http://localhost:3000 and log in as `demo@fintrack.test` / `DemoPass123` (after `npm run seed`).

### Optional: browser end-to-end check

Requires Python 3 and Playwright (`pip install playwright`), with the server running. Either let Playwright
download its Chromium (`playwright install chromium`) or use an installed Chrome with `--chrome`:

```bash
python tests/e2e/browser_journey.py --base http://localhost:3000 --out ../docs/testing/phase7-local/screenshots --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"
```
Note: it registers a new user each run; the registration rate limit (10 per hour per IP) allows about 10 runs per hour.

Also available: `tests/e2e/accessibility_audit.py` (axe-core WCAG audit) and `tests/e2e/resilience_check.py`
(offline / 500 / slow API / rate limit — run it last: the login counter is kept in the database (ADR-012), so a
restart does not reset it; wait 15 minutes or delete the `rl:login:%` rows of `rate_limit_hits` in the local database).

Local load test (starts its own server on a free port with raised rate limits, creates and then deletes a
throw-away user, writes `load-test-results.json`):

```bash
node tests/load/load-test.js --port 3200 --duration 15 --out ../docs/testing/hardening-local
```

Backup of the live database with a restore check (Windows; asks for the Neon connection string at a hidden
prompt — see the [deployment guide §5.1](docs/deployment/deployment-guide.md)):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\db-backup.ps1 -RestoreCheck
```

### Phase 7 tools

```bash
node scripts/mutation-check.js out.json   # breaks 17 protections on purpose (M-01…M-17); each must be caught by a test
node scripts/test-report.js               # rebuilds the results section of docs/testing/test-plan-and-results.md
```
The full list of commands is in [the test plan](docs/testing/test-plan-and-results.md#4-how-to-reproduce).
