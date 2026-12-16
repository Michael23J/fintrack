// Unit tests: small pure functions tested in isolation (no database, no HTTP).
const { buildUpdateSet, escapeLike } = require('../../src/utils/sql');
const {
  addDays, shiftMonth, isRealDate, today, currentMonthStart,
} = require('../../src/utils/dates');
const AppError = require('../../src/utils/AppError');

describe('buildUpdateSet (dynamic UPDATE builder)', () => {
  const columns = { fullName: 'full_name', baseCurrency: 'base_currency' };

  test('UNIT-01 maps allowed properties to columns with numbered placeholders', () => {
    expect(buildUpdateSet({ fullName: 'Ali', baseCurrency: 'USD' }, columns, 2)).toEqual({
      setClause: 'full_name = $2, base_currency = $3',
      values: ['Ali', 'USD'],
    });
  });

  test('UNIT-02 ignores undefined values and properties not in the whitelist', () => {
    const result = buildUpdateSet({ fullName: undefined, password_hash: 'x', 'id; DROP TABLE users': 1, baseCurrency: 'UZS' }, columns, 1);
    expect(result).toEqual({ setClause: 'base_currency = $1', values: ['UZS'] });
  });

  test('UNIT-03 keeps null (used to clear a value, e.g. un-archiving)', () => {
    expect(buildUpdateSet({ fullName: null }, columns, 1)).toEqual({ setClause: 'full_name = $1', values: [null] });
  });

  test('UNIT-04 nothing to update -> empty clause', () => {
    expect(buildUpdateSet({}, columns, 1)).toEqual({ setClause: '', values: [] });
  });

  test('UNIT-12 ignores inherited keys such as "constructor" (only the whitelist object\'s own keys count)', () => {
    expect(buildUpdateSet({ constructor: 'x', toString: 'y', fullName: 'Ali' }, columns, 1))
      .toEqual({ setClause: 'full_name = $1', values: ['Ali'] });
  });
});

describe('escapeLike', () => {
  test.each([
    ['50%', '50\\%'],
    ['a_b', 'a\\_b'],
    ['back\\slash', 'back\\\\slash'],
    ['plain text', 'plain text'],
  ])('UNIT-05 escapeLike(%p) -> %p', (input, expected) => {
    expect(escapeLike(input)).toBe(expected);
  });
});

describe('date helpers', () => {
  test.each([
    ['2026-02-28', true], ['2028-02-29', true], ['2026-02-29', false],
    ['2026-02-30', false], ['2026-13-01', false], ['2026-04-31', false], ['not-a-date', false],
  ])('UNIT-06 isRealDate(%p) -> %p', (date, expected) => {
    expect(isRealDate(date)).toBe(expected);
  });

  test('UNIT-07 addDays crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  test('UNIT-10 today() uses the app time zone, not UTC', () => {
    const lateEveningUtc = new Date('2026-12-31T20:00:00Z'); // 01:00 on 1 January in Tashkent (UTC+5)
    expect(today('UTC', lateEveningUtc)).toBe('2026-12-31');
    expect(today('Asia/Tashkent', lateEveningUtc)).toBe('2027-01-01');
  });

  test('UNIT-11 currentMonthStart() switches month at local midnight in the app time zone', () => {
    expect(currentMonthStart('Asia/Tashkent', new Date('2026-11-30T18:59:59Z'))).toBe('2026-11-01'); // 23:59:59 local
    expect(currentMonthStart('Asia/Tashkent', new Date('2026-11-30T19:00:00Z'))).toBe('2026-12-01'); // 00:00 local
    expect(currentMonthStart()).toMatch(/^\d{4}-\d{2}-01$/); // default: APP_TIME_ZONE
  });

  test('UNIT-08 shiftMonth handles year boundaries and long months', () => {
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2026-11-01', -5)).toBe('2026-06-01');
  });
});

describe('AppError factory helpers', () => {
  test('UNIT-09 status codes and codes are set consistently', () => {
    expect(AppError.notFound('Account')).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Account not found.' });
    expect(AppError.unauthorized()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(AppError.conflict('X', 'msg')).toMatchObject({ status: 409, code: 'X' });
    expect(AppError.badRequest('bad', [{ field: 'a' }])).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details: [{ field: 'a' }] });
    expect(AppError.notFound()).toBeInstanceOf(Error);
  });
});
