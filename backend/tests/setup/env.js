// Runs before every test file: point the app at the TEST database and make bcrypt fast.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });

if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL must be set and point to a database whose name ends in "_test".');
}
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.BCRYPT_ROUNDS = '4'; // minimum cost: tests check behaviour, not hashing strength
