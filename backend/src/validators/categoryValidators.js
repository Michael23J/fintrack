const { z, trimmedText } = require('./common');

const categoryType = z.enum(['income', 'expense'], { error: 'Must be "income" or "expense".' });

const listCategoriesQuery = z.object({
  type: categoryType.optional(),
});

const createCategoryBody = z.object({
  name: trimmedText(50, 'Name'),
  type: categoryType,
});

// Type is not editable: changing it would contradict existing transactions and budgets.
const updateCategoryBody = z.object({
  name: trimmedText(50, 'Name'),
});

module.exports = { listCategoriesQuery, createCategoryBody, updateCategoryBody, categoryType };
