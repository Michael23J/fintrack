// AUTHENTICATION: "who are you?" — rejects requests without a valid logged-in session.
// It does NOT decide what the user may access; that is AUTHORISATION, done in the
// services by always filtering data with the logged-in user's id.
const AppError = require('../utils/AppError');

function requireAuth(req, res, next) {
  const userId = req.session && req.session.userId;
  if (!userId) {
    return next(AppError.unauthorized());
  }
  req.user = { id: userId };
  return next();
}

module.exports = requireAuth;
