const transactionRepository = require('../repositories/transactionRepository');
const accountRepository = require('../repositories/accountRepository');
const categoryRepository = require('../repositories/categoryRepository');
const AppError = require('../utils/AppError');

function invalidReference(field, message) {
  return AppError.badRequest('The request refers to data that does not exist.', [
    { location: 'body', field, message },
  ], 'INVALID_REFERENCE');
}

// Ownership checks for ids that arrive in the request BODY. An id belonging to
// another user is reported exactly like a non-existent id.
async function loadAccountForWriting(userId, accountId) {
  const account = await accountRepository.findById(userId, accountId);
  if (!account) throw invalidReference('accountId', 'Account not found.');
  if (account.archived) throw invalidReference('accountId', 'This account is archived.');
  return account;
}

async function loadCategory(userId, categoryId) {
  const category = await categoryRepository.findById(userId, categoryId);
  if (!category) throw invalidReference('categoryId', 'Category not found.');
  return category;
}

async function list(userId, filters) {
  const { items, total } = await transactionRepository.list(userId, filters);
  return {
    items,
    meta: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
  };
}

// One export builds the whole file in memory, so it is capped; a user with more matching
// transactions narrows the filters (for example a date range) and exports in parts.
const MAX_EXPORT_ROWS = 10000;

async function listForExport(userId, filters) {
  const items = await transactionRepository.listForExport(userId, filters, MAX_EXPORT_ROWS);
  if (items.length > MAX_EXPORT_ROWS) {
    throw AppError.badRequest(
      'More than 10,000 transactions match. Narrow the filters, for example by date, and export again.',
      [],
      'EXPORT_TOO_LARGE',
    );
  }
  return items;
}

async function get(userId, transactionId) {
  const transaction = await transactionRepository.findById(userId, transactionId);
  if (!transaction) throw AppError.notFound('Transaction');
  return transaction;
}

async function create(userId, data) {
  await loadAccountForWriting(userId, data.accountId);
  const category = await loadCategory(userId, data.categoryId);
  return transactionRepository.create(userId, { ...data, type: category.type });
}

async function update(userId, transactionId, changes) {
  await get(userId, transactionId);
  const updates = { ...changes };
  if (changes.accountId !== undefined) await loadAccountForWriting(userId, changes.accountId);
  if (changes.categoryId !== undefined) {
    const category = await loadCategory(userId, changes.categoryId);
    updates.type = category.type; // keep type consistent with the new category
  }
  return transactionRepository.update(userId, transactionId, updates);
}

async function remove(userId, transactionId) {
  const deleted = await transactionRepository.remove(userId, transactionId);
  if (!deleted) throw AppError.notFound('Transaction');
}

module.exports = {
  list, listForExport, get, create, update, remove, MAX_EXPORT_ROWS,
};
