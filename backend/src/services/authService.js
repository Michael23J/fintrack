// Registration and login rules. Knows nothing about HTTP or cookies —
// the controller handles the session; this service only decides who the user is.
const bcrypt = require('bcrypt');
const env = require('../config/env');
const { withTransaction } = require('../config/db');
const { DEFAULT_CATEGORIES } = require('../config/defaultCategories');
const userRepository = require('../repositories/userRepository');
const categoryRepository = require('../repositories/categoryRepository');
const AppError = require('../utils/AppError');

// Used when the email does not exist, so a login attempt takes about as long
// for unknown emails as for wrong passwords (attackers can't time the difference
// to discover which emails are registered).
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', env.bcryptRounds);

function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, env.bcryptRounds); // async: doesn't block the event loop
}

// Creates the user AND their default categories in one database transaction:
// either both are saved or neither is.
async function register({ fullName, email, password, baseCurrency }) {
  const passwordHash = await hashPassword(password);
  try {
    return await withTransaction(async (client) => {
      const user = await userRepository.create({ email, fullName, passwordHash, baseCurrency }, client);
      await categoryRepository.createMany(user.id, DEFAULT_CATEGORIES, client);
      return user;
    });
  } catch (err) {
    // Rely on the UNIQUE constraint rather than "check then insert": two simultaneous
    // registrations with the same email can both pass a check, but only one can insert.
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      throw AppError.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw err;
  }
}

async function verifyCredentials({ email, password }) {
  const found = await userRepository.findAuthByEmail(email);
  const passwordMatches = await bcrypt.compare(password, found ? found.passwordHash : DUMMY_HASH);
  if (!found || !passwordMatches) {
    // Same message for both cases: don't reveal whether the email exists.
    throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
  }
  return found.user;
}

module.exports = { register, verifyCredentials, hashPassword };
