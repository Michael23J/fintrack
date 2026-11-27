const { z, requiredId, month, moneyString } = require('./common');

const listBudgetsQuery = z.object({
  month: month.optional(), // defaults to the current month in the service
});

// Currency is not sent: a new budget uses the user's base currency (ADR-007).
const createBudgetBody = z.object({
  categoryId: requiredId('Choose a category.'),
  month,
  amountLimit: moneyString(),
});

const updateBudgetBody = z.object({
  amountLimit: moneyString(),
});

module.exports = { listBudgetsQuery, createBudgetBody, updateBudgetBody };
