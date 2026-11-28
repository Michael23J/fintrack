# FinTrack — System Architecture (Phase 1)

**Version:** 0.1 · **Date:** 2026-11-23

## 1. High-level view (client–server)

```mermaid
flowchart LR
    subgraph Client["Client — user's browser"]
        UI["HTML pages + Bootstrap 5"]
        JS["Vanilla JS modules<br/>(api.js uses Fetch API)"]
        CH["Chart.js"]
    end

    subgraph Render["Render (managed hosting)"]
        PX["Render edge / reverse proxy<br/>TLS termination, HTTPS :443"]
        subgraph WS["Web Service — Node.js process (listens on $PORT)"]
            EX["Express app<br/>static files + /api/*"]
        end
    end

    subgraph Neon["Neon (managed PostgreSQL, AWS Frankfurt) — ADR-011"]
        DB[("PostgreSQL 18<br/>TLS, certificate verified")]
    end

    UI --> JS
    JS -- "HTTPS request<br/>JSON + session cookie" --> PX
    PX -- "HTTP to $PORT<br/>(X-Forwarded-Proto: https)" --> EX
    EX -- "SQL over TLS (pg pool)<br/>direct connection" --> DB
    EX -- "JSON response" --> PX --> JS
    JS --> CH
```

**One origin for everything.** The same Express process serves the static frontend (`/`, `/dashboard.html`, …) and the REST API (`/api/...`). The browser therefore talks to a single origin, e.g. `https://fintrack-xxxx.onrender.com`. Consequences:

- No CORS preflight is needed for our own frontend (same-origin requests).
- Session cookies can be `SameSite=Lax` and `HttpOnly` without cross-site cookie problems.
- One service to deploy and monitor instead of two.

See ADR-001 for the alternative (separate static site + API) and why it was not chosen.

## 2. Backend layers

```mermaid
flowchart TB
    R["routes/<br/>URL + method → handler,<br/>attach middleware"] --> M["middleware/<br/>requireAuth, validate(schema),<br/>rateLimit, errorHandler"]
    M --> C["controllers/<br/>read req, call service,<br/>send HTTP response"]
    C --> S["services/<br/>business rules, ownership,<br/>DB transactions"]
    S --> RP["repositories/<br/>SQL only, parameterised"]
    RP --> P[("PostgreSQL")]
    V["validators/<br/>Zod schemas"] -.used by.-> M
    U["utils/<br/>AppError, money helpers,<br/>pagination"] -.used by.-> S
    CF["config/<br/>env, db pool, session"] -.used by.-> RP
```

| Layer | Responsibility | Must NOT do | Spring Boot equivalent |
|---|---|---|---|
| `routes/` | Map `POST /api/accounts` to a controller function; attach middleware | Contain logic | `@RequestMapping` / `@PostMapping` annotations |
| `middleware/` | Cross-cutting steps run before/after handlers | Business rules | Servlet `Filter`, `HandlerInterceptor`, Spring Security filter chain |
| `validators/` | Describe valid request shapes (Zod) | Touch the DB | Bean Validation on DTOs (`@NotNull`, `@Positive`) + `@Valid` |
| `controllers/` | Translate HTTP ⇄ service calls; choose status code | Write SQL | `@RestController` methods |
| `services/` | Business rules, ownership checks, DB transactions | Know about `req`/`res` | `@Service` + `@Transactional` |
| `repositories/` | Run SQL with `pg` | Make business decisions | `@Repository` with `JdbcTemplate` (not JPA — we write SQL by hand) |
| `middleware/errorHandler` | Turn errors into consistent JSON | Leak stack traces in prod | `@ControllerAdvice` + `@ExceptionHandler` |

**Important difference from Java:** there is no dependency-injection container. Modules are wired with plain `require()`/exports. A service simply imports its repository. This is simpler, but it means testing with fakes needs explicit parameters or Jest mocks instead of `@MockBean`.

**Second difference:** Node runs your JavaScript on **one thread** with an event loop. Database calls are asynchronous (`await pool.query(...)`), so while one request waits for PostgreSQL, the same thread serves other requests. Spring MVC (classic) uses a thread per request instead. Consequence: CPU-heavy work (e.g. bcrypt) must be the async version so it does not block everyone — `bcrypt.hash()` (async) not `bcrypt.hashSync()`.

## 3. Life of one request — "create a transaction"

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (transactions.js)
    participant E as Express
    participant A as requireAuth
    participant V as validate(createTransactionSchema)
    participant C as transactionController.create
    participant S as transactionService.create
    participant R as transactionRepository
    participant D as PostgreSQL

    B->>E: POST /api/transactions<br/>Cookie: fintrack.sid=…<br/>Content-Type: application/json<br/>{accountId, categoryId, type, amount:"25000.00", occurredOn}
    E->>A: session lookup (sessions table)
    alt no/expired session
        A-->>B: 401 {"error":{"code":"UNAUTHENTICATED"}}
    end
    A->>V: req.user = {id}
    alt invalid body
        V-->>B: 400 {"error":{"code":"VALIDATION_ERROR","details":[…]}}
    end
    V->>C: req.body is clean
    C->>S: create(userId, data)
    S->>R: findAccount(userId, accountId), findCategory(userId, categoryId)
    R->>D: SELECT … WHERE id=$1 AND user_id=$2
    alt not owned by this user
        S-->>B: 404 {"error":{"code":"NOT_FOUND"}}
    end
    S->>R: insert(...)
    R->>D: INSERT … VALUES ($1,$2,…) RETURNING *
    D-->>R: new row
    R-->>S: row
    S-->>C: transaction
    C-->>B: 201 Created {"data":{…}}
