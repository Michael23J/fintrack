# FinTrack — Networking and hosting, shown on the live site (Phase 8)

Every value below was captured from the live deployment **https://fintrack-pp4j.onrender.com** on 2026-11-28/29.
The raw evidence is in [`docs/testing/phase8-live/`](../testing/phase8-live/); the test log that checks each item is
[`docs/testing/phase8-live-test-run.md`](../testing/phase8-live-test-run.md). Where something could not be observed,
this document says so instead of guessing.

## 1. The path of one request

```
Browser ── DNS lookup ──▶ 216.24.57.16 / .18 (Cloudflare, in front of Render)
   │
   └─ HTTPS :443 (TLS 1.3) ──▶ edge: "Server: cloudflare", CF-RAY …-WAW, x-render-origin-server: Render
                                  │  (this hop is not visible from outside)
                                  ▼
                       fintrack Node process — plain HTTP on PORT 10000 (Render, Frankfurt)
                                  │  X-Forwarded-Proto: https  →  app.set('trust proxy', 1)
                                  ▼
                       Neon PostgreSQL 18.7 (AWS eu-central-1) — TLS 1.3, certificate verified
```

## 2. DNS resolution (NET-03)

`nslookup fintrack-pp4j.onrender.com` on the development PC (`phase8-live/http-checks.txt` §10):

| Step | Name | Record |
|---|---|---|
| 1 | `fintrack-pp4j.onrender.com` | alias (CNAME) of the next name |
| 2 | `gcp-us-west1-1.origin.onrender.com` | alias (CNAME) of the next name |
| 3 | `gcp-us-west1-1.origin.onrender.com.cdn.cloudflare.net` | A records **216.24.57.18** and **216.24.57.16** |

The service's own hostname is only a label: two CNAME steps hand the name to Render's routing layer and then to
Cloudflare, which answers with two IPv4 addresses (two addresses → the client can fall back if one fails). The
label `gcp-us-west1-1` is Render's internal naming; the dashboard shows the service region as Frankfurt. What the
label means inside Render is not documented in the sources used here.

## 3. IP addresses and ports (NET-04)

| Who connects | Address : port | Evidence |
|---|---|---|
| Browser → edge | 216.24.57.16/.18 : **443** (HTTPS) and : 80 (HTTP, only to be redirected) | DNS above; `http-checks.txt` §1–2 |
| Edge → app | the Node process listens on **PORT = 10000**, chosen by Render | deploy log: `FinTrack (production) listening on port 10000` |
| App → database | Neon endpoint in `eu-central-1` : 5432 (PostgreSQL), direct (not pooled) host | `neon-connection-check.txt` |

`server.js` binds to `process.env.PORT`, so the same code listens on 3000 locally and on 10000 on Render. Nobody on
the internet connects to port 10000 directly — only Render's proxy does.

## 4. HTTP vs HTTPS and TLS (NET-02)

- **Plain HTTP is redirected:** `GET http://…/api/health` → `301 Moved Permanently`, `Location: https://…`. The
  response carries only edge headers (`Server: cloudflare`) and none of the app's security headers, so the redirect
  happens at the edge before the request reaches Node.
- **Certificate of the site** (read with .NET `SslStream`, `http-checks.txt` §9b): protocol **TLS 1.3**, AES-256;
  subject `CN=onrender.com`, SAN `onrender.com, *.onrender.com`; issuer **Google Trust Services WE1**; valid
  2026-11-20 → **2027-02-18**; chain trusted by Windows. The certificate belongs to Render's shared domain and is
  renewed by the platform — nothing in this project manages certificates.
- **HSTS:** `strict-transport-security: max-age=31536000; includeSubDomains` (set by the app through helmet): after
  one visit the browser refuses plain HTTP for this host for a year.
- **CSP** ends with `upgrade-insecure-requests`, so any `http:` sub-resource is fetched over HTTPS.
- **App → database:** TLSv1.3 `TLS_AES_256_GCM_SHA384`, certificate `*.c-9.eu-central-1.aws.neon.tech` issued by
  Let's Encrypt (YR2), **verified** (`certificate verified: yes`, `neon-connection-check.txt`). The connection uses
  the app's own `createPool` with `rejectUnauthorized: true` (ADR-011).

