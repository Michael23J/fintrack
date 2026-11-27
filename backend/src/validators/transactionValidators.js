const {
  z, id, requiredId, moneyString, transactionDate, dateFilter, atLeastOneField,
} = require('./common');
const { categoryType } = require('./categoryValidators');

const description = z.string().trim().max(255, 'Description must be at most 255 characters.')
  .transform((v) => (v === '' ? null : v));

// The transaction "type" is NOT sent by the client: it is taken from the chosen
// category, so an "income" category can never produce an expense by mistake.
const createTransactionBody = z.object({
  accountId: requiredId('Choose an account.'),
  categoryId: requiredId('Choose a category.'),
  amount: moneyString(),
  occurredOn: transactionDate,
  description: description.nullish(),
});

const updateTransactionBody = atLeastOneField(z.object({
  accountId: id.optional(),
  categoryId: id.optional(),
  amount: moneyString().optional(),
  occurredOn: transactionDate.optional(),
  description: description.nullish(),
}));

// Sort keys the client may use, mapped to real columns later in the repository.
const SORT_FIELDS = ['date', 'amount', 'createdAt'];

const listTransactionsQuery = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100, 'Limit must be at most 100.').default(20),
  sort: z.enum(SORT_FIELDS, { error: `Must be one of: ${SORT_FIELDS.join(', ')}.` }).default('date'),
  order: z.enum(['asc', 'desc'], { error: 'Must be "asc" or "desc".' }).default('desc'),
  type: categoryType.optional(),
  accountId: id.optional(),
  categoryId: id.optional(),
  from: dateFilter.optional(),
  to: dateFilter.optional(),
  minAmount: moneyString({ allowZero: true }).optional(),
  maxAmount: moneyString({ allowZero: true }).optional(),
  search: z.string().trim().max(100, 'Search text must be at most 100 characters.').optional(),
})
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '"from" must be on or before "to".', path: ['from'] })
  .refine((q) => !q.minAmount || !q.maxAmount || Number(q.minAmount) <= Number(q.maxAmount), {
    message: '"minAmount" must not be greater than "maxAmount".', path: ['minAmount'],
  });

module.exports = { createTransactionBody, updateTransactionBody, listTransactionsQuery, SORT_FIELDS };
