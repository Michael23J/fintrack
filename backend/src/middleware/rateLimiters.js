// Creates the rate-limit middlewares. They answer 429 Too Many Requests with our
// usual error JSON and send standard "RateLimit" headers telling the client how
// many requests remain and when the window resets.
//
// The counters are kept in PostgreSQL (PostgresRateLimitStore, ADR-012), so they survive a
// restart and are shared by every instance of the app. Each limiter gets its own store and
// key prefix ("rl:api:", "rl:login:", "rl:register:"). Tests pass their own keyPrefix so
// that their counters never mix with each other's.
const { rateLimit } = require('express-rate-limit');
const { PostgresRateLimitStore } = require('./rateLimitStore');

function limiter(name, { windowMs, limit }, { keyPrefix, db }, extra = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a few minutes and try again.' },
    },
    store: new PostgresRateLimitStore({ prefix: `${keyPrefix}:${name}:`, db }),
    // If the database cannot be reached, let the request through (the error is logged).
    // Without the database nothing else works either, and the health check must still be
    // able to answer 503 instead of failing inside the limiter.
    passOnStoreError: true,
    ...extra,
  });
}

function createRateLimiters(config, { keyPrefix = 'rl', db } = {}) {
  const storeOptions = { keyPrefix, db };
  return {
    api: limiter('api', config.api, storeOptions),
    register: limiter('register', config.register, storeOptions),
    // A successful login does not use up the allowance; failed attempts do.
    login: limiter('login', config.login, storeOptions, { skipSuccessfulRequests: true }),
  };
}

module.exports = { createRateLimiters };
