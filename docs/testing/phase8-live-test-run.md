# FinTrack — Phase 8 test run (deployment, live site)

**Live URL:** https://fintrack-pp4j.onrender.com · **Hosting:** Render free web service (Frankfurt) + Neon free
PostgreSQL 18.7 (AWS eu-central-1) — ADR-010, ADR-011 · **Dates:** 2026-11-28/29 · **Code:** commit `05d3bc8`
(before the 2026-11-29 history cleanup the same code was `06f9ab4`).

Every row cites a file in [`phase8-live/`](phase8-live/) or [`phase8-local/`](phase8-local/) that holds the real
output. Rows that depend on something not yet captured say **PENDING** or **NOT RUN** — nothing is filled in from
expectation. How the platform pieces fit together is explained in
[`docs/deployment/networking-evidence.md`](../deployment/networking-evidence.md).

## 1. Local checks of the deployment configuration

| Check | Result | Evidence |
|---|---|---|
| Full Jest suite (latest run) | **258/258** tests, 18/18 suites, success (run started 2026-11-29T10:41:36Z) | `phase8-local/jest-results.json` |
| New tests: CFG-06 (database certificate verified), CFG-07 (migrations refuse a pooled address), MISC-05 (missing/weak configuration stops the app), MISC-06 (unreachable database: exit code 1, no port opened) | all passed | same file |
| Mutation check | **11/11** mutants killed (new: M-07 secret in `render.yaml`, M-08 certificate check switched off, M-09 pooled address allowed, M-10 no exit on database failure, M-11 missing variable accepted — each caught by its test); every file restored | `phase8-local/mutation-checks.json` |
| After the history rewrite (2026-11-29) | Jest 256/256 again; the test-plan generator reproduced its document unchanged | console output (not stored) |

## 2. Live checks

