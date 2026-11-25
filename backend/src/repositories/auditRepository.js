const { pool } = require('../config/db');

async function insert({ userId = null, action, entityType = null, entityId = null, ipAddress = null, userAgent = null, details = null }, db = pool) {
  await db.query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, ip_address, user_agent, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userId, action, entityType, entityId, ipAddress, userAgent, details ? JSON.stringify(details) : null],
  );
}

module.exports = { insert };
