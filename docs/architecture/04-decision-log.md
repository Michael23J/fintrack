# FinTrack — Architecture Decision Log

Each decision records the options, the criteria used, the choice, and the trade-off we accept.

Criteria key: Sec = security, Perf = performance, Main = maintainability, Scal = scalability, Cplx = complexity, Cost, Fit = suitability for FinTrack.

---

## ADR-001 — Serve frontend and API from one Express service (same origin)

**Status:** Accepted

| Option | Pros | Cons |
|---|---|---|
| **A. One Render Web Service serving static files + `/api`** | Same origin → no CORS for own frontend; simple cookies; one deploy | Static files share the Node process (fine at this scale); cold start also delays the HTML |
| B. Render Static Site + separate API service | Static files on CDN, always on; separation of concerns | Cross-origin → CORS + `SameSite=None; Secure` cookies → bigger CSRF surface; two deploys |

**Choice:** A. For a single-team coursework app, the security and simplicity gain outweighs CDN performance.
**Accepted trade-off:** no CDN for static assets; frontend is unavailable while the free service is cold.

## ADR-002 — Server-side sessions (stored in PostgreSQL) instead of JWT

**Status:** Accepted

| Criterion | Server-side session (`express-session` + `connect-pg-simple`) | JWT in HttpOnly cookie | JWT in `localStorage` |
|---|---|---|---|
| Logout / revoke | ✅ delete the row → instantly invalid | ❌ token valid until expiry (needs denylist → becomes stateful anyway) | ❌ same, plus… |
| XSS token theft | ✅ cookie is HttpOnly | ✅ HttpOnly | ❌ any XSS reads the token |
| CSRF | ⚠️ cookie sent automatically → mitigate with SameSite + Origin check | ⚠️ same | ✅ not sent automatically |
| Server state | ❌ DB lookup per request | ✅ stateless verification | ✅ stateless |
| Horizontal scaling | ✅ fine, sessions are in the shared DB | ✅ | ✅ |
| Complexity for a beginner | Low | Medium (signing, expiry, refresh tokens) | Low but insecure |
| Fit (single web app, same origin) | ✅ strong | OK | ❌ |

**Choice:** server-side sessions in PostgreSQL (not in memory — Render restarts and spin-downs would log everyone out, and the in-memory store leaks memory).
**Accepted trade-off:** one extra indexed DB query per authenticated request; dependency on `express-session` and `connect-pg-simple`.
**When JWT would win:** a public API consumed by mobile apps or third parties, or many independent services that must verify identity without a shared store.

## ADR-003 — Raw SQL with `pg` + hand-written SQL migrations (no ORM)

**Status:** Accepted

| Option | Pros | Cons |
|---|---|---|
| **A. `pg` + parameterised SQL in repositories** | Required by stack; you see and can explain every query; full Postgres features (`NUMERIC`, `CHECK`, `date_trunc`) | More boilerplate; manual row → object mapping |
| B. Knex query builder | Safer composition of dynamic filters | Extra dependency; hides the SQL behind an API |
| C. Prisma/Sequelize ORM | Productivity | Conflicts with required `pg`; adds an abstraction layer over SQL |

Migrations: plain numbered `.sql` files run by a ~40-line `migrate.js` that records applied files in a `schema_migrations` table (vs `node-pg-migrate`). Fewer dependencies, fully explainable; trade-off is no automatic "down" migrations.

## ADR-004 — Validation with Zod

**Status:** Accepted
Options: `express-validator` (Express-specific chains), Joi (mature, heavier), **Zod** (schema objects, small, also converts types e.g. `"12"` → `12`), hand-written checks (duplicated, error-prone).
**Choice:** Zod — declarative, composable schemas, and one generic `validate(schema)` middleware serves every route.
**Trade-off:** one more dependency; DB constraints remain the final safety net (defence in depth: validation in the API **and** constraints in the DB).

## ADR-005 — Express 5

