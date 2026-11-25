const { z, currency, trimmedText, atLeastOneField } = require('./common');
const { newPassword } = require('./authValidators');

const updateProfileBody = atLeastOneField(z.object({
  fullName: trimmedText(100, 'Full name').optional(),
  baseCurrency: currency.optional(),
}));

const changePasswordBody = z.object({
  currentPassword: z.string({ error: 'Current password is required.' }).min(1).max(200),
  newPassword,
}).refine((b) => b.currentPassword !== b.newPassword, {
  message: 'New password must be different from the current one.',
  path: ['newPassword'],
});

const deleteAccountBody = z.object({
  password: z.string({ error: 'Password is required to delete your profile.' }).min(1).max(200),
});

module.exports = { updateProfileBody, changePasswordBody, deleteAccountBody };
