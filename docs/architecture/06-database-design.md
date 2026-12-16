# FinTrack — Database Design (Phase 2)

**Version:** 0.3 · **Date:** 2026-12-01 · **DBMS:** PostgreSQL 18 (local 18.3; live on Neon 18.7, ADR-011). The Phase 2
schema tests were first run on PostgreSQL 16.15.
**Source of truth:** `database/migrations/001–008_*.sql`. If this document and the SQL disagree, the SQL wins.

## 1. ER diagram

```mermaid
erDiagram
    USERS ||--o{ ACCOUNTS : owns
    USERS ||--o{ CATEGORIES : owns
    USERS ||--o{ TRANSACTIONS : owns
    USERS ||--o{ BUDGETS : owns
    USERS |o--o{ AUDIT_LOGS : "is subject of"
    ACCOUNTS ||--o{ TRANSACTIONS : "holds"
    CATEGORIES ||--o{ TRANSACTIONS : "classifies"
    CATEGORIES ||--o{ BUDGETS : "is limited by"

    USERS {
        bigint id PK
        varchar email UK "lower-case only"
        varchar full_name
        varchar password_hash "bcrypt"
        char base_currency "ISO 4217, default UZS"
        timestamptz created_at
        timestamptz updated_at
    }
    ACCOUNTS {
        bigint id PK
        bigint user_id FK
        varchar name "unique per user, case-insensitive"
        varchar type "cash|bank|card|savings|other"
        char currency
        numeric opening_balance "14,2; may be negative"
        timestamptz archived_at "NULL = active"
    }
    CATEGORIES {
        bigint id PK
        bigint user_id FK
        varchar name
        varchar type "income|expense"
    }
    TRANSACTIONS {
        bigint id PK
        bigint user_id FK
        bigint account_id FK "with user_id"
        bigint category_id FK "with user_id, type"
        varchar type "income|expense"
        numeric amount "14,2; > 0"
        date occurred_on ">= 2000-01-01"
        varchar description "optional"
    }
    BUDGETS {
        bigint id PK
        bigint user_id FK
        bigint category_id FK "with user_id, category_type"
        varchar category_type "always expense"
        date month "first day of month"
        numeric amount_limit "14,2; > 0"
        char currency
    }
    AUDIT_LOGS {
        bigint id PK
        bigint user_id FK "nullable"
        varchar action "fixed list"
        varchar entity_type
        bigint entity_id
        inet ip_address
        jsonb details
    }
```

Supporting objects (not in the diagram): `session` (login sessions, ADR-002), `rate_limit_hits` (rate-limit counters, migration 008, ADR-012), `schema_migrations` (which migration files have run), and the view `account_balances`. Every table in the diagram also has `created_at`/`updated_at`; `updated_at` is maintained by a trigger.

## 2. Every relationship explained

| # | Relationship | Cardinality | Enforced by | On delete of parent | Why |
|---|---|---|---|---|---|
| R1 | User → Accounts | 1 : 0..* | `accounts.user_id` FK | **CASCADE** | An account cannot exist without its owner; deleting your FinTrack profile deletes your data. |
| R2 | User → Categories | 1 : 0..* | `categories.user_id` FK | **CASCADE** | Same reasoning. Each user gets their own copy of the defaults (ADR-008). |
| R3 | User → Transactions | 1 : 0..* | `transactions.user_id` FK | **CASCADE** | Same. `user_id` here is a deliberate redundancy — see §4. |
| R4 | User → Budgets | 1 : 0..* | `budgets.user_id` FK | **CASCADE** | Same. |
| R5 | User → Audit logs | 0..1 : 0..* | `audit_logs.user_id` FK (nullable) | **SET NULL** | The security history stays after a user is deleted, without pointing to a missing row. Nullable because a failed login for an unknown email has no user. |
| R6 | Account → Transactions | 1 : 0..* | composite FK `(account_id, user_id) → accounts(id, user_id)` | **NO ACTION** (blocked) | Deleting an account with history would silently delete money records. The user must archive it instead (`archived_at`). |
| R7 | Category → Transactions | 1 : 0..* | composite FK `(category_id, user_id, type) → categories(id, user_id, type)` | **NO ACTION** (blocked) | Same: a category in use cannot vanish. |
| R8 | Category → Budgets | 1 : 0..* | composite FK `(category_id, user_id, category_type) → categories(id, user_id, type)` | **CASCADE** | A budget for a deleted category is meaningless. (Only reachable when the category has no transactions — R7 blocks the rest.) |

