# How the frontend talks to the backend

Every request goes through `frontend/js/api.js` → `fetch()` on the **same origin** (ADR-001), with `credentials: 'same-origin'` (session cookie) and, for bodies, `Content-Type: application/json` (required by the CSRF check). Responses are JSON: `{ data, meta? }` or `{ error }`.

## Page → endpoints

| Page / action | Method & endpoint | Request (query / body) | On success | On error |
|---|---|---|---|---|
| **Any protected page** – load | `GET /api/auth/me` | — | Navbar shows the user's name | 401 → `/login?next=<page>` |
| Navbar – Log out | `POST /api/auth/logout` | — | → `/login` | (always goes to login) |
| **Login** – submit | `POST /api/auth/login` | `{ email, password }` | → `?next=` page (whitelisted) or `/dashboard` | 401 → "Invalid email or password"; 429 → "Too many requests"; 400 → field errors |
| **Register** – submit | `POST /api/auth/register` | `{ fullName, email, password, baseCurrency }` | → `/accounts` + welcome toast | 409 email taken; 400 field errors |
| **Dashboard** – load / change month | `GET /api/dashboard/summary?month=YYYY-MM` | month = user's **local** month | KPIs, budgets, recent transactions | error state + Try again |
| | `GET /api/dashboard/analytics?month=YYYY-MM&months=6` | | Doughnut + bar chart + table | (same) |
| **Accounts** – load / toggle archived | `GET /api/accounts[?includeArchived=true]` | | Table with balances | error state |
| Add account | `POST /api/accounts` | `{ name, type, currency, openingBalance }` | toast, reload | 409 name taken; 400 field errors |
| Edit account | `PATCH /api/accounts/:id` | changed fields (currency omitted if locked) | toast, reload | 409 `CURRENCY_LOCKED` |
| Archive / restore | `PATCH /api/accounts/:id` | `{ archived: true\|false }` | toast | — |
| Delete account | `DELETE /api/accounts/:id` | (after confirm dialog) | toast | 409 → "archive instead" |
| **Transactions** – load | `GET /api/accounts?includeArchived=true`, `GET /api/categories` | | Filter and form dropdowns | toast |
| List / filter / sort / page | `GET /api/transactions?page&limit&sort&order&type&accountId&categoryId&from&to&minAmount&maxAmount&search` | filters mirrored in the page URL | Table + "Showing x–y of n" + pagination | 400 → message on the filter form |
| Add / edit | `POST /api/transactions`, `PATCH /api/transactions/:id` | `{ accountId, categoryId, amount, occurredOn, description }` (type comes from the category) | toast, reload | 400 field errors / `INVALID_REFERENCE` |
| Delete | `DELETE /api/transactions/:id` | (after confirm) | toast | toast |
| **Budgets** – load / change month | `GET /api/categories?type=expense`, `GET /api/budgets?month=YYYY-MM` | | Cards with progress and status | error state |
| Add / edit limit | `POST /api/budgets`, `PATCH /api/budgets/:id` | `{ categoryId, month, amountLimit }` / `{ amountLimit }` | toast | 409 `BUDGET_EXISTS`; 400 |
| Copy last month | `GET /api/budgets?month=<prev>` then one `POST /api/budgets` each | | toast "n copied" | toast (partial copy possible — known limitation) |
| Delete budget | `DELETE /api/budgets/:id` | (after confirm) | toast | toast |
| **Profile** – save | `PATCH /api/users/me` | `{ fullName, baseCurrency }` | toast, navbar name updated | 400 |
| Change password | `PUT /api/users/me/password` | `{ currentPassword, newPassword }` | toast; other devices logged out | 400 `WRONG_PASSWORD` → shown on the field |
| Categories | `GET/POST /api/categories`, `PATCH/DELETE /api/categories/:id` | `{ name, type }` / `{ name }` | list reloads | 409 name taken / in use |
| Delete profile | `DELETE /api/users/me` | `{ password }` (after confirm) | → `/register` | 400 `WRONG_PASSWORD` |

## Example: one real cycle as seen by the browser

`POST /api/transactions` (from the "Add transaction" dialog):

```
Request headers:  Content-Type: application/json   Cookie: fintrack.sid=<signed id>
                  Origin: http://localhost:3000      (checked by the CSRF middleware)
Request body:     {"accountId":"6","categoryId":"18","amount":"45000","occurredOn":"2026-11-10","description":"Korzinka"}
Response:         201 Created   Location: /api/transactions/323   Cache-Control: no-store
Response body:    {"data":{"id":323,"type":"expense","amount":"45000.00","currency":"UZS", ...}}
```

The live-site versions of these cycles, with real headers captured from DevTools, will be recorded in Phase 8. This example only shows the structure and is not evidence.
