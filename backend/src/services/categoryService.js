const categoryRepository = require('../repositories/categoryRepository');
const AppError = require('../utils/AppError');

function translateConstraintError(err) {
  if (err.code === '23505' && err.constraint === 'categories_user_name_type_uq') {
    return AppError.conflict('CATEGORY_NAME_TAKEN', 'You already have a category with this name and type.');
  }
  return err;
}

function list(userId, filters) {
  return categoryRepository.list(userId, filters);
}

async function create(userId, data) {
  try {
    return await categoryRepository.create(userId, data);
  } catch (err) {
    throw translateConstraintError(err);
  }
}

async function rename(userId, categoryId, { name }) {
  try {
    const category = await categoryRepository.rename(userId, categoryId, name);
    if (!category) throw AppError.notFound('Category');
    return category;
  } catch (err) {
    throw translateConstraintError(err);
  }
}

async function remove(userId, categoryId) {
  try {
    const deleted = await categoryRepository.remove(userId, categoryId);
    if (!deleted) throw AppError.notFound('Category');
  } catch (err) {
    // transactions_category_fk (NO ACTION) blocks deleting a category in use.
    if (err.code === '23503') {
      throw AppError.conflict('CATEGORY_IN_USE', 'This category is used by transactions and cannot be deleted.');
    }
    throw err;
  }
}

module.exports = { list, create, rename, remove };
