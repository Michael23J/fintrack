# Phase 2 schema test run

Executed: 2026-11-22T21:00:05.959Z · PostgreSQL 16.15 (local test DB fintrack_test) · Jest
Result: 24 passed, 0 failed, 0 not run (of 24)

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

## Check that the tests can actually fail

Run on 2026-11-23 against a deliberately weakened copy of `004_create_transactions.sql`: removed `transactions_amount_chk` and changed the account FK from `(account_id, user_id)` to `(account_id)` only.
Result: **2 failed, 22 passed**. The two failures were the tests that target exactly those rules (DB-S07 negative/zero amounts, DB-S10 another user's account). The migration was then restored and the full suite passed again (24/24).

## Index evidence (development DB, seeded demo user, 178 transactions)

`EXPLAIN ANALYZE` of the main list query (`WHERE user_id = 1 ORDER BY occurred_on DESC, id DESC LIMIT 20`) showed
`Index Scan using transactions_user_date_idx`, execution time 0.036 ms.
Caveat: with only 178 rows this proves the index is *usable* for the query, not that it gives a meaningful speed-up. A larger generated data set would be needed for a performance claim.
