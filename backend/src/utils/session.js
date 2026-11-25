// express-session uses callbacks; these wrap them in Promises so they work with async/await.

// Issue a brand-new session id at login. Reusing the pre-login id would allow
// "session fixation": an attacker plants a known id, waits for the victim to log in.
function startUserSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((regenErr) => {
      if (regenErr) return reject(regenErr);
      req.session.userId = userId;
      return req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session) return resolve();
    return req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}

module.exports = { startUserSession, destroySession };
