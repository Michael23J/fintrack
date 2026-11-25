// Runs once before the whole test run: wipe and re-migrate the test database.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
const { resetTestDb } = require('../../scripts/reset-test-db');

module.exports = async () => {
  await resetTestDb();
};
