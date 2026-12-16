// The single connection pool for the running app, plus two helpers:
//   query(sql, params)      -> run one parameterised statement
//   withTransaction(fn)     -> run several statements atomically (all or nothing)
const { types } = require('pg');
const env = require('./env');
const { createPool } = require('./database');

// How PostgreSQL values become JavaScript values:
// DATE (oid 1082): keep the 'YYYY-MM-DD' string. Converting to a JS Date would apply the
//   server's time zone and can shift the day (a classic bug).
types.setTypeParser(1082, (value) => value);
// BIGINT (oid 20): ids and COUNT(*). Safe as JS numbers below 2^53 (9 quadrillion).
types.setTypeParser(20, (value) => Number(value));
// NUMERIC (oid 1700) is left as a string on purpose: money must not become a float.

const pool = createPool({ connectionString: env.databaseUrl, ssl: env.databaseSsl });

pool.on('error', (err) => {
  // An idle client lost its connection (e.g. DB restart). The pool replaces it;
  // log it so it is visible, but do not crash the server.
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

function query(text, params) {
  return pool.query(text, params);
}

async function withTransaction(work) {
  const client = await pool.connect();
  let brokenConnection; // set if even ROLLBACK fails: the connection must not be reused
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      brokenConnection = rollbackErr;
    }
    throw err; // always report the ORIGINAL error, not the failed ROLLBACK
  } finally {
    // release(err) tells pg to destroy the client instead of handing it to the next request.
    client.release(brokenConnection);
  }
}

module.exports = { pool, query, withTransaction };
