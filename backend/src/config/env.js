// Reads configuration from environment variables once, validates it,
// and exports a plain object. The app fails at startup (not later, mid-request)
// if something essential is missing.
const path = require('node:path');

// Locally, values come from the project-root .env file. On Render there is no .env;
// variables are set in the dashboard. dotenv never overrides variables that already exist.
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const nodeEnv = process.env.NODE_ENV || 'development';

const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT) || 3000,
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: process.env.DATABASE_SSL === 'true',
  sessionSecret: required('SESSION_SECRET'),
  // bcrypt work factor: each +1 doubles hashing time. Tests use a low value for speed.
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  sessionMaxAgeMs: 2 * 60 * 60 * 1000, // 2 hours of inactivity
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
});

if (env.isProduction && env.sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must be at least 32 characters in production.');
}

module.exports = env;
