const dashboardRepository = require('../repositories/dashboardRepository');
const transactionRepository = require('../repositories/transactionRepository');
const userRepository = require('../repositories/userRepository');
const budgetService = require('./budgetService');
const AppError = require('../utils/AppError');
const { currentMonthStart, shiftMonth } = require('../utils/dates');

const TOP_CATEGORY_COUNT = 5;
const RECENT_TRANSACTION_COUNT = 5;

// The session may point to a user deleted outside the app's own delete flow (see AUTH-17).
// Answer 401 like /api/auth/me does, instead of crashing on user.baseCurrency (500).
async function loadUser(userId) {
  const user = await userRepository.findById(userId);
  if (!user) throw AppError.unauthorized();
  return user;
}

async function summary(userId, { month } = {}) {
  const monthStart = month || currentMonthStart();
  const user = await loadUser(userId);

  const [balances, monthTotals, categorySpending, budgets, recent] = await Promise.all([
    dashboardRepository.balancesByCurrency(userId),
    dashboardRepository.monthTotalsByCurrency(userId, monthStart),
    dashboardRepository.spendingByCategory(userId, monthStart, user.baseCurrency),
    budgetService.list(userId, { month: monthStart }),
    transactionRepository.list(userId, { page: 1, limit: RECENT_TRANSACTION_COUNT, sort: 'date', order: 'desc' }),
  ]);

  const budgetStatus = { ok: 0, warning: 0, exceeded: 0 };
  for (const b of budgets.items) budgetStatus[b.status] += 1;

  return {
    month: monthStart.slice(0, 7),
    baseCurrency: user.baseCurrency,
    balances,
    monthTotals,
    topExpenseCategories: categorySpending.slice(0, TOP_CATEGORY_COUNT),
    budgets: { total: budgets.items.length, ...budgetStatus, items: budgets.items },
    recentTransactions: recent.items,
  };
}

async function analytics(userId, { month, months }) {
  const lastMonth = month || currentMonthStart();
  const firstMonth = shiftMonth(lastMonth, -(months - 1));
  const user = await loadUser(userId);

  const [trend, byCategory] = await Promise.all([
    dashboardRepository.monthlyTrend(userId, firstMonth, lastMonth, user.baseCurrency),
    dashboardRepository.spendingByCategory(userId, lastMonth, user.baseCurrency),
  ]);

  return {
    currency: user.baseCurrency,
    range: { from: firstMonth.slice(0, 7), to: lastMonth.slice(0, 7) },
    monthlyTrend: trend,
    spendingByCategory: { month: lastMonth.slice(0, 7), items: byCategory },
  };
}

module.exports = { summary, analytics };
