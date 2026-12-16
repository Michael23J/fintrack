# FinTrack — Requirements Traceability Matrix (RTM)

**Version:** 0.9 · **Date:** 2026-12-16 (additions after Phase 8)

> Phase 7: every row below was re-checked against the test results on the development PC. The authoritative,
> generated mapping "requirement → checks → result" is in
> [`docs/testing/test-plan-and-results.md`](../testing/test-plan-and-results.md) §9.

## Source of requirements

The requirements come from the project specification ([02-product-specification.md](02-product-specification.md))
and the coursework requirements for the technology stack, security, networking, testing, deployment and documentation.

## Status legend

| Status | Meaning |
|---|---|
| ⬜ Not started | No work yet |
| 🟨 Designed | Decided and documented, not implemented |
| 🟦 Implemented | Code exists, not yet verified by tests |
| ✅ Verified | Implemented **and** test evidence recorded |
| ❌ Failed | Test executed and failed |
| ➖ Out of scope | Deliberately excluded (with reason) |

Priority: **M** = Must, **S** = Should, **C** = Could (MoSCoW).

---

## 1. Functional requirements

| ID | Requirement | Pri | Phase | Planned implementation | Verification | Status |
|---|---|---|---|---|---|---|
| FR-01 | User can register an account | M | 3–5 | `POST /api/auth/register`; `register.html` | API + E2E-02/03 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-02 | User can log in | M | 3–5 | `POST /api/auth/login`; session cookie | API + E2E-21/22 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-03 | User can log out | M | 3–5 | `POST /api/auth/logout` destroys server session | API + E2E-20 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-04 | Get current user | M | 3 | `GET /api/auth/me` | API + E2E-23 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-05 | Create / list / view / edit / delete financial accounts | M | 3–5 | `/api/accounts` CRUD; `accounts.html` | API + E2E-04–06 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-06 | Record income and expense transactions | M | 3–5 | `/api/transactions` CRUD; `transactions.html` | API + E2E-07–09 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-07 | Organise transactions into categories | M | 2–5 | `categories` table; `/api/categories` | API + E2E-17/18 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-08 | Create monthly budgets (per category) | M | 3–5 | `/api/budgets` CRUD; `budgets.html` | API + E2E-13 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-09 | Monitor spending against budgets | M | 3–5 | Budget response includes `spent`, `remaining`, `percentUsed` | API + E2E-13 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-10 | View account balances | M | 3 | Balance derived from opening balance + transactions (see ADR-006) | API + E2E-05/16 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-11 | Analyse financial activity | M | 3–5 | `GET /api/dashboard/analytics` (monthly trend, by category) | API + E2E-14/15 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-12 | Dashboard summaries and charts | M | 5 | `dashboard.html` + Chart.js | E2E-14–16, screenshots (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-13 | Search, filter, sort, paginate transactions | M | 3–5 | Query params on `GET /api/transactions` (whitelisted sort columns) | API + E2E-10–12 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-14 | Manage profile and settings (name, base currency, password change) | M | 3–5 | `/api/users/me` PATCH; `/api/users/me/password`; `profile.html` | API + E2E-17–19 (phase5-frontend-test-run.md) | ✅ Verified (API + browser) |
| FR-15 | Default categories created for each new user | S | 3 | Inserted in the same DB transaction as the user | AUTH-03 + E2E-18 (new user's "Food & groceries") | ✅ Verified (API + browser) |
| FR-16 | Transfers between a user's own accounts | C | — | Not required by the spec | — | ➖ Future work |
| FR-17 | CSV export of transactions | C | after 8 | `GET /api/transactions/export` (same filters as the list, all pages, max 10,000 rows), CSV injection protection in `src/utils/csv.js`; **Export CSV** button on `transactions.html` | CSV-01…08, UNIT-25…28, E2E-36/37; mutants M-12/M-13 | ✅ Verified (2026-12-16 full run, `docs/testing/hardening-local/`) |

## 2. Database requirements

| ID | Requirement | Pri | Phase | Planned implementation | Verification | Status |
|---|---|---|---|---|---|---|
| DB-01 | Normalised schema (users, accounts, categories, transactions, budgets, audit_logs) | M | 2 | SQL migrations; 3NF justification in docs | Migrations run; schema tests DB-S* (test plan §9) | ✅ Verified |
| DB-02 | PKs, FKs, NOT NULL, UNIQUE, CHECK constraints | M | 2 | Declared in migrations | DB-S01–S24 (Phase 2 test log) | ✅ Verified |
| DB-03 | Money stored as `NUMERIC(14,2)`, never float | M | 2 | Column types; amounts sent as strings in JSON | DB-S13 (0.10+0.20 = '0.30') | ✅ Verified |
| DB-04 | Useful indexes | M | 2 | e.g. `transactions(user_id, occurred_on DESC)` | DB-S25 (all 8 indexes exist); no performance claim (178 rows) | ✅ Verified (existence only) |
| DB-05 | Migrations + seed data | M | 2 | Numbered `.sql` files + small runner script | DB-S26 (re-run applies 0); migrate + seed run on PostgreSQL 18.3, 2026-11-25 | ✅ Verified |
| DB-06 | Defined balance calculation | M | 2 | ADR-006 | DB-S14 (account_balances view) | ✅ Verified |
| DB-07 | Multi-currency handling | S | 2 | Currency per account; no conversion; totals grouped by currency (ADR-007) | Currency per account/budget; DASH-01, BUD-01, E2E-07b/16/32/33 | ✅ Verified |
| DB-08 | Appropriate deletion behaviour | M | 2 | `ON DELETE` rules decided per FK | DB-S19–S22 | ✅ Verified |
| DB-09 | Data ownership / user isolation | M | 2–4 | `user_id` on owned tables; every query filters by `user_id` | DB-S10/S11 + OWN-01–06 + mutation check | ✅ Verified |
| DB-10 | DB transaction integrity | M | 3 | `BEGIN/COMMIT/ROLLBACK` for multi-statement operations | DB-S27 (DB error), DB-S28 (JS error after a write), DB-S29 (commit) + mutation M-01 | ✅ Verified |
| DB-11 | ER diagram with every relationship explained | M | 2 | Mermaid ER diagram in `docs/architecture` | 06-database-design.md | ✅ Verified |
| DB-12 | Safe (parameterised) queries | M | 3 | `pg` `$1, $2` placeholders only | SEC-S01–S04, TX-13 (sort whitelist), ACC-09, UNIT-01/02/14 | ✅ Verified |

## 3. Backend / API requirements

| ID | Requirement | Pri | Phase | Planned implementation | Verification | Status |
|---|---|---|---|---|---|---|
| API-01 | Layered architecture (routes → controllers → services → repositories) | M | 3 | Folder structure created in Phase 1 | ARCH-01–03 (automated layering rule; found defect D-02, fixed) | ✅ Verified |
| API-02 | Correct HTTP methods and status codes | M | 3 | Status-code table in API docs | Status codes asserted in every test | ✅ Verified |
| API-03 | Consistent JSON response envelope | M | 3 | `{ data }` / `{ error: { code, message, details } }` | Envelope asserted in tests | ✅ Verified |
| API-04 | Input validation | M | 3 | Zod schemas in `validators/` | Validation tests AUTH-05–07, ACC-03, TX-05, BUD-04; UNIT-20–23 + TX-15 (one clear message per wrong value, Phase 7) | ✅ Verified |
| API-05 | Centralised error handling | M | 3 | `errorHandler` middleware + `AppError` class | AUTH-08/09, MISC-02, all 4xx tests | ✅ Verified |
| API-06 | No unhandled async errors | M | 3 | Express 5 forwards rejected promises automatically | Express 5; async errors reach errorHandler in all tests | ✅ Verified |
| API-07 | Pagination, filtering, sorting | M | 3 | `page`, `limit` (max 100), `sort` whitelist | TX-07–14 | ✅ Verified |
| API-08 | API documentation incl. how the frontend calls each endpoint | M | 3/9 | `docs/api/` | docs/api/api-reference.md + frontend-endpoint-map.md | ✅ Verified |

## 4. Security requirements

| ID | Requirement | Pri | Phase | Planned implementation | Verification | Status |
|---|---|---|---|---|---|---|
| SEC-01 | bcrypt password hashing | M | 4 | `bcrypt`, cost factor 12 | AUTH-02 | ✅ Verified |
| SEC-02 | Session management | M | 4 | Server-side sessions in PostgreSQL (ADR-002) | AUTH-10, AUTH-15, AUTH-16, USR-04; AUTH-17 (session of a deleted user is destroyed — defect D-03 fixed, mutation M-06) | ✅ Verified |
| SEC-03 | Secure cookies | M | 4 | `HttpOnly`, `Secure` (prod), `SameSite=Lax`, rotation on login | HttpOnly+SameSite: AUTH-01, SEC-X04; Secure: SEC-P01/P02 (production child process, simulated proxy) + mutation M-02. Live `Set-Cookie` check LIVE-18 pending ([phase8-live-test-run](../testing/phase8-live-test-run.md)) | ✅ Verified (simulated proxy) |
| SEC-04 | Authentication vs authorisation kept separate | M | 4 | `requireAuth` middleware (who are you?) vs ownership checks in services (may you touch this?) | requireAuth (AUTH-14) vs service ownership (OWN-*) | ✅ Verified |
| SEC-05 | Cross-user access blocked | M | 4 | Queries scoped by `user_id`; return 404 for others' resources | OWN-01–06 + mutation check | ✅ Verified |
| SEC-06 | SQL injection prevention | M | 4 | Parameterised queries; sort-column whitelist | SEC-S01–S04, TX-13 | ✅ Verified |
| SEC-07 | XSS prevention | M | 4–5 | Frontend uses `textContent`, never `innerHTML` with user data; CSP via Helmet | SEC-S05 + E2E-08 (browser) + innerHTML mutation; CSP blocked injected handler | ✅ Verified |
| SEC-08 | CSRF mitigation | M | 4 | `SameSite` cookie + Origin header check on state-changing requests | SEC-X01–X04 + mutation check | ✅ Verified |
| SEC-09 | Helmet security headers (verified, not just installed) | M | 4 | `helmet()` with explicit CSP | SEC-H01–H04 (real response headers inspected) | ✅ Verified |
| SEC-10 | CORS configuration | M | 4 | Same-origin by default; explicit allow-list, no `*` with credentials | SEC-C01, SEC-C02 | ✅ Verified |
| SEC-11 | Rate limiting | M | 4 | `express-rate-limit` on `/api/auth/*` (and lighter global limit); since 2026-12-16 the counters are in PostgreSQL (`rate_limit_hits`, migration 008, ADR-012): kept across restarts, shared by all instances | SEC-RL01–RL08; mutants M-14…M-17 | ✅ Verified (2026-12-16 full run, `docs/testing/hardening-local/`) |
| SEC-12 | Request body size limit | M | 4 | `express.json({ limit: '10kb' })` | AUTH-09 (413) | ✅ Verified |
| SEC-13 | Secrets in environment variables only | M | 3 | `.env` (git-ignored) + `.env.example` | Manual, 2026-11-25: `git check-ignore .env`; files to be committed scanned for the real secret values → 0 hits | ✅ Verified (manual) |
| SEC-14 | Safe error messages (no stack traces / SQL in prod) | M | 4 | Error handler hides internals when `NODE_ENV=production` | SEC-E01 (forced 500) | ✅ Verified |
| SEC-15 | Generic login failure message (no user enumeration) | S | 4 | "Invalid email or password" for both cases | AUTH-11 | ✅ Verified |
| SEC-16 | Audit logging of security events | S | 4 | `audit_logs` rows for login success/failure, password change, deletes | AUTH-13 | ✅ Verified |
| SEC-17 | HTTPS in production + secure DB connection | M | 8 | Render TLS termination; `pg` TLS **with certificate verification** to Neon (ADR-011) | Simulated locally: SEC-P01–P03 (Secure cookie, HSTS, upgrade-insecure-requests). Live: HTTPS, HSTS, HTTP→301, TLS 1.3 certificate (LIVE-03…05); app→Neon TLS 1.3 with certificate verified (LIVE-13); settings test CFG-06 (mutation M-08) — [phase8-live-test-run](../testing/phase8-live-test-run.md) | ✅ Verified (live) |

## 5. Frontend / UX requirements

| ID | Requirement | Pri | Phase | Planned implementation | Verification | Status |
|---|---|---|---|---|---|---|
| UI-01 | 7 pages: login, register, dashboard, accounts, transactions, budgets, profile | M | 5 | `frontend/pages/*.html` | 7 pages; PAGE-02/03; screenshots | ✅ Verified |
| UI-02 | Bootstrap 5 + vanilla JS + Fetch API | M | 5 | Shared `api.js` fetch wrapper | Code review; PAGE-05/06 | ✅ Verified |
| UI-03 | Responsive navigation, desktop + mobile | M | 5 | Bootstrap navbar/collapse | E2E-25/26 at 375 px; desktop screenshots 1366 px | ✅ Verified |
| UI-04 | Accessible forms (labels, ARIA, keyboard, contrast) | M | 5 | `<label for>`, `aria-live` for errors | axe-core WCAG 2.0/2.1 A+AA: 0 violations on 9 views (7 contrast issues fixed). No screen-reader test (limitation) | ✅ Verified (automated) |
| UI-05 | Loading, empty, and error states | M | 5 | Shared UI helpers | E2E-04, E2E-38 (no false error when a page is left, D-09) + RES-01–05 (offline, 500, slow API) | ✅ Verified |
| UI-06 | Confirmation dialogs for destructive actions | M | 5 | Bootstrap modal | E2E-30 (Cancel keeps the item), E2E-31 (Confirm deletes it) — added in Phase 7 | ✅ Verified |
| UI-07 | Feedback after actions (toasts) | M | 5 | Bootstrap toast | E2E-03/17/19 toasts | ✅ Verified |
| UI-08 | Meaningful Chart.js visualisations | M | 5 | Spending by category (doughnut), income vs expense by month (bar), budget usage | E2E-15; palette validated for colour-blind separation | ✅ Verified |
| UI-09 | Frontend genuinely connected to backend | M | 6 | All data via Fetch API; no hard-coded data | E2E-14/16 (dashboard totals = entered data) | ✅ Verified |

## 6. Networking requirements — key learning outcome

| ID | Requirement | Pri | Phase | Planned evidence | Status |
|---|---|---|---|---|---|
| NET-01 | Client–server architecture explained | M | 1/9 | Architecture diagram (03-system-architecture.md) + live request path ([networking-evidence §1](../deployment/networking-evidence.md)); report explanation in Phase 9 | 🟨 |
| NET-02 | HTTP vs HTTPS, TLS | M | 8–9 | Live certificate, HSTS, 301 redirect, DB TLS — LIVE-03…05, LIVE-13; [networking-evidence §4](../deployment/networking-evidence.md) | ✅ Verified (live) |
| NET-03 | DNS resolution | M | 8–9 | Real `nslookup`: CNAME chain → Cloudflare A records (LIVE-06; networking-evidence §2) | ✅ Verified (live) |
| NET-04 | IP addresses and ports | M | 8–9 | Public 443/80 on 216.24.57.16/.18 vs app on PORT 10000 (LIVE-01; networking-evidence §3) | ✅ Verified (live) |
| NET-05 | Methods, headers, bodies, status codes | M | 8–9 | Real request–response cycles on the live app: anonymous (LIVE-02, 07–11) and authenticated from the owner's browser session (LIVE-19) | ✅ Verified (live) |
| NET-06 | Statelessness + authentication across requests | M | 4/9 | Tested (AUTH-10, AUTH-15); explained with live requests in [networking-evidence §6](../deployment/networking-evidence.md) | ✅ Verified |
| NET-07 | Origins and CORS | M | 4/9 | Same origin (ADR-001); tested SEC-C01/C02, SEC-X01/X02; live cross-origin 403 (LIVE-09) — [networking-evidence §7](../deployment/networking-evidence.md) | ✅ Verified |
| NET-08 | Hosting, routing, reverse proxy, TLS termination | M | 8–9 | Edge (Cloudflare/Render) terminates TLS; app gets HTTP + X-Forwarded-Proto; `trust proxy` proven live (LIVE-10); Secure cookie LIVE-18 pending | 🟨 Partly verified (live) |

## 7. Web server configuration & hardening

| ID | Requirement | Pri | Phase | Planned implementation | Status |
|---|---|---|---|---|---|
| WS-01 | Start command, Node version pinned | M | 8 | `npm run migrate && exec node server.js`; `engines.node` → Render used Node 24.22.3 (LIVE-01); CFG-02/CFG-04 | ✅ Verified (live) |
| WS-02 | Port binding via `process.env.PORT` | M | 3 | server.js uses PORT: 3000 locally, 10000 on Render (LIVE-01) | ✅ Verified (live) |
| WS-03 | Startup checks (DB reachable, required env vars present) | S | 3 | env.js required vars + DB check before listen; automated: MISC-05, MISC-06 (mutations M-10, M-11) — [phase8-live-test-run](../testing/phase8-live-test-run.md) | ✅ Verified |
| WS-04 | Graceful shutdown (SIGTERM closes server + pool) | S | 8 | SIGTERM handled; SIGINT observed on this PC 2026-11-25; on Render the shutdown line appears since the start command uses `exec node server.js` (LIVE-21, [phase8-live-test-run](../testing/phase8-live-test-run.md)) | ✅ Verified (live) |
| WS-05 | Production logging (no secrets, no passwords) | M | 8 | requestLogger.js — LOG-01–04, SEC-P04 (production JSON lines); defect D-01 (wrong paths) found and fixed; mutations M-04/M-05. Render logs show the same JSON lines (method, path, status, ms — no bodies): `phase8-live/render-deploy-log.txt` | ✅ Verified (local + live) |
| WS-06 | Health check endpoint | S | 8 | MISC-01 (ok), MISC-03 (database down → 503, no details leaked), MISC-04; mutation M-03 | ✅ Verified |
| WS-07 | Managed vs self-managed hosting comparison | M | 9 | Report section 3 | ⬜ |

## 8. Testing requirements

| ID | Requirement | Pri | Phase | Planned implementation | Status |
|---|---|---|---|---|---|
| TST-01 | Functional tests (register, login, accounts, transactions, budgets, dashboard maths) | M | 7 | 70 functional checks (Jest + browser), all PASS on this PC 2026-12-16 (full re-run, `docs/testing/hardening-local/`); coverage lines 97.91% / branches 80.19% | ✅ Verified |
| TST-02 | Validation tests (missing fields, formats, negative amounts, invalid dates, duplicates, invalid IDs) | M | 7 | 101 validation checks (API, DB constraints, UNIT-10–24, TX-15/16, CSV-05/08, E2E-37), all PASS 2026-12-16 | ✅ Verified |
| TST-03 | Security tests (no auth, cross-user, SQLi, XSS input, rate limit) | M | 7 | 79 security checks incl. production mode SEC-P01–P04, AUTH-17, rate-limit store SEC-RL04–08 and CSV injection CSV-07, all PASS 2026-12-16; mutation checks 17/17 killed (`docs/testing/hardening-local/mutation-checks.json`) | ✅ Verified |
| TST-04 | Integration tests (frontend↔backend, backend↔DB, full journeys) | M | 7 | 79 integration checks; browser journey 39/39, resilience 8/8 and axe 0 violations in Chrome 159, Firefox 162 and WebKit 27.2 on this PC (2026-12-16); Render run in Phase 8 | ✅ Verified (local) |
| TST-05 | Test log: expected vs actual, pass/fail/not run, defects fixed, retests | M | 7 | `docs/testing/test-plan-and-results.md`, generated from real Jest/Playwright/axe JSON; defects D-01…D-10 (D-04…D-08 from the 2026-11-27 re-check, D-09/D-10 from the 2026-12-16 additions) + test defects T-01–T-04, each with a failing test before the fix and a retest; 29-step checklist run manually by the author and re-checked with an AI browser-automation assistant (27 as expected, 6 usability notes O-1–O-6 — O-1/O-2 fixed, screen reader not run) | ✅ Verified |
| TST-06 | Load test with a target set before the run | C | after 8 | `tests/load/load-test.js` (autocannon 9.0.0) on this PC, 2026-12-16: LOAD-01…05 (health, transaction list, dashboard summary, list at 50 connections, create transaction) — all meet the target (10 connections: only 2xx, no errors, p95 < 500 ms; measured p95 6–19 ms; 50 connections: p95 68 ms, no errors). Rate-limit counter update: median 0.74 ms vs `SELECT 1` 0.13 ms. `docs/testing/hardening-local/load-test-results.json`. Not measured on Render/Neon | ✅ Verified (this PC only) |

## 9. Deployment requirements

| ID | Requirement | Pri | Phase | Planned implementation | Status |
|---|---|---|---|---|---|
| DEP-01 | App + static frontend hosted | M | 8 | One Render web service (ADR-001), https://fintrack-pp4j.onrender.com — LIVE-01, 02, 07, 11, 12 | ✅ Verified (live) |
| DEP-02 | PostgreSQL hosted | M | 8 | Neon free plan, PostgreSQL 18, AWS Frankfurt (ADR-011), direct connection string (CFG-07). The first deploy used Render Postgres, which expires ~2026-12-28. LIVE-13…16 (an account created after the switch is read back on the live site) | ✅ Verified (live) |
| DEP-03 | Env vars, migrations, HTTPS, CORS, logging in production | M | 8 | `render.yaml` + one dashboard value (`DATABASE_URL`), migrations in the start command, HTTPS/HSTS, same origin (no CORS) + Origin check, JSON logs — LIVE-01, 03–05, 09, 10, 15 | ✅ Verified (live) |
| DEP-04 | Live URL tested with real user journeys before claiming success | M | 8 | Owner registered, logged in and used the dashboard on the live site (LIVE-16, LIVE-19); scripted browser journey on the live URL not run yet | 🟨 Partly verified |
| DEP-05 | Backup of the live database that has been restored at least once | C | after 8 | `backend/scripts/db-backup.ps1` + `db-backup.js` (ADR-013): `pg_dump` over `sslmode=verify-full`, restore into a local scratch database, every table compared (row count + MD5). Live run 2026-12-16: PASS, 6 backed-up tables + `schema_migrations` identical (`docs/testing/hardening-live/backup-restore-check.txt`); unit tests BACKUP-01…07. Daily schedule optional; restore back into Neon not tested | ✅ Verified (restore into local PostgreSQL) |

## 10. Documentation & report requirements

| ID | Requirement | Pri | Phase | Status |
|---|---|---|---|---|
| DOC-01 | Architecture doc, ER diagram, API doc, DB setup, install guide, user guide, testing doc, deployment guide, known limitations | M | + user guide, frontend↔endpoint map; deployment guide + networking evidence (`docs/deployment/`), [known limitations](../known-limitations.md) | ✅ Complete |
| REP-01 | 2,000–2,500-word report, 8 sections | M | 9 | ⬜ |
| REP-02 | Critical evaluation with explicit criteria and alternatives | M | 9 | 🟨 (decision log started) |
| REP-03 | Credible, real references only | M | 9 | ⬜ |
| REP-04 | AI-use acknowledgement as required by the university | M | 9 | ⬜ |
