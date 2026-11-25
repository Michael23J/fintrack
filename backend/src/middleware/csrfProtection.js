// CSRF protection (Cross-Site Request Forgery): stop another website from making
// the victim's browser send a state-changing request WITH the victim's cookie.
//
// Three layers:
//   1. Session cookie is SameSite=Lax -> not sent on cross-site POST/PATCH/PUT/DELETE.
//   2. (here) If the browser sends an Origin header, it must be our own origin
//      or an explicitly allowed one -> otherwise 403.
//   3. (here) A request with a body must be JSON. A plain HTML <form> on an evil
//      site can only send form-encoded/text bodies; sending JSON cross-origin
//      requires a CORS "preflight" that our server will not approve.
// Requests without an Origin header (curl, Postman, server-to-server) are allowed:
// they cannot carry a victim's browser cookies, so CSRF does not apply to them.
const AppError = require('../utils/AppError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function createCsrfProtection({ allowedOrigins = [] } = {}) {
  return function csrfProtection(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin');
    if (origin) {
      const ownOrigin = `${req.protocol}://${req.get('host')}`;
      if (origin !== ownOrigin && !allowedOrigins.includes(origin)) {
        return next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-site requests are not allowed.'));
      }
    }

    const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding') !== undefined;
    if (hasBody && !req.is('application/json')) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be JSON (Content-Type: application/json).'));
    }
    return next();
  };
}

module.exports = { createCsrfProtection };
