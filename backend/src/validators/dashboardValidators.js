const { z, month } = require('./common');

const summaryQuery = z.object({
  month: month.optional(),
});

const analyticsQuery = z.object({
  month: month.optional(),
  months: z.coerce.number().int().min(1).max(24, 'At most 24 months.').default(6),
});

module.exports = { summaryQuery, analyticsQuery };
