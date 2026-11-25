// One log line per request: when, what, result, how long.
// Render collects everything written to stdout, so this is the production access log.
//
// Deliberately NOT logged: query strings (may contain search text), request/response
// bodies (passwords, amounts), cookies and headers (session ids). Static files
// (/css, /js, /vendor, /assets) are skipped to keep the log readable.
//
// createRequestLogger(options) builds the middleware. The options exist so tests can
// switch it on (it is silent under Jest) and capture the lines instead of printing them.
const env = require('../config/env');

const STATIC_PREFIXES = ['/css/', '/js/', '/vendor/', '/assets/'];

function createRequestLogger({
  enabled = !env.isTest,
  json = env.isProduction, // structured lines in production: easy to search in Render's log viewer
  write = console.log,
} = {}) {
  return function requestLogger(req, res, next) {
    // Read the path NOW, from originalUrl, and drop the ?query. Inside a mounted router
    // (app.use('/api', router)) Express rewrites req.url/req.path to the part after the
    // mount point, and by the time 'finish' fires it may not have restored it, so reading
    // req.path there logged "/api/auth/me" as "/me" (defect D-01, Phase 7).
    const path = req.originalUrl.split('?')[0];
    if (!enabled || STATIC_PREFIXES.some((p) => path.startsWith(p))) return next();

    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const entry = {
        time: new Date().toISOString(),
        method: req.method,
        path,
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
      };
      write(json ? JSON.stringify(entry) : `${entry.time} ${entry.method} ${entry.path} ${entry.status} ${entry.ms}ms`);
    });
    next();
  };
}

module.exports = { createRequestLogger };
