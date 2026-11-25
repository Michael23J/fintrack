// Decides whether the database counts as "reachable" for the health check.
// The reason for a failure is logged on the server only, never sent to the client.
const healthRepository = require('../repositories/healthRepository');

async function isDatabaseReachable() {
  try {
    await healthRepository.pingDatabase();
    return true;
  } catch (err) {
    console.error('Health check: database unreachable:', err.message);
    return false;
  }
}

module.exports = { isDatabaseReachable };
