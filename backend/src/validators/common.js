// Reusable Zod building blocks. Think of them as Bean Validation annotations
// (@NotBlank, @Positive, @Pattern...) that you can combine into request schemas.
const { z } = require('zod');
const { SUPPORTED_CURRENCIES } = require('../config/currencies');
const { isRealDate, todayUtc, addDays } = require('../utils/dates');

const MIN_DATE = '2000-01-01';
const MAX_DAYS_IN_FUTURE = 365;

// Route ":id" — digits only, so "abc", "1;DROP TABLE" or "-5" never reach SQL.
const idParam = z.object({
  id: z.string().regex(/^\d{1,15}$/, 'Must be a positive whole number.').transform(Number),
});

// Ids sent inside a JSON body (number or numeric string). A MISSING id gets a message that
// says what to choose ("Choose an account."), not "Must be a number." — which is what a user
// with no accounts saw under the Account field (defect D-06).
function requiredId(missingMessage = 'This field is required.') {
  return z.preprocess(
    (v) => (v === '' || v === null ? undefined : v), // an empty <select> counts as "not chosen"
    z.union([z.number(), z.string()], { error: missingMessage })
      .pipe(z.coerce.number({ error: 'Must be a number.' })
        .int({ error: 'Must be a whole number.', abort: true })
        .positive('Must be positive.')
        .max(Number.MAX_SAFE_INTEGER)),
  );
}
const id = requiredId();

// Money arrives as a string ("1500.50") or a number (1500.5) and is always passed on
// as a string, so it never becomes a binary float in our code.
//
// The user sees these messages next to the form field, so a wrong value must get ONE
// message that names the real problem. Zod normally runs every check and reports all
// failures; { abort: true } stops at the first one (Phase 7, O-1: "-5" used to get the
// "12 digits" format message instead of "Must be greater than 0.").
function moneyString({ allowNegative = false, allowZero = false } = {}) {
  const pattern = allowNegative ? /^-?\d{1,12}(\.\d{1,2})?$/ : /^\d{1,12}(\.\d{1,2})?$/;
  const tooSmall = allowZero ? 'Cannot be negative.' : 'Must be greater than 0.';
  return z
    .union([z.string(), z.number()], {
      error: (issue) => (issue.input === undefined ? 'Enter an amount.' : 'Must be an amount like 1500 or 1500.50.'),
    })
    .transform((v) => String(v).trim())
    .pipe(
      z.string()
        .min(1, { error: 'Enter an amount.', abort: true })
        .refine((v) => allowNegative || !v.startsWith('-'), { error: tooSmall, abort: true })
        .regex(pattern, { error: 'Must be an amount with at most 12 digits and 2 decimal places.', abort: true })
        .refine((v) => allowZero || allowNegative || /[1-9]/.test(v), tooSmall),
    );
}

const currency = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => SUPPORTED_CURRENCIES.includes(v), `Must be one of: ${SUPPORTED_CURRENCIES.join(', ')}.`);

// 'YYYY-MM-DD' that is a real calendar day. Each check stops the later ones, so an
// empty or badly formatted date gets one message (Phase 7, O-2: an empty date used to
// get three messages, and "30/11/2026" was told it was "more than one year in the future").
const DATE_FORMAT = 'Must be a date in YYYY-MM-DD format.';
const dateString = (missingMessage) => z
  .string({ error: (issue) => (issue.input === undefined ? missingMessage : DATE_FORMAT) })
  .min(1, { error: missingMessage, abort: true })
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: DATE_FORMAT, abort: true })
  .refine(isRealDate, { error: 'Must be a real calendar date.', abort: true });

// A transaction date: real calendar date, not before 2000, not more than a year ahead.
const transactionDate = dateString('Enter a date.')
  .refine((v) => v >= MIN_DATE, `Must be on or after ${MIN_DATE}.`)
  .refine((v) => v <= addDays(todayUtc(), MAX_DAYS_IN_FUTURE), 'Cannot be more than one year in the future.');

// Same format checks, used for filter ranges (no future limit).
const dateFilter = dateString(DATE_FORMAT);

// "2026-12" -> "2026-12-01" (budgets and reports work with month starts).
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Must be a month in YYYY-MM format.', abort: true })
  .refine((v) => v >= '2000-01', 'Must be 2000-01 or later.')
  .transform((v) => `${v}-01`);

const trimmedText = (max, label = 'This field') => z
  .string({ error: `${label} is required.` })
  .trim()
  .min(1, `${label} cannot be empty.`)
  .max(max, `${label} must be at most ${max} characters.`);

const booleanQuery = z.enum(['true', 'false']).transform((v) => v === 'true');

// PATCH bodies must change at least one thing.
function atLeastOneField(schema) {
  return schema.refine((obj) => Object.values(obj).some((v) => v !== undefined), {
    message: 'Provide at least one field to update.',
  });
}

module.exports = {
  z, idParam, id, requiredId, moneyString, currency, transactionDate, dateFilter, month, trimmedText, booleanQuery,
  atLeastOneField,
};
