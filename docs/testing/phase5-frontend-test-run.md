# Phase 5 test run — frontend

Executed: 2026-11-24T20:55:43.475000Z (Jest) and the same session (browser). Local cloud workspace: Node 22, PostgreSQL 16.15, headless Google Chrome via Playwright for Python.

**Backend suite (Jest + Supertest): 163 passed, 0 failed (of 163).** New this phase: `tests/integration/pages.test.js` (page routing, CSP-compatible HTML, static assets).

**Browser journey (`backend/tests/e2e/browser_journey.py`): 30 passed, 0 failed (of 30).**

A real Chrome browser registers a new user, creates accounts, records transactions (one containing an XSS payload), filters, sets a budget, checks the dashboard maths, changes the password, logs out/in, tests the open-redirect guard and session expiry, then screenshots every page at 1366 px and 375 px using the seeded demo user.

| Result | ID | Check | Observed |
|---|---|---|---|
| PASS | E2E-01 | Anonymous visit to /dashboard redirects to login | http://localhost:3997/login?next=%2Fdashboard |
| PASS | E2E-02 | Register: mismatched confirmation shows a field error, no request |  |
| PASS | E2E-03 | Register: success logs in, lands on Accounts with a welcome toast |  |
| PASS | E2E-04 | Accounts: empty state shown for a new user |  |
| PASS | E2E-05 | Accounts: two accounts created and listed with balances |  |
| PASS | E2E-06 | Accounts: duplicate name shows the server's 409 message in the form |  |
| PASS | E2E-07 | Transactions: server validation errors shown next to amount and date | ['amount', 'occurredOn'] |
| PASS | E2E-07b | New transaction preselects an account in the main currency (UZS) |  |
| PASS | E2E-08 | XSS: HTML/script in a description is shown as text and NOT executed | window.__xss=None |
| PASS | E2E-09 | Transactions: income shown with +, expense with − | '10 Nov 2026\t\n<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>\n\tFood & groceries\tMain card\t−… |
| PASS | E2E-10 | Filter by type=expense returns 1 row and is kept in the URL | http://localhost:3997/transactions?type=expense |
| PASS | E2E-11 | Filters survive a page reload |  |
| PASS | E2E-12 | Invalid filter range (from > to) shows the API's validation message |  |
| PASS | E2E-13 | Budget: 45,000 of 50,000 (90%) is shown as 'Almost used' |  Almost used |
| PASS | E2E-14 | Dashboard: KPI totals match the transactions entered | UZS 5,000,000.00 / UZS 45,000.00 / UZS 4,955,000.00 |
| PASS | E2E-15 | Dashboard: both charts rendered (2 canvases) |  |
| PASS | E2E-16 | Dashboard: total balance in base currency, USD shown separately | UZS 5,955,000.00 / USD 200.00 |
| PASS | E2E-17 | Profile: new category added |  |
| PASS | E2E-18 | Profile: delete is disabled for a category in use |  |
| PASS | E2E-19 | Profile: password changed |  |
| PASS | E2E-20 | After logout, protected pages redirect to login |  |
| PASS | E2E-21 | Old password rejected with a generic message |  |
| PASS | E2E-22 | Open redirect blocked: ?next=https://evil.example ends on /dashboard | http://localhost:3997/dashboard |
| PASS | E2E-23 | Expired session during use: redirected to login with ?next= | http://localhost:3997/login?next=%2Faccounts |
| PASS | E2E-24 | No CSP violations on any page during the journey |  |
| PASS | E2E-27 | desktop: no CSP violations on any page | [] |
| PASS | E2E-25 | Mobile (375px): navbar collapses into a working menu |  |
| PASS | E2E-26 | Mobile (375px): no page scrolls sideways | [] |
| PASS | E2E-28 | mobile: no CSP violations on any page | [] |
| PASS | E2E-29 | No JavaScript errors or console errors in any run |  |

## Page tests added to the Jest suite

