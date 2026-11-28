// Creates the PostgreSQL connection pool used by the whole application.
// A pool keeps a few open connections and reuses them, instead of opening
// a new TCP + TLS connection for every query (slow).
const { Pool } = require('pg');

function buildSslOption(useSsl) {
  if (!useSsl) return false;
  // DATABASE_SSL=true (set in render.yaml): the connection to the database is encrypted AND
  // the server's certificate is verified, so the app cannot be tricked into sending the
  // database password to an impostor. The live database is on Neon (ADR-011), which uses
  // publicly trusted Let's Encrypt certificates (Neon docs, read 2026-11-28), so Node's
  // built-in CA list is enough. (Locally DATABASE_SSL is false: the database is on this PC.)
  //
  // Note: if DATABASE_URL itself contains "sslmode=...", pg uses that INSTEAD of this option.
  // Neon's connection strings contain "sslmode=require", which pg 8 treats as verify-full
  // (also verified) — test CFG-06 fails if a pg upgrade ever weakens that.
  return { rejectUnauthorized: true };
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
