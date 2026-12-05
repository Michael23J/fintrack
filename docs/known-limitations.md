# FinTrack — Known limitations

One place for what FinTrack does **not** do, what was **not** tested, and what the hosting set-up cannot
guarantee. Each item links to where it is explained in detail. Status as of 2026-12-05.

## 1. Product scope

| Limitation | Why / detail | Source |
|---|---|---|
| Not a bank, wallet or payment system; no connection to banks; no financial advice | FinTrack only records what the user types in | [Product specification §2](architecture/02-product-specification.md) |
| No currency conversion | Totals are grouped per currency and never added across currencies; budgets count only expenses in the user's main currency | [ADR-007](architecture/04-decision-log.md) |
| No transfers between a user's own accounts | Not required by the specification (future work, FR-16) | [RTM](architecture/01-requirements-traceability-matrix.md) |
| No CSV export | Optional ("Could") requirement FR-17, not implemented | [RTM](architecture/01-requirements-traceability-matrix.md) |
| Amounts always have 2 decimal places | Stored as `NUMERIC(14,2)` for every currency | [Database design](architecture/06-database-design.md) |
| The server's default "current month" is calculated in UTC | The pages send the browser's local month (`?month=`), so the dashboard and budgets follow the user's own date. Only an API request without `month` gets the UTC month: Tashkent is UTC+5, so between 00:00 and 05:00 local time on the 1st that default is still the previous month. The "at most one year ahead" date check also uses the UTC date | [Test plan §7](testing/test-plan-and-results.md) |

## 2. Security and sessions

| Limitation | Why / detail | Source |
|---|---|---|
| Rate limits are kept in memory | A restart or a free-plan spin-down resets the counters; several instances would not share them | [Test plan §7](testing/test-plan-and-results.md), [Deployment guide §6](deployment/deployment-guide.md) |
| Database login without channel binding | Neon's URL asks for `channel_binding=require`, but pg 8.23 does not read it; the login is SCRAM-SHA-256 inside a TLS connection whose certificate is verified | [ADR-011](architecture/04-decision-log.md) |
| TLS settings depend on the pg major version | pg 8 treats `sslmode=require` as full verification and logs a one-time warning; pg 9 will not — test CFG-06 fails if an upgrade weakens it | [Deployment guide §6](deployment/deployment-guide.md) |
| Dependency vulnerabilities are checked by hand | `npm audit --omit=dev` (0 vulnerabilities in the production dependencies at the last check); no automated scanning | [Test plan §7](testing/test-plan-and-results.md) |

## 3. Hosting (free plans)

| Limitation | Why / detail | Source |
|---|---|---|
| Cold starts | The Render web service sleeps after 15 minutes without traffic; the next request takes about a minute. The Neon database sleeps after 5 minutes idle | [Deployment guide §5](deployment/deployment-guide.md) |
| No real backups | Neon Free: restore window up to 6 hours, one manual snapshot, no scheduled backups — not suitable for real users' money records | [Deployment guide §5](deployment/deployment-guide.md) |
| Monthly compute allowance | Neon Free: 100 CU-hours per project per month; when used up, the database is suspended until the next month | [Deployment guide §5](deployment/deployment-guide.md) |
| Database traffic crosses the public internet | Render (Frankfurt) → Neon (AWS Frankfurt) over TLS with a verified certificate, not a private network | [ADR-011](architecture/04-decision-log.md) |
| Unused Render database still listed | Removing it from `render.yaml` does not delete it; it stays in the Blueprint until it expires or is deleted | [Phase 8 test run §4](testing/phase8-live-test-run.md) |

## 4. Testing

| Not tested | Why | Source |
|---|---|---|
| Screen readers | Needs a person; axe checks rules automatically, not whether the page makes sense when read aloud | [Test plan §7](testing/test-plan-and-results.md) |
| Firefox, Safari, real phones | Only Chrome (and Edge for one check) on Windows; "mobile" = a 375 px Chrome viewport | [Test plan §7](testing/test-plan-and-results.md) |
| Load, performance, concurrency | No target was defined; FinTrack makes no speed or scalability claims | [Test plan §7](testing/test-plan-and-results.md) |
| Session expiry in real time (2 h idle) | Simulated by deleting the session | [Test plan §7](testing/test-plan-and-results.md) |
| Manual checklist by a human | The checklist walkthrough was done by an AI assistant in a browser, not by a human tester | [Test plan §8](testing/test-plan-and-results.md) |
| Scripted browser journey on the live site | Not run on the live URL (it registers users and types passwords there); run locally only | [Phase 8 test run §3](testing/phase8-live-test-run.md) |
