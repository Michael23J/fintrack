# FinTrack REST API Reference

**Base URL:** same origin as the web app, e.g. `http://localhost:3000/api` (local) or `https://<render-app>.onrender.com/api` (production, Phase 8).
**Format:** JSON in, JSON out (`Content-Type: application/json`); the one exception is the CSV export of transactions. Max request body 10 KB.
**Authentication:** session cookie `fintrack.sid` (HttpOnly, SameSite=Lax, Secure in production) set by register/login. The browser sends it automatically; frontend `fetch` calls use `credentials: 'same-origin'` (the default).

## Conventions

| Topic | Rule |
|---|---|
| Success | `{ "data": ... }` — lists may add `"meta"` |
| Error | `{ "error": { "code": "...", "message": "...", "details": [ { "location", "field", "message" } ] } }` |
| Money | Always a **string** with 2 decimals: `"45000.00"`. Send amounts as `"1500.50"` or `1500.5`; max 12 digits + 2 decimals |
| Dates | `"YYYY-MM-DD"`; months `"YYYY-MM"` |
| IDs | Positive integers |
| Security headers | Every response: CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy`; API responses: `Cache-Control: no-store`; production: HSTS |
| Ownership | Every query is limited to the logged-in user. Another user's id behaves exactly like a non-existent id (`404`; `400 INVALID_REFERENCE` when the id is inside a body) |

### Status codes

| Code | When |
|---|---|
| 200 | OK (read/update) |
| 201 | Created (+ `Location` header) |
| 204 | Deleted / logged out (no body) |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_REFERENCE`, `WRONG_PASSWORD`, `EXPORT_TOO_LARGE` |
| 401 | `UNAUTHENTICATED` (no/expired session), `INVALID_CREDENTIALS` |
| 403 | `ORIGIN_NOT_ALLOWED` (state-changing request from a foreign website — CSRF protection) |
| 404 | `NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `ACCOUNT_NAME_TAKEN`, `CATEGORY_NAME_TAKEN`, `BUDGET_EXISTS`, `ACCOUNT_HAS_TRANSACTIONS`, `CATEGORY_IN_USE`, `CURRENCY_LOCKED` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` (request body is not `application/json`) |
| 429 | `RATE_LIMITED` (login: 10 failed / 15 min; register: 10 / hour; API: 600 / 15 min — per IP; counted in the database, so restarts do not reset the counts, ADR-012). See `RateLimit` header |
| 500 | `INTERNAL_ERROR` (details only in server logs) |
| 503 | Health check: database unreachable |

Supported currencies: UZS, USD, EUR, RUB, GBP, KZT, KGS, TJS, TRY, CNY, KRW, JPY, AED.

---

## Health

### `GET /api/health` — public
`200 { "status": "ok", "database": "ok", "time": "..." }` or `503 { "status": "error", "database": "unreachable" }`.

## Authentication

### `POST /api/auth/register` — public
```json
{ "fullName": "Aziza Karimova", "email": "aziza@example.com", "password": "Secret123", "baseCurrency": "UZS" }
```
Password: 8+ chars, ≥1 letter, ≥1 digit, ≤72 bytes. `baseCurrency` optional (default UZS). Email is trimmed and lower-cased.
→ `201 { data: user }` + session cookie. Creates 13 default categories. Errors: `400`, `409 EMAIL_TAKEN`.

### `POST /api/auth/login` — public
`{ "email", "password" }` → `200 { data: user }` + **new** session cookie. Wrong email or password → `401 INVALID_CREDENTIALS` (same message for both).

### `POST /api/auth/logout`
→ `204`; session row deleted server-side, cookie cleared.

### `GET /api/auth/me`
→ `200 { data: { id, email, fullName, baseCurrency, createdAt } }` or `401`.

## Profile — login required

| Method & path | Body | Response |
|---|---|---|
| `PATCH /api/users/me` | `{ fullName?, baseCurrency? }` (≥1 field) | `200 { data: user }` |
| `PUT /api/users/me/password` | `{ currentPassword, newPassword }` | `204`; all *other* sessions of this user are logged out. `400 WRONG_PASSWORD` |
| `DELETE /api/users/me` | `{ password }` | `204`; deletes the user and all their data and sessions |

## Accounts — login required

Account object:
```json
{ "id": 6, "name": "Uzcard", "type": "card", "currency": "UZS", "openingBalance": "2000000.00",
  "balance": "16034000.00", "transactionCount": 94, "archived": false, "archivedAt": null,
  "createdAt": "...", "updatedAt": "..." }
```
`balance` = opening balance + income − expenses (calculated, never stored).

| Method & path | Input | Response / errors |
|---|---|---|
| `GET /api/accounts` | `?includeArchived=true` | `200 { data: [account] }` (active first) |
| `POST /api/accounts` | `{ name, type: cash\|bank\|card\|savings\|other, currency, openingBalance? }` | `201`; `409 ACCOUNT_NAME_TAKEN` |
| `GET /api/accounts/:id` | | `200`; `404` |
| `PATCH /api/accounts/:id` | `{ name?, type?, currency?, openingBalance?, archived? }` | `200`; `409 CURRENCY_LOCKED` if it has transactions |
| `DELETE /api/accounts/:id` | | `204`; `409 ACCOUNT_HAS_TRANSACTIONS` (archive instead) |

## Categories — login required

| Method & path | Input | Response / errors |
|---|---|---|
| `GET /api/categories` | `?type=income\|expense` | `200 { data: [ { id, name, type, transactionCount, createdAt } ] }` |
| `POST /api/categories` | `{ name, type }` | `201`; `409 CATEGORY_NAME_TAKEN` |
| `PATCH /api/categories/:id` | `{ name }` (type cannot change) | `200`; `404` |
| `DELETE /api/categories/:id` | | `204` (its budgets are deleted too); `409 CATEGORY_IN_USE` |

