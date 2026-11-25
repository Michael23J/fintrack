const userService = require('../services/userService');
const audit = require('../services/auditService');
const { destroySession } = require('../utils/session');
const { SESSION_COOKIE_NAME, cookieOptions } = require('../config/session');

async function updateProfile(req, res) {
  const user = await userService.updateProfile(req.user.id, req.validated.body);
  await audit.record('user.profile_update', {
    userId: req.user.id, details: { fields: Object.keys(req.validated.body) }, req,
  });
  res.json({ data: user });
}

async function changePassword(req, res) {
  await userService.changePassword(req.user.id, req.validated.body, req.sessionID);
  await audit.record('user.password_change', { userId: req.user.id, req });
  res.status(204).end();
}

async function deleteProfile(req, res) {
  const userId = req.user.id;
  await userService.deleteProfile(userId, req.validated.body);
  await audit.record('user.delete', { entityType: 'user', entityId: userId, req });
  await destroySession(req).catch(() => {}); // row already deleted by the service
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
  res.status(204).end();
}

module.exports = { updateProfile, changePassword, deleteProfile };
