# Phase 3 automated test run

Executed: 2026-11-22T21:23:11.797Z · Node v22.23.5 · PostgreSQL 16.15 (local, database fintrack_test, reset before the run) · Jest + Supertest

**Result: 115 passed, 0 failed, 0 not run (of 115).**

Supertest sends real HTTP requests to the Express app in memory (no network port), through every middleware, controller, service and repository, into a real PostgreSQL database. Nothing is mocked.

## integration/transactions.test.js

| Result | Test |
|---|---|
| PASS | create / read / update / delete › TX-01 create: type comes from the category; response includes names and currency |
| PASS | create / read / update / delete › TX-02 update category from expense to income also updates the type |
| PASS | create / read / update / delete › TX-03 delete -> 204, then 404 |
| PASS | create / read / update / delete › TX-04 cannot add to an archived account |
| PASS | validation › TX-05 negative amount -> 400 on field { amount: '-5' } |
| PASS | validation › TX-05 zero amount -> 400 on field { amount: '0' } |
| PASS | validation › TX-05 three decimals -> 400 on field { amount: '1.005' } |
| PASS | validation › TX-05 text amount -> 400 on field { amount: 'ten' } |
| PASS | validation › TX-05 impossible date -> 400 on field { occurredOn: '2026-02-30' } |
| PASS | validation › TX-05 wrong date format -> 400 on field { occurredOn: '30/11/2026' } |
| PASS | validation › TX-05 before 2000 -> 400 on field { occurredOn: '1999-12-31' } |
| PASS | validation › TX-05 too far in future -> 400 on field { occurredOn: '2027-12-27' } |
| PASS | validation › TX-05 description too long -> 400 on field {
  description: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
} |
| PASS | validation › TX-05 missing account -> 400 on field { accountId: undefined } |
| PASS | validation › TX-06 unknown account / category id -> 400 INVALID_REFERENCE |
| PASS | list: filter, search, sort, paginate › TX-07 default: newest first, 20 per page, meta totals |
| PASS | list: filter, search, sort, paginate › TX-08 pagination: page 2 of size 4 |
| PASS | list: filter, search, sort, paginate › TX-09 filters combine: type + account + date range |
| PASS | list: filter, search, sort, paginate › TX-10 amount range and category filter |
| PASS | list: filter, search, sort, paginate › TX-11 search is case-insensitive; % and _ are matched literally |
| PASS | list: filter, search, sort, paginate › TX-12 sort by amount ascending |
| PASS | list: filter, search, sort, paginate › TX-13 invalid query params -> 400 (sort column whitelist, limit cap, from > to) |
| PASS | list: filter, search, sort, paginate › TX-14 page beyond the end -> empty list, correct total |

## integration/budgets-dashboard.test.js

| Result | Test |
|---|---|
| PASS | budgets › BUD-01 spent counts only same category, month and currency; remaining and % exact |
| PASS | budgets › BUD-02 status: ok below 80 %, exceeded at 100 %+, negative remaining shown |
| PASS | budgets › BUD-03 duplicate category+month -> 409 BUDGET_EXISTS |
| PASS | budgets › BUD-04 income category -> 400; bad month format -> 400; zero limit -> 400 |
| PASS | budgets › BUD-05 list by month, update limit, delete |
| PASS | dashboard › DASH-01 summary: balances per currency, month totals, top categories, budget counts |
| PASS | dashboard › DASH-02 analytics: one row per month including empty months |
| PASS | dashboard › DASH-03 analytics months must be 1..24 |

## integration/accounts-categories.test.js

