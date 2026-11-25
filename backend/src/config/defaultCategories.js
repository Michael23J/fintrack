// Categories copied to every new user at registration (ADR-008).
// Used by the registration service and by the seed script, so there is one source of truth.
const DEFAULT_CATEGORIES = Object.freeze([
  { name: 'Salary', type: 'income' },
  { name: 'Freelance', type: 'income' },
  { name: 'Gifts', type: 'income' },
  { name: 'Other income', type: 'income' },
  { name: 'Food & groceries', type: 'expense' },
  { name: 'Transport', type: 'expense' },
  { name: 'Rent & housing', type: 'expense' },
  { name: 'Utilities', type: 'expense' },
  { name: 'Health', type: 'expense' },
  { name: 'Education', type: 'expense' },
  { name: 'Entertainment', type: 'expense' },
  { name: 'Shopping', type: 'expense' },
  { name: 'Other expenses', type: 'expense' },
]);

module.exports = { DEFAULT_CATEGORIES };
