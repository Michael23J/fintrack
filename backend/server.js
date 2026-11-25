// Entry point: `npm start`. Checks the database, starts the HTTP server on PORT,
// and shuts down cleanly when the platform asks it to stop (SIGTERM on Render deploys).
const env = require('./src/config/env');
const { pool } = require('./src/config/db');
const { createApp } = require('./src/app');

async function start() {
  try {
    await pool.query('SELECT 1'); // fail fast if the database is unreachable
  } catch (err) {
    console.error('Cannot connect to PostgreSQL:', err.message);
    process.exit(1);
  }

  const app = createApp();
  // Listen on all interfaces; Render's proxy forwards traffic to this PORT.
  const server = app.listen(env.port, () => {
    console.log(`FinTrack (${env.nodeEnv}) listening on port ${env.port}`);
  });

  function shutdown(signal) {
    console.log(`${signal} received: closing HTTP server and database pool...`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    // If open connections don't finish in 10s, exit anyway.
    setTimeout(() => process.exit(1), 10_000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start();