| Result | Test |
|---|---|
| PASS | accounts › ACC-01 create -> 201 with Location header; balance equals opening balance |
| PASS | accounts › ACC-02 balance = opening + income - expense, exactly |
| PASS | accounts › ACC-03 validation: bad type, unsupported currency, too many decimals |
| PASS | accounts › ACC-04 duplicate name (case-insensitive) -> 409 ACCOUNT_NAME_TAKEN |
| PASS | accounts › ACC-05 archive hides the account from the default list; includeArchived shows it |
| PASS | accounts › ACC-06 cannot change currency once transactions exist -> 409 CURRENCY_LOCKED |
| PASS | accounts › ACC-07 delete: empty account -> 204; account with transactions -> 409 |
| PASS | accounts › ACC-08 PATCH with empty body -> 400 |
| PASS | accounts › ACC-09 invalid id "abc" -> 400, never reaches SQL |
| PASS | accounts › ACC-09 invalid id "-1" -> 400, never reaches SQL |
| PASS | accounts › ACC-09 invalid id "1.5" -> 400, never reaches SQL |
| PASS | accounts › ACC-09 invalid id "0x10" -> 400, never reaches SQL |
| PASS | accounts › ACC-09 invalid id "1 OR 1=1" -> 400, never reaches SQL |
| PASS | accounts › ACC-10 non-existent id -> 404 |
| PASS | categories › CAT-01 create, filter by type, rename |
| PASS | categories › CAT-02 duplicate name+type -> 409; same name different type is allowed |
| PASS | categories › CAT-03 delete unused -> 204; delete used -> 409 CATEGORY_IN_USE |
| PASS | categories › CAT-04 type cannot be changed via PATCH (unknown field is ignored, name required) |

## integration/ownership.test.js

| Result | Test |
|---|---|
| PASS | OWN-01 Bob sends GET request #0 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends PATCH request #1 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends DELETE request #2 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends GET request #3 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends PATCH request #4 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends DELETE request #5 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends PATCH request #6 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends DELETE request #7 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends GET request #8 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends PATCH request #9 to Alice's resource -> 404 |
| PASS | OWN-01 Bob sends DELETE request #10 to Alice's resource -> 404 |
| PASS | OWN-02 Bob cannot record a transaction on Alice's account or with Alice's category |
| PASS | OWN-03 Bob cannot move his own transaction onto Alice's account |
| PASS | OWN-04 Bob cannot create a budget on Alice's category |
| PASS | OWN-05 lists and dashboard never include Alice's data; filtering by her account id returns nothing |
| PASS | OWN-06 after all of Bob's attempts, Alice's data is unchanged |

## integration/schema.test.js

| Result | Test |
|---|---|
| PASS | users › DB-S01 duplicate email is rejected |
| PASS | users › DB-S02 upper-case email is rejected (app must normalise first) |
| PASS | users › DB-S03 invalid currency code is rejected |
| PASS | users › DB-S04 missing password hash is rejected |
| PASS | accounts › DB-S05 same account name twice for one user (case-insensitive) is rejected |
| PASS | accounts › DB-S06 two users may both have an account called "Cash" |
| PASS | transactions › DB-S07 zero and negative amounts are rejected |
| PASS | transactions › DB-S08 date before 2000-01-01 is rejected |
| PASS | transactions › DB-S09 impossible date (Feb 30) is rejected |
| PASS | transactions › DB-S10 cannot attach a transaction to ANOTHER user's account |
| PASS | transactions › DB-S11 cannot use ANOTHER user's category |
| PASS | transactions › DB-S12 transaction type must match category type (no "Salary" expense) |
| PASS | transactions › DB-S13 amounts are stored exactly (0.10 + 0.20 = 0.30) |
| PASS | balances (account_balances view) › DB-S14 balance = opening + income - expense; empty account shows opening balance |
| PASS | budgets › DB-S15 month must be the first day of the month |
| PASS | budgets › DB-S16 only one budget per category per month |
| PASS | budgets › DB-S17 budget on an INCOME category is rejected |
| PASS | budgets › DB-S18 zero budget limit is rejected |
| PASS | deletion behaviour › DB-S19 account with transactions cannot be deleted |
| PASS | deletion behaviour › DB-S20 category used by transactions cannot be deleted |
| PASS | deletion behaviour › DB-S21 deleting an unused category also deletes its budgets |
| PASS | deletion behaviour › DB-S22 deleting a user removes all their data but keeps audit rows (user_id set NULL) |
| PASS | misc › DB-S23 unknown audit action is rejected |
| PASS | misc › DB-S24 updated_at changes automatically on UPDATE |

