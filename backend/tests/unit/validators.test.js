// Unit tests for the Zod building blocks: the rules every request goes through.
const {
  moneyString, idParam, month, currency, transactionDate, dateFilter, requiredId,
} = require('../../src/validators/common');
const { registerBody } = require('../../src/validators/authValidators');
const { listTransactionsQuery } = require('../../src/validators/transactionValidators');

const ok = (schema, value) => schema.safeParse(value);

describe('moneyString', () => {
  const positive = moneyString();
  const signed = moneyString({ allowNegative: true });

  test.each([
    ['1500', '1500'], ['1500.5', '1500.5'], [1500.5, '1500.5'], ['0.01', '0.01'], [' 42 ', '42'], ['999999999999.99', '999999999999.99'],
  ])('UNIT-10 accepts %p -> %p (always a string)', (input, expected) => {
    const r = ok(positive, input);
    expect(r.success).toBe(true);
    expect(r.data).toBe(expected);
  });

  test.each(['0', '0.00', '-5', '1.234', '1e5', 'abc', '', '1,000', '1000000000000', null, true])(
    'UNIT-11 rejects %p for a positive amount', (input) => {
      expect(ok(positive, input).success).toBe(false);
    },
  );

  test('UNIT-12 negative allowed only where configured (opening balance)', () => {
    expect(ok(signed, '-250.75').data).toBe('-250.75');
    expect(ok(positive, '-250.75').success).toBe(false);
  });
});

describe('idParam / month / currency', () => {
  test.each([['1', 1], ['42', 42]])('UNIT-13 idParam %p -> %p', (input, expected) => {
    expect(ok(idParam, { id: input }).data).toEqual({ id: expected });
  });

  test.each(['0x1', '-1', '1.0', ' 1', '1 OR 1=1', '1234567890123456'])('UNIT-14 idParam rejects %p', (input) => {
    expect(ok(idParam, { id: input }).success).toBe(false);
  });

  test('UNIT-15 month converts YYYY-MM to the first day and rejects bad months', () => {
    expect(ok(month, '2026-12').data).toBe('2026-12-01');
    for (const bad of ['2026-13', '2026-1', '1999-12', '2026-12-01']) expect(ok(month, bad).success).toBe(false);
  });

  test('UNIT-16 currency is upper-cased and must be supported', () => {
    expect(ok(currency, ' usd ').data).toBe('USD');
    expect(ok(currency, 'XYZ').success).toBe(false);
  });
});

describe('request schemas', () => {
  test('UNIT-17 registration normalises email and keeps the password untouched', () => {
    const r = ok(registerBody, { fullName: '  Ali  ', email: ' Ali@Example.COM ', password: ' Pass word1 ' });
    expect(r.data).toEqual({ fullName: 'Ali', email: 'ali@example.com', password: ' Pass word1 ' });
  });

  test('UNIT-18 transaction list query has safe defaults and caps', () => {
    expect(ok(listTransactionsQuery, {}).data).toEqual({ page: 1, limit: 20, sort: 'date', order: 'desc' });
    expect(ok(listTransactionsQuery, { limit: '101' }).success).toBe(false);
    expect(ok(listTransactionsQuery, { sort: 'password_hash' }).success).toBe(false);
  });

  test('UNIT-19 unknown properties are dropped (no mass assignment)', () => {
    const r = ok(registerBody, { fullName: 'A', email: 'a@b.co', password: 'abcdefg1', isAdmin: true, id: 1 });
    expect(r.data).not.toHaveProperty('isAdmin');
    expect(r.data).not.toHaveProperty('id');
  });
});

// Phase 7, usability observations O-1 and O-2 (docs/testing/test-plan-and-results.md §8.1):
// the user sees these messages next to the form field, so each wrong value must produce
// exactly ONE message, and it must name the real problem.
const messages = (schema, value) => {
  const r = schema.safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('one clear message per problem', () => {
  test.each([
    ['-5', 'Must be greater than 0.'], // O-1: used to say "at most 12 digits and 2 decimal places"
    ['0', 'Must be greater than 0.'],
    ['', 'Enter an amount.'],
    ['abc', 'Must be an amount with at most 12 digits and 2 decimal places.'],
    ['1.234', 'Must be an amount with at most 12 digits and 2 decimal places.'],
    [null, 'Must be an amount like 1500 or 1500.50.'],
  ])('UNIT-20 amount %p -> only %p', (input, expected) => {
    expect(messages(moneyString(), input)).toEqual([expected]);
  });

  test('UNIT-21 filter amounts may be 0 but not negative; opening balances may be negative', () => {
    expect(messages(moneyString({ allowZero: true }), '-5')).toEqual(['Cannot be negative.']);
    expect(messages(moneyString({ allowZero: true }), '0')).toEqual([]);
    expect(messages(moneyString({ allowNegative: true }), '-5')).toEqual([]);
  });

  test.each([
    ['', 'Enter a date.'], // O-2: used to give three messages at once
    [undefined, 'Enter a date.'],
    ['30/11/2026', 'Must be a date in YYYY-MM-DD format.'], // used to add "more than one year in the future"
    ['2026-02-30', 'Must be a real calendar date.'],
    ['1999-12-31', 'Must be on or after 2000-01-01.'],
    ['2999-01-01', 'Cannot be more than one year in the future.'],
  ])('UNIT-22 transaction date %p -> only %p', (input, expected) => {
    expect(messages(transactionDate, input)).toEqual([expected]);
  });

  test('UNIT-24 ids in a request body: a missing id says what to choose (defect D-06), wrong ids say why', () => {
    expect(messages(requiredId('Choose an account.'), undefined)).toEqual(['Choose an account.']);
    expect(messages(requiredId('Choose an account.'), '')).toEqual(['Choose an account.']);
    expect(messages(requiredId('Choose an account.'), 'abc')).toEqual(['Must be a number.']);
    expect(messages(requiredId('Choose an account.'), '1.5')).toEqual(['Must be a whole number.']);
    expect(requiredId('Choose an account.').safeParse('42').data).toBe(42);
  });

  test('UNIT-23 date filters and months also stop at the first problem', () => {
    expect(messages(dateFilter, '')).toEqual(['Must be a date in YYYY-MM-DD format.']);
    expect(messages(dateFilter, '2026-02-30')).toEqual(['Must be a real calendar date.']);
    expect(messages(month, '1999-13')).toEqual(['Must be a month in YYYY-MM format.']);
  });
});