| Result | Test |
|---|---|
| PASS | page routing › PAGE-01 "/" sends anonymous visitors to /login and logged-in users to /dashboard |
| PASS | page routing › PAGE-02 /dashboard without a session -> 302 to /login?next=... |
| PASS | page routing › PAGE-02 /accounts without a session -> 302 to /login?next=... |
| PASS | page routing › PAGE-02 /transactions without a session -> 302 to /login?next=... |
| PASS | page routing › PAGE-02 /budgets without a session -> 302 to /login?next=... |
| PASS | page routing › PAGE-02 /profile without a session -> 302 to /login?next=... |
| PASS | page routing › PAGE-03 /dashboard with a session -> 200 HTML with the strict CSP |
| PASS | page routing › PAGE-03 /accounts with a session -> 200 HTML with the strict CSP |
| PASS | page routing › PAGE-03 /transactions with a session -> 200 HTML with the strict CSP |
| PASS | page routing › PAGE-03 /budgets with a session -> 200 HTML with the strict CSP |
| PASS | page routing › PAGE-03 /profile with a session -> 200 HTML with the strict CSP |
| PASS | page routing › PAGE-04 logged-in users visiting /login or /register go to the dashboard |
| PASS | page routing › PAGE-05 no page contains inline scripts, inline event handlers or style attributes (CSP-compatible) |
| PASS | static assets › PAGE-06 /vendor/bootstrap/css/bootstrap.min.css is served from our own origin |
| PASS | static assets › PAGE-06 /vendor/bootstrap/js/bootstrap.bundle.min.js is served from our own origin |
| PASS | static assets › PAGE-06 /vendor/chart.js/chart.umd.min.js is served from our own origin |
| PASS | static assets › PAGE-06 /vendor/bootstrap-icons/bootstrap-icons.min.css is served from our own origin |
| PASS | static assets › PAGE-06 /css/app.css is served from our own origin |
| PASS | static assets › PAGE-06 /js/api.js is served from our own origin |
| PASS | static assets › PAGE-06 /assets/favicon.svg is served from our own origin |
| PASS | static assets › PAGE-07 no directory listing and no access outside the frontend folder |

## Defects found by the browser tests and fixed

| # | Found by | Problem | Fix | Retest |
|---|---|---|---|---|
| D-06 | First server start | Server crashed: `require.resolve('chart.js/package.json')` is blocked by Chart.js's `exports` field | Vendor folders located directly under `node_modules` | Server starts; PAGE-06 |
| D-07 | Screenshot review | Cards/tables/modals had the grey page background (Bootstrap's `--bs-body-bg` was overridden) | Page colour set on `body` only | Visual check |
| D-08 | E2E-09 investigation | New-transaction form preselected the first account alphabetically (a USD account), so UZS amounts could silently be recorded in dollars | Preselect an account in the user's main currency | E2E-07b |
| D-09 | E2E-26 (375 px) | Pages scrolled sideways: visually-hidden table `<caption>` (absolutely positioned) escaped `.table-responsive` | `.table-responsive { position: relative }` | E2E-26 |
| D-10 | E2E-26 (375 px) | Long KPI amounts overflowed two-per-row cards on the dashboard | One KPI per row below 576 px | E2E-26 |
| D-11 | Screenshot review (375 px) | Transaction rows very tall; amount and buttons pushed out of view; filters filled the first screen | Category as title when no description; actions in a "⋯" menu on phones; filters collapsible | Screenshots, E2E-26 |

## Test-script defects (not app defects)

- `Intl.NumberFormat` inserts a non-breaking space after the currency code; text comparisons now normalise it.
- A browser `<input type="date">` cannot hold `2026-02-30`; E2E-07 uses `1999-12-31` (valid format, rejected by the API).
- Bootstrap toggle buttons are clicked via their label.
- Playwright's `wait_for_function` evaluates a string, which **our CSP blocks** (`unsafe-eval` not allowed) — itself evidence that the CSP is enforced. Replaced by `expect(...).to_have_count()`.
- Chrome logs every 4xx response as a console error; the journey triggers 400/401/409 on purpose, so those log lines are excluded from E2E-29 (all other console errors still fail it).
- E2E-24 originally inspected CSP violations only on the last page visited; it now collects them from every page (weakness found by the mutation run below).
- During repeated runs the long-running dev server returned `429 RATE_LIMITED` on registration (10 per hour per IP) — the limiter working as designed; the server was restarted between runs, which resets the in-memory counter (the limitation documented in Phase 4).

## Check that the browser tests can fail (mutation, 2026-11-25)

Transaction titles rendered with `innerHTML` instead of `textContent`:
**27 passed, 3 failed** — E2E-08 (payload rendered as HTML instead of text), E2E-24 (CSP violation recorded), E2E-29 (console error).
Even with this bug, `window.__xss` stayed unset: the injected `onerror` handler was **blocked by the CSP**. Two independent layers (safe DOM insertion + CSP) each stopped the attack. Restored → 30/30.

## Not tested / limitations of this evidence

- Only Chromium was used (no Firefox/Safari run).
- Accessibility was checked by structure (labels, `aria-*`, keyboard-reachable controls, table alternatives for charts), **not** by a screen-reader session or an automated WCAG audit tool.
- Run in a separate (cloud) development environment, not yet on the final development PC or on Render.
- Screenshots in `phase5-screenshots/` are from the seeded demo user (synthetic data).
