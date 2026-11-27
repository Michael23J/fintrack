// Creates the PostgreSQL connection pool used by the whole application.
// A pool keeps a few open connections and reuses them, instead of opening
// a new TCP + TLS connection for every query (slow).
const { Pool } = require('pg');

function buildSslOption(useSsl) {
  if (!useSsl) return false;
  // DATABASE_SSL=true (set in render.yaml): the connection to Render Postgres is encrypted.
  // The certificate is NOT verified (rejectUnauthorized: false) because Render's internal
  // connections use self-signed certificates and, per Render's docs (read 2026-11-27),
  // "do not support sslmode=verify-ca or sslmode=verify-full". So traffic is protected
  // against eavesdropping, but the server's identity is not checked by certificate — an
  // accepted limitation, since the connection never leaves Render's private network.
  // (Locally DATABASE_SSL is false: the database runs on the same PC.)
  return { rejectUnauthorized: false };
}

function createPool({ connectionString, ssl = false, max = 10 }) {
  if (!connectionString) {
    throw new Error('Database connection string is missing (DATABASE_URL).');
  }
  return new Pool({
    connectionString,
    ssl: buildSslOption(ssl),
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

module.exports = { createPool };
