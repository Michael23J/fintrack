// Security-related settings in one place, so they can be reviewed
// without hunting through the code.
const env = require('./env');

// Content-Security-Policy: tells the BROWSER which sources it may load.
// Everything — HTML, our JS, Bootstrap, Chart.js — is served from our own origin
// ('self'), so no CDN is allowed and no inline <script> can run. Even if an
// attacker managed to store "<script>...</script>" and it were inserted into a page,
// the browser would refuse to execute it.
const contentSecurityPolicy = {
  useDefaults: false,
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'"],
    imgSrc: ["'self'", 'data:'], // data: for Bootstrap's built-in SVG icons
    fontSrc: ["'self'"],
    connectSrc: ["'self'"], // fetch() may only call our own API
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"], // nobody may embed FinTrack in an <iframe> (clickjacking)
    ...(env.isProduction && { upgradeInsecureRequests: [] }),
  },
};

const helmetOptions = {
  contentSecurityPolicy,
  // HSTS: "only ever use HTTPS for this site for 1 year". Browsers ignore it over
  // plain HTTP, so it only takes effect on the deployed HTTPS site.
  strictTransportSecurity: env.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'same-origin' },
};

// Rate limits (per client IP). Stored in memory: correct for ONE server process,
// reset when it restarts. Several instances would need a shared store (e.g. Redis).
const rateLimits = {
  // Brute-force protection: only FAILED logins count.
  login: { windowMs: 15 * 60 * 1000, limit: 10 },
  // Stops mass account creation.
  register: { windowMs: 60 * 60 * 1000, limit: 10 },
  // General ceiling for the whole API.
  api: { windowMs: 15 * 60 * 1000, limit: 600 },
};

module.exports = { helmetOptions, rateLimits };