**Status:** Accepted
Express 5 automatically passes errors from rejected `async` handlers to the error middleware, which removes the need for `try/catch` in every controller or an `asyncHandler` wrapper. Express 4 would need a wrapper. Risk: some older tutorials show Express 4 syntax — know the difference.

## ADR-006 — Account balance is calculated, not stored

**Status:** Accepted
`balance = opening_balance + SUM(income amounts) − SUM(expense amounts)` for that account.

| Option | Pros | Cons |
|---|---|---|
| **A. Calculate on read (SQL aggregate)** | Always correct; no update anomalies; simpler writes | Cost grows with number of transactions (mitigated by index on `account_id`) |
| B. Stored `balance` column updated on every insert/update/delete | Fast reads | Must be kept in sync in every code path inside DB transactions; one bug = permanently wrong balance |

**Choice:** A. Correctness first; at personal-finance scale (hundreds–thousands of rows per user) the aggregate is cheap. B is a *denormalisation* we would only introduce after measuring a real performance problem.

## ADR-007 — Multi-currency without conversion

**Status:** Accepted
Each account has one currency (ISO 4217 code). Transactions inherit it from their account. Totals are **grouped by currency** — never summed across currencies. Budgets are in the user's base currency and only count expenses from accounts in that currency.
**Why not convert?** Needs a live exchange-rate source, historical rates per date, and rounding rules — complexity without a stated requirement, and an external dependency that could fail.
**Accepted limitation:** a user with USD and UZS accounts sees two totals, and USD spending is not counted against a UZS budget. Documented as known limitation + future work.

## ADR-008 — Categories are per-user, seeded at registration

**Status:** Accepted
| Option | Pros | Cons |
|---|---|---|
| Global system categories (`user_id NULL`) + user categories | No duplicated rows | Every query needs "owned OR global" logic; users can't rename system ones; ownership checks get harder |
| **Copy a default set to each user at registration** | Every category has exactly one owner → simple, uniform ownership rule | Some duplicated rows (negligible) |

**Choice:** per-user copies, created in the **same DB transaction** as the user row (if one fails, both roll back).

## ADR-009 — Testing with Jest + Supertest against a real test database

**Status:** Accepted
Alternatives: Node's built-in `node:test` (no dependency, less familiar tooling), Mocha + Chai. Jest is widely documented and bundles the test runner, assertions and coverage.
Integration tests hit a **separate** PostgreSQL database (`fintrack_test`), reset before each run — mocking the DB would hide exactly the bugs (constraints, SQL errors) we most need to find.

## ADR-010 — Hosting on Render (managed PaaS)

