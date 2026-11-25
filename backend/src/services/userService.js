const bcrypt = require('bcrypt');
const { withTransaction } = require('../config/db');
const userRepository = require('../repositories/userRepository');
const sessionRepository = require('../repositories/sessionRepository');
const authService = require('./authService');
const AppError = require('../utils/AppError');

async function getProfile(userId) {
  const user = await userRepository.findById(userId);
  if (!user) throw AppError.unauthorized();
  return user;
}

function updateProfile(userId, changes) {
  return userRepository.update(userId, changes);
}

async function assertPassword(userId, password) {
  const hash = await userRepository.findPasswordHashById(userId);
  if (!hash || !(await bcrypt.compare(password, hash))) {
    throw new AppError(400, 'WRONG_PASSWORD', 'The password you entered is incorrect.', [
      { location: 'body', field: 'password', message: 'Incorrect password.' },
    ]);
  }
}

// After a password change every OTHER logged-in device is signed out,
// in case the password was changed because it had leaked.
async function changePassword(userId, { currentPassword, newPassword }, currentSessionId) {
  await assertPassword(userId, currentPassword);
  const newHash = await authService.hashPassword(newPassword);
  await withTransaction(async (client) => {
    await userRepository.updatePasswordHash(userId, newHash, client);
    await sessionRepository.deleteAllForUser(userId, { exceptSessionId: currentSessionId }, client);
  });
}

// Deletes the user; ON DELETE CASCADE removes their accounts, categories,
// transactions and budgets. Sessions have no FK, so they are removed explicitly.
async function deleteProfile(userId, { password }) {
  await assertPassword(userId, password);
  await withTransaction(async (client) => {
    await sessionRepository.deleteAllForUser(userId, {}, client);
    await userRepository.remove(userId, client);
  });
}

module.exports = { getProfile, updateProfile, changePassword, deleteProfile };