**Why NO ACTION and not RESTRICT for R6/R7?** Deleting a user cascades to accounts, categories *and* transactions in one statement. `RESTRICT` is checked immediately and could fail half-way through the cascade depending on the order Postgres processes rows. `NO ACTION` is checked at the *end* of the statement, when the transactions are already gone. Test DB-S22 proves user deletion works; DB-S19/DB-S20 prove direct deletes are blocked.

**Sessions:** the `session` table has no FK to `users` (its format is fixed by the `connect-pg-simple` library and the user id lives inside JSON), so no cascade can remove a user's sessions. `userService.deleteProfile` deletes them explicitly, in the same database transaction as the user row (USR-06). A password change signs out the user's other sessions the same way (USR-04).

## 3. Constraints summary

| Rule | Where |
|---|---|
| Money exact to 2 decimals, never float | `NUMERIC(14,2)` on `opening_balance`, `amount`, `amount_limit` (max 999 999 999 999.99 — enough for UZS) |
| Amount must be positive | `transactions_amount_chk`, `budgets_limit_positive` |
| Valid types only | `CHECK (type IN (...))` on accounts, categories, transactions |
| Currency looks like ISO 4217 | `CHECK (currency ~ '^[A-Z]{3}$')` — format only; the API checks against an allowed list |
| Unique email (case-insensitive) | `users_email_key` + `users_email_lowercase_chk` |
| No duplicate account / category names per user | unique indexes on `(user_id, lower(name))` |
| One budget per category per month | `budgets_user_category_month_key` |
| Budget month = 1st day | `budgets_month_first_day` |
| Transaction can't use another user's account/category, or a category of the wrong type | composite FKs (R6, R7) |
| Budget only on expense categories | composite FK with fixed `category_type = 'expense'` (R8) |
| Audit action from a fixed list | `audit_logs_action_chk` |

Validation **also** happens in the API (Zod schemas in `backend/src/validators/`), which gives friendly messages. The database is the last line of defence: even a bug in the service code cannot store a negative amount or link Bob's transaction to Alice's account.

## 4. Normalisation and deliberate redundancy

The schema is in **3NF** except for three columns that were added on purpose.

| Column | Why it is technically redundant | Why it is kept | What stops it becoming inconsistent |
|---|---|---|---|
| `transactions.user_id` | Can be found through `account_id → accounts.user_id` | (1) every query filters by user without a join; (2) it makes the ownership-checking composite FKs possible | Composite FK: `(account_id, user_id)` must exist in `accounts` |
| `transactions.type` | Can be found through `category_id → categories.type` | Balance/total queries can add or subtract without joining categories; the API reads naturally | Composite FK: `(category_id, user_id, type)` must exist in `categories` |
| `budgets.category_type` | Always `'expense'` | Only exists so the FK can check the category's type | `CHECK (category_type = 'expense')` + composite FK |

Redundancy is dangerous when copies can drift apart. Here the database makes drift impossible, so we get the convenience without the update anomaly.

**Not stored on purpose:** account balance (ADR-006 — computed by the `account_balances` view) and budget "spent" (computed by query from transactions).

## 5. How balances and budget spending are calculated

```sql
-- account_balances view (migration 007)
balance = opening_balance
        + SUM(amount) of income transactions on the account
        - SUM(amount) of expense transactions on the account
```

