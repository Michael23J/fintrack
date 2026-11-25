// Records security-relevant events. A failure to write an audit row must never
// break the user's request, so errors are logged and swallowed here.
const auditRepository = require('../repositories/auditRepository');

function requestContext(req) {
  if (!req) return {};
  return {
    ipAddress: req.ip || null, // correct behind Render's proxy once 'trust proxy' is set (Phase 4/8)
    userAgent: (req.get('user-agent') || '').slice(0, 255) || null,
  };
}

async function record(action, { userId = null, entityType = null, entityId = null, details = null, req = null } = {}, db) {
  try {
    await auditRepository.insert({ userId, action, entityType, entityId, details, ...requestContext(req) }, db);
  } catch (err) {
    console.error(`Audit log write failed for "${action}":`, err.message);
  }
}

module.exports = { record };
