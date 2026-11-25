# FinTrack — Architecture Decision Log

Each decision records the options, the criteria used, the choice, and the trade-off we accept.

Criteria key: Sec = security, Perf = performance, Main = maintainability, Scal = scalability, Cplx = complexity, Cost, Fit = suitability for FinTrack.

---

## ADR-001 — Serve frontend and API from one Express service (same origin)

**Status:** Proposed

| Option | Pros | Cons |
|---|---|---|
| **A. One Render Web Service serving static files + `/api`** | Same origin → no CORS for own frontend; simple cookies; one deploy | Static files share the Node process (fine at this scale); cold start also delays the HTML |
| B. Render Static Site + separate API service | Static files on CDN, always on; separation of concerns | Cross-origin → CORS + `SameSite=None; Secure` cookies → bigger CSRF surface; two deploys |

**Choice:** A. For a single-team coursework app, the security and simplicity gain outweighs CDN performance.
**Accepted trade-off:** no CDN for static assets; frontend is unavailable while the free service is cold.

## ADR-002 — Server-side sessions (stored in PostgreSQL) instead of JWT

**Status:** Proposed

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

**Status:** Proposed

| Option | Pros | Cons |
|---|---|---|
| **A. `pg` + parameterised SQL in repositories** | Required by stack; you see and can explain every query; full Postgres features (`NUMERIC`, `CHECK`, `date_trunc`) | More boilerplate; manual row → object mapping |
| B. Knex query builder | Safer composition of dynamic filters | Extra dependency; hides the SQL behind an API |
| C. Prisma/Sequelize ORM | Productivity | Conflicts with required `pg`; adds an abstraction layer over SQL |

Migrations: plain numbered `.sql` files run by a ~40-line `migrate.js` that records applied files in a `schema_migrations` table (vs `node-pg-migrate`). Fewer dependencies, fully explainable; trade-off is no automatic "down" migrations.

## ADR-004 — Validation with Zod

**Status:** Proposed
Options: `express-validator` (Express-specific chains), Joi (mature, heavier), **Zod** (schema objects, small, also converts types e.g. `"12"` → `12`), hand-written checks (duplicated, error-prone).
**Choice:** Zod — a schema reads like a Java DTO with Bean Validation annotations, and one generic `validate(schema)` middleware serves every route.
**Trade-off:** one more dependency; DB constraints remain the final safety net (defence in depth: validation in the API **and** constraints in the DB).

## ADR-005 — Express 5

**Status:** Proposed
Express 5 automatically passes errors from rejected `async` handlers to the error middleware, which removes the need for `try/catch` in every controller or an `asyncHandler` wrapper (prompt §5: "unhandled asynchronous errors"). Express 4 would need a wrapper. Risk: some older tutorials show Express 4 syntax — know the difference.

## ADR-006 — Account balance is calculated, not stored

**Status:** Proposed
`balance = opening_balance + SUM(income amounts) − SUM(expense amounts)` for that account.

| Option | Pros | Cons |
|---|---|---|
| **A. Calculate on read (SQL aggregate)** | Always correct; no update anomalies; simpler writes | Cost grows with number of transactions (mitigated by index on `account_id`) |
| B. Stored `balance` column updated on every insert/update/delete | Fast reads | Must be kept in sync in every code path inside DB transactions; one bug = permanently wrong balance |

**Choice:** A. Correctness first; at personal-finance scale (hundreds–thousands of rows per user) the aggregate is cheap. B is a *denormalisation* we would only introduce after measuring a real performance problem.

## ADR-007 — Multi-currency without conversion

**Status:** Proposed
Each account has one currency (ISO 4217 code). Transactions inherit it from their account. Totals are **grouped by currency** — never summed across currencies. Budgets are in the user's base currency and only count expenses from accounts in that currency.
**Why not convert?** Needs a live exchange-rate source, historical rates per date, and rounding rules — complexity without a stated requirement, and an external dependency that could fail.
**Accepted limitation:** a user with USD and UZS accounts sees two totals, and USD spending is not counted against a UZS budget. Documented as known limitation + future work.

## ADR-008 — Categories are per-user, seeded at registration

**Status:** Proposed
| Option | Pros | Cons |
|---|---|---|
| Global system categories (`user_id NULL`) + user categories | No duplicated rows | Every query needs "owned OR global" logic; users can't rename system ones; ownership checks get harder |
| **Copy a default set to each user at registration** | Every category has exactly one owner → simple, uniform ownership rule | Some duplicated rows (negligible) |

**Choice:** per-user copies, created in the **same DB transaction** as the user row (if one fails, both roll back).

## ADR-009 — Testing with Jest + Supertest against a real test database

**Status:** Proposed
Alternatives: Node's built-in `node:test` (no dependency, less familiar tooling), Mocha + Chai. Jest is the most documented and resembles JUnit (`describe`/`test` ≈ test class/`@Test`).
Integration tests hit a **separate** PostgreSQL database (`fintrack_test`), reset before each run — mocking the DB would hide exactly the bugs (constraints, SQL errors) we most need to find.

## ADR-010 — Hosting on Render (managed PaaS)

**Status:** Proposed — permitted per instruction document; confirm against the brief.
Managed vs self-managed (e.g. a VPS with Nginx reverse proxy + Let's Encrypt + systemd + self-installed Postgres):

| Criterion | Render (managed) | Self-managed VPS |
|---|---|---|
| TLS certificates | Automatic | You configure Certbot + renewals |
| Reverse proxy | Provided | You configure Nginx |
| OS patching / firewall | Provider | You |
| Control & learning depth | Lower | Higher (you see every layer) |
| Cost | Free tier with limits | ~$4–6/month, no spin-down |
| Free-tier risks | 15-min spin-down; Postgres expires after 30 days | None of these |

---

## Phase 2 decisions

The previously open questions (deletion behaviour, archiving, date range, audit events) were decided in Phase 2 — see `06-database-design.md` §7.
