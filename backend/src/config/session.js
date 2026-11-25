// Login sessions (ADR-002). The browser only receives a random, signed session id
// in a cookie; the session data itself lives in the PostgreSQL "session" table.
const session = require('express-session');
const PgSessionStore = require('connect-pg-simple')(session);
const env = require('./env');
const { pool } = require('./db');

const SESSION_COOKIE_NAME = 'fintrack.sid';

const cookieOptions = Object.freeze({
  httpOnly: true, // JavaScript in the page cannot read the cookie -> XSS cannot steal it
  secure: env.isProduction, // only sent over HTTPS in production
  sameSite: 'lax', // not sent on cross-site POST/PATCH/DELETE -> CSRF protection
  path: '/',
});

function createSessionMiddleware() {
  return session({
    name: SESSION_COOKIE_NAME,
    secret: env.sessionSecret,
    store: new PgSessionStore({
      pool,
      tableName: 'session',
      createTableIfMissing: false, // created by migration 007
      pruneSessionInterval: env.isTest ? false : 15 * 60, // seconds; delete expired rows
    }),
    resave: false, // don't rewrite unchanged sessions
    saveUninitialized: false, // no cookie until someone actually logs in
    rolling: true, // each request extends the expiry -> 2h of *inactivity*
    cookie: { ...cookieOptions, maxAge: env.sessionMaxAgeMs },
  });
}

module.exports = { createSessionMiddleware, SESSION_COOKIE_NAME, cookieOptions };
