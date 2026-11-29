# FinTrack — Deployment guide (Render + Neon, Phase 8)

FinTrack's web service runs on **Render**, a managed platform (ADR-010): Render builds the code from GitHub, runs
it and terminates HTTPS in front of it. The **database runs on Neon**, a managed PostgreSQL provider (ADR-011),
because Render's free database is deleted 30 days after it is created. The Render side is described in
[`render.yaml`](../../render.yaml) (a *Blueprint*), so it can be reviewed in Git and re-created in minutes.

> Facts about the providers' free plans below were read from their own documentation — Render on **2026-11-27/28**
> (render.com/docs/free, /blueprint-spec, /infrastructure-as-code, /deploys, /node-version, /health-checks,
> /web-services), Neon on **2026-11-28** (neon.com/pricing, /docs/introduction/plans, /docs/connect/connect-securely,
> /docs/connect/connection-pooling, /docs/introduction/scale-to-zero, /docs/introduction/regions). Re-check them
> before relying on them later — plans change.

## 1. What runs where

```
Browser ──HTTPS──▶ Render edge (TLS termination, proxy) ──HTTP──▶ fintrack (Node web service, free, Frankfurt)
                                                                   │  public internet, TLS — certificate verified
                                                                   ▼
                                                 Neon project "fintrack" (PostgreSQL 18, free, AWS Frankfurt)
```

| Resource / setting | Value | Why |
|---|---|---|
| Web service `fintrack` | `plan: free`, `region: frankfurt`, `runtime: node` | One service serves API **and** pages → same origin, no CORS (ADR-001) |
| Build | `cd backend && npm ci --omit=dev` | Exact versions from `package-lock.json`; no test tools in production |
| Start | `cd backend && npm run migrate && exec node server.js` | Free services have **no pre-deploy command**; migrations are safe to repeat (DB-S26) and locked against parallel runs. `exec` makes Node replace the shell, so the SIGTERM Render sends before stopping an instance reaches the shutdown handler in `server.js` |
| Health check | `/api/health` | Render routes traffic only to an instance that answers 2xx/3xx within 5 s; our endpoint also checks the database (503 when it is down) |
| Node.js | `engines.node: ">=24 <25"` in `backend/package.json` | Render picks the version from `engines` when no `NODE_VERSION`/`.node-version` exists |
| Database | Neon free plan, PostgreSQL 18, AWS Europe Central 1 (Frankfurt) | Does not expire; same city as the web service (ADR-011) |
| `NODE_ENV` | `production` | Turns on `trust proxy`, Secure cookie, HSTS, JSON access log |
| `DATABASE_URL` | `sync: false` — Neon's **direct** connection string, pasted once in the Render dashboard | Contains the database password → never in Git (CFG-01). Direct, not pooled: the migration lock needs one real connection (CFG-07) |
| `DATABASE_SSL` | `true` | Encrypt **and verify** the database certificate (CFG-06) |
| `SESSION_SECRET` | `generateValue: true` | Render generates a random 256-bit value; it never appears in Git |

Render sets `PORT` (default **10000**); `server.js` listens on `process.env.PORT`.

## 2. Create the database on Neon

1. Open <https://console.neon.tech> → sign up (e.g. *Continue with GitHub*). The Free plan needs no card — if a
   card is ever requested, stop: that is not the plan we chose.
2. **Create project:** name `fintrack`, Postgres version **18**, cloud **AWS**, region **Europe Central 1 (Frankfurt)**.
3. Project dashboard → **Connect** → make sure **Connection pooling is OFF** (the host name must **not** contain
   `-pooler`) → copy the connection string. It looks like
   `postgresql://neondb_owner:••••@ep-…​.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require`.
   It contains the password: paste it only into your own terminal (§3) and the Render dashboard (§4) — never into
   a file or a commit.

## 3. Create the tables and the demo account (from your PC)

Run from `backend/`; both values are typed into prompts, so they are not saved in the PowerShell history:

```powershell
cd C:\Users\User\Projects\fintrack\backend
$env:DATABASE_URL = Read-Host "Paste Neon's DIRECT connection string"
$env:DATABASE_SSL = "true"; $env:NODE_ENV = "production"; $env:ALLOW_PRODUCTION_SEED = "true"
$env:SEED_DEMO_PASSWORD = Read-Host "Password for the live demo account"
npm run migrate
npm run seed
Remove-Item Env:DATABASE_URL, Env:DATABASE_SSL, Env:NODE_ENV, Env:ALLOW_PRODUCTION_SEED, Env:SEED_DEMO_PASSWORD
```

`migrate` refuses a `-pooler` address; `seed.js` refuses to run in production unless `ALLOW_PRODUCTION_SEED=true`
is set on purpose. Re-seeding replaces only the demo user's data, and anyone logged in as the demo user is simply
sent to the login page once (defect D-03 fix). Running `migrate` again later is harmless ("Database is up to date").

## 4. Deploy on Render

