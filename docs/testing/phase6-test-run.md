# Phase 6 test run — integration

Executed: 2026-11-24T21:17:16+00:00 · cloud workspace (Node 22, PostgreSQL 16.15, headless Chrome via Playwright).

| Suite | Result |
|---|---|
| Jest (unit + integration + security + pages) | **212 passed, 0 failed** of 212 |
| Browser journey `browser_journey.py` (re-run after Phase 6 changes) | **30 passed, 0 failed** of 30 |
| Resilience `resilience_check.py` | **8 passed, 0 failed** |
| Accessibility `accessibility_audit.py` (axe-core 4.14.1, WCAG 2.0/2.1 A+AA, 9 views) | **0 violations** (after fixes; 7 before) |
| Coverage `npm run test:coverage` | Statements 95.56% · Branches 79.03% · Functions 97.34% · **Lines 96.93%** |

## Resilience checks

| Result | ID | Check | Observed |
|---|---|---|---|
| PASS | RES-01 | Offline: list shows a clear error with a 'Try again' button (no blank page) | Cannot reach the server. Check your connection and try again.

Try again |
| PASS | RES-02 | Back online: 'Try again' reloads the data |  |
| PASS | RES-03 | API 500: dashboard shows the server's safe message and a retry button |  |
| PASS | RES-04 | After the fault is removed, retry shows the dashboard |  |
| PASS | RES-05 | Slow API (1.5 s): a loading spinner is shown, then the data |  |
| PASS | RES-06 | Save button is disabled while saving (prevents duplicate records) |  |
| PASS | RES-07 | 10 failed logins: generic message each time; 11th: 'Too many requests' shown in the form | Too many requests. Please wait a few minutes and try again. |
| PASS | RES-08 | While limited, even the correct password is refused (attacker can't test guesses) | http://localhost:3997/login |

## Accessibility audit (after fixes)

| View | Rules passed | Violations | Needs manual review |
|---|---|---|---|
| login | 15 | 0 | color-contrast |
| register | 22 | 0 | color-contrast |
| dashboard | 27 | 0 | — |
| transactions | 25 | 0 | color-contrast |
| accounts | 26 | 0 | — |
| budgets | 26 | 0 | — |
| profile | 23 | 0 | color-contrast |
| transaction form + errors | 29 | 0 | color-contrast |
| delete confirmation | 27 | 0 | — |

"Needs manual review" = axe could not decide automatically: text on the login/register gradient and on disabled buttons (contrast cannot be computed). Checked visually: light text on the dark gradient; disabled controls are exempt from WCAG 1.4.3.

### Before the fixes

7 views had `color-contrast` (serious) violations: secondary grey text #6c757d / #64748b on the #f1f5f9 page background = 4.28–4.34:1 (needs 4.5:1). Fixed with #475569 (6.9:1). One manual-review item `label-content-name-mismatch` (pagination ‹ › symbols vs "Previous/Next page" labels) fixed with aria-hidden icons.

## Unit tests added (tests/unit)

| Result | Test |
|---|---|
| PASS | moneyString › UNIT-10 accepts "1500" -> "1500" (always a string) |
| PASS | moneyString › UNIT-10 accepts "1500.5" -> "1500.5" (always a string) |
| PASS | moneyString › UNIT-10 accepts 1500.5 -> "1500.5" (always a string) |
| PASS | moneyString › UNIT-10 accepts "0.01" -> "0.01" (always a string) |
| PASS | moneyString › UNIT-10 accepts " 42 " -> "42" (always a string) |
| PASS | moneyString › UNIT-10 accepts "999999999999.99" -> "999999999999.99" (always a string) |
| PASS | moneyString › UNIT-11 rejects "0" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "0.00" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "-5" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "1.234" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "1e5" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "abc" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "1,000" for a positive amount |
| PASS | moneyString › UNIT-11 rejects "1000000000000" for a positive amount |
| PASS | moneyString › UNIT-11 rejects null for a positive amount |
| PASS | moneyString › UNIT-11 rejects true for a positive amount |
| PASS | moneyString › UNIT-12 negative allowed only where configured (opening balance) |
| PASS | idParam / month / currency › UNIT-13 idParam "1" -> 1 |
| PASS | idParam / month / currency › UNIT-13 idParam "42" -> 42 |
| PASS | idParam / month / currency › UNIT-14 idParam rejects "0x1" |
| PASS | idParam / month / currency › UNIT-14 idParam rejects "-1" |
| PASS | idParam / month / currency › UNIT-14 idParam rejects "1.0" |
| PASS | idParam / month / currency › UNIT-14 idParam rejects " 1" |
| PASS | idParam / month / currency › UNIT-14 idParam rejects "1 OR 1=1" |
| PASS | idParam / month / currency › UNIT-14 idParam rejects "1234567890123456" |
| PASS | idParam / month / currency › UNIT-15 month converts YYYY-MM to the first day and rejects bad months |
| PASS | idParam / month / currency › UNIT-16 currency is upper-cased and must be supported |
| PASS | request schemas › UNIT-17 registration normalises email and keeps the password untouched |
| PASS | request schemas › UNIT-18 transaction list query has safe defaults and caps |
| PASS | request schemas › UNIT-19 unknown properties are dropped (no mass assignment) |
| PASS | buildUpdateSet (dynamic UPDATE builder) › UNIT-01 maps allowed properties to columns with numbered placeholders |
| PASS | buildUpdateSet (dynamic UPDATE builder) › UNIT-02 ignores undefined values and properties not in the whitelist |
| PASS | buildUpdateSet (dynamic UPDATE builder) › UNIT-03 keeps null (used to clear a value, e.g. un-archiving) |
| PASS | buildUpdateSet (dynamic UPDATE builder) › UNIT-04 nothing to update -> empty clause |
| PASS | escapeLike › UNIT-05 escapeLike("50%") -> "50\\%" |
| PASS | escapeLike › UNIT-05 escapeLike("a_b") -> "a\\_b" |
| PASS | escapeLike › UNIT-05 escapeLike("back\\slash") -> "back\\\\slash" |
| PASS | escapeLike › UNIT-05 escapeLike("plain text") -> "plain text" |
| PASS | date helpers › UNIT-06 isRealDate("2026-02-28") -> true |
| PASS | date helpers › UNIT-06 isRealDate("2028-02-29") -> true |
| PASS | date helpers › UNIT-06 isRealDate("2026-02-29") -> false |
| PASS | date helpers › UNIT-06 isRealDate("2026-02-30") -> false |
| PASS | date helpers › UNIT-06 isRealDate("2026-13-01") -> false |
| PASS | date helpers › UNIT-06 isRealDate("2026-04-31") -> false |
| PASS | date helpers › UNIT-06 isRealDate("not-a-date") -> false |
| PASS | date helpers › UNIT-07 addDays crosses month and year boundaries |
| PASS | date helpers › UNIT-08 shiftMonth handles year boundaries and long months |
| PASS | AppError factory helpers › UNIT-09 status codes and codes are set consistently |

## Coverage gaps (honest list)

- `requestLogger.js` 33% — disabled in the test environment by design; checked manually.
- `healthController.js` 71% — the "database unreachable → 503" branch never ran.
- `accountService.js` 83% — the branch where a transaction is inserted between the "has transactions?" check and the delete (FK safety net) never ran.
- `dashboardService.js` branches 40% — default-month branches (the UI always sends `month`).
- `env.js` — production-only checks (short SESSION_SECRET) not exercised.

## Manual check: request log contains no secrets

Requests sent: `GET /api/transactions?search=secret-text`, `GET /css/app.css`, `POST /api/auth/login` with a wrong password. Log output:

```
2026-11-24T21:14:24.168Z GET /api/transactions 401 6.6ms
2026-11-24T21:14:24.592Z POST /api/auth/login 401 406.1ms
```
`grep -c "secret-text\|WrongPass"` on the log → 0. The static CSS request was not logged (as designed).