```

Why **404 and not 403** for another user's resource? Returning 403 would confirm that the ID exists; 404 reveals nothing.

## 4. Planned API surface

| Area | Endpoints |
|---|---|
| Health | `GET /api/health` |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Profile | `PATCH /api/users/me`, `PUT /api/users/me/password`, `DELETE /api/users/me` |
| Accounts | `GET/POST /api/accounts`, `GET/PATCH/DELETE /api/accounts/:id` |
| Categories | `GET/POST /api/categories`, `PATCH/DELETE /api/categories/:id` |
| Transactions | `GET/POST /api/transactions`, `GET/PATCH/DELETE /api/transactions/:id` |
| Budgets | `GET/POST /api/budgets`, `GET/PATCH/DELETE /api/budgets/:id` |
| Dashboard | `GET /api/dashboard/summary`, `GET /api/dashboard/analytics?months=6` |

Added vs the original list: `/api/categories` (needed for FR-07), `/api/users/me` (needed for FR-14), `/api/health` (deployment), and `GET /api/budgets/:id` (consistency).

### Response envelope

```json
// success (single)
{ "data": { "id": 12, "name": "Cash", "currency": "UZS", "balance": "350000.00" } }

// success (list)
{ "data": [ … ], "meta": { "page": 1, "limit": 20, "total": 134, "totalPages": 7 } }

// error
{ "error": { "code": "VALIDATION_ERROR", "message": "Request body is invalid", "details": [ { "field": "amount", "message": "Must be greater than 0" } ] } }
```

Money is sent as a **string** (`"25000.00"`), because JavaScript `Number` is a binary floating-point type: `0.1 + 0.2 === 0.30000000000000004`. PostgreSQL `NUMERIC` is exact, and `pg` returns it as a string by default for exactly this reason.

### Status codes used

`200` OK · `201` Created · `204` No Content (delete/logout) · `400` validation · `401` not logged in · `403` CSRF/origin rejected · `404` not found or not yours · `409` conflict (duplicate email, budget exists, category in use) · `413` body too large · `429` rate limited · `500` unexpected.

## 5. Frontend structure

```
frontend/
  pages/       login.html, register.html, dashboard.html, accounts.html,
               transactions.html, budgets.html, profile.html
  css/         app.css (theme on top of Bootstrap)
  js/
    api.js       fetch wrapper: JSON, credentials, error envelope → exception, 401 → redirect to login
    auth-guard.js calls GET /api/auth/me on protected pages
    ui.js        toasts, confirm modal, loading/empty/error states, money formatting
    <page>.js    one module per page
  assets/      logo, favicon
```

Vanilla ES modules (`<script type="module">`) — no build step, no bundler. Bootstrap 5 and Chart.js are served from `node_modules` via Express (or a CDN with SRI hashes — decided in Phase 5).

## 6. Repository layout

```
fintrack/
  backend/
    src/
      config/        env.js, db.js (pg Pool), session.js
      controllers/
      middleware/    requireAuth.js, validate.js, rateLimiters.js, checkOrigin.js, errorHandler.js
      routes/        index.js + one file per resource
      services/
      repositories/
      validators/
      utils/         AppError.js, money.js, pagination.js
      app.js         builds the Express app (no listen) → importable by tests
    scripts/         migrate.js, seed.js, reset-test-db.js
    tests/           unit/, integration/, security/
    server.js        reads PORT, starts listening, graceful shutdown
    package.json
  frontend/
  database/
    migrations/      001_create_users.sql, 002_…  (plain SQL, run in order)
    seeds/           (seed logic lives in backend/scripts/seed.js so it can reuse bcrypt + defaults)
  docs/
    architecture/  api/  testing/
  .env.example
  .gitignore
  README.md
```

`app.js` vs `server.js` split: tests import `app` and send requests with Supertest without opening a real port. In Spring terms, it is like `@SpringBootTest` + `MockMvc` vs actually running the JAR.

## 7. Deployment topology (planned — verified in Phase 8)

| Concern | How it will work on Render |
|---|---|
| DNS | `fintrack-xxxx.onrender.com` resolves to Render's edge |
| TLS | Terminated at Render's edge; certificate managed by Render |
| Proxy → app | Edge forwards plain HTTP to our process on `$PORT`; Express must `app.set('trust proxy', 1)` so `req.secure`, secure cookies and rate-limit IPs work correctly |
| Database | ~~Render Postgres~~ → **Neon** free plan, AWS Frankfurt (ADR-011: free Render Postgres expires after 30 days). `DATABASE_URL` env var (direct connection string), TLS with certificate verification in `pg` |
| Secrets | `SESSION_SECRET`, `DATABASE_URL` set in Render dashboard; never committed |
| Migrations | Run `npm run migrate` as the pre-deploy/build step |

Everything in this table is a **plan**. The report may only describe what is verified on the real deployment.