## Transactions — login required

Transaction object:
```json
{ "id": 323, "type": "expense", "amount": "45000.00", "currency": "UZS", "occurredOn": "2026-11-10",
  "description": "Korzinka", "account": { "id": 6, "name": "Uzcard" },
  "category": { "id": 18, "name": "Food & groceries" }, "createdAt": "...", "updatedAt": "..." }
```

### `GET /api/transactions`
| Query param | Meaning | Default / limits |
|---|---|---|
| `page`, `limit` | Pagination | 1, 20 (max 100) |
| `sort` | `date` \| `amount` \| `createdAt` | `date` |
| `order` | `asc` \| `desc` | `desc` |
| `type` | `income` \| `expense` | |
| `accountId`, `categoryId` | Filter by id | |
| `from`, `to` | Inclusive date range | `from` ≤ `to` |
| `minAmount`, `maxAmount` | Inclusive amount range | |
| `search` | Case-insensitive text in description (`%` and `_` are literal) | max 100 chars |

→ `200 { data: [transaction], meta: { page, limit, total, totalPages } }`. Ties are ordered by id, so pages are stable.

### `GET /api/transactions/export` — CSV file
The only endpoint that answers with a file instead of JSON. It accepts the same query parameters as
`GET /api/transactions` **except `page` and `limit`**, and returns every matching transaction in the same order.

→ `200`, `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="fintrack-transactions-YYYY-MM-DD.csv"` (date = server's UTC date).

```
Date,Type,Amount,Currency,Account,Category,Description
2026-11-10,expense,45000.00,UZS,Uzcard,Food & groceries,Korzinka
```

- UTF-8 with a byte order mark (so Excel shows non-English text correctly), comma-separated, CRLF line endings (RFC 4180).
- Amounts are the exact strings from the database (`45000.00`); amounts in different currencies are never added together.
- **CSV injection:** a value that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is written as `"'=…"`, so a spreadsheet shows it as text instead of running it as a formula.
- At most **10,000** rows per file: more matches → `400 EXPORT_TOO_LARGE` (narrow the filters, e.g. by date).
- Errors (`400 VALIDATION_ERROR`, `401`, `429`) are JSON, like everywhere else.

| Method & path | Input | Response / errors |
|---|---|---|
| `POST /api/transactions` | `{ accountId, categoryId, amount, occurredOn, description? }` | `201`. **`type` is taken from the category.** `400 INVALID_REFERENCE` (unknown/foreign/archived account, unknown/foreign category) |
| `GET /api/transactions/:id` | | `200`; `404` |
| `PATCH /api/transactions/:id` | any of the create fields | `200`; changing category also updates `type` |
| `DELETE /api/transactions/:id` | | `204`; `404` |

Date rules: real calendar date, ≥ 2000-01-01, ≤ today + 365 days.

## Budgets — login required

Budget object:
```json
{ "id": 5, "category": { "id": 18, "name": "Food & groceries" }, "month": "2026-11", "currency": "UZS",
  "amountLimit": "1500000.00", "spent": "1157000.00", "remaining": "343000.00",
  "percentUsed": 77.1, "status": "ok", "createdAt": "..." }
```
`spent` = expenses in that category, month **and currency** (base currency at creation). `status`: `ok` < 80 % ≤ `warning` < 100 % ≤ `exceeded`. `remaining` can be negative.

| Method & path | Input | Response / errors |
|---|---|---|
| `GET /api/budgets` | `?month=YYYY-MM` (default: current UTC month) | `200 { data: [budget], meta: { month } }` |
| `POST /api/budgets` | `{ categoryId, month: "YYYY-MM", amountLimit }` | `201`; `400 INVALID_REFERENCE` (not your expense category); `409 BUDGET_EXISTS` |
| `GET /api/budgets/:id` | | `200`; `404` |
| `PATCH /api/budgets/:id` | `{ amountLimit }` | `200` |
| `DELETE /api/budgets/:id` | | `204` |

## Dashboard — login required

### `GET /api/dashboard/summary?month=YYYY-MM`
```json
{ "data": {
  "month": "2026-11", "baseCurrency": "UZS",
  "balances":    [ { "currency": "UZS", "total": "27469000.00", "accountCount": 3 } ],
  "monthTotals": [ { "currency": "UZS", "income": "7000000.00", "expenses": "5277000.00", "net": "1723000.00", "transactionCount": 31 } ],
  "topExpenseCategories": [ { "categoryId": 20, "name": "Rent & housing", "total": "2500000.00" } ],
  "budgets": { "total": 4, "ok": 3, "warning": 0, "exceeded": 1, "items": [ budget ] },
  "recentTransactions": [ transaction ]
} }
```
Balances exclude archived accounts. Amounts in different currencies are never added together.

### `GET /api/dashboard/analytics?month=YYYY-MM&months=6`
`months` 1–24. Base currency only.
```json
{ "data": {
  "currency": "UZS", "range": { "from": "2026-06", "to": "2026-11" },
  "monthlyTrend": [ { "month": "2026-06", "income": "7000000.00", "expenses": "5100000.00" } ],
  "spendingByCategory": { "month": "2026-11", "items": [ { "categoryId": 20, "name": "Rent & housing", "total": "2500000.00" } ] }
} }
```

---

## How the frontend will call the API (Phase 5)

All calls go through one wrapper, `frontend/js/api.js`:

```js
const res = await fetch('/api/transactions?page=2&type=expense', {
  method: 'GET',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',      // send the session cookie (same origin, ADR-001)
});
// 2xx -> return body.data (+ meta); 401 -> redirect to login page;
// other errors -> show body.error.message and field details next to inputs.
```
