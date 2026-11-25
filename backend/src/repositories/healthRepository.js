// The smallest possible query: proves a pooled connection can be opened and used.
const { query } = require('../config/db');

async function pingDatabase() {
  await query('SELECT 1');
}

module.exports = { pingDatabase };