**First deploy (done 2026-11-28, with a Render database):** GitHub `Michael23J/fintrack` → Render
**New → Blueprint** → *Apply*. The service URL is <https://fintrack-pp4j.onrender.com>.

**Switching that service to Neon — the order matters:**

1. Render dashboard → service **fintrack** → **Environment** → `DATABASE_URL` → replace the value with Neon's
   direct connection string → save, and let Render deploy (the dashboard shows which save options it offers).
   The code that is already running connects to Neon without changes: the URL's `sslmode=require` switches on TLS.
2. Only **then** push the commit with the new `render.yaml` (no `databases:` section, `DATABASE_URL: sync: false`)
   and the new TLS setting. Render's docs say a Blueprint update *ignores* `sync: false` variables, so the value
   from step 1 stays. *Observed on 2026-11-28 (commit `06f9ab4`, now `05d3bc8`):* the push redeployed the service (trigger
   "Auto-Deploy") and `DATABASE_URL` kept the Neon value, but no new entry appeared in the Blueprint's *Syncs*
   list although *Auto Sync* was "Yes" — the Blueprint page still listed `fintrack-db`
   (`docs/testing/phase8-live/render-neon-switch-log.txt`). A later push that changed the start command (`4fdf6f9`) did
   produce a sync listing only that change, so the earlier one most likely had nothing to apply.
   *Why this order:* the new code verifies the database certificate. Render's internal database uses self-signed
   certificates, so the new code could not connect to it — if the push came first, that deploy would fail its
   health check and Render would keep the previous version running until step 1 is done.
3. Check: the deploy log shows `Database is up to date.` (the tables already exist) and
   `FinTrack (production) listening on port 10000`; `https://fintrack-pp4j.onrender.com/api/health` →
   `{"status":"ok","database":"ok",…}`; Neon's dashboard shows the compute as active while the site is used.
4. The old Render database `fintrack-db` is then unused. Removing it from `render.yaml` does **not** delete it
   (Render docs); it expires on its own (~2026-12-28), or delete it in the dashboard.

## 5. Living with the free plans

| Fact (provider docs) | What it means for FinTrack |
|---|---|
| Render: a free web service **spins down after 15 minutes** without traffic; waking up takes **about a minute** | Open the site a minute before a demo. The first request after a pause is slow — not a performance problem of the app. |
| Render: 750 free instance hours per workspace per month | Enough for one service running all month. |
| Render: no SSH/shell; files written at runtime are lost on restart/redeploy | Nothing is stored on disk: sessions and data are in PostgreSQL (ADR-002). |
| When a deploy replaces an instance, the old one receives SIGTERM (seen in the live logs) | The start command ends with `exec node server.js`, so Node itself receives the signal and `server.js` closes the HTTP server and the database pool (`docs/testing/phase8-live/graceful-shutdown-log.txt`). |
| Neon Free is permanent, no card; 1 GB storage per project | Our demo data is far below 1 GB. |
| Neon: the compute **scales to zero after 5 minutes** idle (fixed on Free) and resumes "within a few hundred milliseconds" | While the Render service is awake, its health check keeps the database awake; both sleep when nobody uses the site. |
| Neon: 100 CU-hours per project per month (≈ 400 h at 0.25 CU); above that the compute is suspended until the next month | Check *Usage* on Neon's dashboard now and then. |
| Neon Free: restore window up to 6 hours, 1 manual snapshot, no scheduled backups | Not a backup strategy; the migrations + seed can rebuild the demo in minutes (§3). |

A deploy runs build → start → health check, and traffic switches to the new instance only after it passes the
health check. Whether every push to `main` deploys automatically is shown by the service's *Auto-Deploy* setting and
the Blueprint's *Auto Sync* setting — confirm both on the live service.

## 6. Honest limitations

- **The database is outside Render's private network.** Traffic between Render and Neon crosses the public internet;
  it is encrypted and the server certificate is verified (CFG-06), but the extra network hop adds latency — measure
  it, don't assume it.
- **No channel binding.** Neon's URL asks for `channel_binding=require`, but pg 8.23 does not read that parameter,
  so the database login is SCRAM-SHA-256 without channel binding (still no password in clear, inside verified TLS).
- **pg-version dependency.** pg 8 treats `sslmode=require` as `verify-full` and prints a one-time
  `SECURITY WARNING` about it in the log. pg 9 will make `require` mean "encrypt only"; CFG-06 fails if that happens,
  and the fix is to change the URL to `sslmode=verify-full` (Neon's own recommendation).
- **Rate limits are per instance and in memory**: a restart or spin-down resets them.
- **Cold starts**: about a minute on Render after 15 minutes idle, plus Neon's resume time.
- **No real backups** on the free plans — not suitable for real users' money records.
- Everything in this guide about how Render and Neon behave must be confirmed on the live site; results go to
  [`docs/testing/phase8-live-test-run.md`](../testing/phase8-live-test-run.md) — only real observations.
