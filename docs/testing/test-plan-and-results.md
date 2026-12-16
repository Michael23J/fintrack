# FinTrack — Test plan and results (Phase 7)

**Version:** 1.1 · **Date:** 2026-11-25, re-run 2026-12-16 · **Author:** Michael (with AI assistance — see the report's AI-use acknowledgement)

This is the single test document for the coursework. It says **what** is tested, **how**, **what happened**
when the tests were run on the development PC, which **defects** were found and fixed, and what is
**not** tested. Every result in section 9 is generated from real tool output (Jest JSON, Playwright JSON,
axe-core JSON) by `backend/scripts/test-report.js` — no result in this document is typed by hand.

---

## 1. Scope

| In scope | Out of scope (and why) |
|---|---|
| REST API (30 endpoints since the CSV export), business rules, validation, ownership | Real bank connections / real money — FinTrack is a tracker only |
| PostgreSQL schema: constraints, view, indexes, migrations, transactions | Load and performance testing — no performance claims are made |
| Security controls: sessions, cookies, CSRF, CORS, headers, rate limits, SQLi, XSS | Penetration testing by a third party |
| Frontend pages in a real browser: journeys, errors, resilience, accessibility rules | Browsers other than Chrome; automated tests on real phones (only a 375 px viewport) |
| Production-only settings, simulated locally (HTTPS proxy header) | The live Render deployment — Phase 8 |

## 2. Test environment (this PC, 2026-11-25)

| Item | Version |
|---|---|
| OS | Microsoft Windows 11 Pro 10.0.26300 |
| Node.js / npm | v24.14.1 / 11.11.0 |
| PostgreSQL | 18.3 (x86_64-windows), databases `fintrack` and `fintrack_test`, role `fintrack_user` |
| Jest / Supertest | 30.5.2 / 7.3.2 |
| Python / Playwright | 3.12.10 / 1.65.2 |
| Browser for E2E | Google Chrome 158.0.8127.37 (installed Chrome, via `--chrome`) |
| Re-run 2026-12-16 (section 9) | Chrome 159.0.8154.59 (`--chrome`); Firefox 162.0 (installed, over WebDriver BiDi: `--browser moz-firefox`); Playwright WebKit (`--browser webkit`; not Safari); autocannon 9.0.0 for the load test |

Phases 2–6 were first run in a cloud environment on **PostgreSQL 16 / Node 22** (logs in
`phase2-…` to `phase6-test-run.md`). This run repeats everything on PostgreSQL 18 / Node 24: the 212
tests that existed before Phase 7 all passed without any change.

## 3. Test levels and tools

| Level | What it proves | Tool | Where |
|---|---|---|---|
| Unit | Small pure functions: validators, SQL builder, dates, access log, layering rule | Jest | `backend/tests/unit/` |
| Database | PostgreSQL itself refuses bad data; view, indexes, migrations, transactions | Jest + `pg` against `fintrack_test` | `tests/integration/schema.test.js`, `withTransaction.test.js` |
| API integration | HTTP request → middleware → service → SQL → response, on a real database | Jest + Supertest | `tests/integration/` |
| Security | Attacks and protections (auth, ownership, CSRF, CORS, headers, rate limit, SQLi, XSS, production mode) | Jest + Supertest (+ child process) | `tests/security/` |
| End-to-end | A real browser drives the real server: journeys, CSP, mobile layout | Playwright + Chrome | `tests/e2e/browser_journey.py` |
| Resilience | What the user sees when the network or API fails | Playwright | `tests/e2e/resilience_check.py` |
| Accessibility | WCAG 2.0/2.1 A + AA rules on 9 views | axe-core in Playwright | `tests/e2e/accessibility_audit.py` |
| Mutation check | The important tests really fail when the protection is removed | `backend/scripts/mutation-check.js` | — |
| Manual | Things a script cannot judge (feel, keyboard, screen reader) | A person, in a browser | Section 8 |

**Test ID prefixes:** `AUTH` `ACC` `CAT` `TX` `BUD` `DASH` `USR` `MISC` (API) · `OWN` (ownership) · `DB-S` (database) ·
`SEC-H/RL/C/X/S/E/P` (headers, rate limit, CORS, CSRF, injection, errors, production) · `PAGE` (pages and static files) ·
`UNIT` `LOG` `ARCH` (unit) · `E2E` `RES` (browser) · `M-` (mutations) · `MAN-` (manual).

## 4. How to reproduce

```powershell
cd backend
npm test                                   # all Jest tests (resets fintrack_test first)
npm start                                  # in a second terminal, then:
python tests/e2e/browser_journey.py   --base http://localhost:3000 --out ..\docs\testing\hardening-local\screenshots --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"
python tests/e2e/accessibility_audit.py --base http://localhost:3000 --out ..\docs\testing\hardening-local --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"
python tests/e2e/resilience_check.py  --base http://localhost:3000 --out ..\docs\testing\hardening-local --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe"
# the same three scripts with --browser moz-firefox (installed Firefox) or --browser webkit, --out ...\firefox or ...\webkit
node scripts/mutation-check.js ..\docs\testing\hardening-local\mutation-checks.json
node tests/load/load-test.js --port 3200 --duration 15 --out ..\docs\testing\hardening-local
node scripts/test-report.js                # rebuilds section 9 of this document
```

Run `resilience_check.py` **last**: it uses up the failed-login allowance for 15 minutes on purpose. Since
ADR-012 a restart does not reset it — delete the `rl:login:%` rows of `rate_limit_hits` in the **local**
development database before the next run, or wait. The Jest JSON and coverage for section 9 were produced with
`npx jest --runInBand --coverage --coverageReporters=text-summary --coverageReporters=json-summary --json
--outputFile=..\docs\testing\hardening-local\jest-results.json` (`coverage/coverage-summary.json` copied
next to it).

## 5. Defects found and fixed in Phase 7

### 5.1 Defects in the application

| ID | Defect | Found by / where | Cause | Fix | Retest |
|---|---|---|---|---|---|
| D-01 (medium) | The access log recorded the **wrong path** for most successful API requests: `GET /api/auth/me` was logged as `GET /me`, and several different API calls as `GET /`. On Render this log is the main tool for investigating problems. | Reading the dev-server log on this PC during the E2E run. Reproduced by new tests LOG-01, LOG-02 and SEC-P04, which **failed** on the unfixed code (`phase7-local/jest-before-fix.json`: 4 failures). | `requestLogger.js` read `req.path` inside the `finish` event. While a mounted router (`app.use('/api', router)`) handles a request, Express rewrites `req.url`/`req.path` to the part after the mount point; a response sent inside the router fires `finish` before it is restored. Error responses leave the router first and were logged correctly — that is why the Phase 6 manual check (two requests, both 401) did not notice. | Read `req.originalUrl` without the `?query` **when the request arrives** (`src/middleware/requestLogger.js`). The logger became a factory, `createRequestLogger({ enabled, json, write })`, so a test can switch it on and capture its lines. | LOG-01…04 and SEC-P04 pass (`jest-after-fix.json`); full suite 230/230. Mutation M-05 (old code put back) is caught by LOG-01. The real dev-server log now shows `GET /api/auth/me 200`, `GET /api/dashboard/summary 200`. |
| D-02 (low) | `healthController.js` queried the database pool directly, breaking the project's layering rule (controllers do HTTP only). Its "database unreachable → 503" branch had also never been executed by any test (Phase 6 coverage gap). | New architecture test ARCH-01 **failed**: `controllers/healthController.js -> ../config/db`. | A shortcut taken in Phase 3. | `repositories/healthRepository.js` (`SELECT 1`) + `services/healthService.js` (decides "reachable", logs the reason on the server) + a controller that only builds the HTTP response. | ARCH-01 passes. New MISC-03 (database down → 503, no driver text leaked) and MISC-04 pass. Mutation M-03 is caught by MISC-03. |
| D-03 (medium) | **Endless redirect loop** when a browser still holds the session of a user that no longer exists: `/login` → 302 `/dashboard` → `GET /api/auth/me` 401 → `api.js` back to `/login` → … about 15 requests per second until the tab is closed (page routes are not rate-limited). On Render this would hit every logged-in visitor of the demo account whenever it is re-seeded (Phase 8). | Checklist walkthrough (section 8): after `npm run seed` deleted and re-created the demo user, the browser tab never finished loading; the dev-server log showed the cycle. Reproduced by new test AUTH-17, which **failed** (`jest-before-fix-d03.json`: `/login` answered 302 instead of 200). | The page router decides "logged in" from `req.session.userId` alone. `/api/auth/me` found no such user and answered 401 but **left the session in place**, so the page router kept sending the browser back to the dashboard. (The app's own delete-profile flow destroys the user's sessions, so it never happened in normal use — only when a user disappears another way.) | `authController.me`: when the user no longer exists, destroy the session and clear the cookie before answering 401. | AUTH-17 passes (`jest-after-fix-d03.json`); full suite 246/246; in the browser, re-seeding while logged in now ends on the login page after one 401. Mutation M-06 (remove the fix) is caught by AUTH-17. |
| D-04 (low) | After changing the main currency (e.g. UZS → USD), the Budgets page said "Only expenses in **USD** count towards a budget" while showing the old **UZS** budgets, which still count UZS expenses. | Re-check (5.3): exploratory use in the browser. Reproduced by new E2E-32, which **failed** (`e2e-before-fix-d04-d05.json`). | `budgets.js` built the sentence from the *current* main currency, but each budget keeps the currency it was created in (ADR-007). | The text now states the real rule: "Each budget counts only expenses in its own currency; new budgets use your main currency (USD)." | E2E-32 passes. |
| D-05 (medium) | **"Copy last month's budgets" changed the meaning of amounts**: after a main-currency change, "UZS 1,500,000" was copied as "**USD** 1,500,000" — about 12,000 times larger, so that budget could never be exceeded. | Re-check (5.3): seen in the browser after the D-04 test. Reproduced by E2E-33, which **failed** (`e2e-before-fix-d04-d05.json`). | The copy runs in the browser as one `POST /api/budgets` per old budget; the server (correctly) gives every new budget the current main currency, and the browser re-used the old *number*. | Only budgets already in the main currency are copied; others are skipped and the toast says so. | E2E-33 passes; full journey 36/36. |
| D-06 (low) | A user with **no accounts** could open "Add transaction", and Save answered "**Must be a number.**" under Account. | Re-check (5.3): new account, no accounts yet. Reproduced by E2E-34, TX-16 and UNIT-24, which **failed** (`e2e-before-fix-d06.json`, `jest-before-fix-d06.json`). | The form already showed "You need an account first", but kept Save enabled; the body-id validator turned a missing id into `NaN` and reported "Must be a number." | Save is disabled when there is no active account; `requiredId('Choose an account.')` / `'Choose a category.'` in `validators/common.js` gives a missing id a message that says what to choose. | E2E-34, TX-16, UNIT-24 pass. |
| D-07 (low) | A mistyped address (`/foo`) showed Express's bare "Cannot GET /foo" page — no FinTrack layout, no way back. | Re-check (5.3): probing unknown routes. Reproduced by PAGE-08, which **failed** (`jest-before-fix-d07.json`). | The page router had no catch-all; Express's default 404 handler answered. | `frontend/pages/not-found.html` (no JavaScript, strict CSP) served with status 404 by a catch-all at the end of `pageRoutes.js`; `/api/*` keeps its JSON 404. | PAGE-08 passes; PAGE-05 (no inline scripts/styles) also covers the new page. |
| D-08 (low) | On a **320 px** phone the transactions table was 33 px wider than its box (accounts: 4 px), hiding part of the amount and the Edit/Delete button behind a sideways scroll inside the table. 360 px and wider were fine. | Re-check (5.3): measuring tables at 320/360/375 px. Reproduced by E2E-35, which **failed** (`e2e-before-fix-d08.json`). | Amounts never wrapped (`.money { white-space: nowrap }`) and cells kept full padding. | Below 360 px amounts may wrap after the currency code ("− UZS" / "330,000.00") and cell padding is smaller (`app.css`); the sign is glued to the code with a no-break space (`transactions.js`). | E2E-35 passes; tables 295 px in a 295 px box. |

The 212 tests, 30 browser checks, 8 resilience checks and the accessibility audit that existed before Phase 7
found **no failures** on PostgreSQL 18.3 / Node 24.14.1. D-03 was found only by using the app in a browser
in a situation no script had tried (a session that outlives its user). After the fixes, every suite was run again on the
final code: the results in section 9 are from those final runs.

### 5.2 Defects in the tests themselves (found while writing Phase 7 tests)

| ID | Problem | Cause | Fix | Retest |
|---|---|---|---|---|
| T-01 | After DB-S27 was first added to `schema.test.js`, the old test DB-S14 failed (`"account_id": 12` instead of `"12"`). | Requiring `src/config/db.js` installs **global** `pg` type parsers (BIGINT → number) for the whole Jest worker; the schema tests expect the driver's raw strings. | DB-S27 moved to its own file, `withTransaction.test.js` (comment explains why). | DB-S14 passes again. |
| T-02 | The first version of DB-S27 did **not** notice a missing `ROLLBACK`: mutation M-01 (`ROLLBACK` → `COMMIT`) survived (`mutation-checks-run1.json`: 4/5 killed). | The test only caused a *database* error. PostgreSQL then marks the transaction as aborted and turns `COMMIT` into a rollback by itself, so the mutant behaved exactly like the real code. | Added DB-S28 — an error thrown **in JavaScript** after a successful INSERT, which only `ROLLBACK` can undo — and DB-S29 for the commit path. | M-01 is now killed by DB-S28 (`mutation-checks.json`: 5/5). |
| T-03 | New check E2E-30 timed out after 30 s. | The selector `.modal` also matched the profile page's permanent, hidden `#rename-modal`. | Wait for `.modal.show` to disappear instead. | Browser journey 32/32. |

### 5.3 Re-check after the first commit (2026-11-27)

Everything was checked again on the committed code: all automated suites first
(all passed), then an **exploratory session** in the browser aimed at what no script covered yet — editing
and deleting transactions, archiving/restoring and renaming accounts, renaming categories, deleting a
profile, a brand-new user with no data, an empty month, "Show as table", unknown addresses, the browser's
Back button after logout, a change of main currency, copying budgets, and phone widths of 320/360/375 px.
Everything else behaved as expected; D-04…D-08 above were found. Each got a failing test **before** the
fix. Two observations were recorded instead of changed (O-7, O-8 in 8.1). Final runs on the fixed code:
Jest 249/249, browser journey 36/36, resilience 8/8, axe 0 violations, mutation 6/6, Edge check OK.

### 5.4 Additions after Phase 8 (2026-12-16)

CSV export (FR-17), rate-limit counters in PostgreSQL (ADR-012), a load test, a backup + restore check (ADR-013)
and runs of the browser scripts in Firefox and WebKit were added. Section 9 is the full re-run of all suites on
the resulting code. Defects found on the way:

| ID | Found by | Symptom | Cause | Fix | Retest |
|---|---|---|---|---|---|
| D-09 (low) | Browser journey in Firefox (new check E2E-38) | Clicking to another page while the current one was still loading showed a "Cannot reach the server" message and an uncaught error. In WebKit the dashboard sometimes threw on `user.fullName` instead. | Firefox rejects requests that are still running when a page is left, and WebKit stops reading the response body; `api.js` treated both as a network failure or an empty answer. | `api.js` notes `beforeunload` and lets requests that fail while the page is being left never settle (reset on `pageshow`, `pointerdown`, `keydown`). Real network failures still show the error (RES-01). | E2E-38 passes in all three engines (section 9). The failing Firefox run (37 of 39) was not kept as a file. |
| D-10 (medium) | First backup check against the live database | The backup was written, but restoring it into local PostgreSQL stopped with `unrecognized parameter "pg_attver"`. | Neon adds a column option that standard PostgreSQL rejects, and `pg_dump` copies it into the backup. | The restore leaves out exactly those statements (outside the data blocks) and reports how many. | BACKUP-07; second live run PASS, 55 statements left out (`hardening-live/backup-restore-check.txt`). |
| T-04 (test defect) | Re-run of `resilience_check.py` in Chrome and Firefox | RES-05 failed (spinner not seen) although the page does show it. | The check delayed the answer with `time.sleep` inside the request handler, which blocks the script itself for the whole delay; it could only look before the page asked for the data or after the data had arrived. A trace showed the spinner present during the delay. | The answer is now held until the spinner has been checked, then released. | RES-05 passes in all three engines; with the spinner removed from `ui.js` on purpose it fails (checked, file restored). |

## 6. Coverage gaps (honest list)

Overall coverage is in section 9. Gaps that remain, and why:

- **Production-only branches** (`app.js` trust proxy, `security.js` HSTS / `upgrade-insecure-requests`,
  `session.js` Secure cookie, `env.js` SESSION_SECRET length check) are exercised by SEC-P01…P04, but in a
  **child process**, which the coverage tool does not measure — so the percentages under-report them.
- `config/database.js` — the TLS branch (`DATABASE_SSL=true`) only runs against the hosted database (Phase 8;
  since ADR-011 that is Neon, and the Phase 8 deployment tests cover the TLS settings).
- `services/accountService.js` — the safety-net branch for a transaction inserted *between* the "has
  transactions?" check and the delete (a race between two requests) never ran.
- `services/dashboardService.js` — default-month branches; the UI always sends `month`.
- Some conditional branches in `auditRepository.js`, `sessionRepository.js`, `userRepository.js`,
  `accountRepository.js` and `authController.js` are not exercised; they have not been analysed one by one.

## 7. Not tested / known limitations

| Area | Status | Why / what would be needed |
|---|---|---|
| Screen readers (NVDA, JAWS, VoiceOver) | ⬜ Not tested | axe checks rules automatically; whether the page *makes sense* when read aloud needs a person (MAN-X1). axe also marks colour contrast as "needs review" on 5 views (section 9). |
| Firefox, Safari, automated tests on real phones | Firefox and WebKit run 2026-12-16; Safari and real phones not tested | The three browser scripts ran in Chrome 159, the installed Firefox 162 and Playwright's WebKit 27.2 on Windows (section 9). WebKit is the engine behind Safari, but not Safari itself. Mobile = a 375 px viewport; real phones were checked manually by the author only. |
| Load and performance | Run on this PC only (2026-12-16) | Target set before the run; all five scenarios met it (section 9, `load-test-results.json`). Server, database and load generator shared one PC: nothing is claimed about the live site on Render's free plan. Race conditions between two specific requests are not tested. |
| Render deployment | Run in Phase 8 | See [`phase8-live-test-run.md`](phase8-live-test-run.md): HTTPS certificate, proxy, HSTS, DB TLS and authenticated requests checked on the live site; the Secure cookie attribute is still to be seen in a browser. |
| Session expiry after 2 h of inactivity | ⬜ Not tested in real time | E2E-23 deletes the session to simulate expiry; the 2-hour timer itself is configuration (`env.sessionMaxAgeMs`). |
| "Current month" around midnight | ✅ Unit-tested (UNIT-10, UNIT-11) | The pages send the browser's local month (`?month=`); an API request without `month` now falls back to the month in `APP_TIME_ZONE` (default `Asia/Tashkent`), which changes at local midnight. Before the December 2026 code review it was the UTC month (00:00–05:00 on the 1st showed the previous month). |
| Rate limiter across restarts / instances | Covered since 2026-12-16 | Counters are in PostgreSQL (ADR-012): SEC-RL04 (two instances share them), SEC-RL05 (a restart continues the count). While the database cannot be reached, requests are not rate limited (SEC-RL08). |
| Backup and restore | Live check 2026-12-16 | A backup of the live database was restored into a local scratch database and every table compared: PASS (`hardening-live/backup-restore-check.txt`, ADR-013). A restore back into Neon was not tested; no daily schedule is registered. |
| Startup checks and graceful shutdown | Covered since Phase 8 | Startup checks are automated (Phase 8 test run §1). Shutdown: Ctrl+C on this PC printed `SIGINT received: closing HTTP server and database pool...`; on Render the SIGTERM line appears in the live logs since the start command uses `exec node server.js` (Phase 8 test run, LIVE-21). |
| Dependency vulnerabilities | Manual only | `npm audit --omit=dev`: 0 vulnerabilities on 2026-11-25 and on 2026-12-16. Dev-only packages: 19 on 2026-12-16 (18 moderate, 1 critical in `cross-spawn`), all through the Jest chain. No automated scanning. |
| Test data | Side effect | Each browser-journey run registers a throw-away user (`e2e.*@test.dev`) in the **development** database; the walkthrough in section 8 added `manual.check.1125@test.dev` and `manual.check.1125b@test.dev`. They are not cleaned up. `resilience_check.py` adds "Slow …" accounts to the demo user (removed by `npm run seed`). |

## 8. Manual test checklist (walkthrough in a browser)

Start the server (`npm run dev` in `backend/`), open <http://localhost:3000>, log in as
`demo@fintrack.test` / `DemoPass123` unless the step says otherwise.

**Execution:** the author ran these steps manually, including on a mobile phone. The results below are
from a re-check on 2026-11-25 with an AI browser-automation assistant; MAN-X1 (screen reader) was not run,
and MAN-X2 used a Playwright script in Microsoft Edge.

| ID | Page | Steps | Expected | Result |
|---|---|---|---|---|
| MAN-L1 | Login | Open <http://localhost:3000> while logged out. | Redirected to `/login`; email and password fields have visible labels. | ✅ Redirected to `/login`; labels "Email" and "Password". |
| MAN-L2 | Login | Press **Log in** with both fields empty. | Error messages appear under the fields; no page reload. | ⚠️ Differs: one form-level message "Enter your email and password." (`role="alert"`) above the fields instead of per-field errors. No request sent, no reload. (O-4) |
| MAN-L3 | Login | Log in with `demo@fintrack.test` and a wrong password; then with an unknown email. | The **same** message both times ("Invalid email or password"). | ✅ Two `POST /api/auth/login` → 401; both showed "Invalid email or password." |
| MAN-L4 | Login | Using only the keyboard: Tab to each field, type, Enter. | Focus outline is always visible; Enter logs in and opens the Dashboard. | ✅ Email field is focused on load; Tab → Password; the focused field shows a blue ring (border + 4 px shadow); Enter → `/dashboard`. (O-5) |
| MAN-R1 | Register | Log out, open Register, type different passwords in the two password fields. | Error under the confirmation field; nothing is sent. | ✅ "Passwords do not match." under Confirm password; no request sent. |
| MAN-R2 | Register | Use the password `12345678`. | A message explains the password rule. | ✅ 400; "Password must contain at least one letter and one number." under Password; the rule is also shown as a hint. |
| MAN-R3 | Register | Register a new user with valid data. | Logged in, Accounts page opens with a welcome toast and an empty state. | ✅ Logged in as the new user; Accounts with "No active accounts. Add your first account…". Welcome toast seen in a screenshot while fading in, gone after 3.5 s. (O-3) |
| MAN-R4 | Register | Log out and register again with the same email in CAPITALS. | "Email already registered"-type message; no second account. | ✅ 409; "An account with this email already exists." — capitals treated as the same email. (O-6) |
| MAN-D1 | Dashboard | Look at the KPI cards for the current month. | Income, expenses, net in UZS; USD wallet shown separately, never added to UZS. | ✅ Nov 2026: balance UZS 27,469,000.00 with USD 232.00 separate; income 7,000,000.00; expenses 5,277,000.00 (+ USD 45.00 separate); net 1,723,000.00; 28 transactions — all equal to direct SQL sums. |
| MAN-D2 | Dashboard | Look at both charts; hover over a slice / bar. | Spending-by-category and income-vs-expenses charts show; tooltips show values. | ✅ Both charts render; tooltips e.g. "Rent & housing: UZS 2,500,000.00", "Jun 26 — Income UZS 7,000,000.00 / Expenses UZS 5,015,000.00". |
| MAN-D3 | Dashboard | Change the month to a previous month. | Cards and charts update for that month. | ✅ Previous month → Oct 2026: income 7,650,000.00, expenses 4,936,000.00, net 2,714,000.00 (= SQL); chart title "October 2026". |
| MAN-D4 | Dashboard | DevTools → device toolbar → 375 px wide. | Menu collapses into a button; cards stack; no sideways scrolling. | ✅ 375 px: menu collapsed behind a button, the 4 cards stacked, `scrollWidth` = 375 (no sideways scroll). |
| MAN-A1 | Accounts | Add "Test card", UZS, opening balance 100000. | Toast; listed with balance UZS 100,000.00. | ✅ Toast "Account added."; row "Test card · Card · 0 · UZS 100,000.00". |
| MAN-A2 | Accounts | Add another account called "test card". | Error in the form: name already used. | ✅ 409; form message "You already have an account with this name."; still one row. |
| MAN-A3 | Accounts | Delete "Uzcard" (it has transactions) and confirm. | Error message; the account stays. | ✅ Dialog "Delete account? … cannot be undone"; `DELETE` → 409; toast "This account has transactions, so it cannot be deleted. Archive it instead."; Uzcard stays. |
| MAN-A4 | Accounts | Delete "Test card": first **Cancel**, then again and **Delete**. | Cancel keeps it; Delete removes it and shows a toast. | ✅ Cancel: no request, still listed. Delete: server log `DELETE /api/accounts/19 204`, toast "Account deleted.", row gone. |
| MAN-T1 | Transactions | Add an expense: 45000, Food & groceries, today. | Appears at the top with "−"; toast shown. | ✅ Top row "25 Nov 2026 · Manual check T1 · Food & groceries · Cash · − UZS 45,000.00"; toast "Transaction added." |
| MAN-T2 | Transactions | Try amount `-5`, then date `2026-02-30`. | Errors next to the amount / date fields; nothing saved. | ✅ Nothing saved (both 400). `-5`: error at Amount, but the text "Must be an amount with at most 12 digits and 2 decimal places." does not say it must be positive (O-1). `2026-02-30`: the browser date picker refuses it (field becomes empty) and the server shows three messages under Date (O-2). Both fixed afterwards (8.2); re-checked in the browser: "Must be greater than 0." / "Enter a date." |
| MAN-T3 | Transactions | Filter: type = expense, a date range; then reload the page. | Only matching rows; filters still applied after reload (they are in the URL). | ✅ URL `?type=expense&from=2026-11-01&to=2026-11-15`; "Showing 1–20 of 21" (SQL: 21); all rows are expenses in range; after reload the filter fields keep their values. |
| MAN-T4 | Transactions | Search "salary"; use the page buttons at the bottom. | Only matching rows; paging moves through results. | ✅ "salary" → 6 rows (SQL: 6). With 10/page, Next → "Showing 11–20 of 179", page 2 active. |
| MAN-T5 | Transactions | Add a transaction with description `<b>bold</b>`. | The text `<b>bold</b>` is shown literally, not in bold. | ✅ Shown literally as `<b>bold</b>`; 0 `<b>` elements created in the table. |
| MAN-B1 | Budgets | Open Budgets for the current month. | Each budget shows spent, limit, % and a coloured bar. | ✅ 4 budgets with spent, limit, %, coloured bar and remaining; all 4 "spent" values equal SQL. |
| MAN-B2 | Budgets | Edit a budget's limit to a smaller number than spent. | Percentage updates; status becomes "Over budget" (red). | ✅ Transport limit 100,000 → "Over budget", 139 %, "Over by UZS 39,000.00", red bar; toast "Budget updated." |
| MAN-B3 | Budgets | Try to add a second budget for the same category and month. | Error; no duplicate. | ✅ Differs from expected: no error appears because Add budget only offers categories without a budget that month — a duplicate cannot be attempted from the UI. Server-side rejection is BUD-03 (409). |
| MAN-P1 | Profile | Change your name. | Toast; the new name appears in the navbar. | ✅ "Profile saved."; navbar shows the new name at once; email is read-only. |
| MAN-P2 | Profile | Add category "Pets"; look at the delete button of "Food & groceries". | Pets appears; delete is disabled for a category in use. | ✅ "Category \"Pets\" added."; Food & groceries delete is disabled ("In use — cannot delete"). |
| MAN-P3 | Profile | Change password with a wrong current password; then correctly. Log out and back in. | Wrong → error; correct → toast; only the new password works. (Afterwards run `npm run seed` to restore the demo password.) | ✅ Wrong current → 400 "Incorrect password."; correct → 204 + "Password changed. Other devices have been logged out."; after logout `/accounts` → `/login?next=%2Faccounts`; old password rejected, new one accepted. Demo restored with `npm run seed`. |
| MAN-X1 | Any (optional) | Windows Narrator (Ctrl+Win+Enter) on Login and the Add-transaction form. | Field labels are read out; errors are announced. | ⬜ NOT RUN — needs a person using a screen reader. |
| MAN-X2 | Any (optional) | Open the app in Microsoft Edge; log in and open the Dashboard. | Same layout and charts as in Chrome. | ✅ Microsoft Edge 158.0.4370.33 (scripted): login → dashboard, 2 charts, same KPI values as Chrome, no JS errors, no sideways scroll — `phase7-local/edge-dashboard.png`. |

**Summary:** 26 ✅ as expected (4 of them with a usability note: MAN-L4, MAN-R3, MAN-R4, MAN-T2), 1 ⚠️ different from the expected text
(MAN-L2), 1 ✅ where the protection works in a different way than expected (MAN-B3), 1 ⬜ not run (MAN-X1).
No checklist step itself failed, but the clean-up after MAN-P3 (`npm run seed` while the browser was still
logged in) exposed defect **D-03** (section 5.1), now fixed.

### 8.1 Usability observations (not defects — candidates for improvement)

| ID | Seen in | Observation | Possible improvement |
|---|---|---|---|
| O-1 | MAN-T2 | Amount `-5` is rejected, but the message "Must be an amount with at most 12 digits and 2 decimal places." does not say the real reason (it must be greater than 0). | ✅ **Fixed** (see 8.2). |
| O-2 | MAN-T2 | With an empty date the server returns three messages at once under Date ("on or after 2000-01-01", "a real calendar date", "YYYY-MM-DD format"). | ✅ **Fixed** (see 8.2). |
| O-3 | MAN-R3 | The welcome toast disappears after 3.5 s; a slow reader can miss it. | Longer delay for important messages, or keep a short note on the page. |
| O-4 | MAN-L2 | Empty login form → one message for the whole form instead of a message under each field. It is announced (`role="alert"`) and no request is sent. | Optional: mark the empty fields as well. |
| O-5 | MAN-L4 | On form fields Bootstrap's `.form-control:focus { outline: 0 }` overrides the app's teal `:focus-visible` outline, so fields show Bootstrap's blue ring instead. Still clearly visible. | Cosmetic only. |
| O-6 | MAN-R4 | Registration says "An account with this email already exists", so it reveals which emails are registered; login deliberately does not. | Accepted trade-off for usability; worth one sentence in the report's security section. |
| O-7 | Re-check 5.3 | Archiving an account that still holds money removes that money from the dashboard's *Total balance* (documented in the API reference: "Balances exclude archived accounts"), which can surprise a user. | Kept as designed; the user guide now says so explicitly. A future option: warn when archiving a non-empty account. |
| O-8 | Re-check 5.3 | The Budgets page keeps the month in the URL (`?month=2026-12`); the Dashboard does not, so reloading the dashboard returns to the current month. | Minor inconsistency, not changed. |

### 8.2 O-1 and O-2 fixed

Measuring the validators before the change showed the problem was wider than the two cases seen in the
browser: Zod runs **every** check and reports every failure, so `"abc"` got two amount messages,
`"30/11/2026"` was told it was "more than one year in the future", and a missing date got Zod's technical
text "Invalid input: expected string, received undefined".

| | Before | After |
|---|---|---|
| Amount `-5` | "Must be an amount with at most 12 digits and 2 decimal places." | "Must be greater than 0." |
| Amount `""` / `"abc"` | two messages each | "Enter an amount." / the format message only |
| Filter amount `-5` | format message | "Cannot be negative." (0 is allowed in filters) |
| Date `""` or missing | three messages / "Invalid input: expected string, received undefined" | "Enter a date." |
| Date `30/11/2026` | format + "real calendar date" + "more than one year in the future" | the format message only |

**Fix:** `src/validators/common.js` — every check uses Zod 4's `{ abort: true }`, which stops the checks after
it, and a negative sign is checked *before* the number format. **Tests:** UNIT-20…23 and TX-15 were written
first and **failed** on the old code (`jest-before-fix-o1-o2.json`: 9 failures), then passed
(`jest-after-fix-o1-o2.json`). The browser now shows "Must be greater than 0." under Amount and
"Enter a date." under Date. No existing test depended on the old wording.

## 9. Results (generated)

<!-- BEGIN GENERATED RESULTS -->
_Generated by `backend/scripts/test-report.js` from the files in `docs/testing/hardening-local/`. Do not edit by hand._

### Run summary (this PC)

| Suite | Tool | Result | Evidence file |
| --- | --- | --- | --- |
| Automated API, database, unit and security tests (`npm test`) | Jest, started 2026-12-16 06:46 UTC | **282/282 passed** (22 suites passed, 0 failed, 0 not run) | `jest-results.json` |
| Code coverage (`npm run test:coverage`) | Jest + Istanbul | statements 96.85% · branches 80.19% · functions 96.92% · lines 97.91% | `coverage-summary.json` |
| End-to-end browser journey | Playwright + chromium 159.0.8154.59 | **39/39 passed** | `screenshots/e2e-results.json` + 13 screenshots |
| Resilience (offline, 500, slow API, rate limit) | Playwright + chromium 159.0.8154.59 | **8/8 passed** | `resilience-results.json` |
| Accessibility (axe-core, WCAG 2.0/2.1 A + AA) | Playwright + chromium 159.0.8154.59 | **0 violations** on 9 views | `accessibility-results.json` |
| End-to-end browser journey (same script) | Playwright + moz-firefox 162.0 | **39/39 passed** | `firefox/screenshots/e2e-results.json` |
| Resilience (same script) | Playwright + moz-firefox 162.0 | **8/8 passed** | `firefox/resilience-results.json` |
| Accessibility (same script) | Playwright + moz-firefox 162.0 | **0 violations** on 9 views | `firefox/accessibility-results.json` |
| End-to-end browser journey (same script) | Playwright + webkit 27.2 | **39/39 passed** | `webkit/screenshots/e2e-results.json` |
| Resilience (same script) | Playwright + webkit 27.2 | **8/8 passed** | `webkit/resilience-results.json` |
| Accessibility (same script) | Playwright + webkit 27.2 | **0 violations** on 9 views | `webkit/accessibility-results.json` |
| Load test (LOAD-01…05, target set before the run) | autocannon 9.0.0, 2026-12-16 06:21 UTC | **5/5 scenarios met the target**; worst p95 at 10 connections 18.96 ms | `load-test-results.json` |
| Mutation check | `backend/scripts/mutation-check.js` | **17/17 mutants killed** (first run: 4/5 — see Defects T-02) | `mutation-checks.json`, `mutation-checks-run1.json` |

### Results by category

| Category | Checks | PASS | FAIL | NOT RUN |
| --- | ---: | ---: | ---: | ---: |
| Functional | 70 | 70 | 0 | 0 |
| Validation | 101 | 101 | 0 | 0 |
| Security | 79 | 79 | 0 | 0 |
| Integration | 79 | 79 | 0 | 0 |
| **Total** | 329 | 329 | 0 | 0 |

### Requirements traceability (RTM → tests)

Status is computed from the results above: ✅ every listed check passed on this PC; ❌ at least one failed; ➖ no automated test (see note).

| Req | Requirement | Verified by | Result on this PC | Note |
| --- | --- | --- | --- | --- |
| FR-01 | Register an account | AUTH-01, AUTH-02, AUTH-03, E2E-02, E2E-03 | ✅ PASS (5) |  |
| FR-02 | Log in | AUTH-10, AUTH-11, AUTH-12, E2E-21, E2E-22 | ✅ PASS (5) |  |
| FR-03 | Log out | AUTH-15, E2E-20 | ✅ PASS (2) |  |
| FR-04 | Get current user | AUTH-01, AUTH-10, AUTH-17, E2E-23 | ✅ PASS (4) |  |
| FR-05 | Accounts: create / list / view / edit / delete | ACC-01, ACC-02, ACC-03, ACC-04, ACC-05, ACC-06, ACC-07, ACC-08, ACC-09, ACC-10, E2E-04, E2E-05, E2E-06 | ✅ PASS (17) |  |
| FR-06 | Record income and expense transactions | TX-01, TX-02, TX-03, TX-04, TX-05, TX-06, TX-16, E2E-07, E2E-07b, E2E-08, E2E-09, E2E-34 | ✅ PASS (21) |  |
| FR-07 | Categories | CAT-01, CAT-02, CAT-03, CAT-04, AUTH-03, E2E-17, E2E-18 | ✅ PASS (7) |  |
| FR-08 | Monthly budgets per category | BUD-03, BUD-04, BUD-05, E2E-13, E2E-33 | ✅ PASS (5) | E2E-33: copying last month never changes a budget's currency (D-05). |
| FR-09 | Monitor spending against budgets | BUD-01, BUD-02, E2E-13, E2E-32 | ✅ PASS (4) |  |
| FR-10 | Account balances | ACC-01, ACC-02, DB-S14, E2E-05, E2E-16 | ✅ PASS (5) |  |
| FR-11 | Analyse financial activity | DASH-02, DASH-03, E2E-15 | ✅ PASS (3) |  |
| FR-12 | Dashboard summaries and charts | DASH-01, E2E-14, E2E-15, E2E-16 | ✅ PASS (4) |  |
| FR-13 | Search, filter, sort, paginate transactions | TX-07, TX-08, TX-09, TX-10, TX-11, TX-12, TX-13, TX-14, SEC-S02, UNIT-05, UNIT-18, E2E-10, E2E-11, E2E-12 | ✅ PASS (17) |  |
| FR-14 | Profile and settings | USR-01, USR-02, USR-03, USR-04, USR-05, USR-06, E2E-17, E2E-19 | ✅ PASS (8) |  |
| FR-15 | Default categories for each new user | AUTH-03 | ✅ PASS (1) |  |
| FR-16 | Transfers between own accounts |  | ➖ No automated test | Out of scope (Could) — not implemented, so not tested. |
| FR-17 | CSV export | CSV-01, CSV-02, CSV-03, CSV-04, CSV-05, CSV-06, CSV-07, CSV-08, UNIT-25, UNIT-26, UNIT-27, UNIT-28, E2E-36, E2E-37 | ✅ PASS (14) | Added after Phase 8. Mutations M-12 (CSV injection), M-13 (10,000-row cap). |
| DB-01 | Normalised schema | DB-S01, DB-S02, DB-S03, DB-S04, DB-S05, DB-S06, DB-S07, DB-S08, DB-S09, DB-S10, DB-S11, DB-S12, DB-S13, DB-S14, DB-S15, DB-S16, DB-S17, DB-S18, DB-S19, DB-S20, DB-S21, DB-S22, DB-S23, DB-S24 | ✅ PASS (24) | Constraint behaviour is tested; normalisation itself is argued in 06-database-design.md. |
| DB-02 | PK / FK / NOT NULL / UNIQUE / CHECK constraints | DB-S01, DB-S02, DB-S03, DB-S04, DB-S05, DB-S06, DB-S07, DB-S08, DB-S09, DB-S10, DB-S11, DB-S12, DB-S15, DB-S16, DB-S17, DB-S18, DB-S23 | ✅ PASS (17) |  |
| DB-03 | Money as NUMERIC(14,2), never float | DB-S13, UNIT-10, UNIT-11, ACC-02 | ✅ PASS (19) |  |
| DB-04 | Useful indexes | DB-S25 | ✅ PASS (1) | Existence only — no performance claim (demo data: 178 transactions). |
| DB-05 | Migrations + seed data | DB-S26 | ✅ PASS (1) | Seed ran on this PC (4 accounts, 178 transactions, 4 budgets): console output, not an automated test. |
| DB-06 | Defined balance calculation | DB-S14, ACC-02 | ✅ PASS (2) |  |
| DB-07 | Multi-currency, never summed across currencies | DASH-01, BUD-01, E2E-07b, E2E-16, E2E-32, E2E-33 | ✅ PASS (6) |  |
| DB-08 | Deletion behaviour | DB-S19, DB-S20, DB-S21, DB-S22, ACC-07, CAT-03, USR-06 | ✅ PASS (7) |  |
| DB-09 | Data ownership / user isolation | DB-S10, DB-S11, OWN-01, OWN-02, OWN-03, OWN-04, OWN-05, OWN-06 | ✅ PASS (18) |  |
| DB-10 | DB transaction integrity | DB-S27, DB-S28, DB-S29 | ✅ PASS (3) | Mutation M-01 (killed by DB-S28). |
| DB-11 | ER diagram |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| DB-12 | Parameterised queries only | SEC-S01, SEC-S02, SEC-S03, SEC-S04, TX-13, ACC-09, UNIT-01, UNIT-02, UNIT-14 | ✅ PASS (21) |  |
| API-01 | Layered architecture | ARCH-01, ARCH-02, ARCH-03 | ✅ PASS (3) | ARCH-01 found defect D-02. |
| API-02 | Correct HTTP methods and status codes | ACC-01, TX-03, ACC-10, AUTH-04, AUTH-09, SEC-X03, SEC-RL01, MISC-02 | ✅ PASS (10) | Status codes are asserted in almost every API test; these cover 201, 204, 404, 409, 413, 415, 429. |
| API-03 | Consistent JSON envelope | AUTH-05, TX-06, MISC-02, SEC-E01 | ✅ PASS (4) |  |
| API-04 | Input validation | AUTH-05, AUTH-06, AUTH-07, ACC-03, TX-05, TX-15, TX-16, BUD-04, UNIT-10, UNIT-11, UNIT-12, UNIT-13, UNIT-14, UNIT-15, UNIT-16, UNIT-17, UNIT-18, UNIT-19, UNIT-20, UNIT-21, UNIT-22, UNIT-23, UNIT-24 | ✅ PASS (65) | UNIT-20–24, TX-15/16: one clear message per wrong or missing value (O-1/O-2, D-06 fixed). |
| API-05 | Centralised error handling | AUTH-08, AUTH-09, MISC-02, SEC-E01 | ✅ PASS (4) |  |
| API-06 | No unhandled async errors | SEC-E01, MISC-03 | ✅ PASS (2) |  |
| API-07 | Pagination, filtering, sorting | TX-07, TX-08, TX-09, TX-10, TX-11, TX-12, TX-13, TX-14 | ✅ PASS (8) |  |
| API-08 | API documentation |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| SEC-01 | bcrypt password hashing | AUTH-02, SEC-S08 | ✅ PASS (2) |  |
| SEC-02 | Session management | AUTH-10, AUTH-12, AUTH-15, AUTH-16, AUTH-17, USR-04, USR-06, E2E-23 | ✅ PASS (8) | AUTH-17: a session whose user no longer exists is destroyed (defect D-03, mutation M-06). |
| SEC-03 | Secure cookies | SEC-X04, SEC-P01, SEC-P02 | ✅ PASS (3) | Mutation M-02. HTTPS proxy simulated with X-Forwarded-Proto; live Set-Cookie check (LIVE-18) pending — docs/testing/phase8-live-test-run.md. |
| SEC-04 | Authentication vs authorisation | AUTH-14, OWN-01, OWN-02, OWN-03, OWN-04, OWN-05, OWN-06 | ✅ PASS (17) |  |
| SEC-05 | Cross-user access blocked | OWN-01, OWN-02, OWN-03, OWN-04, OWN-05, OWN-06, DB-S10, DB-S11 | ✅ PASS (18) |  |
| SEC-06 | SQL injection prevention | SEC-S01, SEC-S02, SEC-S03, SEC-S04, TX-13, ACC-09 | ✅ PASS (13) |  |
| SEC-07 | XSS prevention | SEC-S05, E2E-08, PAGE-05 | ✅ PASS (3) |  |
| SEC-08 | CSRF mitigation | SEC-X01, SEC-X02, SEC-X03, SEC-X04 | ✅ PASS (6) |  |
| SEC-09 | Helmet security headers | SEC-H01, SEC-H02, SEC-H03, SEC-H04, SEC-P03, PAGE-03 | ✅ PASS (10) |  |
| SEC-10 | CORS configuration | SEC-C01, SEC-C02 | ✅ PASS (2) |  |
| SEC-11 | Rate limiting | SEC-RL01, SEC-RL02, SEC-RL03, SEC-RL04, SEC-RL05, SEC-RL06, SEC-RL07, SEC-RL08, RES-07, RES-08 | ✅ PASS (10) | Counters in PostgreSQL since ADR-012 (SEC-RL04–08); mutations M-14…M-17. |
| SEC-12 | Request body size limit | AUTH-09 | ✅ PASS (1) |  |
| SEC-13 | Secrets only in environment variables |  | ➖ No automated test | Checked by hand, not unit-testable: `.env` is git-ignored (`git check-ignore`) and the files to be committed were scanned for the real secret values (0 hits). |
| SEC-14 | Safe error messages | SEC-E01, MISC-03 | ✅ PASS (2) |  |
| SEC-15 | Generic login failure message | AUTH-11, E2E-21 | ✅ PASS (2) |  |
| SEC-16 | Audit logging of security events | AUTH-13 | ✅ PASS (1) |  |
| SEC-17 | HTTPS in production + secure DB connection | SEC-P01, SEC-P02, SEC-P03 | ✅ PASS (3) | Live: TLS 1.3 certificate, HSTS, HTTP→HTTPS 301 (LIVE-03…05); app→Neon TLS with the certificate verified (LIVE-13) — docs/testing/phase8-live-test-run.md. |
| UI-01 | Seven pages | PAGE-02, PAGE-03, PAGE-04 | ✅ PASS (11) |  |
| UI-02 | Bootstrap 5 + vanilla JS + Fetch API | PAGE-05, PAGE-06 | ✅ PASS (8) |  |
| UI-03 | Responsive navigation and layout | E2E-25, E2E-26, E2E-35 | ✅ PASS (3) | E2E-35: tables fit at 320 px (D-08). |
| UI-04 | Accessible forms | axe audit (9 views) | ✅ PASS (9) | Automated axe rules only; screen reader and keyboard-only use are in the manual checklist. |
| UI-05 | Loading, empty and error states | E2E-04, E2E-34, E2E-38, PAGE-08, RES-01, RES-02, RES-03, RES-04, RES-05, RES-06 | ✅ PASS (10) | PAGE-08: own 404 page (D-07); E2E-34: no-accounts state (D-06); E2E-38: no false "Cannot reach the server" when a page is left (D-09, found in Firefox). |
| UI-06 | Confirmation before destructive actions | E2E-30, E2E-31 | ✅ PASS (2) | Added in Phase 7. |
| UI-07 | Toasts after actions | E2E-03, E2E-17, E2E-19 | ✅ PASS (3) |  |
| UI-08 | Chart.js visualisations | E2E-15, DASH-01, DASH-02 | ✅ PASS (3) | The browser check only proves the charts render; their numbers are checked through the API (DASH-01/02). |
| UI-09 | Frontend genuinely connected to backend | E2E-14, E2E-16 | ✅ PASS (2) |  |
| NET-01 | Client–server architecture explained |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| NET-02 | HTTP vs HTTPS, TLS |  | ➖ No automated test | Live evidence LIVE-03…05, LIVE-13 — docs/testing/phase8-live-test-run.md. |
| NET-03 | DNS resolution |  | ➖ No automated test | Live nslookup (LIVE-06) — docs/testing/phase8-live-test-run.md. |
| NET-04 | IP addresses and ports |  | ➖ No automated test | Public 443/80 vs PORT 10000 on Render (LIVE-01) — docs/testing/phase8-live-test-run.md. |
| NET-05 | Real request/response cycles |  | ➖ No automated test | Live cycles: anonymous (LIVE-02, 07–11) and authenticated from the browser session of the project owner (LIVE-19) — docs/testing/phase8-live-test-run.md. |
| NET-06 | Statelessness + authentication across requests | AUTH-10, AUTH-15 | ✅ PASS (2) | Behaviour tested; the explanation belongs in the report. |
| NET-07 | Origins and CORS | SEC-C01, SEC-C02, SEC-X01, SEC-X02 | ✅ PASS (4) |  |
| NET-08 | Hosting, reverse proxy, TLS termination | SEC-P01, SEC-P02 | ✅ PASS (2) | Proxy simulated locally; trust proxy proven on the live site (LIVE-10) — docs/testing/phase8-live-test-run.md. |
| WS-01 | Start command, Node version pinned |  | ➖ No automated test | Live deploy log: Node 24.22.3 from engines, migrations then server (LIVE-01) — docs/testing/phase8-live-test-run.md. |
| WS-02 | Port binding via process.env.PORT |  | ➖ No automated test | Observed on this PC ("listening on port 3000") and on Render ("listening on port 10000", LIVE-01). |
| WS-03 | Startup checks (DB reachable, env vars) | MISC-05, MISC-06 | ✅ PASS (2) | Mutations M-10/M-11. |
| WS-04 | Graceful shutdown |  | ➖ No automated test | Observed on this PC: Ctrl+C printed "SIGINT received: closing HTTP server and database pool...". Windows cannot send SIGTERM to Node for an automated test. On Render the SIGTERM line appears in the live logs since Phase 8 (LIVE-21, docs/testing/phase8-live-test-run.md). |
| WS-05 | Production logging without secrets | LOG-01, LOG-02, LOG-03, LOG-04, SEC-P04 | ✅ PASS (5) | Found defect D-01. Mutations M-04, M-05. |
| WS-06 | Health check endpoint | MISC-01, MISC-03, MISC-04 | ✅ PASS (3) | Mutation M-03. |
| WS-07 | Managed vs self-managed hosting comparison |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| TST-01 | Functional tests | all 70 functional checks | ✅ PASS (70) |  |
| TST-02 | Validation tests | all 101 validation checks | ✅ PASS (101) |  |
| TST-03 | Security tests | all 79 security checks | ✅ PASS (79) |  |
| TST-04 | Integration tests | all 79 integration checks | ✅ PASS (79) |  |
| TST-05 | Test log: expected vs actual, defects, retests |  | ➖ No automated test | This document. |
| DEP-01 | App + static frontend hosted |  | ➖ No automated test | Live: LIVE-01, 02, 07, 11, 12 — docs/testing/phase8-live-test-run.md. |
| DEP-02 | PostgreSQL hosted |  | ➖ No automated test | Neon (ADR-011): LIVE-13…16 — docs/testing/phase8-live-test-run.md. |
| DEP-03 | Production env vars, migrations, HTTPS, CORS, logging |  | ➖ No automated test | Live: LIVE-01, 03–05, 09, 10, 15 — docs/testing/phase8-live-test-run.md. |
| DEP-04 | Live URL tested with real journeys |  | ➖ No automated test | Owner registered, logged in and used the live site (LIVE-16, LIVE-19); scripted browser journey on the live URL NOT RUN yet. |
| DEP-05 | Backup restored at least once | BACKUP-01, BACKUP-02, BACKUP-03, BACKUP-04, BACKUP-05, BACKUP-06, BACKUP-07 | ✅ PASS (7) | Live backup restored into a local scratch database, every table identical: docs/testing/hardening-live/backup-restore-check.txt. |
| TST-06 | Load test with a target set before the run |  | ➖ No automated test | Not a pass/fail test: LOAD-01…05 in load-test-results.json (summary above). |
| DOC-01 | Project documentation set |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| REP-01 | Report |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| REP-02 | Critical evaluation |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| REP-03 | Real references only |  | ➖ No automated test | Document or report item — not testable by an automated test. |
| REP-04 | AI-use acknowledgement |  | ➖ No automated test | Document or report item — not testable by an automated test. |

Requirements without an automated test: 24 of 94 (FR-16, DB-11, API-08, SEC-13, NET-01, NET-02, NET-03, NET-04, NET-05, WS-01, WS-02, WS-04, WS-07, TST-05, DEP-01, DEP-02, DEP-03, DEP-04, TST-06, DOC-01, REP-01, REP-02, REP-03, REP-04). Each has a note saying why and how it is covered instead.

### Mutation check details

| ID | Protects | Deliberate break | Test run | Result |
| --- | --- | --- | --- | --- |
| M-01 | DB-10 transaction integrity | `await client.query('ROLLBACK'); -> await client.query('COMMIT');` in `src/config/db.js` | tests/integration/withTransaction.test.js (-t "DB-S2[789]") | ✅ KILLED (test failed as it should) — failed: DB-S28 an application error (thrown in JavaScript) after a successful INSERT also undoes it |
| M-02 | SEC-03 Secure cookie in production | `secure: env.isProduction, -> secure: false,` in `src/config/session.js` | tests/security/production-mode.test.js (-t "SEC-P0[12]") | ✅ KILLED (test failed as it should) — failed: SEC-P01 via the HTTPS proxy the session cookie is Secure, HttpOnly and SameSite=Lax; SEC-P02 over plain HTTP the session cookie is withheld (a Secure cookie is never sent unencrypted) |
| M-03 | WS-06 health check reports a database outage | `return false; -> return true;` in `src/services/healthService.js` | tests/integration/health.test.js (-t "MISC-03") | ✅ KILLED (test failed as it should) — failed: MISC-03 database unreachable -> 503 {status:"error"}; the driver error is logged, not sent |
| M-04 | WS-05 no request bodies (passwords) in the access log | `method: req.method, -> method: req.method, body: req.body,` in `src/middleware/requestLogger.js` | tests/unit/requestLogger.test.js (-t "LOG-04") | ✅ KILLED (test failed as it should) — failed: LOG-04 only time/method/path/status/ms are logged: no body, cookie or header values; static files skipped |
| M-05 | D-01 regression: full request path in the access log | `path, -> path: req.path,` in `src/middleware/requestLogger.js` | tests/unit/requestLogger.test.js (-t "LOG-01") | ✅ KILLED (test failed as it should) — failed: LOG-01 a request answered inside nested routers is logged with its FULL path |
| M-06 | D-03 regression: stale session is destroyed (no redirect loop) | `if (err.code === 'UNAUTHENTICATED') { -> if (false) {` in `src/controllers/authController.js` | tests/integration/auth.test.js (-t "AUTH-17") | ✅ KILLED (test failed as it should) — failed: AUTH-17 session of a user that no longer exists: 401 AND the session is destroyed, so /login is shown (no redirect loop) |
| M-07 | Phase 8: no secret written into render.yaml | `generateValue: true -> value: my-hard-coded-session-secret` in `../render.yaml` | tests/unit/deploy-config.test.js (-t "CFG-01") | ✅ KILLED (test failed as it should) — failed: CFG-01 no secret values in render.yaml: SESSION_SECRET is generated, DATABASE_URL is set in the dashboard (sync: false) |
| M-08 | Phase 8 (ADR-011): the database certificate is verified, not "encrypt only" | `return { rejectUnauthorized: true }; -> return { rejectUnauthorized: false };` in `src/config/database.js` | tests/unit/deploy-config.test.js (-t "CFG-06") | ✅ KILLED (test failed as it should) — failed: CFG-06 TLS to the database verifies the server certificate (our setting, and Neon's sslmode=require URL) |
| M-09 | Phase 8 (ADR-011): migrations refuse a pooled address (session advisory lock) | `if (host.includes('-pooler.')) { -> if (false) {` in `scripts/migrate.js` | tests/unit/deploy-config.test.js (-t "CFG-07") | ✅ KILLED (test failed as it should) — failed: CFG-07 migrations refuse Neon's pooled address (the migration lock needs one direct connection) |
| M-10 | WS-03: the server stops when the database is unreachable | `console.error('Cannot connect to PostgreSQL:', err.message); process.exit(1); -> console.error('Cannot connect to PostgreSQL:', err.message);` in `server.js` | tests/unit/startup.test.js (-t "MISC-06") | ✅ KILLED (test failed as it should) — failed: MISC-06 an unreachable database makes server.js exit with code 1 before it listens on a port |
| M-11 | WS-03: a missing required environment variable stops the app | `if (!value) { -> if (false) {` in `src/config/env.js` | tests/unit/startup.test.js (-t "MISC-05") | ✅ KILLED (test failed as it should) — failed: MISC-05 a missing required variable, or a short SESSION_SECRET in production, stops the app at startup |
| M-12 | FR-17: exported text cannot run as a spreadsheet formula (CSV injection) | `if (formula) text = `'${text}`; ->` in `src/utils/csv.js` | tests/integration/transactions-export.test.js (-t "CSV-07") | ✅ KILLED (test failed as it should) — failed: CSV-07 text that a spreadsheet would run as a formula is written as plain text (CSV injection) |
| M-13 | FR-17: one export is capped at 10,000 rows (no unbounded file in memory) | `if (items.length > MAX_EXPORT_ROWS) { -> if (false) {` in `src/services/transactionService.js` | tests/integration/transactions-export.test.js (-t "CSV-08") | ✅ KILLED (test failed as it should) — failed: CSV-08 more than 10,000 matching rows -> 400 EXPORT_TOO_LARGE; narrower filters work |
| M-14 | ADR-012: rate-limit counters are shared by all instances (not kept in memory) | `store: new PostgresRateLimitStore({ prefix: `${keyPrefix}:${name}:`, db }), ->` in `src/middleware/rateLimiters.js` | tests/security/rate-limit-store.test.js (-t "SEC-RL04") | ✅ KILLED (test failed as it should) — failed: SEC-RL04 two instances of the app share one counter (like two servers behind Render) |
| M-15 | ADR-012: a counter starts again at 1 when its window has ended | `hits = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END, -> hits = rate_limit_hits.hits + 1,` in `src/repositories/rateLimitRepository.js` | tests/security/rate-limit-store.test.js (-t "SEC-RL06") | ✅ KILLED (test failed as it should) — failed: SEC-RL06 when the window has ended, counting starts again from 1 |
| M-16 | ADR-012: expired counters (with IP addresses) are deleted | `await rateLimitRepository.deleteExpired(this.db); ->` in `src/middleware/rateLimitStore.js` | tests/security/rate-limit-store.test.js (-t "SEC-RL07") | ✅ KILLED (test failed as it should) — failed: SEC-RL07 rows whose window has ended are deleted (IP addresses are not kept) |
| M-17 | ADR-012: a database error in the limiter does not block requests | `passOnStoreError: true, -> passOnStoreError: false,` in `src/middleware/rateLimiters.js` | tests/security/rate-limit-store.test.js (-t "SEC-RL08") | ✅ KILLED (test failed as it should) — failed: SEC-RL08 if the database cannot be reached, requests still pass and the error is logged |

### Accessibility audit details

| View | Rules passed | Violations | Needs manual review (axe "incomplete") |
| --- | ---: | ---: | --- |
| login | 15 | 0 | color-contrast |
| register | 22 | 0 | color-contrast |
| dashboard | 27 | 0 | — |
| transactions | 25 | 0 | color-contrast |
| accounts | 26 | 0 | — |
| budgets | 26 | 0 | — |
| profile | 23 | 0 | color-contrast |
| transaction form + errors | 29 | 0 | color-contrast |
| delete confirmation | 27 | 0 | — |

### Functional tests (70)

| ID | What is tested | Expected result | Actual result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| CSV-02 | CSV export | answers with a CSV attachment that browsers and caches do not keep | As expected: 7 assertion(s) held (153 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| CSV-03 | CSV export | contains every matching transaction, not only the first page of the list | As expected: 6 assertion(s) held (537 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| CSV-04 | CSV export | uses the same filters and sort order as the list | As expected: 4 assertion(s) held (112 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| AUTH-01 | POST /api/auth/register | creates user, logs them in, returns no password data | As expected: 6 assertion(s) held (201 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-02 | POST /api/auth/register | stores a bcrypt hash, never the plain password | As expected: 2 assertion(s) held (17 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-03 | POST /api/auth/register | creates the default categories for the new user | As expected: 2 assertion(s) held (35 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-10 | POST /api/auth/login | correct credentials -> 200 and a working session | As expected: 2 assertion(s) held (37 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| CFG-01 | render.yaml and package.json | no secret values in render.yaml: SESSION_SECRET is generated, DATABASE_URL is set in the dashboard (sync: false) | As expected: 4 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-02 | render.yaml and package.json | Node.js is pinned to one major version with an upper bound (Render picks the version from engines) | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-03 | render.yaml and package.json | production settings: NODE_ENV=production, TLS to the database, health check on /api/health | As expected: 3 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-04 | render.yaml and package.json | migrations run before the server starts, Node replaces the shell (so it receives SIGTERM); build installs production dependencies only | As expected: 4 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-05 | render.yaml and package.json | one free web service in Frankfurt and no Render database (free Render Postgres expires after 30 days — ADR-011) | As expected: 3 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-06 | connection to the hosted database | TLS to the database verifies the server certificate (our setting, and Neon's sslmode=require URL) | As expected: 4 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| CFG-07 | connection to the hosted database | migrations refuse Neon's pooled address (the migration lock needs one direct connection) | As expected: 1 assertion(s) held (7 ms) | ✅ PASS | `tests/unit/deploy-config.test.js` |
| BACKUP-01 | db-backup script | a Neon address becomes PG* variables: direct host, verify-full, decoded password | As expected: 1 assertion(s) held (2 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-02 | db-backup script | a local address has no TLS settings; other schemes and broken strings are refused | As expected: 4 assertion(s) held (8 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-03 | db-backup script | backups are refused inside the repository (they contain personal data) | As expected: 3 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-04 | db-backup script | a restore passes only when every backed-up table has the same rows and fingerprint | As expected: 6 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-05 | db-backup script | psql output is parsed, and a change between two fingerprints is noticed | As expected: 5 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-07 | db-backup script | Neon-only column options are removed from the restore script, stored data never | As expected: 5 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| BACKUP-06 | db-backup script | only the oldest backup files are removed, other files are left alone | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/unit/db-backup.test.js` |
| DB-S13 | transactions | amounts are stored exactly (0.10 + 0.20 = 0.30) | As expected: 1 assertion(s) held (137 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S14 | balances (account_balances view) | balance = opening + income - expense; empty account shows opening balance | As expected: 1 assertion(s) held (13 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| TX-01 | create / read / update / delete | create: type comes from the category; response includes names and currency | As expected: 2 assertion(s) held (247 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-02 | create / read / update / delete | update category from expense to income also updates the type | As expected: 2 assertion(s) held (82 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-03 | create / read / update / delete | delete -> 204, then 404 | As expected: 3 assertion(s) held (87 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-04 | create / read / update / delete | cannot add to an archived account | As expected: 2 assertion(s) held (81 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-07 | list: filter, search, sort, paginate | default: newest first, 20 per page, meta totals | As expected: 3 assertion(s) held (134 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-08 | list: filter, search, sort, paginate | pagination: page 2 of size 4 | As expected: 2 assertion(s) held (20 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-09 | list: filter, search, sort, paginate | filters combine: type + account + date range | As expected: 1 assertion(s) held (11 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-10 | list: filter, search, sort, paginate | amount range and category filter | As expected: 1 assertion(s) held (11 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-11 | list: filter, search, sort, paginate | search is case-insensitive; % and _ are matched literally | As expected: 3 assertion(s) held (25 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-12 | list: filter, search, sort, paginate | sort by amount ascending | As expected: 1 assertion(s) held (10 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-14 | list: filter, search, sort, paginate | page beyond the end -> empty list, correct total | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| BUD-01 | budgets | spent counts only same category, month and currency; remaining and % exact | As expected: 2 assertion(s) held (336 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| BUD-02 | budgets | status: ok below 80 %, exceeded at 100 %+, negative remaining shown | As expected: 2 assertion(s) held (96 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| BUD-05 | budgets | list by month, update limit, delete | As expected: 6 assertion(s) held (122 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| DASH-01 | dashboard | summary: balances per currency, month totals, top categories, budget counts | As expected: 7 assertion(s) held (299 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| DASH-02 | dashboard | analytics: one row per month including empty months | As expected: 4 assertion(s) held (101 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| ACC-01 | accounts | create -> 201 with Location header; balance equals opening balance | As expected: 3 assertion(s) held (316 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-02 | accounts | balance = opening + income - expense, exactly | As expected: 1 assertion(s) held (81 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-05 | accounts | archive hides the account from the default list; includeArchived shows it | As expected: 4 assertion(s) held (79 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-06 | accounts | cannot change currency once transactions exist -> 409 CURRENCY_LOCKED | As expected: 2 assertion(s) held (52 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-07 | accounts | delete: empty account -> 204; account with transactions -> 409 | As expected: 4 assertion(s) held (97 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| CAT-01 | categories | create, filter by type, rename | As expected: 4 assertion(s) held (39 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| CAT-03 | categories | delete unused -> 204; delete used -> 409 CATEGORY_IN_USE | As expected: 3 assertion(s) held (241 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| USR-01 | profile | update name and base currency | As expected: 2 assertion(s) held (291 ms) | ✅ PASS | `tests/integration/users.test.js` |
| USR-04 | password change | success: old password stops working, new one works, OTHER sessions are logged out | As expected: 6 assertion(s) held (90 ms) | ✅ PASS | `tests/integration/users.test.js` |
| USR-06 | profile deletion | deletes all user data and all of their sessions | As expected: 4 assertion(s) held (100 ms) | ✅ PASS | `tests/integration/users.test.js` |
| UNIT-25 | csvCell (one CSV field) | plain text, numbers and empty values are written as they are | As expected: 4 assertion(s) held (2 ms) | ✅ PASS | `tests/unit/csv.test.js` |
| UNIT-26 | csvCell (one CSV field) | commas, quotes and line breaks are quoted; inner quotes are doubled (RFC 4180) | As expected: 4 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/csv.test.js` |
| UNIT-28 | toCsv (whole file) | header row, one line per row, CRLF line endings, UTF-8 byte order mark | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/csv.test.js` |
| UNIT-01 | buildUpdateSet (dynamic UPDATE builder) | maps allowed properties to columns with numbered placeholders | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-02 | buildUpdateSet (dynamic UPDATE builder) | ignores undefined values and properties not in the whitelist | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-03 | buildUpdateSet (dynamic UPDATE builder) | keeps null (used to clear a value, e.g. un-archiving) | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-04 | buildUpdateSet (dynamic UPDATE builder) | nothing to update -> empty clause | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-05 (case 1/4) | escapeLike | escapeLike("50%") -> "50\\%" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-05 (case 2/4) | escapeLike | escapeLike("a_b") -> "a\\_b" | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-05 (case 3/4) | escapeLike | escapeLike("back\\slash") -> "back\\\\slash" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-05 (case 4/4) | escapeLike | escapeLike("plain text") -> "plain text" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 1/7) | date helpers | isRealDate("2026-02-28") -> true | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 2/7) | date helpers | isRealDate("2028-02-29") -> true | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 3/7) | date helpers | isRealDate("2026-02-29") -> false | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 4/7) | date helpers | isRealDate("2026-02-30") -> false | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 5/7) | date helpers | isRealDate("2026-13-01") -> false | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 6/7) | date helpers | isRealDate("2026-04-31") -> false | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-06 (case 7/7) | date helpers | isRealDate("not-a-date") -> false | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-07 | date helpers | addDays crosses month and year boundaries | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-08 | date helpers | shiftMonth handles year boundaries and long months | As expected: 3 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/utils.test.js` |
| UNIT-09 | AppError factory helpers | status codes and codes are set consistently | As expected: 5 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/utils.test.js` |

### Validation tests (101)

| ID | What is tested | Expected result | Actual result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| CSV-05 | CSV export | invalid filters -> 400 JSON validation error, as for the list | As expected: 4 assertion(s) held (59 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| CSV-08 | CSV export | more than 10,000 matching rows -> 400 EXPORT_TOO_LARGE; narrower filters work | As expected: 8 assertion(s) held (1343 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| AUTH-04 | POST /api/auth/register | duplicate email (different case) -> 409 EMAIL_TAKEN | As expected: 2 assertion(s) held (25 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-05 | POST /api/auth/register | missing fields -> 400 with one detail per problem | As expected: 3 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-06 (case 1/3) | POST /api/auth/register | weak password "short1" is rejected | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-06 (case 2/3) | POST /api/auth/register | weak password "onlyletters" is rejected | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-06 (case 3/3) | POST /api/auth/register | weak password "12345678" is rejected | As expected: 2 assertion(s) held (6 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-07 | POST /api/auth/register | invalid email format and unsupported currency are rejected | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-08 | POST /api/auth/register | malformed JSON -> 400 INVALID_JSON | As expected: 2 assertion(s) held (10 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| DB-S01 | users | duplicate email is rejected | As expected: 1 assertion(s) held (122 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S02 | users | upper-case email is rejected (app must normalise first) | As expected: 1 assertion(s) held (111 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S03 | users | invalid currency code is rejected | As expected: 1 assertion(s) held (106 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S04 | users | missing password hash is rejected | As expected: 1 assertion(s) held (109 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S05 | accounts | same account name twice for one user (case-insensitive) is rejected | As expected: 1 assertion(s) held (126 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S06 | accounts | two users may both have an account called "Cash" | As expected: 1 assertion(s) held (122 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S07 | transactions | zero and negative amounts are rejected | As expected: 2 assertion(s) held (132 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S08 | transactions | date before 2000-01-01 is rejected | As expected: 1 assertion(s) held (125 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S09 | transactions | impossible date (Feb 30) is rejected | As expected: 1 assertion(s) held (230 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S12 | transactions | transaction type must match category type (no "Salary" expense) | As expected: 1 assertion(s) held (127 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S15 | budgets | month must be the first day of the month | As expected: 1 assertion(s) held (4 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S16 | budgets | only one budget per category per month | As expected: 1 assertion(s) held (134 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S17 | budgets | budget on an INCOME category is rejected | As expected: 1 assertion(s) held (128 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S18 | budgets | zero budget limit is rejected | As expected: 1 assertion(s) held (112 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S23 | misc | unknown audit action is rejected | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| TX-05 (case 1/10) | validation | negative amount -> 400 on field { amount: '-5' } | As expected: 2 assertion(s) held (59 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 2/10) | validation | zero amount -> 400 on field { amount: '0' } | As expected: 2 assertion(s) held (58 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 3/10) | validation | three decimals -> 400 on field { amount: '1.005' } | As expected: 2 assertion(s) held (63 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 4/10) | validation | text amount -> 400 on field { amount: 'ten' } | As expected: 2 assertion(s) held (62 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 5/10) | validation | impossible date -> 400 on field { occurredOn: '2026-02-30' } | As expected: 2 assertion(s) held (65 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 6/10) | validation | wrong date format -> 400 on field { occurredOn: '30/11/2026' } | As expected: 2 assertion(s) held (62 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 7/10) | validation | before 2000 -> 400 on field { occurredOn: '1999-12-31' } | As expected: 2 assertion(s) held (59 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 8/10) | validation | too far in future -> 400 on field { occurredOn: '2028-01-20' } | As expected: 2 assertion(s) held (62 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 9/10) | validation | description too long -> 400 on field { description: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx… | As expected: 2 assertion(s) held (61 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-05 (case 10/10) | validation | missing account -> 400 on field { accountId: undefined } | As expected: 2 assertion(s) held (62 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-06 | validation | unknown account / category id -> 400 INVALID_REFERENCE | As expected: 3 assertion(s) held (73 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-15 | validation | negative amount and empty date -> exactly one clear message per field | As expected: 3 assertion(s) held (61 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-16 | validation | missing account and category -> "Choose an account." / "Choose a category." | As expected: 3 assertion(s) held (60 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| TX-13 | list: filter, search, sort, paginate | invalid query params -> 400 (sort column whitelist, limit cap, from > to) | As expected: 6 assertion(s) held (37 ms) | ✅ PASS | `tests/integration/transactions.test.js` |
| BUD-03 | budgets | duplicate category+month -> 409 BUDGET_EXISTS | As expected: 2 assertion(s) held (192 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| BUD-04 | budgets | income category -> 400; bad month format -> 400; zero limit -> 400 | As expected: 2 assertion(s) held (107 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| DASH-03 | dashboard | analytics months must be 1..24 | As expected: 2 assertion(s) held (68 ms) | ✅ PASS | `tests/integration/budgets-dashboard.test.js` |
| ACC-03 | accounts | validation: bad type, unsupported currency, too many decimals | As expected: 2 assertion(s) held (21 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-04 | accounts | duplicate name (case-insensitive) -> 409 ACCOUNT_NAME_TAKEN | As expected: 2 assertion(s) held (148 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-08 | accounts | PATCH with empty body -> 400 | As expected: 1 assertion(s) held (39 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-09 (case 1/5) | accounts | invalid id "abc" -> 400, never reaches SQL | As expected: 1 assertion(s) held (26 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-09 (case 2/5) | accounts | invalid id "-1" -> 400, never reaches SQL | As expected: 1 assertion(s) held (24 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-09 (case 3/5) | accounts | invalid id "1.5" -> 400, never reaches SQL | As expected: 1 assertion(s) held (23 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-09 (case 4/5) | accounts | invalid id "0x10" -> 400, never reaches SQL | As expected: 1 assertion(s) held (22 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-09 (case 5/5) | accounts | invalid id "1 OR 1=1" -> 400, never reaches SQL | As expected: 1 assertion(s) held (22 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| ACC-10 | accounts | non-existent id -> 404 | As expected: 1 assertion(s) held (22 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| CAT-02 | categories | duplicate name+type -> 409; same name different type is allowed | As expected: 3 assertion(s) held (150 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| CAT-04 | categories | type cannot be changed via PATCH (unknown field is ignored, name required) | As expected: 1 assertion(s) held (51 ms) | ✅ PASS | `tests/integration/accounts-categories.test.js` |
| USR-02 | profile | email cannot be changed through profile update | As expected: 2 assertion(s) held (23 ms) | ✅ PASS | `tests/integration/users.test.js` |
| USR-03 | password change | wrong current password -> 400 WRONG_PASSWORD | As expected: 2 assertion(s) held (26 ms) | ✅ PASS | `tests/integration/users.test.js` |
| UNIT-10 (case 1/6) | moneyString | accepts "1500" -> "1500" (always a string) | As expected: 2 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-10 (case 2/6) | moneyString | accepts "1500.5" -> "1500.5" (always a string) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-10 (case 3/6) | moneyString | accepts 1500.5 -> "1500.5" (always a string) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-10 (case 4/6) | moneyString | accepts "0.01" -> "0.01" (always a string) | As expected: 2 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-10 (case 5/6) | moneyString | accepts " 42 " -> "42" (always a string) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-10 (case 6/6) | moneyString | accepts "999999999999.99" -> "999999999999.99" (always a string) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 1/11) | moneyString | rejects "0" for a positive amount | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 2/11) | moneyString | rejects "0.00" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 3/11) | moneyString | rejects "-5" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 4/11) | moneyString | rejects "1.234" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 5/11) | moneyString | rejects "1e5" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 6/11) | moneyString | rejects "abc" for a positive amount | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 7/11) | moneyString | rejects "" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 8/11) | moneyString | rejects "1,000" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 9/11) | moneyString | rejects "1000000000000" for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 10/11) | moneyString | rejects null for a positive amount | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-11 (case 11/11) | moneyString | rejects true for a positive amount | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-12 | moneyString | negative allowed only where configured (opening balance) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-13 (case 1/2) | idParam / month / currency | idParam "1" -> 1 | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-13 (case 2/2) | idParam / month / currency | idParam "42" -> 42 | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 1/6) | idParam / month / currency | idParam rejects "0x1" | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 2/6) | idParam / month / currency | idParam rejects "-1" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 3/6) | idParam / month / currency | idParam rejects "1.0" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 4/6) | idParam / month / currency | idParam rejects " 1" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 5/6) | idParam / month / currency | idParam rejects "1 OR 1=1" | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-14 (case 6/6) | idParam / month / currency | idParam rejects "1234567890123456" | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-15 | idParam / month / currency | month converts YYYY-MM to the first day and rejects bad months | As expected: 5 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-16 | idParam / month / currency | currency is upper-cased and must be supported | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-17 | request schemas | registration normalises email and keeps the password untouched | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-18 | request schemas | transaction list query has safe defaults and caps | As expected: 3 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-19 | request schemas | unknown properties are dropped (no mass assignment) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 1/6) | one clear message per problem | amount "-5" -> only "Must be greater than 0." | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 2/6) | one clear message per problem | amount "0" -> only "Must be greater than 0." | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 3/6) | one clear message per problem | amount "" -> only "Enter an amount." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 4/6) | one clear message per problem | amount "abc" -> only "Must be an amount with at most 12 digits and 2 decimal places." | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 5/6) | one clear message per problem | amount "1.234" -> only "Must be an amount with at most 12 digits and 2 decimal places." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-20 (case 6/6) | one clear message per problem | amount null -> only "Must be an amount like 1500 or 1500.50." | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-21 | one clear message per problem | filter amounts may be 0 but not negative; opening balances may be negative | As expected: 3 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 1/6) | one clear message per problem | transaction date "" -> only "Enter a date." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 2/6) | one clear message per problem | transaction date undefined -> only "Enter a date." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 3/6) | one clear message per problem | transaction date "30/11/2026" -> only "Must be a date in YYYY-MM-DD format." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 4/6) | one clear message per problem | transaction date "2026-02-30" -> only "Must be a real calendar date." | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 5/6) | one clear message per problem | transaction date "1999-12-31" -> only "Must be on or after 2000-01-01." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-22 (case 6/6) | one clear message per problem | transaction date "2999-01-01" -> only "Cannot be more than one year in the future." | As expected: 1 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-24 | one clear message per problem | ids in a request body: a missing id says what to choose (defect D-06), wrong ids say why | As expected: 5 assertion(s) held (2 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| UNIT-23 | one clear message per problem | date filters and months also stop at the first problem | As expected: 3 assertion(s) held (0 ms) | ✅ PASS | `tests/unit/validators.test.js` |
| E2E-37 | Real Chrome browser against the running server | Export CSV is disabled while the filters are invalid (nothing to export) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |

### Security tests (79)

| ID | What is tested | Expected result | Actual result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| CSV-01 | CSV export | without a session -> 401 JSON error, no file | As expected: 3 assertion(s) held (184 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| CSV-06 | CSV export | a user's file never contains another user's transactions | As expected: 7 assertion(s) held (118 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| CSV-07 | CSV export | text that a spreadsheet would run as a formula is written as plain text (CSV injection) | As expected: 3 assertion(s) held (83 ms) | ✅ PASS | `tests/integration/transactions-export.test.js` |
| AUTH-09 | POST /api/auth/register | body over 10 KB -> 413 | As expected: 1 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-11 | POST /api/auth/login | wrong password and unknown email give the SAME 401 response | As expected: 4 assertion(s) held (34 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-12 | POST /api/auth/login | login issues a NEW session id (prevents session fixation) | As expected: 1 assertion(s) held (39 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-13 | POST /api/auth/login | failed and successful logins are written to audit_logs | As expected: 2 assertion(s) held (166 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-14 | logout and protected routes | no cookie -> 401 on protected routes | As expected: 10 assertion(s) held (33 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-15 | logout and protected routes | after logout the OLD cookie no longer works (server-side session destroyed) | As expected: 2 assertion(s) held (44 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-16 | logout and protected routes | tampered cookie signature is rejected | As expected: 1 assertion(s) held (28 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| AUTH-17 | logout and protected routes | session of a user that no longer exists: 401 AND the session is destroyed, so /login is shown (no redirect loop) | As expected: 4 assertion(s) held (63 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| MISC-02 | misc | unknown API route -> JSON 404; no X-Powered-By header | As expected: 3 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| SEC-RL04 | rate-limit counters in PostgreSQL | two instances of the app share one counter (like two servers behind Render) | As expected: 5 assertion(s) held (227 ms) | ✅ PASS | `tests/security/rate-limit-store.test.js` |
| SEC-RL05 | rate-limit counters in PostgreSQL | the counters survive a restart (a new app instance starts with the old counts) | As expected: 4 assertion(s) held (48 ms) | ✅ PASS | `tests/security/rate-limit-store.test.js` |
| SEC-RL06 | rate-limit counters in PostgreSQL | when the window has ended, counting starts again from 1 | As expected: 4 assertion(s) held (58 ms) | ✅ PASS | `tests/security/rate-limit-store.test.js` |
| SEC-RL07 | rate-limit counters in PostgreSQL | rows whose window has ended are deleted (IP addresses are not kept) | As expected: 1 assertion(s) held (3 ms) | ✅ PASS | `tests/security/rate-limit-store.test.js` |
| SEC-RL08 | rate-limit counters in PostgreSQL | if the database cannot be reached, requests still pass and the error is logged | As expected: 3 assertion(s) held (9 ms) | ✅ PASS | `tests/security/rate-limit-store.test.js` |
| SEC-P01 | production mode (behind an HTTPS proxy) | via the HTTPS proxy the session cookie is Secure, HttpOnly and SameSite=Lax | As expected: 5 assertion(s) held (1 ms) | ✅ PASS | `tests/security/production-mode.test.js` |
| SEC-P02 | production mode (behind an HTTPS proxy) | over plain HTTP the session cookie is withheld (a Secure cookie is never sent unencrypted) | As expected: 2 assertion(s) held (0 ms) | ✅ PASS | `tests/security/production-mode.test.js` |
| SEC-P03 | production mode (behind an HTTPS proxy) | production responses carry HSTS and CSP upgrade-insecure-requests | As expected: 3 assertion(s) held (0 ms) | ✅ PASS | `tests/security/production-mode.test.js` |
| SEC-P04 | production mode (behind an HTTPS proxy) | production access log: one JSON line per request, full path, no query string | As expected: 2 assertion(s) held (1 ms) | ✅ PASS | `tests/security/production-mode.test.js` |
| LOG-02 | access log | the query string is never logged (it may contain search text) | As expected: 2 assertion(s) held (6 ms) | ✅ PASS | `tests/unit/requestLogger.test.js` |
| LOG-04 | access log | only time/method/path/status/ms are logged: no body, cookie or header values; static files skipped | As expected: 3 assertion(s) held (10 ms) | ✅ PASS | `tests/unit/requestLogger.test.js` |
| DB-S10 | transactions | cannot attach a transaction to ANOTHER user's account | As expected: 1 assertion(s) held (142 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S11 | transactions | cannot use ANOTHER user's category | As expected: 1 assertion(s) held (139 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| SEC-H01 | security headers (Helmet) | API responses carry the security headers and no-store caching | As expected: 10 assertion(s) held (132 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-H02 | security headers (Helmet) | non-API responses also get a CSP (Express 404 page: even stricter default-src none) | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-H03 | security headers (Helmet) | HSTS is NOT sent outside production (only meaningful over HTTPS) | As expected: 1 assertion(s) held (7 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-H04 | security headers (Helmet) | no session cookie is issued to anonymous visitors | As expected: 1 assertion(s) held (5 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-RL01 | rate limiting | 4th FAILED login within the window -> 429; successful logins do not count | As expected: 7 assertion(s) held (136 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-RL02 | rate limiting | registration is limited per IP | As expected: 1 assertion(s) held (36 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-RL03 | rate limiting | responses include standard RateLimit headers | As expected: 2 assertion(s) held (12 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-C01 | CORS | a foreign origin gets NO Access-Control-Allow-Origin (browser blocks reading) | As expected: 2 assertion(s) held (10 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-C02 | CORS | an explicitly allowed origin is accepted, with credentials, never "*" | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X01 | CSRF | logged-in victim + request from evil origin -> 403, nothing changes | As expected: 3 assertion(s) held (43 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X02 | CSRF | same-origin browser request (Origin matches Host) is allowed | As expected: 1 assertion(s) held (27 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X03 (case 1/3) | CSRF | body sent as application/x-www-form-urlencoded (what an HTML form can send) -> 415 | As expected: 2 assertion(s) held (28 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X03 (case 2/3) | CSRF | body sent as text/plain (what an HTML form can send) -> 415 | As expected: 2 assertion(s) held (25 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X03 (case 3/3) | CSRF | body sent as multipart/form-data; boundary=x (what an HTML form can send) -> 415 | As expected: 2 assertion(s) held (28 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-X04 | CSRF | the session cookie is SameSite=Lax and HttpOnly | As expected: 2 assertion(s) held (15 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S01 (case 1/4) | injection and unsafe input | SQL payload "' OR '1'='1" as login email/password -> 400/401, never 500 | As expected: 2 assertion(s) held (18 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S01 (case 2/4) | injection and unsafe input | SQL payload "'; DROP TABLE users; --" as login email/password -> 400/401, never 500 | As expected: 2 assertion(s) held (15 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S01 (case 3/4) | injection and unsafe input | SQL payload "1; DELETE FROM transactions" as login email/password -> 400/401, never 500 | As expected: 2 assertion(s) held (15 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S01 (case 4/4) | injection and unsafe input | SQL payload "\\' UNION SELECT password_hash FROM users --" as login email/password -> 400/401, never 500 | As expected: 2 assertion(s) held (16 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S02 | injection and unsafe input | SQL payloads in search are treated as plain text | As expected: 8 assertion(s) held (234 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S03 | injection and unsafe input | SQL payload stored as a description comes back verbatim; tables intact | As expected: 2 assertion(s) held (56 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S04 | injection and unsafe input | SQL payloads in ids, sort and numeric filters -> 400 | As expected: 5 assertion(s) held (46 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S05 | injection and unsafe input | XSS payload is stored as text and returned as JSON, never as HTML | As expected: 4 assertion(s) held (48 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S06 | injection and unsafe input | repeated query parameters (?type=a&type=b) are rejected, not merged | As expected: 1 assertion(s) held (22 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S07 | injection and unsafe input | JSON array or __proto__ keys as body cannot change behaviour | As expected: 4 assertion(s) held (31 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-S08 | injection and unsafe input | password longer than 72 bytes is rejected at registration (bcrypt would silently truncate it) | As expected: 1 assertion(s) held (6 ms) | ✅ PASS | `tests/security/security.test.js` |
| SEC-E01 | safe error messages | unexpected server error -> generic 500; no message, stack or SQL leaks | As expected: 4 assertion(s) held (22 ms) | ✅ PASS | `tests/security/security.test.js` |
| OWN-01 (case 1/11) | ownership | Bob sends GET request #0 to Alice's resource -> 404 | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 2/11) | ownership | Bob sends PATCH request #1 to Alice's resource -> 404 | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 3/11) | ownership | Bob sends DELETE request #2 to Alice's resource -> 404 | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 4/11) | ownership | Bob sends GET request #3 to Alice's resource -> 404 | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 5/11) | ownership | Bob sends PATCH request #4 to Alice's resource -> 404 | As expected: 2 assertion(s) held (9 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 6/11) | ownership | Bob sends DELETE request #5 to Alice's resource -> 404 | As expected: 2 assertion(s) held (9 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 7/11) | ownership | Bob sends PATCH request #6 to Alice's resource -> 404 | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 8/11) | ownership | Bob sends DELETE request #7 to Alice's resource -> 404 | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 9/11) | ownership | Bob sends GET request #8 to Alice's resource -> 404 | As expected: 2 assertion(s) held (8 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 10/11) | ownership | Bob sends PATCH request #9 to Alice's resource -> 404 | As expected: 2 assertion(s) held (9 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-01 (case 11/11) | ownership | Bob sends DELETE request #10 to Alice's resource -> 404 | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-02 | ownership | Bob cannot record a transaction on Alice's account or with Alice's category | As expected: 1 assertion(s) held (18 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-03 | ownership | Bob cannot move his own transaction onto Alice's account | As expected: 1 assertion(s) held (21 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-04 | ownership | Bob cannot create a budget on Alice's category | As expected: 1 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-05 | ownership | lists and dashboard never include Alice's data; filtering by her account id returns nothing | As expected: 10 assertion(s) held (407 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| OWN-06 | ownership | after all of Bob's attempts, Alice's data is unchanged | As expected: 3 assertion(s) held (31 ms) | ✅ PASS | `tests/integration/ownership.test.js` |
| USR-05 | profile deletion | requires the correct password | As expected: 2 assertion(s) held (35 ms) | ✅ PASS | `tests/integration/users.test.js` |
| PAGE-05 | page routing | no page contains inline scripts, inline event handlers or style attributes (CSP-compatible) | As expected: 21 assertion(s) held (49 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-07 | static assets | no directory listing and no access outside the frontend folder | As expected: 3 assertion(s) held (14 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| UNIT-27 | csvCell (one CSV field) | text that a spreadsheet would run as a formula gets a leading quote (CSV injection) | As expected: 8 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/csv.test.js` |
| E2E-08 | Real Chrome browser against the running server | XSS: HTML/script in a description is shown as text and NOT executed | As expected: window.__xss=None | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-22 | Real Chrome browser against the running server | Open redirect blocked: ?next=https://evil.example ends on /dashboard | As expected: http://localhost:3000/dashboard | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-24 | Real Chrome browser against the running server | No CSP violations on any page during the journey | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-27 | Real Chrome browser against the running server | desktop: no CSP violations on any page | As expected: [] | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-28 | Real Chrome browser against the running server | mobile: no CSP violations on any page | As expected: [] | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| RES-07 | Real Chrome browser against the running server | 10 failed logins: generic message each time; 11th: 'Too many requests' shown in the form | As expected: Too many requests. Please wait a few minutes and try again. | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-08 | Real Chrome browser against the running server | While limited, even the correct password is refused (attacker can't test guesses) | As expected: http://localhost:3000/login | ✅ PASS | `backend/tests/e2e/resilience_check.py` |

### Integration tests (79)

| ID | What is tested | Expected result | Actual result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| MISC-01 | misc | health endpoint reports database ok | As expected: 2 assertion(s) held (6 ms) | ✅ PASS | `tests/integration/auth.test.js` |
| MISC-03 | health | database unreachable -> 503 {status:"error"}; the driver error is logged, not sent | As expected: 4 assertion(s) held (136 ms) | ✅ PASS | `tests/integration/health.test.js` |
| MISC-04 | health | when the database answers again -> 200 {status:"ok", database:"ok"} | As expected: 2 assertion(s) held (5 ms) | ✅ PASS | `tests/integration/health.test.js` |
| LOG-01 | access log | a request answered inside nested routers is logged with its FULL path | As expected: 2 assertion(s) held (19 ms) | ✅ PASS | `tests/unit/requestLogger.test.js` |
| LOG-03 | access log | a request that ends in the error handler is logged with its full path and status | As expected: 1 assertion(s) held (21 ms) | ✅ PASS | `tests/unit/requestLogger.test.js` |
| DB-S27 | withTransaction | a database error inside the transaction undoes the earlier statements | As expected: 2 assertion(s) held (135 ms) | ✅ PASS | `tests/integration/withTransaction.test.js` |
| DB-S28 | withTransaction | an application error (thrown in JavaScript) after a successful INSERT also undoes it | As expected: 2 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/withTransaction.test.js` |
| DB-S29 | withTransaction | when nothing fails, every statement is committed | As expected: 1 assertion(s) held (4 ms) | ✅ PASS | `tests/integration/withTransaction.test.js` |
| MISC-05 | startup checks | a missing required variable, or a short SESSION_SECRET in production, stops the app at startup | As expected: 5 assertion(s) held (188 ms) | ✅ PASS | `tests/unit/startup.test.js` |
| MISC-06 | startup checks | an unreachable database makes server.js exit with code 1 before it listens on a port | As expected: 3 assertion(s) held (652 ms) | ✅ PASS | `tests/unit/startup.test.js` |
| DB-S19 | deletion behaviour | account with transactions cannot be deleted | As expected: 1 assertion(s) held (145 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S20 | deletion behaviour | category used by transactions cannot be deleted | As expected: 1 assertion(s) held (149 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S21 | deletion behaviour | deleting an unused category also deletes its budgets | As expected: 1 assertion(s) held (139 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S22 | deletion behaviour | deleting a user removes all their data but keeps audit rows (user_id set NULL) | As expected: 5 assertion(s) held (22 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S24 | misc | updated_at changes automatically on UPDATE | As expected: 1 assertion(s) held (141 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S25 | indexes and migrations | the indexes behind the main queries exist | As expected: 1 assertion(s) held (18 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| DB-S26 | indexes and migrations | running the migrations again applies nothing (safe on every deploy) | As expected: 2 assertion(s) held (117 ms) | ✅ PASS | `tests/integration/schema.test.js` |
| PAGE-01 | page routing | "/" sends anonymous visitors to /login and logged-in users to /dashboard | As expected: 2 assertion(s) held (192 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-02 (case 1/5) | page routing | /dashboard without a session -> 302 to /login?next=... | As expected: 2 assertion(s) held (4 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-02 (case 2/5) | page routing | /accounts without a session -> 302 to /login?next=... | As expected: 2 assertion(s) held (3 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-02 (case 3/5) | page routing | /transactions without a session -> 302 to /login?next=... | As expected: 2 assertion(s) held (3 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-02 (case 4/5) | page routing | /budgets without a session -> 302 to /login?next=... | As expected: 2 assertion(s) held (2 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-02 (case 5/5) | page routing | /profile without a session -> 302 to /login?next=... | As expected: 2 assertion(s) held (3 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-03 (case 1/5) | page routing | /dashboard with a session -> 200 HTML with the strict CSP | As expected: 5 assertion(s) held (22 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-03 (case 2/5) | page routing | /accounts with a session -> 200 HTML with the strict CSP | As expected: 5 assertion(s) held (19 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-03 (case 3/5) | page routing | /transactions with a session -> 200 HTML with the strict CSP | As expected: 5 assertion(s) held (18 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-03 (case 4/5) | page routing | /budgets with a session -> 200 HTML with the strict CSP | As expected: 5 assertion(s) held (18 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-03 (case 5/5) | page routing | /profile with a session -> 200 HTML with the strict CSP | As expected: 5 assertion(s) held (18 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-04 | page routing | logged-in users visiting /login or /register go to the dashboard | As expected: 2 assertion(s) held (23 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 1/7) | static assets | /vendor/bootstrap/css/bootstrap.min.css is served from our own origin | As expected: 3 assertion(s) held (6 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 2/7) | static assets | /vendor/bootstrap/js/bootstrap.bundle.min.js is served from our own origin | As expected: 3 assertion(s) held (7 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 3/7) | static assets | /vendor/chart.js/chart.umd.min.js is served from our own origin | As expected: 3 assertion(s) held (5 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 4/7) | static assets | /vendor/bootstrap-icons/bootstrap-icons.min.css is served from our own origin | As expected: 3 assertion(s) held (5 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 5/7) | static assets | /css/app.css is served from our own origin | As expected: 3 assertion(s) held (4 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 6/7) | static assets | /js/api.js is served from our own origin | As expected: 3 assertion(s) held (4 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-06 (case 7/7) | static assets | /assets/favicon.svg is served from our own origin | As expected: 3 assertion(s) held (5 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| PAGE-08 | static assets | an unknown page gets FinTrack's own 404 page (status 404, strict CSP, link home); /api keeps JSON | As expected: 8 assertion(s) held (10 ms) | ✅ PASS | `tests/integration/pages.test.js` |
| ARCH-01 | layering rule | controllers never touch the database (no config/db, repositories or pg) | As expected: 1 assertion(s) held (2 ms) | ✅ PASS | `tests/unit/architecture.test.js` |
| ARCH-02 | layering rule | services contain no HTTP code (no express, controllers or routes) | As expected: 1 assertion(s) held (2 ms) | ✅ PASS | `tests/unit/architecture.test.js` |
| ARCH-03 | layering rule | repositories only run SQL (no express, services or controllers) | As expected: 1 assertion(s) held (1 ms) | ✅ PASS | `tests/unit/architecture.test.js` |
| E2E-01 | Real Chrome browser against the running server | Anonymous visit to /dashboard redirects to login | As expected: http://localhost:3000/login?next=%2Fdashboard | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-02 | Real Chrome browser against the running server | Register: mismatched confirmation shows a field error, no request | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-03 | Real Chrome browser against the running server | Register: success logs in, lands on Accounts with a welcome toast | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-04 | Real Chrome browser against the running server | Accounts: empty state shown for a new user | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-34 | Real Chrome browser against the running server | No accounts yet: the transaction form shows 'You need an account first' and Save is disabled | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-05 | Real Chrome browser against the running server | Accounts: two accounts created and listed with balances | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-06 | Real Chrome browser against the running server | Accounts: duplicate name shows the server's 409 message in the form | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-07 | Real Chrome browser against the running server | Transactions: server validation errors shown next to amount and date | As expected: ['amount', 'occurredOn'] | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-07b | Real Chrome browser against the running server | New transaction preselects an account in the main currency (UZS) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-09 | Real Chrome browser against the running server | Transactions: income shown with +, expense with − | As expected: '10 Nov 2026\t\n<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>\n\tFood & groceries\tM… | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-10 | Real Chrome browser against the running server | Filter by type=expense returns 1 row and is kept in the URL | As expected: http://localhost:3000/transactions?type=expense | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-11 | Real Chrome browser against the running server | Filters survive a page reload | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-36 | Real Chrome browser against the running server | Export CSV downloads a .csv file with only the filtered rows (type=expense) | As expected: fintrack-transactions-2026-12-16.csv: ['Date,Type,Amount,Currency,Account,Category,Description', '2026-11-… | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-12 | Real Chrome browser against the running server | Invalid filter range (from > to) shows the API's validation message | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-13 | Real Chrome browser against the running server | Budget: 45,000 of 50,000 (90%) is shown as 'Almost used' | As expected: Almost used | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-14 | Real Chrome browser against the running server | Dashboard: KPI totals match the transactions entered | As expected: UZS 5,000,000.00 / UZS 45,000.00 / UZS 4,955,000.00 | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-15 | Real Chrome browser against the running server | Dashboard: both charts rendered (2 canvases) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-16 | Real Chrome browser against the running server | Dashboard: total balance in base currency, USD shown separately | As expected: UZS 5,955,000.00 / USD 200.00 | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-38 | Real Chrome browser against the running server | Leaving a page while it is still loading shows no 'Cannot reach the server' error (D-09) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-17 | Real Chrome browser against the running server | Profile: new category added | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-18 | Real Chrome browser against the running server | Profile: delete is disabled for a category in use | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-30 | Real Chrome browser against the running server | Delete confirmation: Cancel keeps the category (still there after reload) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-31 | Real Chrome browser against the running server | Delete confirmation: confirming deletes the category (gone after reload) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-19 | Real Chrome browser against the running server | Profile: password changed | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-32 | Real Chrome browser against the running server | Main currency now USD: the UZS budget is unchanged and the page does not say only USD counts | As expected: Spending limits for November 2026. Each budget counts only expenses in its own currency; new budgets use y… | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-33 | Real Chrome browser against the running server | Copying last month's UZS budget never creates a USD budget with the same number | As expected: No budgets for December 2026 yet. Add budget Copy last month's budgets | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-20 | Real Chrome browser against the running server | After logout, protected pages redirect to login | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-21 | Real Chrome browser against the running server | Old password rejected with a generic message | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-23 | Real Chrome browser against the running server | Expired session during use: redirected to login with ?next= | As expected: http://localhost:3000/login?next=%2Faccounts | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-25 | Real Chrome browser against the running server | Mobile (375px): navbar collapses into a working menu | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-26 | Real Chrome browser against the running server | Mobile (375px): no page scrolls sideways | As expected: [] | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-35 | Real Chrome browser against the running server | Phone width 320px: tables fit their box (amounts and Edit/Delete visible without sideways scrolling) | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| E2E-29 | Real Chrome browser against the running server | No JavaScript errors or console errors in any run | As expected | ✅ PASS | `backend/tests/e2e/browser_journey.py` |
| RES-01 | Real Chrome browser against the running server | Offline: list shows a clear error with a 'Try again' button (no blank page) | As expected: Cannot reach the server. Check your connection and try again. Try again | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-02 | Real Chrome browser against the running server | Back online: 'Try again' reloads the data | As expected | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-03 | Real Chrome browser against the running server | API 500: dashboard shows the server's safe message and a retry button | As expected | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-04 | Real Chrome browser against the running server | After the fault is removed, retry shows the dashboard | As expected | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-05 | Real Chrome browser against the running server | Slow API (answer held back): a loading spinner is shown, then the data | As expected: 1 request(s) held | ✅ PASS | `backend/tests/e2e/resilience_check.py` |
| RES-06 | Real Chrome browser against the running server | Save button is disabled while saving (prevents duplicate records) | As expected | ✅ PASS | `backend/tests/e2e/resilience_check.py` |

<!-- END GENERATED RESULTS -->

## 10. Earlier evidence

| Phase | Log | Environment |
|---|---|---|
| 2 Database | [phase2-schema-test-run.md](phase2-schema-test-run.md) | Cloud, PostgreSQL 16 / Node 22 |
| 3 API | [phase3-api-test-run.md](phase3-api-test-run.md) | Cloud |
| 4 Security | [phase4-test-run.md](phase4-test-run.md) | Cloud (includes the manual production-mode check now automated as SEC-P01…P04) |
| 5 Frontend | [phase5-frontend-test-run.md](phase5-frontend-test-run.md) + `phase5-screenshots/` | Cloud, Playwright Chromium |
| 6 Integration | [phase6-test-run.md](phase6-test-run.md), `resilience-results.json`, `accessibility-results.json` | Cloud |
| 7 Phase 7 run | `phase7-local/` (all JSON + 13 screenshots) | This PC, Chrome 158 (section 2) |
| Re-run after Phase 8 additions (section 9) | `hardening-local/` (Chrome; `firefox/`, `webkit/`; load test) and `hardening-live/backup-restore-check.txt` | This PC, 2026-12-16 |
