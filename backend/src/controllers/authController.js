// Controllers translate HTTP <-> services: read req.validated, call a service,
// pick the status code, send JSON. No SQL and no business rules here.
// Express 5 forwards errors from async functions to errorHandler automatically.
const authService = require('../services/authService');
const userService = require('../services/userService');
const audit = require('../services/auditService');
const { startUserSession, destroySession } = require('../utils/session');
const { SESSION_COOKIE_NAME, cookieOptions } = require('../config/session');

async function register(req, res) {
  const user = await authService.register(req.validated.body);
  await startUserSession(req, user.id); // registered users are logged in straight away
  await audit.record('auth.register', { userId: user.id, entityType: 'user', entityId: user.id, req });
  res.status(201).json({ data: user });
}

async function login(req, res) {
  try {
    const user = await authService.verifyCredentials(req.validated.body);
    await startUserSession(req, user.id);
    await audit.record('auth.login_success', { userId: user.id, req });
    res.json({ data: user });
  } catch (err) {
    if (err.code === 'INVALID_CREDENTIALS') {
      // Store only the email's domain, not the full address someone typed.
      const domain = req.validated.body.email.split('@')[1];
      await audit.record('auth.login_failure', { details: { emailDomain: domain }, req });
    }
    throw err;
  }
}

async function logout(req, res) {
  const userId = req.session && req.session.userId;
  await destroySession(req);
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
  if (userId) await audit.record('auth.logout', { userId, req });
  res.status(204).end();
}

async function me(req, res) {
  try {
    const user = await userService.getProfile(req.user.id);
    res.json({ data: user });
  } catch (err) {
    // The session points to a user that no longer exists (deleted outside the app's own
    // delete flow, e.g. by re-running the seed). Destroy that stale session as well:
    // otherwise the page router still sees "logged in" and sends the browser back to the
    // dashboard, whose /me call fails again — an endless redirect loop (defect D-03, Phase 7).
    if (err.code === 'UNAUTHENTICATED') {
      await destroySession(req);
      res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
    }
    throw err;
  }
}

module.exports = { register, login, logout, me };