**Status:** Accepted
Managed vs self-managed (e.g. a VPS with Nginx reverse proxy + Let's Encrypt + systemd + self-installed Postgres):

| Criterion | Render (managed) | Self-managed VPS |
|---|---|---|
| TLS certificates | Automatic | You configure Certbot + renewals |
| Reverse proxy | Provided | You configure Nginx |
| OS patching / firewall | Provider | You |
| Control & learning depth | Lower | Higher (you see every layer) |
| Cost | Free tier with limits | ~$4–6/month, no spin-down |
| Free-tier risks | 15-min spin-down; Postgres expires after 30 days | None of these |

## ADR-011 — Live database on Neon (free) instead of Render Postgres

**Status:** Accepted (2026-11-28), after the three options below were compared.

**Context.** The first deploy (2026-11-28) used a free Render Postgres database created by the Blueprint.
Render deletes free databases 30 days after creation (plus a 14-day grace period), so it would stop working
around **2026-12-28** — but the live site must keep working for 2–3 months while the coursework is marked.

| Option | Pros | Cons |
|---|---|---|
| **A. Neon Free plan, AWS Frankfurt** | "Permanent (not a trial); no credit card required" (Neon pricing page, read 2026-11-28); 1 GB per project; Postgres 18; same city as the web service; publicly trusted certificate → the app can **verify** it | A second provider and account; the database is reached over the public internet (TLS) instead of Render's private network; the compute sleeps after 5 min idle (resumes "within a few hundred milliseconds" per Neon); 100 CU-hours per month; restore window only 6 hours, no scheduled backups |
| B. Paid Render Postgres | Same provider, private network | Costs money every month and needs a payment card |
| C. Re-create the free Render database every 30 days | Free | Manual work every month, all data lost each time, and the site could be broken on the marking day |

**Choice:** A.

**Consequences (each one is checked by a test or recorded as a limitation):**
- `render.yaml` has no `databases:` section any more; `DATABASE_URL` is `sync: false` — pasted once into the
  Render dashboard, never written in Git (CFG-01, CFG-05).
- **TLS is now verified.** `DATABASE_SSL=true` means `rejectUnauthorized: true`, and Neon's own URL parameter
  `sslmode=require` is treated by pg 8 as `verify-full` (CFG-06; mutation M-08). On Render's private network this was
  impossible (self-signed certificates), so the move removes the earlier "certificate not verified" limitation.
- **Direct, not pooled, connection string.** `scripts/migrate.js` holds a *session-level* advisory lock; Neon's
  `-pooler` address uses PgBouncer in transaction mode, which does not support those locks (Neon docs). Migrations
  therefore refuse a pooled address (CFG-07; mutation M-09). One app instance with `max: 10` connections is far
  below the 105 direct connections Neon allows on its smallest compute.
- Neon's URL also contains `channel_binding=require`. pg 8.23 does not read that parameter (it only has an
  `enableChannelBinding` option, which we do not set), so the database login is SCRAM-SHA-256 **without** channel
  binding — the password is still never sent in clear, and it travels inside the verified TLS connection.
  Neon describes channel binding as optional.
- Usage limit: the database compute runs only while something queries it. While the Render service is awake its
  health check queries the database every few seconds (see the deploy log), so the database sleeps about 5 minutes
  after the web service does (15 minutes idle). Check the monthly usage on Neon's dashboard; nothing about it is
  claimed here without that evidence.
- The old Render database is no longer used. Removing it from `render.yaml` does **not** delete it (Render docs:
  "removing a definition from a Blueprint file does not delete the corresponding resource"); it expires on its own,
  or it is deleted in the dashboard.

## ADR-012 — Rate-limit counters in PostgreSQL instead of memory

**Status:** Accepted (2026-12-16).

**Context.** `express-rate-limit` keeps its hit counters in the Node process by default (MemoryStore). On Render the
process restarts on every deploy and after each free-plan spin-down (15 minutes without traffic), and every restart
set all counters back to 0 — a client blocked after 10 failed logins got a new allowance after a restart. If the app
ever ran as two instances, each would count on its own and the real limit would double.

| Option | Pros | Cons |
|---|---|---|
| A. Keep MemoryStore | No extra work; no database query per request | Counters lost on restart and spin-down; not shared between instances |
| B. Redis (a hosted key-value service) | Very fast; ready-made stores for `express-rate-limit` | A third service and account; not part of the required stack (Node.js, Express, PostgreSQL); one more thing that can fail |
| **C. A PostgreSQL table with a small store of our own** | Uses the database the app already has; survives restarts; shared by every instance; one atomic SQL statement per hit; tested against the real test database | One extra query on every API request (its cost has to be measured, not assumed); client IP addresses are stored in the database for a short time |

**Choice:** C.

**Consequences (each one is checked by a test or recorded as a limitation):**
- Migration 008 creates `rate_limit_hits (key, hits, reset_at)`. A hit is **one** `INSERT … ON CONFLICT DO UPDATE`
  statement (`rateLimitRepository.increment`): PostgreSQL locks the row, so two requests at the same moment — even
  on two instances — cannot both read the old count.
