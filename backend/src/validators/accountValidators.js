const { z, currency, moneyString, trimmedText, booleanQuery, atLeastOneField } = require('./common');

const ACCOUNT_TYPES = ['cash', 'bank', 'card', 'savings', 'other'];
const accountType = z.enum(ACCOUNT_TYPES, { error: `Must be one of: ${ACCOUNT_TYPES.join(', ')}.` });

const listAccountsQuery = z.object({
  includeArchived: booleanQuery.optional().default(false),
});

const createAccountBody = z.object({
  name: trimmedText(60, 'Name'),
  type: accountType,
  currency,
  openingBalance: moneyString({ allowNegative: true }).optional().default('0'),
});

const updateAccountBody = atLeastOneField(z.object({
  name: trimmedText(60, 'Name').optional(),
  type: accountType.optional(),
  currency: currency.optional(),
  openingBalance: moneyString({ allowNegative: true }).optional(),
  archived: z.boolean({ error: 'Must be true or false.' }).optional(),
}));

module.exports = { listAccountsQuery, createAccountBody, updateAccountBody, ACCOUNT_TYPES };
