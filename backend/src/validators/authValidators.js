const { z, currency, trimmedText } = require('./common');

const email = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Must be a valid email address.').max(254, 'Email is too long.'));

// Strength rule (spec US-01): 8+ characters, at least one letter and one digit.
// Max 72 bytes because bcrypt silently ignores anything longer.
const newPassword = z
  .string({ error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password must be at most 72 bytes.')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must contain at least one letter and one number.');

const registerBody = z.object({
  fullName: trimmedText(100, 'Full name'),
  email,
  password: newPassword,
  baseCurrency: currency.optional(),
});

// For login we only check presence: strength rules apply when a password is created.
const loginBody = z.object({
  email,
  password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200),
});

module.exports = { registerBody, loginBody, newPassword };
