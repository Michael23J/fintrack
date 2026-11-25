// Creates the rate-limit middlewares. They answer 429 Too Many Requests with our
// usual error JSON and send standard "RateLimit" headers telling the client how
// many requests remain and when the window resets.
const { rateLimit } = require('express-rate-limit');

function limiter({ windowMs, limit }, extra = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a few minutes and try again.' },
    },
    ...extra,
  });
}

function createRateLimiters(config) {
  return {
    api: limiter(config.api),
    register: limiter(config.register),
    // A successful login does not use up the allowance; failed attempts do.
    login: limiter(config.login, { skipSuccessfulRequests: true }),
  };
}

module.exports = { createRateLimiters };