## 5. Methods, headers, bodies and status codes (NET-05)

Anonymous cycles (`http-checks.txt`, curl 8.18.0):

| # | Request | Status | What the response shows |
|---|---|---|---|
| 1 | `GET /api/health` | **200** | JSON `{"status":"ok","database":"ok",…}`; `Cache-Control: no-store`; security headers (CSP, HSTS, `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `referrer-policy: same-origin`); rate-limit headers `ratelimit-policy: "600-in-15min"` |
| 3 | `GET /` without a session | **302** | `location: /login` — the page guard redirects |
| 4 | `GET /api/accounts` without a session | **401** | `{"error":{"code":"UNAUTHENTICATED",…}}` — the API answers JSON, never a redirect |
| 5 | `POST /api/auth/login` with `Origin: https://evil.example` | **403** | `ORIGIN_NOT_ALLOWED` — CSRF origin check |
| 6 | `GET /no-such-page` | **404** | the project's own "Page not found" page |
| 8 | `POST /api/auth/login`, same origin, empty JSON body | **400** | `VALIDATION_ERROR` with one message per field (`email`, `password`) |

Authenticated cycles, from the owner's logged-in Chrome session (`phase8-live/auth-browser-session.txt`):
`GET /dashboard` → **200** (the same request without a session gets 302), then `GET /api/auth/me` → **200** with JSON
and the same security headers (`cache-control: no-store`, CSP, nosniff, …). The browser attaches the session cookie
itself; because it is `HttpOnly`, neither page scripts nor the capture tool can read it.

## 6. Statelessness and sessions (NET-06)

HTTP keeps no memory between requests. After login the server sends a cookie that holds only a random session ID
(`fintrack.sid`); the session data (`userId`) lives in the `session` table in PostgreSQL — now on Neon (ADR-002,
ADR-011). Every later request presents the cookie, the server looks the ID up, and `requireAuth` decides. Logging
out deletes the row, so the same cookie stops working at once. On the live site this was not re-run (the old cookie cannot be read
from the browser); it is covered by the automated test AUTH-15 against the real database.

## 7. Origins, CORS and CSRF (NET-07)

Pages and API share one origin (`https://fintrack-pp4j.onrender.com`, ADR-001), so the browser needs no CORS
permission and the API sends no `Access-Control-Allow-Origin` header (none appears in the captured headers).
Cross-site requests are blocked in two layers: `SameSite=Lax` cookies, and an Origin check on state-changing
requests — a foreign Origin gets **403**, the site's own Origin passes (cycles 5 and 8 in §5).

## 8. Reverse proxy, TLS termination and `trust proxy` (NET-08)

The browser's TLS connection ends at the edge; the Node process receives plain HTTP and learns the original scheme
from `X-Forwarded-Proto`. With `app.set('trust proxy', 1)` (production only) Express believes that header from the
one proxy in front of it, so `req.protocol` is `https`:

- **Proof on the live site:** cycle 8 — a same-origin POST passes the CSRF check (400 validation error, not 403).
  The check compares `Origin: https://fintrack-pp4j.onrender.com` with `` `${req.protocol}://${req.get('host')}` ``;
  without `trust proxy` the app would see `http://…`, the two would differ, and the answer would be 403.
- **Secure cookie:** `express-session` only sends a `Secure` cookie when it believes the request is HTTPS. The
  attribute is visible only in the browser's DevTools (Application → Cookies) — **pending** the owner's check.
- Edge headers visible in responses: `Server: cloudflare`, `CF-RAY: …-WAW`, `cf-cache-status: DYNAMIC` (not
  cached), `rndr-id`, `x-render-origin-server: Render`, `alt-svc: h3=":443"` (HTTP/3 offered; curl used HTTP/1.1).

On a self-managed server the same chain would be built by hand (e.g. Nginx as reverse proxy, Certbot for the
certificate); on Render it is part of the platform (ADR-010).

## 9. Limits of this evidence

- Single-client observations from one PC in Tashkent; no load or performance test was run, and no timing here is a
  performance claim.
- The hop between Cloudflare and Render's proxy, and Render's internal routing, cannot be observed from outside.
- The certificate and DNS facts are as captured on the dates above; both can change (certificate renewal before
  2027-02-18, edge addresses).
