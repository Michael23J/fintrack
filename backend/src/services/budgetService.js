const budgetRepository = require('../repositories/budgetRepository');
const categoryRepository = require('../repositories/categoryRepository');
const userRepository = require('../repositories/userRepository');
const AppError = require('../utils/AppError');
const { currentMonthStart } = require('../utils/dates');

const WARNING_PERCENT = 80;

// Adds a traffic-light status the frontend can colour directly.
function withStatus(budget) {
  let status = 'ok';
  if (budget.percentUsed >= 100) status = 'exceeded';
  else if (budget.percentUsed >= WARNING_PERCENT) status = 'warning';
  return { ...budget, status };
}

async function list(userId, { month } = {}) {
  const monthStart = month || currentMonthStart();
  const budgets = await budgetRepository.listForMonth(userId, monthStart);
  return { month: monthStart.slice(0, 7), items: budgets.map(withStatus) };
}

async function get(userId, budgetId) {
  const budget = await budgetRepository.findById(userId, budgetId);
  if (!budget) throw AppError.notFound('Budget');
  return withStatus(budget);
}

async function create(userId, { categoryId, month, amountLimit }) {
  const category = await categoryRepository.findById(userId, categoryId);
  if (!category || category.type !== 'expense') {
    throw AppError.badRequest('Budgets can only be set for your own expense categories.', [
      { location: 'body', field: 'categoryId', message: 'Choose one of your expense categories.' },
    ], 'INVALID_REFERENCE');
  }
  const user = await userRepository.findById(userId);
  try {
    const budget = await budgetRepository.create(userId, {
      categoryId, month, amountLimit, currency: user.baseCurrency,
    });
    return withStatus(budget);
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'budgets_user_category_month_key') {
      throw AppError.conflict('BUDGET_EXISTS', 'A budget for this category and month already exists.');
    }
    throw err;
  }
}

async function update(userId, budgetId, { amountLimit }) {
  const budget = await budgetRepository.updateLimit(userId, budgetId, amountLimit);
  if (!budget) throw AppError.notFound('Budget');
  return withStatus(budget);
}

async function remove(userId, budgetId) {
  const deleted = await budgetRepository.remove(userId, budgetId);
  if (!deleted) throw AppError.notFound('Budget');
}

module.exports = { list, get, create, update, remove, WARNING_PERCENT };