## integration/auth.test.js

| Result | Test |
|---|---|
| PASS | POST /api/auth/register › AUTH-01 creates user, logs them in, returns no password data |
| PASS | POST /api/auth/register › AUTH-02 stores a bcrypt hash, never the plain password |
| PASS | POST /api/auth/register › AUTH-03 creates the default categories for the new user |
| PASS | POST /api/auth/register › AUTH-04 duplicate email (different case) -> 409 EMAIL_TAKEN |
| PASS | POST /api/auth/register › AUTH-05 missing fields -> 400 with one detail per problem |
| PASS | POST /api/auth/register › AUTH-06 weak password "short1" is rejected |
| PASS | POST /api/auth/register › AUTH-06 weak password "onlyletters" is rejected |
| PASS | POST /api/auth/register › AUTH-06 weak password "12345678" is rejected |
| PASS | POST /api/auth/register › AUTH-07 invalid email format and unsupported currency are rejected |
| PASS | POST /api/auth/register › AUTH-08 malformed JSON -> 400 INVALID_JSON |
| PASS | POST /api/auth/register › AUTH-09 body over 10 KB -> 413 |
| PASS | POST /api/auth/login › AUTH-10 correct credentials -> 200 and a working session |
| PASS | POST /api/auth/login › AUTH-11 wrong password and unknown email give the SAME 401 response |
| PASS | POST /api/auth/login › AUTH-12 login issues a NEW session id (prevents session fixation) |
| PASS | POST /api/auth/login › AUTH-13 failed and successful logins are written to audit_logs |
| PASS | logout and protected routes › AUTH-14 no cookie -> 401 on protected routes |
| PASS | logout and protected routes › AUTH-15 after logout the OLD cookie no longer works (server-side session destroyed) |
| PASS | logout and protected routes › AUTH-16 tampered cookie signature is rejected |
| PASS | misc › MISC-01 health endpoint reports database ok |
| PASS | misc › MISC-02 unknown API route -> JSON 404; no X-Powered-By header |

## integration/users.test.js

| Result | Test |
|---|---|
| PASS | profile › USR-01 update name and base currency |
| PASS | profile › USR-02 email cannot be changed through profile update |
| PASS | password change › USR-03 wrong current password -> 400 WRONG_PASSWORD |
| PASS | password change › USR-04 success: old password stops working, new one works, OTHER sessions are logged out |
| PASS | profile deletion › USR-05 requires the correct password |
| PASS | profile deletion › USR-06 deletes all user data and all of their sessions |
## Defects found and fixed during this phase

| # | Found by | Problem | Fix | Retest |
|---|---|---|---|---|
| D-01 | BUD/DASH tests review | Totals of zero were returned as `"0"` while other amounts were `"0.00"` — inconsistent for the frontend | All sums cast to `numeric(20,2)` in budget and dashboard queries | Full suite passed |
| D-02 | First run of ownership.test.js (7 failures) | **Test bug**, not an app bug: `test.each` rows without a body made Jest pass its `done` callback as the body | Every row now has an explicit body (`null` = no body) | Full suite passed |

## Check that the authorisation tests can fail

Mutation run (2026-11-23): removed `AND t.user_id = $2` from `transactionRepository.findById`.
Result: **14 passed, 2 failed**: exactly the tests where Bob GETs and PATCHes Alice's transaction. Bob's DELETE was *still* refused, because the delete query has its own `user_id` condition: two independent layers of protection. Code restored; full suite passed again (115/115).

## Not yet tested (planned)

- Security hardening tests: rate limiting, security headers, CSRF/Origin checks, XSS payload handling: Phase 4.
- Browser-based end-to-end journeys (frontend ↔ backend): Phases 5–7.
- Anything on the deployed (Render) environment: Phase 8.
- Performance under load: not planned to be claimed.
