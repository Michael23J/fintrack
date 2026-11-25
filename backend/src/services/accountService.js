const accountRepository = require('../repositories/accountRepository');
const AppError = require('../utils/AppError');

function translateConstraintError(err) {
  if (err.code === '23505' && err.constraint === 'accounts_user_name_uq') {
    return AppError.conflict('ACCOUNT_NAME_TAKEN', 'You already have an account with this name.');
  }
  return err;
}

function list(userId, options) {
  return accountRepository.list(userId, options);
}

async function get(userId, accountId) {
  const account = await accountRepository.findById(userId, accountId);
  if (!account) throw AppError.notFound('Account');
  return account;
}

async function create(userId, data) {
  try {
    return await accountRepository.create(userId, data);
  } catch (err) {
    throw translateConstraintError(err);
  }
}

async function update(userId, accountId, { archived, ...fields }) {
  const existing = await get(userId, accountId); // 404 if missing or not owned

  // Changing the currency would silently change the meaning of every past amount.
  if (fields.currency && fields.currency !== existing.currency && existing.transactionCount > 0) {
    throw AppError.conflict('CURRENCY_LOCKED', 'Currency cannot be changed after transactions have been recorded.');
  }

  const changes = { ...fields };
  if (archived === true && !existing.archived) changes.archivedAt = new Date();
  if (archived === false) changes.archivedAt = null;

  try {
    return await accountRepository.update(userId, accountId, changes);
  } catch (err) {
    throw translateConstraintError(err);
  }
}

async function remove(userId, accountId) {
  const existing = await get(userId, accountId);
  if (existing.transactionCount > 0) {
    throw AppError.conflict('ACCOUNT_HAS_TRANSACTIONS', 'This account has transactions. Archive it instead of deleting it.');
  }
  try {
    await accountRepository.remove(userId, accountId);
  } catch (err) {
    // A transaction was added between our check and the delete: the FK still protects the data.
    if (err.code === '23503') {
      throw AppError.conflict('ACCOUNT_HAS_TRANSACTIONS', 'This account has transactions. Archive it instead of deleting it.');
    }
    throw err;
  }
}

module.exports = { list, get, create, update, remove };
