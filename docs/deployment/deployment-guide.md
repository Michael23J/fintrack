# FinTrack — Deployment guide (Render, Phase 8)

FinTrack runs on **Render**, a managed platform (ADR-010): Render builds the code from GitHub, runs it,
terminates HTTPS in front of it and hosts the PostgreSQL database. The whole setup is described in
[`render.yaml`](../../render.yaml) (a *Blueprint*), so it can be reviewed in Git and re-created in minutes.

> Facts about Render's free plan below were read from Render's own documentation on **2026-11-27**
> (render.com/docs/free, /blueprint-spec, /deploys, /node-version, /postgresql-creating-connecting,
> /health-checks, /web-services). Re-check them before relying on them later — plans change.

## 1. What gets created

```
Browser ──HTTPS──▶ Render edge (TLS termination, proxy) ──HTTP──▶ fintrack (Node web service, free)
                                                                   │  private network, TLS (self-signed)
                                                                   ▼
                                                            fintrack-db (PostgreSQL 18, free)
```

| Resource | Setting | Why |
|---|---|---|
| Web service `fintrack` | `plan: free`, `region: frankfurt`, `runtime: node` | One service serves API **and** pages → same origin, no CORS (ADR-001) |
| Build | `cd backend && npm ci --omit=dev` | Exact versions from `package-lock.json`; no test tools in production |
| Start | `cd backend && npm run migrate && npm start` | Free services have **no pre-deploy command**; migrations are safe to repeat (DB-S26) and locked against parallel runs |
| Health check | `/api/health` | Render routes traffic only to an instance that answers 2xx/3xx within 5 s; our endpoint also checks the database (503 when it is down) |
| Node.js | `engines.node: ">=24 <25"` in `backend/package.json` | Render picks the version from `engines` when no `NODE_VERSION`/`.node-version` exists |
| Database `fintrack-db` | `plan: free`, same region, PostgreSQL 18 | Same region → the app uses the **internal** address, not the public internet |
| `NODE_ENV` | `production` | Turns on `trust proxy`, Secure cookie, HSTS, JSON access log |
| `DATABASE_URL` | from the database (`connectionString`) | Never typed or committed |
| `DATABASE_SSL` | `true` | Encrypts app ↔ database traffic (see §5 for the certificate limitation) |
| `SESSION_SECRET` | `generateValue: true` | Render generates a random 256-bit value; it never appears in Git |

Render sets `PORT` (default **10000**); `server.js` listens on `process.env.PORT`.

## 2. Deploy (Michael does these steps — the account is his)

1. Push the code to GitHub (`Michael23J/fintrack`, private) — `render.yaml` must be on `main`.
2. Open <https://render.com> → **Sign up with GitHub** (this creates your Render account; Render asks
   for permission to read your repositories — grant it only for `fintrack` if it offers the choice).
3. Dashboard → **New → Blueprint** → choose the `fintrack` repository → Render reads `render.yaml` and
   shows *fintrack-db* and *fintrack* → check that both say **Free** → **Apply**.
4. Wait for the first deploy. In the service's **Logs** you should see, in this order:
   `N migration(s) applied` → `FinTrack (production) listening on port 10000`. The service URL looks like
   `https://fintrack-xxxx.onrender.com` (the exact name is shown on the service page).
5. Open `https://<your-url>/api/health` → `{"status":"ok","database":"ok",…}`.

## 3. Put demo data into the live database (optional)

Free services have **no shell**, so the seed runs **from your PC** against the database's **External URL**
(Render dashboard → *fintrack-db* → *Connect* → *External Database URL*). That URL contains the database
password: paste it only into your own terminal, never into a file or a chat.

```powershell
cd C:\Users\User\Projects\fintrack\backend
$env:DATABASE_URL = Read-Host "Paste the External Database URL"
$env:DATABASE_SSL = "true"; $env:NODE_ENV = "production"; $env:ALLOW_PRODUCTION_SEED = "true"
$env:SEED_DEMO_PASSWORD = Read-Host "Password for the live demo account"
npm run seed
Remove-Item Env:DATABASE_URL, Env:DATABASE_SSL, Env:NODE_ENV, Env:ALLOW_PRODUCTION_SEED, Env:SEED_DEMO_PASSWORD
```

External connections to Render Postgres are always TLS-encrypted; `seed.js` refuses to run in production
unless `ALLOW_PRODUCTION_SEED=true` is set on purpose. Re-seeding replaces only the demo user's data, and
anyone logged in as the demo user is simply sent to the login page once (defect D-03 fix).

## 4. Living with the free plan

| Fact (Render docs) | What it means for FinTrack |
|---|---|
| A free web service **spins down after 15 minutes** without traffic; waking up takes **about a minute** | Open the site a minute before a demo. The first request after a pause is slow — not a performance problem of the app. |
| 750 free instance hours per workspace per month | Enough for one service running all month. |
| No SSH/shell, files written at runtime are lost on restart/redeploy | Nothing is stored on disk: sessions and data are in PostgreSQL (ADR-002). |
| Free Postgres: **1 GB**, **expires 30 days after creation**, 14-day grace, then **deleted**; **no backups** | Plan the creation date around the submission/demo. To start again: delete the old database, create a new free one from the Blueprint (the exact button is in the dashboard's Blueprint page — not verified yet), redeploy so the start command migrates it, then re-seed (§3). |
| Only one free database per workspace | Delete the expired one before creating a new one. |
| Render may restart free services/databases at any time | `server.js` closes the HTTP server and the pool on SIGTERM (graceful shutdown). |

A deploy runs build → start → health check, and traffic switches to the new instance only after it passes the
health check. Whether every push to `main` deploys automatically is shown by the service's *Auto-Deploy*
setting — confirm it on the live service.

## 5. Honest limitations

- **Database certificate not verified.** Render's internal connections use self-signed certificates and do
  not support `verify-ca`/`verify-full`, so `ssl.rejectUnauthorized` is `false`: traffic is encrypted, but
  the database server's identity is not proven by a certificate. It never leaves Render's private network.
- **Rate limits are per instance and in memory**: a restart or spin-down resets them.
- **Cold starts**: about a minute after 15 minutes idle (free plan).
- **No backups and a 30-day database** on the free plan — not suitable for real users' money records.
- Everything in this guide about how Render behaves must be confirmed on the live site; results go to
  [`docs/testing/phase8-live-test-run.md`](../testing/phase8-live-test-run.md) — only real observations.