| ID | What was checked | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| LIVE-01 | First deploy from the Blueprint | build with the pinned Node, migrations, server starts | Node 24.22.3 "via backend/package.json"; 103 packages, 0 vulnerabilities; 7 migrations applied; `listening on port 10000`; health checks 200 | ✅ PASS | `render-deploy-log.txt` |
| LIVE-02 | Health endpoint | 200 with database ok | `200 {"status":"ok","database":"ok",…}` | ✅ PASS | `http-checks.txt` §1 |
| LIVE-03 | Plain HTTP | redirect to HTTPS | `301`, `Location: https://…` (edge headers only) | ✅ PASS | `http-checks.txt` §2 |
| LIVE-04 | Security headers on HTTPS | HSTS, CSP with `upgrade-insecure-requests`, nosniff, frame options | all present | ✅ PASS | `http-checks.txt` §1 |
| LIVE-05 | TLS certificate of the site | valid, trusted, modern protocol | TLS 1.3; `CN=onrender.com`, SAN `*.onrender.com`; Google Trust Services WE1; valid to 2027-02-18; chain trusted | ✅ PASS | `http-checks.txt` §9b |
| LIVE-06 | DNS | name resolves | CNAME chain → Cloudflare, A 216.24.57.18 / .16 | ✅ PASS (informational) | `http-checks.txt` §10 |
| LIVE-07 | Page without a session | redirect to login | `302`, `location: /login` | ✅ PASS | `http-checks.txt` §3 |
| LIVE-08 | API without a session | 401 JSON | `401 UNAUTHENTICATED` | ✅ PASS | `http-checks.txt` §4 |
| LIVE-09 | Cross-site POST | 403 | `403 ORIGIN_NOT_ALLOWED` | ✅ PASS | `http-checks.txt` §5 |
| LIVE-10 | `trust proxy` behind Render's proxy | same-origin POST passes the CSRF check | `400 VALIDATION_ERROR` (not 403) | ✅ PASS | `http-checks.txt` §8 |
| LIVE-11 | Unknown page | the project's own 404 page | `404`, "Page not found · FinTrack" | ✅ PASS | `http-checks.txt` §6 |
| LIVE-12 | Static files from the own origin (strict CSP) | vendor files served locally, no CDN | chart.js `200`; a logged-in dashboard load requested only same-origin URLs (13 of 15 finished at capture time, 2 still loading) | ✅ PASS | `http-checks.txt` §7, `page-load-network.txt` |
| LIVE-13 | Database on Neon, from the app's own connection code | TLS, certificate verified, direct host, Frankfurt | PostgreSQL 18.7; `eu-central-1`; pooled: no; TLSv1.3; certificate verified: yes (Let's Encrypt YR2) | ✅ PASS | `neon-connection-check.txt` |
| LIVE-14 | Migrations + demo data on Neon | 7 migrations, demo seed | `7 migration(s) applied`; `Seeded demo@fintrack.test: 4 accounts, 178 transactions, 4 budgets` | ✅ PASS | `neon-setup-output.txt` |
| LIVE-15 | Live service switched to Neon | redeploy after the environment change, healthy | deploy "Environment updated by you"; `Database is up to date.`; health 200 | ✅ PASS | `render-neon-switch-log.txt` |
| LIVE-16 | Live site stores and reads users in the database it was switched to | an account created after the switch is read back later | the owner's own account, created 2026-11-28T18:54:34Z (switch live at 18:51 UTC), is returned by `/api/auth/me` on 2026-11-29 | ✅ PASS | `auth-browser-session.txt` |
| LIVE-17 | Redeploy with certificate verification (`rejectUnauthorized: true`) | connects to Neon, healthy | Auto-Deploy 32.4 s; `Database is up to date.`; health 200; again 32.3 s for `05d3bc8` | ✅ PASS | `render-neon-switch-log.txt` |
| LIVE-18 | Session cookie on HTTPS | `fintrack.sid` marked `Secure`, `HttpOnly`, `SameSite=Lax` | — (JavaScript and the browser extension cannot see these attributes; needs Chrome DevTools → Application → Cookies, by the owner) | ⏳ PENDING | — |
| LIVE-19 | Authenticated requests with the session cookie | protected page and API answer 200 | owner's Chrome session: `GET /dashboard` 200 (302 without a session), `GET /api/auth/me` 200 with the security headers | ✅ PASS | `auth-browser-session.txt` |
| LIVE-20 | Logout ends the session on the server | logout 204, the old cookie → 401 | not run on the live site: the old cookie cannot be read from the browser (HttpOnly), and the capture script needs the demo password; the same behaviour is covered locally by AUTH-15 | ➖ NOT RUN (live) | test plan, AUTH-15 |
| LIVE-21 | Graceful shutdown on Render (WS-04) | when an instance is replaced it logs `SIGTERM received: closing HTTP server and database pool...` | before the change: no such line in 2 days (8 instance starts); after the start command became `… && exec node server.js` (commit `4fdf6f9`): `[rwckv] SIGTERM received: closing HTTP server and database pool...` 4 s after the new instance was listening | ✅ PASS | `graceful-shutdown-log.txt` |

## 3. Not run (and why)

| Item | Why not |
|---|---|
| Full browser journey (`tests/e2e/browser_journey.py`) against the live URL | It registers users and types passwords on the live site; not run. |
| Load / performance testing | Out of scope; no performance claims are made. |
| Screen-reader check (MAN-X1) | Needs a person (see the test plan §8). |

## 4. Observations (not defects)


- **Blueprint sync:** after the push that removed the Render database from `render.yaml`, the service redeployed
  through its own Auto-Deploy, but no Blueprint sync was recorded although *Auto Sync* was "Yes"; the unused Render
  database `fintrack-db` is still listed (it expires ~2026-12-28). A later push that changed the start command (`4fdf6f9`, 2026-11-29) did produce a sync listing only that change, so the earlier push most likely had nothing a sync could apply (removing a resource does not delete it; `sync: false` values are ignored).
- The project owner's own account, registered on 2026-11-28 while the Render database was in use, does not exist in
  the Neon database (expected after the move; the demo account was seeded instead).
