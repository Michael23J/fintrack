// Builds the Express application (middleware order matters — read top to bottom).
// It does NOT start listening: server.js does that, and tests import createApp()
// to send requests in-memory with Supertest. Tests may pass options (e.g. very low
// rate limits) to check behaviour quickly.
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const env = require('./config/env');
const security = require('./config/security');
const { createSessionMiddleware } = require('./config/session');
const apiRoutes = require('./routes');
const { createPageRouter } = require('./routes/pageRoutes');
const { createRateLimiters } = require('./middleware/rateLimiters');
const { createCsrfProtection } = require('./middleware/csrfProtection');
const { errorHandler, notFoundApi } = require('./middleware/errorHandler');
const { createRequestLogger } = require('./middleware/requestLogger');

function createApp(options = {}) {
  const allowedOrigins = options.allowedOrigins ?? env.corsAllowedOrigins;
  const rateLimitConfig = { ...security.rateLimits, ...options.rateLimits };
  // rateLimitKeyPrefix: tests give each app its own counters (they all share one database).
  const limiters = createRateLimiters(rateLimitConfig, { keyPrefix: options.rateLimitKeyPrefix });

  const app = express();

  // Don't advertise the framework in an "X-Powered-By: Express" header.
  app.disable('x-powered-by');

  // On Render, requests arrive through a reverse proxy that terminates HTTPS.
  // Trusting exactly one proxy hop lets Express see the real client IP (needed for
  // per-IP rate limits) and that the original request was HTTPS (needed for Secure
  // cookies and the Origin check). Verified on the live site in Phase 8.
  if (env.isProduction) app.set('trust proxy', 1);

  // 0. Access log (one line per request, no secrets).
  app.use(createRequestLogger());

  // 1. Security headers on every response (HTML pages included).
  app.use(helmet(security.helmetOptions));

  // 2. CORS: only origins in CORS_ALLOWED_ORIGINS get Access-Control-Allow-* headers.
  //    Empty list (the default) = same-origin only; browsers block other sites from
  //    reading our responses. Our own frontend is same-origin and needs no CORS.
  app.use('/api', cors({
    origin: (origin, callback) => callback(null, Boolean(origin) && allowedOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type'],
    maxAge: 600,
  }));

  // 3. Rate limit the whole API, then tighter limits on login/register.
  app.use('/api', limiters.api);
  app.use('/api/auth/login', limiters.login);
  app.use('/api/auth/register', limiters.register);

  // 4. CSRF checks before any body parsing or session work.
  app.use('/api', createCsrfProtection({ allowedOrigins }));

  // 5. Parse JSON bodies; reject anything over 10 KB.
  app.use(express.json({ limit: '10kb' }));

  // 6. Financial data must not be stored by browser or proxy caches.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(createSessionMiddleware());

  app.use('/api', apiRoutes);
  app.use('/api', notFoundApi); // unknown /api/* -> JSON 404, never an HTML page

  // Frontend pages and static files from the same origin as the API (ADR-001).
  app.use(createPageRouter());

  app.use(errorHandler); // must be last
  return app;
}

module.exports = { createApp };