- The windows and limits are unchanged (fixed windows; login 10 failed / 15 min, register 10 / hour, API 600 / 15 min).
  When a window has ended, the next hit starts again at 1 (SEC-RL06; mutation M-15).
- Every limiter has its own store and key prefix (`rl:api:`, `rl:login:`, `rl:register:`); `express-rate-limit`
  refuses one store shared by several limiters.
- Shared and kept across restarts: SEC-RL04 (two app instances count together; mutation M-14 puts the MemoryStore
  back and the test fails), SEC-RL05 (a new app instance continues the old count).
- The key contains the client's IP address. Rows whose window has ended are deleted by the store's clean-up, which
  runs on a request at most once every 10 minutes (SEC-RL07; mutation M-16).
- **Database unreachable → requests pass without rate limiting**, and the error is logged (`passOnStoreError`;
  SEC-RL08; mutation M-17). Without the database the rest of the API cannot work either, and the health check must
  still be able to answer 503 instead of failing inside the limiter. The cost: no rate limiting during a database outage.
- All test apps share one test database, so tests give each app its own `rateLimitKeyPrefix`.
- Measured cost on this PC (local PostgreSQL 18.3, 1,000 samples each): one counter update median 0.74 ms, p95 1.79 ms;
  a plain `SELECT 1` median 0.13 ms (`docs/testing/hardening-local/load-test-results.json`). On Render the database is
  reached over the network (ADR-011), where each query costs more; that was not measured.

## ADR-013 — Backups with pg_dump from the author's PC

**Status:** Accepted (2026-12-16).

**Context.** Neon Free keeps a restore window of up to 6 hours and one manual snapshot, and has no scheduled backups
(ADR-011). A mistake noticed the next day (a bad migration, deleted data) could not be undone. A backup only counts
if it has been restored at least once.

| Option | Pros | Cons |
|---|---|---|
| A. Rely on Neon's restore window | Nothing to build | 6 hours only; inside the same provider as the data; never tested by us |
| B. A paid Neon plan | Longer restore window | Costs money; the project uses free plans only |
| C. Scheduled `pg_dump` on a CI service (e.g. GitHub Actions) | Runs without the author's PC | The live connection string becomes a CI secret; the backup files (personal data) would be stored with the CI service |
| **D. `pg_dump` from the author's PC, plus an automatic restore check** | Uses the standard PostgreSQL tools already installed; files stay on the author's PC; the connection string is typed at a hidden prompt or kept encrypted for the Windows user (DPAPI) | Depends on one PC being on; manual unless the daily task is registered; one copy, in one place |

**Decision.** D: `backend/scripts/db-backup.ps1` (prompt, DPAPI, optional daily Task Scheduler task) runs
`backend/scripts/db-backup.js`, which writes a `pg_dump` custom-format file to `%USERPROFILE%\FinTrack-backups`
and keeps the newest 14.

**Consequences**
- `-RestoreCheck` restores the new file into a scratch database on the PC and compares every table with the source:
  row count + MD5 of all rows. A one-cent change in a restored copy was detected (DIFFERENT) during development.
  Live check 2026-12-16: PASS, `docs/testing/hardening-live/backup-restore-check.txt` (the first attempt stopped at
  defect D-10, see below and test plan §5.4).
- The rows of `session` (live login sessions — a copy would let its holder act as those users) and `rate_limit_hits`
  (short-lived counters with IP addresses) are not backed up; after a restore everyone logs in again.
- Neon adds a column option (`pg_attver`) that standard PostgreSQL rejects; the restore leaves those statements out and
  reports how many (55 in the live check). A restore into another Neon database was not tested.
- The script refuses to write backups inside the repository and connects with `sslmode=verify-full`.
- Backup files are personal data on one PC: protected only by the Windows account, not encrypted separately, not copied
  off-site.

---

## Phase 2 decisions

The previously open questions (deletion behaviour, archiving, date range, audit events) were decided in Phase 2 — see `06-database-design.md` §7.
