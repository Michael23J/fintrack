// Serves the frontend from the same origin as the API (ADR-001):
//   /login, /register                -> public pages (logged-in users are sent to the dashboard)
//   /dashboard, /accounts, ...       -> protected pages (anonymous users are sent to /login)
//   /css, /js, /assets               -> our own static files
//   /vendor/bootstrap, /vendor/...   -> Bootstrap, Bootstrap Icons, Chart.js from node_modules
// Nothing is loaded from a CDN, so the strict CSP (script-src 'self') can stay strict.
//
// The server-side redirects are for convenience (no flash of an empty page). They are
// NOT the security boundary: every piece of data still comes from /api, which checks
// the session on every request.
const path = require('node:path');
const express = require('express');
const env = require('../config/env');

const FRONTEND_DIR = path.join(__dirname, '..', '..', '..', 'frontend');
const PAGES_DIR = path.join(FRONTEND_DIR, 'pages');

const PUBLIC_PAGES = ['login', 'register'];
const PROTECTED_PAGES = ['dashboard', 'accounts', 'transactions', 'budgets', 'profile'];

const NODE_MODULES = path.join(__dirname, '..', '..', 'node_modules');

function packageDir(name) {
  return path.join(NODE_MODULES, name);
}

function isLoggedIn(req) {
  return Boolean(req.session && req.session.userId);
}

function sendPage(res, page) {
  // HTML is always revalidated so users get the latest page after a deploy.
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(PAGES_DIR, `${page}.html`));
}

function createPageRouter() {
  const router = express.Router();
  const assetOptions = { maxAge: env.isProduction ? '1h' : 0, index: false };

  router.use('/css', express.static(path.join(FRONTEND_DIR, 'css'), assetOptions));
  router.use('/js', express.static(path.join(FRONTEND_DIR, 'js'), assetOptions));
  router.use('/assets', express.static(path.join(FRONTEND_DIR, 'assets'), assetOptions));
  router.use('/vendor/bootstrap', express.static(path.join(packageDir('bootstrap'), 'dist'), assetOptions));
  router.use('/vendor/bootstrap-icons', express.static(path.join(packageDir('bootstrap-icons'), 'font'), assetOptions));
  router.use('/vendor/chart.js', express.static(path.join(packageDir('chart.js'), 'dist'), assetOptions));

  router.get('/', (req, res) => res.redirect(isLoggedIn(req) ? '/dashboard' : '/login'));

  for (const page of PUBLIC_PAGES) {
    router.get(`/${page}`, (req, res) => (isLoggedIn(req) ? res.redirect('/dashboard') : sendPage(res, page)));
  }
  for (const page of PROTECTED_PAGES) {
    router.get(`/${page}`, (req, res) => (
      isLoggedIn(req) ? sendPage(res, page) : res.redirect(`/login?next=${encodeURIComponent(`/${page}`)}`)
    ));
  }

  // Anything else (a mistyped address, an old bookmark): our own 404 page instead of Express's
  // bare "Cannot GET /foo". /api/* never reaches this router — it has its own JSON 404.
  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.status(404).set('Cache-Control', 'no-cache');
    return res.sendFile(path.join(PAGES_DIR, 'not-found.html'));
  });
  return router;
}

module.exports = { createPageRouter, PUBLIC_PAGES, PROTECTED_PAGES };