Budget spending (simplified from `SELECT_WITH_SPENDING` in `backend/src/repositories/budgetRepository.js`, which
runs the same conditions for each budget as a `LATERAL` subquery):

```sql
SELECT COALESCE(SUM(t.amount), 0) AS spent
FROM transactions t
JOIN accounts a ON a.id = t.account_id
WHERE t.user_id = $1
  AND t.category_id = $2
  AND t.type = 'expense'
  AND a.currency = $3                     -- the budget's currency (ADR-007)
  AND t.occurred_on >= $4                 -- budget month, e.g. 2026-12-01
  AND t.occurred_on <  $4::date + INTERVAL '1 month';
```

The half-open range `>= start AND < next month` avoids end-of-month mistakes (no need to know if a month has 28, 30 or 31 days).

## 6. Indexes and why

| Index | Supports |
|---|---|
| `transactions_user_date_idx (user_id, occurred_on DESC, id DESC)` | Transaction list (newest first), date-range filters, monthly analytics. `id` breaks ties so pagination is stable. |
| `transactions_account_idx (account_id)` | Balance view; FK check when deleting an account |
| `transactions_category_idx (category_id)` | "Is this category in use?"; FK check when deleting a category |
| `budgets_category_idx (category_id)` | Cascade when deleting a category |
| `accounts_user_name_uq`, `categories_user_name_type_uq`, `budgets_user_category_month_key` | Uniqueness **and** "list my …" queries (leading `user_id`) |
| `audit_logs_user_created_idx` | "Recent security events for user" |
| `session_expire_idx` | Cleanup of expired sessions |
| `rate_limit_hits_reset_at_idx` | Deleting expired rate-limit counters (ADR-012) |

PostgreSQL does **not** automatically index foreign-key columns (MySQL/InnoDB does) — that's why the FK columns got explicit indexes.
Not indexed: description search (`ILIKE '%text%'` can't use a normal B-tree index). Fine at this data size; `pg_trgm` would be the fix (future work).

## 7. Decisions made in this phase (previously open)

| Question | Decision |
|---|---|
| Deleting accounts | Allowed only when the account has no transactions; otherwise archive (`archived_at`). Archived accounts are hidden from forms but still count in history. |
| Deleting categories | Allowed only when unused by transactions; its budgets are deleted with it. |
| Transaction date range | DB: not before 2000-01-01. API: not more than 1 year in the future (`backend/src/validators/common.js`). |
| Audit events | Fixed list in `audit_logs_action_chk` — logins (success/failure), logout, register, password/profile change, deletes. No passwords, hashes or session IDs ever. |
| Budget currency | Stored on the budget (copied from the user's base currency when created). |
| IDs | `BIGINT GENERATED ALWAYS AS IDENTITY` (the modern SQL-standard version of `SERIAL`). |

## 8. Migration and seed tooling

- `npm run migrate` — applies new files from `database/migrations/` in order, each inside its own transaction, recording them in `schema_migrations`. An advisory lock prevents two deploys from migrating simultaneously; because that lock needs a direct connection, the script refuses a pooled (`-pooler`) Neon address (ADR-011, CFG-07). Running it twice is safe (DB-S26; a second run reports "Database is up to date").
- `npm run seed` — creates `demo@fintrack.test` with 4 accounts (one in USD), 6 months of realistic transactions and 4 budgets for the current month. Deterministic. Refuses to run with `NODE_ENV=production` unless explicitly allowed.
- `npm run db:reset:test` — wipes and re-migrates the test DB; refuses any database whose name doesn't end in `_test`.

## 9. Test evidence

29 database tests: DB-S01…S26 in `backend/tests/integration/schema.test.js` and DB-S27…S29 (`withTransaction` commit and rollback) in `backend/tests/integration/withTransaction.test.js`. The first 24 were the Phase 2 run — see `docs/testing/phase2-schema-test-run.md`, which also records a check that the tests really fail when a constraint is removed. Current results: `docs/testing/test-plan-and-results.md`.
