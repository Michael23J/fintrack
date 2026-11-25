// Direct access to the session table for "log out everywhere" situations
// (password change, profile deletion). The table has no FK to users, so the
// app must clean it up itself (see database design §2, "Known gap").
const { pool } = require('../config/db');

async function deleteAllForUser(userId, { exceptSessionId = null } = {}, db = pool) {
  const { rowCount } = await db.query(
    `DELETE FROM "session"
     WHERE (sess ->> 'userId') = $1::text
       AND ($2::text IS NULL OR sid <> $2::text)`,
    [userId, exceptSessionId],
  );
  return rowCount;
}

module.exports = { deleteAllForUser };
