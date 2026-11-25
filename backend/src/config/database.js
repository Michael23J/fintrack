// Creates the PostgreSQL connection pool used by the whole application.
// A pool keeps a few open connections and reuses them, instead of opening
// a new TCP + TLS connection for every query (slow).
const { Pool } = require('pg');

function buildSslOption(useSsl) {
  if (!useSsl) return false;
  // Encrypts traffic to the database. Certificate verification settings for the
  // real host are finalised and documented in Phase 8 (deployment).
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
