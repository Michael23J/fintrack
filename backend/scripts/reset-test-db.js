#!/usr/bin/env node
// Drops everything in the TEST database and re-runs all migrations.
// Refuses to run unless the database name ends in "_test", so it can never wipe real data.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const { createPool } = require('../src/config/database');
const { migrate } = require('./migrate');

async function resetTestDb({ connectionString = process.env.TEST_DATABASE_URL, log = () => {} } = {}) {
  const dbName = new URL(connectionString).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to reset "${dbName}": test database names must end with "_test".`);
  }
  const pool = createPool({ connectionString, max: 1 });
  try {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  } finally {
    await pool.end();
  }
  await migrate({ connectionString, ssl: false, log });
}

if (require.main === module) {
  resetTestDb({ log: console.log }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { resetTestDb };
